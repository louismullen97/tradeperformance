import type { FieldDefinition } from '../fields/types';
import { compatibilityOf } from '../mapping/compatibility';
import type { MappingConfig } from '../mapping/types';
import type { SourceProperty, SourceRecord } from '../source/types';
import { displaySourceValue } from '../source/types';
import type { TradeFieldValue } from '../trades/types';
import { coerceValue, inferDateOrder, type ColumnHints } from './coerce';
import type {
  CellResult,
  IssueCode,
  RecordStatus,
  RecordValidation,
  ValidationIssue,
  ValidationReport,
} from './types';

interface ResolvedColumn {
  field: FieldDefinition;
  property: SourceProperty;
  hints: ColumnHints;
}

const DUPLICATE_KEY_FIELDS = [
  'trade_date',
  'currency_pair',
  'setup',
  'risk_percentage',
  'result_r',
  'profit_loss_percentage',
];

function resolveColumns(
  config: MappingConfig,
  properties: SourceProperty[],
  fields: readonly FieldDefinition[],
  records: SourceRecord[],
  notes: Record<string, string[]>,
): ResolvedColumn[] {
  const byId = new Map(properties.map((p) => [p.id, p]));
  const columns: ResolvedColumn[] = [];
  for (const field of fields) {
    const pid = config.entries[field.key]?.propertyId;
    const property = pid ? byId.get(pid) : undefined;
    if (!property) continue;
    const hints: ColumnHints = {};
    const fieldNotes: string[] = [];

    if (field.valueKind === 'date' && property.type !== 'date') {
      const texts = records
        .map((r) => r.values[property.id])
        .flatMap((v) => (v?.kind === 'text' ? [v.text] : []));
      const { order, ambiguous } = inferDateOrder(texts);
      hints.dateOrder = order;
      hints.dateOrderAmbiguous = ambiguous;
      fieldNotes.push(
        ambiguous
          ? 'Text dates could be day-first or month-first; assumed DD/MM/YYYY. Ambiguous rows are flagged.'
          : `Text dates read as ${order === 'DMY' ? 'DD/MM/YYYY' : 'MM/DD/YYYY'}.`,
      );
    }
    if (compatibilityOf(field.valueKind, property.type) === 'convertible' && field.valueKind !== 'date') {
      fieldNotes.push(`“${property.name}” is ${property.nativeType}; each value is parsed as ${field.valueKind === 'number' ? 'a number' : 'text'}.`);
    }
    if (field.unit === 'percent' && property.numberFormat === 'percent') {
      fieldNotes.push('Notion percent format detected — stored fractions converted to percentages (0.015 → 1.5).');
    }
    if (notes && fieldNotes.length) notes[field.key] = fieldNotes;
    columns.push({ field, property, hints });
  }
  return columns;
}

/**
 * A "P/L" or "PnL" column reads as money by name, but many journals keep percentages in it. When P/L % has no column
 * and the money column matches R × risk on nearly every row, it holds percentages: read it as P/L % instead.
 */
export function percentFromAmount(config: MappingConfig, properties: SourceProperty[], records: SourceRecord[]): MappingConfig | null {
  const e = config.entries;
  const amount = properties.find((p) => p.id === e.profit_loss_amount?.propertyId);
  if (e.profit_loss_percentage?.propertyId || !amount || amount.type !== 'number' || amount.numberFormat === 'currency') return null;
  const num = (pid: string | null | undefined, r: SourceRecord) => {
    const v = pid ? r.values[pid] : undefined;
    return v?.kind === 'number' ? v.number : null;
  };
  const risk = properties.find((p) => p.id === e.risk_percentage?.propertyId);
  const scale = risk?.numberFormat === 'percent' ? 100 : 1;
  let rows = 0;
  let matches = 0;
  for (const r of records) {
    const rr = num(e.result_r?.propertyId, r);
    const rk = num(risk?.id, r);
    const v = num(amount.id, r);
    if (rr === null || rk === null || v === null || rk === 0 || rr === 0) continue;
    rows++;
    const expected = rr * rk * scale;
    if (Math.abs(v - expected) <= Math.max(0.02, Math.abs(expected) * 0.1)) matches++;
  }
  if (rows < 5 || matches < rows * 0.8) return null;
  const { profit_loss_amount: moved, ...rest } = e;
  return {
    ...config,
    entries: {
      ...rest,
      profit_loss_amount: { ...moved, propertyId: null, propertyNameSnapshot: null, confidence: null },
      profit_loss_percentage: { ...moved, fieldKey: 'profit_loss_percentage' },
    },
  };
}

