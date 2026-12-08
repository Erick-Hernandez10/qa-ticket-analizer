import { useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import { useAuth } from '../auth/AuthContext';

const CATEGORY_LABELS = { code: 'Código', config: 'Config', info: 'Falta info', other: 'Otro', needs_review: 'Requiere revisión' };
const CATEGORY_COLORS = { code: 'var(--color-code)', config: 'var(--color-config)', other: 'var(--color-other)', info: 'var(--color-info)', needs_review: 'var(--text-secondary)' };

function CategoryBadge({ category, confidence }) {
  if (!category) return <span style={{ color: 'var(--text-secondary)', fontSize: 12 }}>Sin analizar</span>;
  return (
    <span style={{ fontSize: 12, color: CATEGORY_COLORS[category] || 'var(--text-secondary)' }}>
      {CATEGORY_LABELS[category] || category}{confidence != null ? ` · ${confidence}%` : ''}
    </span>
  );
}

export default function Tickets() {
  const { user } = useAuth();
  const [programs, setPrograms] = useState([]);
  const [programId, setProgramId] = useState(null);
  const [versions, setVersions] = useState([]);
  const [versionGroups, setVersionGroups] = useState([]);
  const [selection, setSelection] = useState(''); // "v:<id>" o "g:<id>"
  const [tickets, setTickets] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    apiFetch('/api/programs').then((data) => {
      setPrograms(data.programs);
      if (data.programs.length) setProgramId(data.programs[0].id);
    }).catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    if (!programId) return;
    setSelection('');
    setTickets([]);
    Promise.all([
      apiFetch(`/api/programs/${programId}/versions`),
      apiFetch(`/api/programs/${programId}/version-groups`),
    ]).then(([v, g]) => {
      setVersions(v.versions);
      setVersionGroups(g.versionGroups);
      if (v.versions.length) setSelection(`v:${v.versions[0].id}`);
    }).catch((err) => setError(err.message));
  }, [programId]);

  useEffect(() => {
    if (!selection) return;
    loadTickets(selection);
  }, [selection]);

  function loadTickets(sel) {
    const [kind, id] = sel.split(':');
    const path = kind === 'g' ? `/api/version-groups/${id}/tickets` : `/api/versions/${id}/tickets`;
    apiFetch(path).then((data) => setTickets(data.tickets)).catch((err) => setError(err.message));
  }

  return (
    <div style={{ maxWidth: 980, margin: '0 auto', padding: '32px 20px', display: 'grid', gap: 20, gridTemplateColumns: selectedId ? '1fr 1fr' : '1fr' }}>
      <div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 16, flexWrap: 'wrap' }}>
          <h1 style={{ fontSize: 18, margin: 0 }}>Tickets</h1>
          {programs.length > 1 && (
            <select value={programId || ''} onChange={(e) => setProgramId(Number(e.target.value))}>
              {programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          {(versions.length > 0 || versionGroups.length > 0) && (
            <select value={selection} onChange={(e) => setSelection(e.target.value)}>
              {versions.map((v) => <option key={`v:${v.id}`} value={`v:${v.id}`}>{v.version}{v.group_name ? ` (${v.group_name})` : ''}</option>)}
              {versionGroups.map((g) => <option key={`g:${g.id}`} value={`g:${g.id}`}>Grupo: {g.name}</option>)}
            </select>
          )}
        </div>

        {error && <p style={{ color: 'var(--color-config)' }}>{error}</p>}
        {versions.length === 0 && <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>Este programa no tiene versiones registradas todavía (ve a la pestaña Versiones).</p>}
        {versions.length > 0 && tickets.length === 0 && <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>Esta versión todavía no tiene tickets ingresados.</p>}

        <div style={{ display: 'grid', gap: 8 }}>
          {tickets.map((t) => (
            <div
              key={t.id}
              onClick={() => setSelectedId(t.id)}
              style={{
                cursor: 'pointer', background: 'var(--bg-surface)', border: selectedId === t.id ? '1px solid var(--accent)' : '1px solid var(--border)',
                borderRadius: 'var(--radius-card)', padding: 14,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontWeight: 700, fontSize: 13 }} className="mono">{t.jira_key}</span>
                <CategoryBadge category={t.latest_category} confidence={t.latest_confidence} />
              </div>
              <div style={{ fontSize: 13, marginTop: 4 }}>{t.summary || '(sin resumen)'}</div>
              <div style={{ color: 'var(--text-secondary)', fontSize: 11.5, marginTop: 4 }}>
                {t.issue_type} · {t.jira_status || 'sin estado'} · {t.jira_priority || 'sin prioridad'}{t.origin_version ? ` · origen: ${t.origin_version}` : ''}
              </div>
            </div>
          ))}
        </div>
      </div>

      {selectedId && (
        <TicketDetail
          ticketId={selectedId}
          canPublish={!!(user && user.capabilities && user.capabilities.publishJira)}
          canCreatePr={!!(user && user.capabilities && user.capabilities.createPr)}
          onClose={() => setSelectedId(null)}
          onChanged={() => loadTickets(selection)}
        />
      )}
    </div>
  );
}

function TicketDetail({ ticketId, canPublish, canCreatePr, onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [overrideForm, setOverrideForm] = useState(null);
  const [fixPathsInput, setFixPathsInput] = useState('');
  const [showFixForm, setShowFixForm] = useState(false);

  function load() {
    apiFetch(`/api/tickets/${ticketId}`).then(setData).catch((err) => setError(err.message));
  }

  useEffect(() => { load(); setNotice(null); setOverrideForm(null); }, [ticketId]);

  async function run(action, body) {
    setBusy(true);
    setError(null);
    try {
      const result = await apiFetch(`/api/tickets/${ticketId}/${action}`, { method: 'POST', body: JSON.stringify(body || {}) });
      setNotice(result.jiraAction ? `Jira: ${result.jiraAction.result === 'success' ? 'comentario publicado.' : `falló (${result.jiraAction.error_message})`}` : 'Listo.');
      load();
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function proposeFix() {
    const filePaths = fixPathsInput.split(',').map((p) => p.trim()).filter(Boolean);
    if (filePaths.length === 0) { setError('Escribe al menos una ruta de archivo.'); return; }
    await run('propose-fix', { filePaths });
    setShowFixForm(false);
  }

  if (!data) return <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-card)', padding: 20 }}>{error || 'Cargando...'}</div>;

  const { ticket, analyses, jiraActions } = data;
  const latest = analyses[0];

  return (
    <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-card)', padding: 20, display: 'grid', gap: 14, alignSelf: 'start' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span className="mono" style={{ fontWeight: 700 }}>{ticket.jira_key}</span>
        <button onClick={onClose} style={{ minHeight: 28, padding: '0 10px' }}>Cerrar</button>
      </div>
      <div>
        <div style={{ fontWeight: 700, fontSize: 14 }}>{ticket.summary}</div>
        <p style={{ fontSize: 13, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>{ticket.description}</p>
      </div>

      {error && <p style={{ color: 'var(--color-config)', fontSize: 13 }}>{error}</p>}
      {notice && <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>{notice}</p>}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="primary" disabled={busy} onClick={() => run('analyze')}>Analizar con IA</button>
        <button disabled={busy} onClick={() => setOverrideForm(overrideForm ? null : { category: 'code', confidence: 100 })}>Reclasificar</button>
        {canPublish && (
          <>
            <button disabled={busy || !latest} onClick={() => run('publish-documentation')}>Publicar documentación en Jira</button>
            <button disabled={busy} onClick={() => run('request-info')}>Pedir info</button>
          </>
        )}
        {canCreatePr && (
          <>
            <button disabled={busy} onClick={() => setShowFixForm((v) => !v)}>Generar fix</button>
            <button disabled={busy || !(latest && latest.proposed_fix)} onClick={() => run('create-pr')}>Abrir PR en draft</button>
          </>
        )}
      </div>

      {showFixForm && (
        <div style={{ display: 'grid', gap: 8, border: '1px solid var(--border)', borderRadius: 'var(--radius-control)', padding: 12 }}>
          <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Rutas de archivo relevantes (separadas por coma)</label>
          <input value={fixPathsInput} onChange={(e) => setFixPathsInput(e.target.value)} placeholder="src/player/config.js, src/utils/retry.js" />
          <button className="primary" disabled={busy} onClick={proposeFix}>Pedir fix a la IA</button>
        </div>
      )}

      {overrideForm && (
        <div style={{ display: 'grid', gap: 8, border: '1px solid var(--border)', borderRadius: 'var(--radius-control)', padding: 12 }}>
          <select value={overrideForm.category} onChange={(e) => setOverrideForm({ ...overrideForm, category: e.target.value })}>
            {Object.entries(CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <button className="primary" disabled={busy} onClick={() => run('override', overrideForm).then(() => setOverrideForm(null))}>Guardar reclasificación</button>
        </div>
      )}

      {latest && (
        <div>
          <h3 style={{ fontSize: 13, margin: '0 0 6px' }}>Último análisis</h3>
          <CategoryBadge category={latest.category} confidence={latest.confidence} />
          <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>{latest.analysis_text}</p>
          {latest.proposed_documentation && (
            <p style={{ fontSize: 12.5, whiteSpace: 'pre-wrap' }}><strong>Propuesta para Jira:</strong> {latest.proposed_documentation}</p>
          )}
          {latest.proposed_fix && (
            <p style={{ fontSize: 12.5 }}><strong>Fix propuesto:</strong> {JSON.parse(latest.proposed_fix).length} archivo(s) listo(s) para PR en draft.</p>
          )}
        </div>
      )}

      {jiraActions.length > 0 && (
        <div>
          <h3 style={{ fontSize: 13, margin: '0 0 6px' }}>Acciones en Jira</h3>
          {jiraActions.map((a) => (
            <div key={a.id} style={{ fontSize: 12, color: a.result === 'success' ? 'var(--text-secondary)' : 'var(--color-config)', marginBottom: 4 }}>
              {a.action_type} · {a.result} · {a.created_at}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
