import { useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import { useAuth } from '../auth/AuthContext';

const STATUS_LABELS = { draft: 'Draft', in_review: 'En revisión', approved: 'Aprobado', merged: 'Mergeado', discarded: 'Descartado' };
const CI_LABELS = { passed: 'CI: OK', failed: 'CI: falló', running: 'CI: corriendo' };

export default function PullRequests() {
  const { user } = useAuth();
  const [programs, setPrograms] = useState([]);
  const [programId, setProgramId] = useState(null);
  const [prs, setPrs] = useState([]);
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const canCreatePr = !!(user && user.capabilities && user.capabilities.createPr);

  useEffect(() => {
    apiFetch('/api/programs').then((data) => {
      setPrograms(data.programs);
      if (data.programs.length) setProgramId(data.programs[0].id);
    }).catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    if (!programId) return;
    load(programId);
  }, [programId]);

  function load(id) {
    apiFetch(`/api/programs/${id}/pull-requests`).then((data) => setPrs(data.pullRequests)).catch((err) => setError(err.message));
  }

  async function refreshCi(id) {
    setBusyId(id);
    setError(null);
    try {
      await apiFetch(`/api/pull-requests/${id}/refresh-ci`, { method: 'POST' });
      load(programId);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function discard(id) {
    const reason = window.prompt('¿Por qué se descarta este PR?', '');
    if (reason === null) return;
    setBusyId(id);
    setError(null);
    try {
      await apiFetch(`/api/pull-requests/${id}/discard`, { method: 'POST', body: JSON.stringify({ reason }) });
      load(programId);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div style={{ maxWidth: 860, margin: '0 auto', padding: '32px 20px' }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 16 }}>
        <h1 style={{ fontSize: 18, margin: 0 }}>Pull Requests</h1>
        {programs.length > 1 && (
          <select value={programId || ''} onChange={(e) => setProgramId(Number(e.target.value))}>
            {programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
      </div>

      {error && <p style={{ color: 'var(--color-config)' }}>{error}</p>}
      {prs.length === 0 && <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>No hay Pull Requests para este programa todavía. Se generan desde el detalle de un ticket (pestaña Tickets).</p>}

      <div style={{ display: 'grid', gap: 10 }}>
        {prs.map((pr) => (
          <div key={pr.id} style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-card)', padding: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div>
                <span className="mono" style={{ fontWeight: 700 }}>{pr.jira_key}</span>
                {pr.pr_number && (
                  <a href={`https://github.com/${pr.repo}/pull/${pr.pr_number}`} target="_blank" rel="noreferrer" style={{ marginLeft: 8, fontSize: 12.5 }}>
                    #{pr.pr_number} en GitHub ↗
                  </a>
                )}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                {STATUS_LABELS[pr.status] || pr.status}{pr.ci_status ? ` · ${CI_LABELS[pr.ci_status] || pr.ci_status}` : ''}
              </div>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 4 }}>{pr.source_branch} → {pr.target_branch}</div>
            {pr.discard_reason && <div style={{ fontSize: 12, color: 'var(--color-config)', marginTop: 4 }}>Descartado: {pr.discard_reason}</div>}

            {pr.status !== 'discarded' && (
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <button disabled={busyId === pr.id} onClick={() => refreshCi(pr.id)}>Actualizar CI</button>
                {canCreatePr && <button disabled={busyId === pr.id} onClick={() => discard(pr.id)}>Descartar</button>}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
