import '@blocknote/core/fonts/inter.css';
import '@blocknote/mantine/style.css';
import { useEffect, useMemo, useState } from 'react';
import type { PartialBlock } from '@blocknote/core';
import { useCreateBlockNote } from '@blocknote/react';
import { BlockNoteView } from '@blocknote/mantine';
import type { StandardTrade } from '../../domain/trades/types';
import type { TradeRepository } from '../../domain/trades/repository';
import { takenOnly } from '../../domain/trades/status';
import { PageHeader } from '../../ui/PageHeader';
import { fmtR, Icon } from '../../ui/primitives';

// Phase 0 trial: a trade page body in BlockNote, to try writing a full page on a phone.
// shortcut: bodies and photos are kept in this browser only; Phase 1 saves them to the database and R2.
const KEY = 'tradelens.trial.body.';

/** Photos are shrunk to 1400px JPEG so a few fit in browser storage. */
async function shrink(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1400 / bmp.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.8);
}

function load(trade: StandardTrade): PartialBlock[] {
  try {
    const saved = localStorage.getItem(KEY + trade.id);
    if (saved) return JSON.parse(saved);
  } catch {
    /* fall through to the starter page */
  }
  const notes = typeof trade.optional.trade_notes === 'string' ? trade.optional.trade_notes : '';
  return [
    { type: 'heading', props: { level: 3 }, content: 'Before the trade' },
    { type: 'paragraph', content: notes || 'Why this setup, and what I was waiting for.' },
    { type: 'heading', props: { level: 3 }, content: 'After' },
    { type: 'bulletListItem', content: 'What went to plan' },
    { type: 'bulletListItem', content: 'What I would do differently' },
    { type: 'paragraph', content: 'Type / for headings, lists, checklists and photos.' },
  ];
}

function Body({ trade }: { trade: StandardTrade }) {
  const [status, setStatus] = useState('');
  const initialContent = useMemo(() => load(trade), [trade]);
  const editor = useCreateBlockNote({ initialContent, uploadFile: shrink }, [trade.id]);
  const save = () => {
    const doc = JSON.stringify(editor.document);
    try {
      localStorage.setItem(KEY + trade.id, doc);
      setStatus(`Saved on this device · ${Math.max(1, Math.round(doc.length / 1024))} KB`);
    } catch {
      setStatus("Not saved: this browser's storage is full. Remove a photo or clear trial pages.");
    }
  };
  return (
    <>
      <BlockNoteView editor={editor} onChange={save} theme={document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'} />
      <p className="small muted editor-trial__status" aria-live="polite">
        {status || 'Changes save as you type.'}
      </p>
    </>
  );
}

export function EditorTrial({ trades: repo }: { trades: TradeRepository }) {
  const [trades, setTrades] = useState<StandardTrade[]>([]);
  useEffect(() => void repo.list().then(setTrades), [repo]);
  const list = useMemo(() => [...takenOnly(trades)].sort((a, b) => b.trade_date.localeCompare(a.trade_date)).slice(0, 30), [trades]);
  const [id, setId] = useState(list[0]?.id ?? '');
  const trade = list.find((t) => t.id === id) ?? list[0];
  useEffect(() => setId((v) => v || list[0]?.id || ''), [list]);
  const clear = () => {
    try {
      Object.keys(localStorage).filter((k) => k.startsWith(KEY)).forEach((k) => localStorage.removeItem(k));
    } catch {
      /* nothing to clear */
    }
    location.reload();
  };
  return (
    <div className="page editor-trial">
      <a className="link small" href="#/lab">
        <Icon name="arrowLeft" size={12} /> Lab
      </a>
      <PageHeader title="Page editor trial" description="Try writing a full trade page, ideally on your phone. It's saved on this device only; nothing goes to Notion." />
      {trade ? (
        <article className="panel editor-trial__sheet">
          <label className="small muted">
            Trade{' '}
            <select value={trade.id} onChange={(e) => setId(e.target.value)}>
              {list.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.trade_date} · {t.currency_pair} · {t.setup}
                </option>
              ))}
            </select>
          </label>
          <h2 className="editor-trial__title">
            {trade.currency_pair} · {trade.setup}
          </h2>
          <p className="small muted">
            {trade.trade_date} · {fmtR(trade.result_r)}
          </p>
          <Body key={trade.id} trade={trade} />
          <button type="button" className="btn small" onClick={clear}>
            Clear trial pages
          </button>
        </article>
      ) : (
        <p className="muted">Log a trade first, then come back to try the editor.</p>
      )}
    </div>
  );
}
