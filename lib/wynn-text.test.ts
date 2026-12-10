import { describe, expect, it } from 'vitest';
import { lineText, markChangedNumbers, parseWynnHtml, parseWynnHtmlLines, trimBlankLines } from './wynn-text';

describe('parseWynnHtml', () => {
  it('keeps nested colour, underline and glyph spans as segments', () => {
    const [line] = parseWynnHtml(
      "<span class='font-ascii' style='color:#AAAAAA'>gain </span><span class='font-ascii' style='color:#FFFFFF'>+2 <span style='color:#00AA00'><span class='font-common'></span></span><span style='color:#AAAAAA'> <span style='text-decoration: underline'>Range</span>.</span></span>",
    );
    expect(line.segments).toEqual([
      { text: 'gain ', color: '#aaaaaa' },
      { text: '+2 ', color: '#ffffff' },
      { text: 'e01c', color: '#00aa00', glyph: true },
      { text: ' ', color: '#aaaaaa' },
      { text: 'Range', color: '#aaaaaa', underline: true },
      { text: '.', color: '#aaaaaa' },
    ]);
  });

  it('splits on br tags, decodes entities and never passes markup through', () => {
    const lines = parseWynnHtml("<span>Tom &amp; Jerry&#39;s</br><img src=x onerror=alert(1)>Next</span>");
    expect(lines.map(lineText)).toEqual(["Tom & Jerry's", 'Next']);
  });

  it('turns a margin-left span into a line indent', () => {
    const [line] = parseWynnHtml("<span style='margin-left: 28px'>indented</span>");
    expect(line.indent).toBe(2);
  });

  it('ignores colours that are not hex values', () => {
    const [line] = parseWynnHtml("<span style='color: url(javascript:alert(1))'>x</span>");
    expect(line.segments).toEqual([{ text: 'x' }]);
  });
});

describe('parseWynnHtmlLines', () => {
  it('keeps a lone br entry as a single blank line', () => {
    const lines = trimBlankLines(parseWynnHtmlLines(['<span>a</span>', '</br>', '<span>b</span>']));
    expect(lines.map(lineText)).toEqual(['a', '', 'b']);
  });
});

describe('markChangedNumbers', () => {
  const line = (text: string) => ({ segments: [{ text, color: '#ffffff' }] });

  it('highlights only the numbers that moved and whole new lines', () => {
    const previous = [line('Strikes 0.3s faster.'), line('Gain +2 Range.')];
    const current = [line('Strikes 0.3s faster.'), line(''), line('Gain +3.5 Range.'), line('New effect.')];
    const marked = markChangedNumbers(current, previous);
    expect(marked[0]).toEqual(current[0]);
    expect(marked[2].segments.filter((segment) => segment.changed).map((segment) => segment.text)).toEqual(['+3.5']);
    expect(marked[3].segments.every((segment) => segment.changed)).toBe(true);
  });
});
