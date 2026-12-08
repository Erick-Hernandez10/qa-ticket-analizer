import { useEffect, useState } from 'react';
import { apiFetch } from '../api/client';

const TABS = { users: 'Usuarios y permisos', programs: 'Programas', audit: 'Auditoría' };
const ROLES = ['admin', 'tech_lead', 'scrum_master', 'developer'];
const ROLE_LABELS = { admin: 'Administrador', tech_lead: 'Tech Lead', scrum_master: 'Scrum Master', developer: 'Desarrollador' };
const CAPABILITIES = ['registerVersion', 'merge', 'createPr', 'publishJira', 'settings'];
const CAPABILITY_LABELS = { registerVersion: 'Registrar versión', merge: 'Fusionar/separar', createPr: 'Abrir PR', publishJira: 'Publicar en Jira', settings: 'Configuración' };

export default function Settings() {
  const [tab, setTab] = useState('users');
  return (
    <div style={{ maxWidth: 860, margin: '0 auto', padding: '32px 20px' }}>
      <h1 style={{ fontSize: 18, marginBottom: 16 }}>Configuración</h1>
      <div style={{ display: 'flex', gap: 4, marginBottom: 20, borderBottom: '1px solid var(--border)' }}>
        {Object.entries(TABS).map(([key, label]) => (
          <button key={key} className={tab === key ? 'primary' : ''} style={{ minHeight: 32, padding: '0 12px' }} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>
      {tab === 'users' && <UsersTab />}
      {tab === 'programs' && <ProgramsTab />}
      {tab === 'audit' && <AuditTab />}
    </div>
  );
}

function UsersTab() {
  const [users, setUsers] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [matrix, setMatrix] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [form, setForm] = useState({ githubLogin: '', role: 'developer', programIds: [] });

  function load() {
    apiFetch('/api/users').then((d) => setUsers(d.users)).catch((err) => setError(err.message));
    apiFetch('/api/admin/programs').then((d) => setPrograms(d.programs)).catch(() => {});
    apiFetch('/api/settings/role-permissions').then((d) => setMatrix(d.rolePermissions)).catch((err) => setError(err.message));
  }
  useEffect(load, []);

  async function createUser(e) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/users', { method: 'POST', body: JSON.stringify(form) });
      setForm({ githubLogin: '', role: 'developer', programIds: [] });
      setNotice('Usuario dado de alta.');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function removeUser(id) {
    if (!window.confirm('¿Quitar acceso a este usuario?')) return;
    try {
      await apiFetch(`/api/users/${id}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  function toggleCapability(role, cap) {
    setMatrix((prev) => ({ ...prev, [role]: { ...prev[role], [cap]: !prev[role][cap] } }));
  }

  async function saveMatrix() {
    setError(null);
    try {
      await apiFetch('/api/settings/role-permissions', { method: 'PUT', body: JSON.stringify(matrix) });
      setNotice('Matriz de permisos actualizada.');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 24 }}>
      {error && <p style={{ color: 'var(--color-config)' }}>{error}</p>}
      {notice && <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>{notice}</p>}

      <section>
        <h2 style={{ fontSize: 14 }}>Dar de alta un usuario</h2>
        <form onSubmit={createUser} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <input required placeholder="usuario-de-github" value={form.githubLogin} onChange={(e) => setForm({ ...form, githubLogin: e.target.value })} />
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </select>
          <select multiple value={form.programIds} onChange={(e) => setForm({ ...form, programIds: Array.from(e.target.selectedOptions, (o) => Number(o.value)) })} style={{ minHeight: 60 }}>
            {programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button className="primary" type="submit">Dar de alta</button>
        </form>
      </section>

      <section>
        <h2 style={{ fontSize: 14 }}>Usuarios</h2>
        <div style={{ display: 'grid', gap: 8 }}>
          {users.map((u) => (
            <div key={u.id} style={{ display: 'flex', justifyContent: 'space-between', background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-control)', padding: 10 }}>
              <span>@{u.github_login} · {ROLE_LABELS[u.role] || u.role} · {u.status}</span>
              <button onClick={() => removeUser(u.id)} style={{ minHeight: 28, padding: '0 10px' }}>Quitar</button>
            </div>
          ))}
        </div>
      </section>

      {matrix && (
        <section>
          <h2 style={{ fontSize: 14 }}>Matriz de permisos por rol</h2>
          <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left' }}></th>
                {ROLES.map((r) => <th key={r} style={{ textAlign: 'center', fontSize: 12 }}>{ROLE_LABELS[r]}</th>)}
              </tr>
            </thead>
            <tbody>
              {CAPABILITIES.map((cap) => (
                <tr key={cap}>
                  <td style={{ color: 'var(--text-secondary)' }}>{CAPABILITY_LABELS[cap]}</td>
                  {ROLES.map((r) => (
                    <td key={r} style={{ textAlign: 'center' }}>
                      <input type="checkbox" checked={!!matrix[r][cap]} onChange={() => toggleCapability(r, cap)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <button className="primary" style={{ marginTop: 10 }} onClick={saveMatrix}>Guardar matriz</button>
        </section>
      )}
    </div>
  );
}

function ProgramsTab() {
  const [programs, setPrograms] = useState([]);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  function load() {
    apiFetch('/api/admin/programs').then((d) => setPrograms(d.programs)).catch((err) => setError(err.message));
  }
  useEffect(load, []);

  async function save(program) {
    setError(null);
    try {
      await apiFetch(`/api/admin/programs/${program.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          githubRepo: program.github_repo,
          jiraProjectKey: program.jira_project_key,
          branchPattern: program.branch_pattern,
          issueTypes: program.issue_types,
          blockedPaths: program.blocked_paths,
        }),
      });
      setNotice(`Programa "${program.name}" actualizado.`);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  function updateField(id, field, value) {
    setPrograms((prev) => prev.map((p) => (p.id === id ? { ...p, [field]: value } : p)));
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {error && <p style={{ color: 'var(--color-config)' }}>{error}</p>}
      {notice && <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>{notice}</p>}
      {programs.map((p) => (
        <div key={p.id} style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-card)', padding: 16, display: 'grid', gap: 8 }}>
          <strong>{p.name}</strong>
          <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Repo de GitHub (org/repo)
            <input value={p.github_repo} onChange={(e) => updateField(p.id, 'github_repo', e.target.value)} />
          </label>
          <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Project key de Jira
            <input value={p.jira_project_key} onChange={(e) => updateField(p.id, 'jira_project_key', e.target.value)} />
          </label>
          <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Carpetas bloqueadas para fixes de IA (separadas por coma)
            <input value={p.blocked_paths.join(', ')} onChange={(e) => updateField(p.id, 'blocked_paths', e.target.value.split(',').map((s) => s.trim()).filter(Boolean))} />
          </label>
          <button className="primary" style={{ justifySelf: 'start' }} onClick={() => save(p)}>Guardar</button>
        </div>
      ))}
    </div>
  );
}

function AuditTab() {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState(null);

  useEffect(() => {
    apiFetch('/api/admin/audit-log').then((d) => setRows(d.auditLog)).catch((err) => setError(err.message));
  }, []);

  return (
    <div>
      {error && <p style={{ color: 'var(--color-config)' }}>{error}</p>}
      <div style={{ display: 'grid', gap: 6, fontSize: 12.5 }}>
        {rows.map((r) => (
          <div key={r.id} style={{ borderBottom: '1px solid var(--border)', paddingBottom: 6 }}>
            <span className="mono">{r.created_at}</span> · <strong>{r.actor_login || 'sistema'}</strong> · {r.action} {r.entity_type ? `(${r.entity_type} #${r.entity_id})` : ''}
          </div>
        ))}
        {rows.length === 0 && <p style={{ color: 'var(--text-secondary)' }}>Sin actividad registrada todavía.</p>}
      </div>
    </div>
  );
}
