/** Shown while the login check is pending, and while a failed one is retried. */
export default function SessionLoading({ checkFailed = false }: { checkFailed?: boolean }) {
  return (
    <main style={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: '1rem',
      minHeight: 'calc(100vh - 80px)',
    }}>
      <div style={{
        width: '40px',
        height: '40px',
        border: '3px solid var(--border-card)',
        borderTop: '3px solid var(--color-ocean-400)',
        borderRadius: '50%',
        animation: 'spin 0.8s linear infinite',
      }} />
      {checkFailed && (
        <p role="status" style={{ color: 'var(--text-secondary)', margin: 0 }}>
          Can&apos;t check your login right now. Retrying...
        </p>
      )}
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </main>
  );
}
