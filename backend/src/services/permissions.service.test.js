process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-secret';
process.env.DB_PATH = ':memory:';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const db = require('../db/connection');
db.exec(fs.readFileSync(path.join(__dirname, '..', 'db', 'migrations', '0001_init.sql'), 'utf8'));

const { getVisibleProgramIds, canAccessProgram, canDo, setRolePermissions, DEFAULT_ROLE_PERMISSIONS } = require('./permissions.service');

let permCounter = 0;
function seedTwoProgramsAndUsers() {
  permCounter += 1;
  const prefix = `PERM${permCounter}`;
  const aaf = db.prepare('INSERT INTO programs (name, github_repo, jira_project_key) VALUES (?, ?, ?)').run(`${prefix}-AAF`, `org/${prefix}-aaf`, `${prefix}AAF`).lastInsertRowid;
  const stvcl = db.prepare('INSERT INTO programs (name, github_repo, jira_project_key) VALUES (?, ?, ?)').run(`${prefix}-STVCL`, `org/${prefix}-stvcl`, `${prefix}STVCL`).lastInsertRowid;

  const admin = db.prepare("INSERT INTO users (github_login, role, status) VALUES (?, 'admin', 'active')").run(`${prefix}-admin`).lastInsertRowid;
  const tlAaf = db.prepare("INSERT INTO users (github_login, role, status) VALUES (?, 'tech_lead', 'active')").run(`${prefix}-tl-aaf`).lastInsertRowid;
  db.prepare('INSERT INTO user_programs (user_id, program_id) VALUES (?, ?)').run(tlAaf, aaf);

  return {
    aaf, stvcl,
    admin: db.prepare('SELECT * FROM users WHERE id = ?').get(admin),
    tlAaf: db.prepare('SELECT * FROM users WHERE id = ?').get(tlAaf),
  };
}

test('getVisibleProgramIds: un admin ve todos los programas sin estar asignado a ninguno', () => {
  const { aaf, stvcl, admin } = seedTwoProgramsAndUsers();
  const ids = getVisibleProgramIds(admin);
  assert.ok(ids.includes(aaf) && ids.includes(stvcl));
});

test('getVisibleProgramIds: un tech lead solo ve los programas que tiene asignados', () => {
  const { aaf, stvcl, tlAaf } = seedTwoProgramsAndUsers();
  const ids = getVisibleProgramIds(tlAaf);
  assert.deepEqual(ids, [aaf]);
  assert.ok(!ids.includes(stvcl));
});

test('canAccessProgram: un TL de un programa no puede acceder al de otro, ni el admin necesita estar asignado', () => {
  const { aaf, stvcl, admin, tlAaf } = seedTwoProgramsAndUsers();
  assert.equal(canAccessProgram(tlAaf, aaf), true);
  assert.equal(canAccessProgram(tlAaf, stvcl), false);
  assert.equal(canAccessProgram(admin, stvcl), true);
});

test('canDo respeta la matriz por defecto (developer no puede publicar en Jira, admin sí)', () => {
  assert.equal(canDo('developer', 'publishJira'), false);
  assert.equal(canDo('admin', 'publishJira'), true);
  assert.equal(canDo('scrum_master', 'createPr'), false);
});

test('canDo respeta una matriz editada vía setRolePermissions', () => {
  const custom = JSON.parse(JSON.stringify(DEFAULT_ROLE_PERMISSIONS));
  custom.developer.publishJira = true;
  setRolePermissions(custom, null);
  assert.equal(canDo('developer', 'publishJira'), true);
});
