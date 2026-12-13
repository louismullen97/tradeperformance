import type { AsrBlock, AsrDocument, Rich } from '../../domain/review/asr';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fmtR = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}R`;
const tone = (n: number) => (n > 0 ? 'green' : n < 0 ? 'red' : '');

function rich(r: Rich): string {
  return r
    .map((s) => {
      let h = esc(s.text);
      if (s.bold) h = `<strong>${h}</strong>`;
      if (s.italic) h = `<em>${h}</em>`;
      if (s.color) h = `<span class="${s.color}">${h}</span>`;
      // Only web links: the text comes from journal data.
      if (s.link && /^https?:\/\//.test(s.link)) h = `<a href="${esc(s.link)}">${h}</a>`;
      return h;
    })
    .join('');
}

function block(b: AsrBlock, images: Record<string, string>): string {
  switch (b.type) {
    case 'heading':
      return `<h${b.level}>${esc(b.text)}</h${b.level}>`;
    case 'paragraph':
      return `<p>${rich(b.rich)}</p>`;
    case 'bullets':
      return `<ul>${b.items.map((i) => `<li>${rich(i)}</li>`).join('')}</ul>`;
    case 'callout':
      return `<div class="callout"><span>${esc(b.emoji)}</span><div>${rich(b.rich)}</div></div>`;
    case 'table':
      return `<table><thead><tr>${b.header.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${rich(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    case 'image':
      return images[b.image] ? `<figure><img src="${images[b.image]}" alt="${esc(b.caption)}"><figcaption>${esc(b.caption)}</figcaption></figure>` : '';
    case 'divider':
      return '<hr>';
    case 'todo':
      return `<p class="todo">${b.checked ? '☑' : '☐'} ${esc(b.text)}</p>`;
    case 'toggle':
      // On paper every dropdown is shown open.
      return `<section class="toggle"><p class="toggle__head">${rich(b.rich)}</p>${b.children.map((c) => block(c, images)).join('')}</section>`;
  }
}

/** The review as a printable page: the same content as the Notion review page, laid out for A4 and Save as PDF. */
export function reportHtml(doc: AsrDocument, images: Record<string, string> = {}): string {
  const p = doc.properties;
  const facts = [
    ['Net R', `<span class="${tone(p.netR)}">${fmtR(p.netR)}</span>`],
    ['Win rate', p.winRate === null ? '—' : `${Math.round(p.winRate * 100)}%`],
    ['Trades', String(p.trades)],
    ['P/L', `<span class="${tone(p.netPl)}">${p.netPl > 0 ? '+' : ''}${p.netPl.toFixed(2)}%</span>`],
  ];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(doc.title)}</title>
<style>
@page{size:A4;margin:16mm 14mm}
*{box-sizing:border-box}body{margin:0 auto;max-width:760px;padding:24px 16px;color:#1d1d1f;background:#fff;font:14px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
h1{font-size:26px;line-height:1.2;margin:0 0 4px}h2{font-size:18px;margin:28px 0 8px;padding-top:12px;border-top:1px solid #e3e3e6;break-after:avoid}h3{font-size:15px;margin:18px 0 6px;break-after:avoid}
p{margin:6px 0}ul{margin:6px 0;padding-left:20px}hr{border:0;border-top:1px solid #e3e3e6;margin:18px 0}
.sub{color:#6e6e73;margin:0 0 16px}.facts{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:0 0 8px}.facts div{border:1px solid #e3e3e6;border-radius:8px;padding:8px 10px}.facts i{display:block;font-size:12px;font-style:normal;color:#6e6e73}.facts b{font-size:18px}
table{width:100%;border-collapse:collapse;margin:8px 0;font-size:13px;break-inside:auto}th,td{text-align:left;padding:5px 8px;border-bottom:1px solid #ececef;vertical-align:top}th{color:#6e6e73;font-weight:500}tr{break-inside:avoid}
.callout{display:flex;gap:10px;background:#f5f5f7;border-radius:8px;padding:10px 12px;margin:8px 0;break-inside:avoid}
figure{margin:12px 0;break-inside:avoid}img{max-width:100%;border:1px solid #ececef;border-radius:6px}figcaption{font-size:12px;color:#6e6e73}
.toggle{border-left:3px solid #e3e3e6;padding-left:12px;margin:10px 0;break-inside:avoid}.toggle__head{font-weight:600}
.green{color:#0b7058}.red{color:#b8343d}.gray{color:#6e6e73}a{color:inherit}
.hint{background:#f5f5f7;border-radius:8px;padding:10px 12px;margin:0 0 20px;font-size:13px}@media print{.hint{display:none}}
</style></head><body>
<p class="hint">Choose <b>Save as PDF</b> as the printer to keep a copy. On iPhone: Share → Print, then Share again → Save to Files.</p>
<h1>${esc(doc.title)}</h1>
<p class="sub">${esc(p.start)} to ${esc(p.end)}</p>
<div class="facts">${facts.map(([k, v]) => `<div><i>${k}</i><b>${v}</b></div>`).join('')}</div>
${doc.blocks.map((b) => block(b, images)).join('\n')}
</body></html>`;
}
