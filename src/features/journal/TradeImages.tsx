import { useEffect, useRef, useState } from 'react';
import { plainError } from '../../domain/plainError';
import { tradeImages, type TradeImage } from '../../domain/trades/images';
import type { StandardTrade, TradeFieldValue } from '../../domain/trades/types';
import { uploadImage } from '../../sources/http/db';
import { toShot } from '../moments/MomentDialog';
import { fetchTradeImages, sendTradeEdit } from '../../sources/http/reviewPublisher';
import { Icon, Spinner } from '../../ui/primitives';

// Notion's file links last an hour; keep fetched lists a little less than that.
const cache = new Map<string, { at: number; images: TradeImage[] }>();
const FRESH_MS = 45 * 60_000;
/** Drop a page's cached list after adding screenshots to it. */
export const forgetImages = (id: string) => cache.delete(id);

/**
 * The trade's screenshots as thumbnails; click one to see it full size. `inline` shows them full width
 * with their notes (captions) under them instead, for a page's Photos dropdown.
 */
export function TradeImages({
  trade,
  live,
  inline,
}: {
  trade: Pick<StandardTrade, 'id' | 'optional' | 'currency_pair' | 'setup'> & { source: Pick<StandardTrade['source'], 'kind' | 'recordId'> };
  live: boolean;
  inline?: boolean;
}) {
  const fromNotion = live && trade.source.kind === 'notion';
  const local = () => tradeImages((Array.isArray(trade.optional.screenshots) ? (trade.optional.screenshots as string[]) : []).map((url) => ({ url })));
  const [state, setState] = useState<{ kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; images: TradeImage[] }>(() => {
    const hit = cache.get(trade.id);
    return !fromNotion ? { kind: 'ready', images: local() } : hit && Date.now() - hit.at < FRESH_MS ? { kind: 'ready', images: hit.images } : { kind: 'loading' };
  });
  const [open, setOpen] = useState<TradeImage | null>(null);
  const [broken, setBroken] = useState<string[]>([]);
  // Two charts side by side (this one and the next), e.g. entry and result.
  const [compare, setCompare] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (state.kind !== 'loading') return;
    let current = true;
    fetchTradeImages('/api/notion', trade.source.recordId)
      .then((images) => {
        cache.set(trade.id, { at: Date.now(), images });
        if (current) setState({ kind: 'ready', images });
      })
      .catch((e) => current && setState({ kind: 'error', message: plainError(e, "Couldn't load the screenshots.") }));
    return () => {
      current = false;
    };
  }, [state.kind, trade.id, trade.source.recordId]);

  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
  }, [open]);
  // < and > (or the arrow keys) step through the trade's screenshots without closing.
  const images = state.kind === 'ready' ? state.images : [];
  const step = (d: number) => open && images.length > 1 && setOpen(images[(images.indexOf(open) + d + images.length) % images.length]);

  if (state.kind === 'loading')
    return (
      <p className="trade-images muted small">
        <Spinner /> Loading screenshots…
      </p>
    );
  if (state.kind === 'error') return <p className="trade-images muted small">{state.message}</p>;
  if (state.images.length === 0) return null;
  if (inline)
    return state.images.map((img, i) => (
      <figure key={img.url} className="photos__item">
        <a href={img.link ?? img.url} target="_blank" rel="noreferrer" aria-label={`Open photo ${i + 1}`}>
          <img src={img.url} alt={img.name ?? `Photo ${i + 1}`} loading="lazy" />
        </a>
        {img.name && <figcaption className="photos__caption">{img.name}</figcaption>}
      </figure>
    ));
  return (
    <div className="trade-images">
      <div className="eyebrow">Screenshots</div>
      <ul className="trade-images__list">
        {state.images.map((img, i) => (
          <li key={img.url}>
            {broken.includes(img.url) ? (
              // Expired or blocked image: still reachable through its link.
              <a className="trade-images__broken link small" href={img.link ?? img.url} target="_blank" rel="noreferrer">
                Screenshot {i + 1} didn't load · open it <Icon name="external" size={12} />
              </a>
            ) : (
              <button className="trade-images__thumb" onClick={() => setOpen(img)} aria-label={`Show screenshot ${i + 1} full size`}>
                <img src={img.url} alt={img.name ?? `Screenshot ${i + 1} of ${trade.currency_pair} ${trade.setup}`} loading="lazy" onError={() => setBroken((b) => [...b, img.url])} />
              </button>
            )}
          </li>
        ))}
      </ul>
      <dialog ref={dialog} className="dialog trade-images__dialog" onKeyDown={(e) => (e.key === 'ArrowLeft' ? step(-1) : e.key === 'ArrowRight' ? step(1) : null)} onClose={() => setOpen(null)} onClick={(e) => e.target === dialog.current && dialog.current.close()}>
        {open && (
          <>
            <header className="dialog__head">
              <span className="strong">
                {trade.currency_pair} · {trade.setup}
                {open.name ? ` · ${open.name}` : ''}
              </span>
              {images.length > 1 && (
                <button type="button" className={`btn btn--sm ${compare ? 'is-on' : 'btn--ghost'}`} aria-pressed={compare} onClick={() => setCompare((c) => !c)}>
                  Compare
                </button>
              )}
              {open.link && (
                <a className="link small" href={open.link} target="_blank" rel="noreferrer">
                  Open original <Icon name="external" size={12} />
                </a>
              )}
              <button className="icon-btn" onClick={() => dialog.current?.close()} aria-label="Close">
                <Icon name="x" size={14} />
              </button>
            </header>
            {compare && images.length > 1 ? (
              <div className="trade-images__compare">
                <img src={open.url} alt={open.name ?? `${trade.currency_pair} ${trade.setup} screenshot`} />
                {(() => {
                  const next = images[(images.indexOf(open) + 1) % images.length];
                  return <img src={next.url} alt={next.name ?? `${trade.currency_pair} ${trade.setup} next screenshot`} />;
                })()}
              </div>
            ) : (
              <img src={open.url} alt={open.name ?? `${trade.currency_pair} ${trade.setup} screenshot`} />
            )}
            {images.length > 1 && (
              <div className="trade-images__nav">
                <button type="button" className="icon-btn" aria-label="Previous screenshot" onClick={() => step(-1)}>
                  <Icon name="arrowLeft" size={16} />
                </button>
                <span className="small muted">
                  {images.indexOf(open) + 1} of {images.length}
                </span>
                <button type="button" className="icon-btn" aria-label="Next screenshot" onClick={() => step(1)}>
                  <Icon name="arrowRight" size={16} />
                </button>
              </div>
            )}
          </>
        )}
      </dialog>
    </div>
  );
}

