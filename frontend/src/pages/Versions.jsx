import { useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import { useAuth } from '../auth/AuthContext';

const DETECTION_LABELS = { webhook_polling: 'Webhook + polling', polling_only: 'Solo polling' };
const PR_MODE_LABELS = { on_demand: 'PR a demanda', auto_confidence: 'PR automático por confianza' };

function emptyForm(program) {
  return {
    version: '',
    branch: '',
    jiraFixVersion: '',
    jql: program ? `project = ${program.jira_project_key} AND fixVersion = "" AND issuetype in (QA, QC)` : '',
    detectionMode: 'webhook_polling',
    prMode: 'on_demand',
  };
}

export default function Versions() {
  const { user } = useAuth();
  const canMerge = !!(user && user.capabilities && user.capabilities.merge);
  const [programs, setPrograms] = useState([]);
  const [programId, setProgramId] = useState(null);
  const [versions, setVersions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm(null));
  const [saving, setSaving] = useState(false);
  const [syncingId, setSyncingId] = useState(null);
  const [notice, setNotice] = useState(null);
  const [selectedForMerge, setSelectedForMerge] = useState([]);
  const [mergeBusy, setMergeBusy] = useState(false);

  useEffect(() => {
    apiFetch('/api/programs')
      .then((data) => {
        setPrograms(data.programs);
        if (data.programs.length) setProgramId(data.programs[0].id);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!programId) return;
    loadVersions(programId);
  }, [programId]);

  function loadVersions(id) {
    apiFetch(`/api/programs/${id}/versions`)
      .then((data) => setVersions(data.versions))
      .catch((err) => setError(err.message));
  }

  async function handleCreate(e) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const body = await apiFetch(`/api/programs/${programId}/versions`, { method: 'POST', body: JSON.stringify(form) });
      setShowForm(false);
      setForm(emptyForm(programs.find((p) => p.id === programId)));
      setNotice(body.branchWarning || `Versión "${body.version.version}" registrada.`);
      loadVersions(programId);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleSync(versionId) {
    setSyncingId(versionId);
    setError(null);
    try {
      const result = await apiFetch(`/api/versions/${versionId}/sync`, { method: 'POST' });
      setNotice(`Sincronizado: ${result.new} nuevos, ${result.updated} actualizados, ${result.skipped} omitidos.`);
      loadVersions(programId);
    } catch (err) {
      setError(err.message);
    } finally {
      setSyncingId(null);
    }
  }

  function toggleMergeSelection(id) {
    setSelectedForMerge((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleMerge() {
    const name = window.prompt('Nombre para el grupo fusionado (ej. "29.1.3+29.1.4"):', '');
    if (!name) return;
    setMergeBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/programs/${programId}/version-groups`, { method: 'POST', body: JSON.stringify({ name, versionIds: selectedForMerge }) });
      setSelectedForMerge([]);
      setNotice(`Grupo "${name}" creado.`);
      loadVersions(programId);
    } catch (err) {
      setError(err.message);
    } finally {
      setMergeBusy(false);
    }
  }

  async function handleUnmerge(groupId) {
    if (!window.confirm('¿Separar este grupo? Cada versión vuelve a verse por separado (no se pierde ningún ticket).')) return;
    setMergeBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/version-groups/${groupId}`, { method: 'DELETE' });
      loadVersions(programId);
    } catch (err) {
      setError(err.message);
    } finally {
      setMergeBusy(false);
    }
  }

  if (loading) return null;

  const currentProgram = programs.find((p) => p.id === programId);

  return (
    <div style={{ maxWidth: 820, margin: '0 auto', padding: '32px 20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <h1 style={{ fontSize: 18, margin: 0 }}>Versiones</h1>
          {programs.length > 1 && (
            <select value={programId || ''} onChange={(e) => setProgramId(Number(e.target.value))} style={{ minHeight: 36, borderRadius: 'var(--radius-control)', background: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border)' }}>
              {programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
        </div>
        <button className="primary" onClick={() => { setForm(emptyForm(currentProgram)); setShowForm((v) => !v); }}>
          {showForm ? 'Cancelar' : 'Registrar versión'}
        </button>
      </div>

      {error && <p style={{ color: 'var(--color-config)' }}>{error}</p>}
      {notice && <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>{notice}</p>}

      {programs.length === 0 && (
        <p style={{ color: 'var(--text-secondary)' }}>No tienes programas asignados todavía.</p>
      )}

      {showForm && currentProgram && (
        <form onSubmit={handleCreate} style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-card)', padding: 20, marginBottom: 20, display: 'grid', gap: 12 }}>
          <Field label="Versión (ej. 29.1.3)">
            <input required value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} />
          </Field>
          <Field label="Rama de GitHub">
            <input required placeholder="release/29.1.3" value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })} />
          </Field>
          <Field label="Fix Version de Jira">
            <input required value={form.jiraFixVersion} onChange={(e) => setForm({ ...form, jiraFixVersion: e.target.value })} />
          </Field>
          <Field label="JQL">
            <input required className="mono" value={form.jql} onChange={(e) => setForm({ ...form, jql: e.target.value })} />
          </Field>
          <Field label="Detección">
            <select value={form.detectionMode} onChange={(e) => setForm({ ...form, detectionMode: e.target.value })}>
              {Object.entries(DETECTION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Modo de PR">
            <select value={form.prMode} onChange={(e) => setForm({ ...form, prMode: e.target.value })}>
              {Object.entries(PR_MODE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <button className="primary" type="submit" disabled={saving}>{saving ? 'Guardando...' : 'Guardar versión'}</button>
        </form>
      )}

      {canMerge && selectedForMerge.length >= 2 && (
        <div style={{ marginBottom: 12 }}>
          <button className="primary" disabled={mergeBusy} onClick={handleMerge}>Fusionar seleccionadas ({selectedForMerge.length})</button>
        </div>
      )}

      <div style={{ display: 'grid', gap: 10 }}>
        {versions.map((v) => (
          <div key={v.id} style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-card)', padding: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              {canMerge && !v.group_id && (
                <input type="checkbox" checked={selectedForMerge.includes(v.id)} onChange={() => toggleMergeSelection(v.id)} style={{ marginTop: 4 }} />
              )}
              <div>
                <div style={{ fontWeight: 700 }}>
                  {v.version} <span style={{ color: 'var(--text-secondary)', fontWeight: 400, fontSize: 12.5 }}>· {v.branch}</span>
                  {v.group_name && <span style={{ color: 'var(--accent)', fontWeight: 600, fontSize: 11.5, marginLeft: 8 }}>Grupo: {v.group_name}</span>}
                </div>
                <div style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>
                  {v.ticket_count} ticket{v.ticket_count === 1 ? '' : 's'} · {DETECTION_LABELS[v.detection_mode]} · {v.last_synced_at ? `última sync: ${v.last_synced_at}` : 'sin sincronizar'}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              {canMerge && v.group_id && (
                <button disabled={mergeBusy} onClick={() => handleUnmerge(v.group_id)}>Separar</button>
              )}
              <button onClick={() => handleSync(v.id)} disabled={syncingId === v.id}>
                {syncingId === v.id ? 'Sincronizando...' : 'Sincronizar ahora'}
              </button>
            </div>
          </div>
        ))}
        {versions.length === 0 && currentProgram && (
          <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>Este programa todavía no tiene versiones registradas.</p>
        )}
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label style={{ display: 'grid', gap: 4, fontSize: 13 }}>
      <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
      {children}
    </label>
  );
}
