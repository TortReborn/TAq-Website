import type { CSSProperties } from 'react';
import screens from '@/lib/lootpool-screens.json';
import type { TextLine, TextSegment } from '@/lib/wynn-text';
import styles from './tooltip.module.css';

const GLYPHS = screens.glyphs as Record<string, { src: string; width: number; height: number }>;

function Segment({ segment }: { segment: TextSegment }) {
  if (segment.glyph) {
    const glyph = GLYPHS[segment.text];
    if (!glyph) return null;
    const style = {
      color: segment.color,
      '--glyph': `url(${glyph.src})`,
      '--glyph-ratio': glyph.width / glyph.height,
    } as CSSProperties;
    return <span className={styles.glyph} style={style} aria-hidden="true" />;
  }

  const className = [
    segment.underline ? styles.underline : '',
    segment.bold ? styles.bold : '',
    segment.changed ? styles.changed : '',
  ].filter(Boolean).join(' ');
  return <span className={className || undefined} style={segment.color ? { color: segment.color } : undefined}>{segment.text}</span>;
}

export default function WynnText({ lines, className }: { lines: TextLine[]; className?: string }) {
  return (
    <div className={className}>
      {lines.map((line, index) => line.segments.length === 0 ? (
        <div key={index} className={styles.blank} />
      ) : (
        <p
          key={index}
          className={styles.line}
          style={line.indent ? { paddingLeft: `${line.indent}em` } : undefined}
        >
          {line.segments.map((segment, segmentIndex) => <Segment key={segmentIndex} segment={segment} />)}
        </p>
      ))}
    </div>
  );
}
