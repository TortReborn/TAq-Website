export type TextSegment = {
  text: string;
  color?: string;
  underline?: boolean;
  bold?: boolean;
  glyph?: boolean;
  changed?: boolean;
};

export type TextLine = {
  segments: TextSegment[];
  indent?: number;
  centered?: boolean;
};

type SpanStyle = {
  color?: string;
  underline?: boolean;
  bold?: boolean;
  glyph?: boolean;
  indent?: number;
};

const TOKEN = /<span\b([^>]*)>|<\/span\s*>|<\/?br\s*\/?>|<[^>]*>|([^<]+)/gi;
const NAMED_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const INDENT_PX_PER_EM = 14;

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

function attribute(attributes: string, name: string): string | undefined {
  const match = new RegExp(`${name}\\s*=\\s*(?:'([^']*)'|"([^"]*)")`, 'i').exec(attributes);
  return match ? match[1] ?? match[2] : undefined;
}

function readSpanStyle(attributes: string, parent: SpanStyle): SpanStyle {
  const style: SpanStyle = { ...parent, indent: undefined };
  const classes = (attribute(attributes, 'class') || '').split(/\s+/);
  if (classes.includes('font-common')) style.glyph = true;

  for (const declaration of (attribute(attributes, 'style') || '').split(';')) {
    const [rawProperty, ...rest] = declaration.split(':');
    const property = rawProperty?.trim().toLowerCase();
    const value = rest.join(':').trim().toLowerCase();
    if (!property || !value) continue;
    if (property === 'color' && /^#[0-9a-f]{3,8}$/.test(value)) style.color = value;
    if (property === 'text-decoration' && value.includes('underline')) style.underline = true;
    if (property === 'font-weight') style.bold = value === 'bold' || value === 'bolder' || Number(value) >= 600;
    if (property === 'margin-left') {
      const px = parseFloat(value);
      if (Number.isFinite(px) && px > 0) style.indent = Math.round((px / INDENT_PX_PER_EM) * 4) / 4;
    }
  }
  return style;
}

function pushText(line: TextLine, text: string, style: SpanStyle) {
  if (!text) return;
  const base: TextSegment = {
    text: '',
    ...(style.color ? { color: style.color } : {}),
    ...(style.underline ? { underline: true } : {}),
    ...(style.bold ? { bold: true } : {}),
  };

  if (style.glyph) {
    for (const char of text) {
      if (/\s/.test(char)) appendSegment(line, { ...base, text: char });
      else line.segments.push({ ...base, text: char.codePointAt(0)!.toString(16), glyph: true });
    }
    return;
  }
  appendSegment(line, { ...base, text });
}

function sameStyle(a: TextSegment, b: TextSegment) {
  return !a.glyph && !b.glyph && a.color === b.color && !!a.underline === !!b.underline && !!a.bold === !!b.bold;
}

function appendSegment(line: TextLine, segment: TextSegment) {
  const last = line.segments[line.segments.length - 1];
  if (last && sameStyle(last, segment)) last.text += segment.text;
  else line.segments.push(segment);
}

export function parseWynnHtml(html: string): TextLine[] {
  const lines: TextLine[] = [{ segments: [] }];
  const stack: SpanStyle[] = [{}];
  const current = () => lines[lines.length - 1];

  for (const match of html.matchAll(TOKEN)) {
    const [token, spanAttributes, text] = match;
    if (text !== undefined) {
      const parts = decodeEntities(text).split(/\r?\n/);
      parts.forEach((part, index) => {
        if (index > 0) lines.push({ segments: [] });
        pushText(current(), part, stack[stack.length - 1]);
      });
    } else if (spanAttributes !== undefined || /^<span\b/i.test(token)) {
      const style = readSpanStyle(spanAttributes || '', stack[stack.length - 1]);
      if (style.indent && current().segments.length === 0) current().indent = style.indent;
      stack.push(style);
    } else if (/^<\/span/i.test(token)) {
      if (stack.length > 1) stack.pop();
    } else if (/^<\/?br/i.test(token)) {
      lines.push({ segments: [] });
    }
  }

  return lines.map((line) => ({ ...line, segments: line.segments.filter((segment) => segment.text !== '') }));
}

export function parseWynnHtmlLines(htmlLines: string[]): TextLine[] {
  return htmlLines.flatMap((html) => {
    const parsed = parseWynnHtml(html);
    const nonEmpty = parsed.filter((line) => line.segments.length > 0);
    return nonEmpty.length ? nonEmpty : [{ segments: [] }];
  });
}

export function lineText(line: TextLine): string {
  return line.segments.map((segment) => segment.glyph ? '' : segment.text).join('');
}

export function trimBlankLines(lines: TextLine[]): TextLine[] {
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start].segments.length === 0) start++;
  while (end > start && lines[end - 1].segments.length === 0) end--;
  return lines.slice(start, end).filter((line, index, all) => line.segments.length > 0 || all[index - 1]?.segments.length !== 0);
}

const NUMBER = /[+-]?\d+(?:\.\d+)?%?/g;

const lineShape = (line: TextLine) => lineText(line).replace(NUMBER, '#').trim();

function markLine(line: TextLine, before: TextLine | undefined): TextLine {
  if (!before) {
    return { ...line, segments: line.segments.map((segment) => segment.glyph ? segment : { ...segment, changed: true }) };
  }
  const beforeNumbers = lineText(before).match(NUMBER) || [];
  let seen = 0;
  const segments: TextSegment[] = [];
  for (const segment of line.segments) {
    if (segment.glyph) {
      segments.push(segment);
      continue;
    }
    let cursor = 0;
    for (const numberMatch of segment.text.matchAll(NUMBER)) {
      const index = numberMatch.index ?? 0;
      const changed = beforeNumbers[seen] !== numberMatch[0];
      seen++;
      if (!changed) continue;
      if (index > cursor) segments.push({ ...segment, text: segment.text.slice(cursor, index) });
      segments.push({ ...segment, text: numberMatch[0], changed: true });
      cursor = index + numberMatch[0].length;
    }
    if (cursor < segment.text.length) segments.push({ ...segment, text: segment.text.slice(cursor) });
  }
  return { ...line, segments };
}

export function markChangedNumbers(lines: TextLine[], previous: TextLine[] | undefined): TextLine[] {
  if (!previous) return lines;
  const unmatched = previous.filter((line) => line.segments.length > 0);
  return lines.map((line) => {
    if (line.segments.length === 0) return line;
    const exact = unmatched.findIndex((candidate) => lineText(candidate) === lineText(line));
    if (exact !== -1) {
      unmatched.splice(exact, 1);
      return line;
    }
    const similar = unmatched.findIndex((candidate) => lineShape(candidate) === lineShape(line));
    const before = similar === -1 ? undefined : unmatched.splice(similar, 1)[0];
    return markLine(line, before);
  });
}
