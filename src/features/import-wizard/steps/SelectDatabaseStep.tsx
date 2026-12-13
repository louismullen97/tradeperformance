import type { ImportWizardModel } from '../useImportWizard';
import { Badge, Icon, relativeTime, Spinner } from '../../../ui/primitives';
import { CsvConnector } from '../../../sources/csv/csvConnector';
import { useState } from 'react';

export function SelectDatabaseStep({ wizard }: { wizard: ImportWizardModel }) {
  const { datasets, savedIds, selectedId, setSelectedId, busy, startMapping, connector, targets, target, setTargetKey } = wizard;
  const loading = busy === 'datasets' && !datasets;
  const csv = connector instanceof CsvConnector ? connector : null;
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  const upload = async (file: File | undefined) => {
    if (!file || !csv) return;
    setFileProblem(null);
    try {
      const id = csv.addFile(file.name, await file.text());
      await wizard.loadDatasets();
      setSelectedId(id);
    } catch (e) {
      setFileProblem(e instanceof Error ? e.message : "Couldn't read that file.");
    }
  };

  return (
    <>
      <section className="target-picker" aria-label="What are you importing?">
        <span className="label">What are you importing?</span>
        <div className="target-picker__options" role="radiogroup">
          {targets.map((t) => (
            <button key={t.key} role="radio" aria-checked={t.key === target.key} className={`target-option ${t.key === target.key ? 'is-active' : ''}`} onClick={() => setTargetKey(t.key)}>
              <span className="target-option__radio" aria-hidden="true" />
              <span>
                <span className="target-option__label">{t.label}</span>
                <span className="target-option__desc">{t.description}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <div className="step-intro">
        <div>
          <h2 className="step-title">{csv ? 'Upload your journal as a CSV file' : target.key === 'flow' ? 'Choose your flow log database' : 'Choose a trade database'}</h2>
          <p className="step-sub">
            {csv
              ? 'Export it from your spreadsheet, MT4/MT5 or journal app as CSV, one trade per row with a header row. You match the columns next, and check the data before anything is saved.'
              : `Databases shared with the Tradelens connection in ${connector.label}. Tradelens reads the structure and records, and only writes back when you log or review a trade, or save a review.`}
          </p>
        </div>
        {csv ? (
          <label className="btn btn--primary">
            <Icon name="upload" /> Upload CSV
            <input type="file" accept=".csv,text/csv" hidden onChange={(e) => void upload(e.target.files?.[0])} />
          </label>
        ) : (
          <button className="btn btn--ghost" onClick={() => void wizard.loadDatasets()} disabled={busy !== null}>
            <Icon name="refresh" /> Refresh
          </button>
        )}
      </div>

      <div className="db-grid" role="radiogroup" aria-label="Notion databases">
        {loading &&
          Array.from({ length: 3 }, (_, i) => <div key={i} className="db-card db-card--skeleton" aria-hidden="true" />)}
        {datasets?.map((d) => {
          const selected = d.id === selectedId;
          return (
            <button
              key={d.id}
              role="radio"
              aria-checked={selected}
              className={`db-card ${selected ? 'is-selected' : ''}`}
              onClick={() => setSelectedId(d.id)}
            >
              <div className="db-card__top">
                <span className="db-card__icon">{d.icon ?? '🗂️'}</span>
                <span className="db-card__radio" aria-hidden="true">
                  {selected && <Icon name="check" size={12} />}
                </span>
              </div>
              <div className="db-card__name">{d.name}</div>
              <div className="db-card__meta">
                {csv ? d.workspace : `${connector.label} database · ${d.workspace}`}
              </div>
              <dl className="db-card__stats">
                <div>
                  <dt className="eyebrow">Records</dt>
                  <dd>{d.recordCount ?? <span className="count-loading" aria-label="Counting records" />}</dd>
                </div>
                <div>
                  <dt className="eyebrow">Edited</dt>
                  <dd>{relativeTime(d.lastEditedTime)}</dd>
                </div>
              </dl>
              {savedIds.has(d.id) && (
                <div className="db-card__saved">
                  <Badge tone="accent" icon="layers">
                    Saved mapping
                  </Badge>
                </div>
              )}
            </button>
          );
        })}
      </div>

      {fileProblem && (
        <p className="num--neg small" role="alert">
          {fileProblem}
        </p>
      )}

      {datasets && datasets.length === 0 && !csv && (
        <div className="empty">
          <Icon name="database" size={20} />
          <p>
            <strong>No databases shared yet.</strong>
            <br />
            In Notion, open your trade journal → ••• → Connections → add the Tradelens connection, then refresh.
          </p>
        </div>
      )}

      {/* Only once a database is picked: before that the bar would cover the options. */}
      {selectedId && (
        <footer className="action-bar">
          <span className="action-bar__hint">
            Next: match its properties to {target.label.toLowerCase()} fields.
          </span>
          <button className="btn btn--primary" disabled={busy !== null} onClick={() => void startMapping()}>
            {busy === 'loading' ? (
              <>
                <Spinner /> Reading database…
              </>
            ) : (
              <>
                Continue <Icon name="arrowRight" />
              </>
            )}
          </button>
        </footer>
      )}
    </>
  );
}
