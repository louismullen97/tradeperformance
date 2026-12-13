import { describe, expect, it } from 'vitest';
import { reportHtml } from './reportHtml';

describe('review PDF page', () => {
  it('escapes journal text, drops non-web links and skips missing images', () => {
    const html = reportHtml(
      {
        title: 'Week <1>',
        icon: '📈',
        properties: { period: 'Weekly', start: '2026-12-07', end: '2026-12-13', netR: 1.5, winRate: 0.5, trades: 2, netPl: 1 },
        blocks: [
          { type: 'paragraph', rich: [{ text: '<script>x</script>', link: 'javascript:alert(1)' }] },
          { type: 'image', image: 'equity', caption: 'Equity' },
          { type: 'image', image: 'oldyou', caption: 'Old you' },
          { type: 'toggle', rich: [{ text: 'Trade' }], children: [{ type: 'todo', text: 'Do it', checked: true }] },
        ],
      },
      { equity: 'data:image/png;base64,AA' },
    );
    expect(html).toContain('Week &lt;1&gt;');
    expect(html).not.toContain('<script>x');
    expect(html).not.toContain('javascript:');
    expect(html.match(/<img /g)).toHaveLength(1);
    expect(html).toContain('☑ Do it');
    expect(html).toContain('+1.50R');
  });
});
