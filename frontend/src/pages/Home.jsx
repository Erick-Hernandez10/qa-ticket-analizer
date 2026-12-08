import { useAuth } from '../auth/AuthContext';

const ROLE_LABELS = {
  admin: 'Administrador',
  tech_lead: 'Tech Lead',
  scrum_master: 'Scrum Master',
  developer: 'Desarrollador',
};

export default function Home() {
  const { user } = useAuth();

  async function handleLogout() {
    await fetch('/auth/logout', { method: 'POST', credentials: 'include' });
    window.location.reload();
  }

  return (
    <div style={{ maxWidth: 560, margin: '60px auto', padding: '0 20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
        {user.avatarUrl && <img src={user.avatarUrl} alt="" width={40} height={40} style={{ borderRadius: '50%' }} />}
        <div>
          <div style={{ fontWeight: 700 }}>{user.name || user.login}</div>
          <div style={{ color: 'var(--text-secondary)', fontSize: 13 }}>@{user.login} · {ROLE_LABELS[user.role] || user.role}</div>
        </div>
      </div>

      <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-card)', padding: 20, marginBottom: 20 }}>
        <h2 style={{ fontSize: 14, marginTop: 0 }}>Tus programas</h2>
        {user.programs.length === 0 ? (
          <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>Todavía no tienes programas asignados. Pide a un administrador que te asigne al menos uno.</p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {user.programs.map((p) => <li key={p.id}>{p.name}</li>)}
          </ul>
        )}
      </div>

      <p style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>
        Etapa 2 (base y acceso) en marcha -- Versiones, Tickets, Pull Requests y Configuración llegan en las siguientes etapas.
      </p>

      <button onClick={handleLogout}>Cerrar sesión</button>
    </div>
  );
}
