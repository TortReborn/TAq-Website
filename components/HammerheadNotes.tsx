/** Notes shown above the Hammerhead application (TAQ-255). Shared with the editor's preview. */
export default function HammerheadNotes({ compact = false }: { compact?: boolean }) {
  return (
    <section aria-labelledby="hammerhead-notes" style={{
      background: 'var(--bg-card)',
      border: '1px solid var(--border-card)',
      borderLeft: '4px solid #396aff',
      borderRadius: '0.75rem',
      padding: compact ? '0.8rem 1rem' : '1rem 1.25rem',
      marginBottom: compact ? '1rem' : '2rem',
      fontSize: compact ? '0.82rem' : '0.95rem',
      lineHeight: 1.6,
      color: 'var(--text-secondary)',
    }}>
      <h2 id="hammerhead-notes" style={{ fontSize: '1.1em', fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 0.4rem' }}>
        Before you apply
      </h2>
      <ul style={{ margin: 0, paddingLeft: '1.25rem', listStyle: 'disc' }}>
        <li>Please don&rsquo;t use AI to write your application.</li>
        <li>Translation tools are fine if you need help, but try your best to write it directly in English.</li>
      </ul>
    </section>
  );
}
