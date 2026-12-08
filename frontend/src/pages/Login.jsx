export default function Login({ errorMessage }) {
  return (
    <div style={{ display: 'flex', minHeight: '100vh', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-card)', padding: '40px', width: 360, textAlign: 'center' }}>
        <h1 style={{ fontSize: 18, marginBottom: 24 }}>Analizador de Tickets QA/QC</h1>
        {errorMessage && (
          <p style={{ color: 'var(--color-config)', fontSize: 13, marginBottom: 16 }}>{errorMessage}</p>
        )}
        <a href="/auth/github">
          <button className="primary" style={{ width: '100%' }}>Continuar con GitHub</button>
        </a>
      </div>
    </div>
  );
}
