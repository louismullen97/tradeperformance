import { useEffect, useState } from 'react';
import { fetchEmbedInfo, type EmbedInfo } from '../../sources/http/embeds';
import { Icon } from '../../ui/primitives';

const WIDGETS = [
  { w: 'month', label: 'This month', where: 'Home — above the calendar', extra: '' },
  { w: 'equity', label: 'Equity curve', where: 'Performance', extra: '&range=ytd' },
  { w: 'missed', label: 'Missed-trade patterns', where: 'Missed Trades', extra: '' },
];

/** Links for the Notion widgets: paste into Notion with /embed. */
export function NotionEmbedsCard() {
  const [info, setInfo] = useState<EmbedInfo | null | undefined>(undefined);
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => void fetchEmbedInfo().then(setInfo), []);
  if (info === undefined || info === null) return null;

  const url = (w: string, extra: string) => `${location.origin}/embed?w=${w}${extra}&t=${info.token}`;
  const copy = async (w: string, text: string) => {
    await navigator.clipboard.writeText(text).catch(() => undefined);
    setCopied(w);
    setTimeout(() => setCopied(null), 1500);
  };

  return (
    <section className="panel centre-card">
      <header className="panel__head">
        <div className="centre-card__title">
          <span className="centre-card__icon" aria-hidden="true">
            🧩
          </span>
          <div>
            <h2 className="section-title">Notion widgets</h2>
            <p className="section-sub">
              Live widgets for your Trading Centre. In Notion, type <strong>/embed</strong>, paste a link and resize. They read your journal straight from Notion, so they stay current
              even when Tradelens is closed. Add <code>&amp;theme=dark</code> if you use Notion in dark mode.
            </p>
          </div>
        </div>
      </header>
      {!info.enabled ? (
        <p className="panel__body muted">Widgets are off. Set an EMBED_TOKEN secret in Cloudflare (see DEPLOY.md) to turn them on.</p>
      ) : (
        <ul className="centre-list">
          {WIDGETS.map(({ w, label, where, extra }) => (
            <li key={w} className="centre-row embed-row">
              <span className="centre-row__icon" aria-hidden="true">
                <Icon name="link" size={14} />
              </span>
              <span className="centre-row__main">
                <span className="strong">{label}</span>
                <span className="muted small">For: {where}</span>
              </span>
              <span className="centre-row__status">
                <button className="btn btn--sm btn--ghost" onClick={() => void copy(w, url(w, extra))}>
                  {copied === w ? (
                    <>
                      <Icon name="check" size={12} /> Copied
                    </>
                  ) : (
                    <>
                      <Icon name="copy" size={12} /> Copy link
                    </>
                  )}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
