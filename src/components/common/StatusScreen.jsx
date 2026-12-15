import Logo from './Logo';

/** Full-page message used while loading, and for setup or connection problems. */
export default function StatusScreen({ title, children, loading = false, tone = 'info', action }) {
  return (
    <main className="status-screen" aria-busy={loading || undefined}>
      <div className={`status-screen__card status-screen__card--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
        <Logo size={36} />
        {loading && <span className="status-screen__spinner" aria-hidden="true" />}
        <h1 className="status-screen__title">{title}</h1>
        {children && <div className="status-screen__body">{children}</div>}
        {action && <div className="status-screen__action">{action}</div>}
      </div>
    </main>
  );
}