function checkRange(field: FieldDefinition, n: number): string | null {
  const r = field.plausibleRange;
  if (!r) return null;
  if (r.min !== undefined && (r.exclusiveMin ? n <= r.min : n < r.min))
    return `${field.label} of ${n} is ${r.exclusiveMin ? 'at or ' : ''}below the expected minimum (${r.min}).`;
  if (r.max !== undefined && n > r.max) return `${field.label} of ${n} is above the expected maximum (${r.max}).`;
  return null;
}

/**
 * Validate every source record against the mapping. Each record is returned —
 * none are discarded — with a status, standardised values, issues and the
 * original source values for traceability.
 */
export function validateRecords(
  records: SourceRecord[],
  properties: SourceProperty[],
  config: MappingConfig,
  fields: readonly FieldDefinition[],
): ValidationReport {
  const columnNotes: Record<string, string[]> = {};
  const asPercent = fields.some((f) => f.key === 'profit_loss_percentage') ? percentFromAmount(config, properties, records) : null;
  if (asPercent) config = asPercent;
  const columns = resolveColumns(config, properties, fields, records, columnNotes);
  if (asPercent) {
    const name = properties.find((p) => p.id === asPercent.entries.profit_loss_percentage.propertyId)?.name;
    (columnNotes.profit_loss_percentage ??= []).push(`“${name}” holds percentages (it matches R × risk), so it's read as P/L %.`);
  }
  // Defensive: the engine must not rely on the UI to enforce mandatory mappings.
  const unmappedRequired = fields.filter((f) => f.required && !columns.some((c) => c.field.key === f.key));
  const results: RecordValidation[] = [];

  for (const record of records) {
    const issues: ValidationIssue[] = [];
    const values: Record<string, TradeFieldValue> = {};
    const cells: Record<string, CellResult> = {};
    let anyValue = false;

    for (const { field, property, hints } of columns) {
      const raw = record.values[property.id] ?? { kind: 'empty' as const };
      const result = coerceValue(raw, property, field, hints);
      const cell: CellResult = {
        propertyId: property.id,
        propertyName: property.name,
        raw,
        rawDisplay: displaySourceValue(raw),
        value: null,
        converted: false,
      };

      if (result.status === 'ok') {
        anyValue = true;
        cell.value = result.value;
        cell.converted = result.converted;
        if (result.ambiguous) {
          cell.issue = 'ambiguous_date';
          issues.push({
            code: 'ambiguous_date',
            severity: 'warning',
            fieldKey: field.key,
            message: `“${cell.rawDisplay}” could be read as day-first or month-first; read as ${result.value}.`,
          });
        }
        if (typeof result.value === 'number') {
          const rangeMsg = checkRange(field, result.value);
          if (rangeMsg) {
            cell.issue ??= 'out_of_range';
            issues.push({ code: 'out_of_range', severity: 'warning', fieldKey: field.key, message: rangeMsg });
          }
        }
      } else if (result.status === 'empty') {
        if (field.required && field.whenEmpty !== undefined) {
          cell.value = field.whenEmpty;
          issues.push({ code: 'missing_required', severity: 'warning', fieldKey: field.key, message: `${field.label} is empty — imported as “${field.whenEmpty}”.` });
        } else if (field.required) {
          cell.issue = 'missing_required';
          issues.push({
            code: 'missing_required',
            severity: 'error',
            fieldKey: field.key,
            message: `${field.label} is empty.`,
          });
        }
      } else {
        anyValue = true;
        const code: IssueCode = field.required ? 'invalid_required' : 'invalid_optional';
        cell.issue = code;
        issues.push({
          code,
          severity: field.required ? 'error' : 'warning',
          fieldKey: field.key,
          message: field.required ? result.message : `${result.message} This optional value won't be imported.`,
        });
      }

      values[field.key] = cell.value;
      cells[field.key] = cell;
    }

    for (const field of unmappedRequired) {
      values[field.key] = null;
      issues.push({
        code: 'missing_required',
        severity: 'error',
        fieldKey: field.key,
        message: `${field.label} is not mapped to a source property.`,
      });
    }

    // An open trade has no result yet: imported as 0 (its status keeps it out of stats) until it's closed.
    if (values.trade_status === 'open')
      for (const k of ['result_r', 'profit_loss_percentage']) {
        if (values[k] !== null && values[k] !== undefined) continue;
        values[k] = 0;
        if (cells[k]) cells[k] = { ...cells[k], value: 0, issue: undefined };
        for (let i = issues.length - 1; i >= 0; i--) if (issues[i].fieldKey === k && issues[i].code === 'missing_required') issues.splice(i, 1);
      }

    // Journals often keep only one of R and P/L %: with the risk, the other is R × risk.
    const risk = values.risk_percentage;
    if (typeof risk === 'number' && risk > 0) {
      const derive = (k: 'result_r' | 'profit_loss_percentage', v: number, how: string) => {
        values[k] = Math.round(v * 10000) / 10000;
        if (cells[k]) cells[k] = { ...cells[k], value: values[k], converted: true, issue: undefined };
        for (let i = issues.length - 1; i >= 0; i--) if (issues[i].fieldKey === k && issues[i].code === 'missing_required') issues.splice(i, 1);
        (columnNotes[k] ??= []).includes(how) || columnNotes[k].push(how);
      };
      if (values.result_r == null && typeof values.profit_loss_percentage === 'number') derive('result_r', values.profit_loss_percentage / risk, 'Worked out as P/L % ÷ risk where it was missing.');
      else if (values.profit_loss_percentage == null && typeof values.result_r === 'number') derive('profit_loss_percentage', values.result_r * risk, 'Worked out as R × risk where it was missing.');
    }

    if (!anyValue) {
      // A blank row — replace the per-field noise with a single clear reason.
      issues.length = 0;
      issues.push({ code: 'empty_record', severity: 'error', message: 'Every mapped property is empty.' });
    }

    // Cross-field check: a winning trade in R should not be a losing trade in %.
    const r = values.result_r;
    const pl = values.profit_loss_percentage;
    if (typeof r === 'number' && typeof pl === 'number' && r !== 0 && pl !== 0 && Math.sign(r) !== Math.sign(pl)) {
      issues.push({
        code: 'sign_mismatch',
        severity: 'warning',
        message: `Result R (${r}) and P/L % (${pl}) disagree on whether the trade won or lost.`,
      });
    }

    results.push({ record, status: statusOf(issues), values, cells, issues });
  }

  flagDuplicates(results);

  const counts = { total: results.length, valid: 0, attention: 0, excluded: 0 };
  const issueCounts: Partial<Record<IssueCode, number>> = {};
  for (const r of results) {
    counts[r.status]++;
    for (const code of new Set(r.issues.map((i) => i.code))) issueCounts[code] = (issueCounts[code] ?? 0) + 1;
  }

  return {
    datasetId: config.source.datasetId,
    mappingConfigId: config.id,
    generatedAt: new Date().toISOString(),
    records: results,
    counts,
    issueCounts,
    columnNotes,
    extraTagColumns: properties
      .filter((p) => p.type === 'multi_select' && !columns.some((c) => c.property.id === p.id))
      .map((p) => ({ propertyId: p.id, name: p.name })),
  };
}

function statusOf(issues: ValidationIssue[]): RecordStatus {
  if (issues.some((i) => i.severity === 'error')) return 'excluded';
  if (issues.length) return 'attention';
  return 'valid';
}

/** Second and later occurrences of an identical trade are flagged (never removed). */
function flagDuplicates(results: RecordValidation[]) {
  const seen = new Map<string, RecordValidation>();
  for (const r of results) {
    if (r.status === 'excluded') continue;
    const parts = DUPLICATE_KEY_FIELDS.map((k) => r.values[k]);
    if (parts.some((p) => p === null || p === undefined)) continue;
    const key = JSON.stringify(parts);
    const first = seen.get(key);
    if (!first) {
      seen.set(key, r);
      continue;
    }
    r.duplicateOfRecordId = first.record.id;
    r.issues.push({
      code: 'duplicate',
      severity: 'warning',
      message: 'Same date, pair, setup, risk and result as an earlier trade.',
    });
    r.status = statusOf(r.issues);
  }
}