/** Adds photos to a trade: onto its Notion page when live, else to the account's image store. */
export function AddPhotos({ trade, live, onEdit, onAdded, paste }: { trade: StandardTrade; live?: boolean; onEdit: (t: StandardTrade, changes: Record<string, TradeFieldValue>) => void; onAdded?: () => void; /** ⌘V anywhere on the page adds a copied image (not while typing in a box). */ paste?: boolean }) {
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  const add = async (files: FileList | null) => {
    const picked = [...(files ?? [])].filter((f) => f.type.startsWith('image/')).slice(0, 6);
    if (!picked.length) return;
    setState({ busy: true });
    try {
      if (live && trade.source.kind === 'notion') {
        const images = await Promise.all(picked.map(async (f) => (({ preview: _p, ...shot }) => shot)(await toShot(f, 'trade'))));
        await sendTradeEdit('/api/notion', { dataSourceId: trade.source.datasetId, pageId: trade.source.recordId, values: {}, images });
        forgetImages(trade.id);
      } else {
        const urls = await Promise.all(picked.map(async (f) => uploadImage(await toShot(f, 'trade'))));
        const have = Array.isArray(trade.optional.screenshots) ? (trade.optional.screenshots as string[]) : [];
        onEdit(trade, { screenshots: [...have, ...urls] });
      }
      onAdded?.();
      setState({});
    } catch (e) {
      setState({ error: plainError(e, "Couldn't save the photos.") });
    }
  };
  const addRef = useRef(add);
  addRef.current = add;
  useEffect(() => {
    if (!paste) return;
    const onPaste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable="true"]')) return;
      const files = e.clipboardData?.files;
      if (!files?.length || ![...files].some((f) => f.type.startsWith('image/'))) return;
      e.preventDefault();
      void addRef.current(files);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [paste]);
  return (
    <p className="trade-images__add">
      <label className="photos__add">
        {state.busy ? <Spinner /> : <Icon name="image" size={14} />}
        {state.busy ? 'Saving photos…' : 'Add photos'}
        {paste && !state.busy && <span className="muted"> · or ⌘V to paste</span>}
        <input type="file" accept="image/*" multiple hidden disabled={state.busy} onChange={(e) => (void add(e.target.files), (e.target.value = ''))} />
      </label>
      {state.error && <span className="small num--neg" role="alert"> {state.error}</span>}
    </p>
  );
}
