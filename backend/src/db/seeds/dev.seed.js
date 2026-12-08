// Datos de ejemplo SOLO para desarrollo/pruebas -- en producción todo sale
// de GitHub/Jira reales. Los usuarios NO se siembran aquí: el primer login
// de GitHub se vuelve admin automáticamente (ver auth/github-oauth.js).
const db = require('../connection');

const PROGRAMS = [
  { name: 'AAF', github_repo: 'TU_ORG/aaf-repo', jira_project_key: 'AAF' },
  { name: 'STVCL', github_repo: 'TU_ORG/stvcl-repo', jira_project_key: 'STVCL' },
  { name: 'AOSPCL', github_repo: 'TU_ORG/aospcl-repo', jira_project_key: 'AOSPCL' },
];

// Matriz de permisos por defecto -- igual a la tabla del documento original.
// Editable después desde Configuración → Usuarios y permisos (vive en
// settings.role_permissions, no en una tabla relacional aparte).
const DEFAULT_ROLE_PERMISSIONS = {
  admin: { registerVersion: true, merge: true, createPr: true, publishJira: true, settings: true },
  tech_lead: { registerVersion: true, merge: true, createPr: true, publishJira: true, settings: false },
  scrum_master: { registerVersion: true, merge: true, createPr: false, publishJira: true, settings: false },
  developer: { registerVersion: false, merge: false, createPr: true, publishJira: false, settings: false },
};

const insertProgram = db.prepare(`
  INSERT OR IGNORE INTO programs (name, github_repo, jira_project_key)
  VALUES (@name, @github_repo, @jira_project_key)
`);
const upsertSetting = db.prepare(`
  INSERT INTO settings (key, value) VALUES (?, ?)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
`);

const tx = db.transaction(() => {
  PROGRAMS.forEach((p) => insertProgram.run(p));
  upsertSetting.run('role_permissions', JSON.stringify(DEFAULT_ROLE_PERMISSIONS));
});
tx();

console.log(`✓ Seed de desarrollo listo: ${PROGRAMS.length} programas, matriz de permisos por defecto.`);
console.log('  Ajusta el github_repo/jira_project_key reales de cada programa (tabla "programs") antes de usar Jira/GitHub de verdad.');
