process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-secret';
process.env.DB_PATH = ':memory:';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const db = require('../db/connection');
db.exec(fs.readFileSync(path.join(__dirname, '..', 'db', 'migrations', '0001_init.sql'), 'utf8'));

const { createVersionGroup, deleteVersionGroup, getGroupTickets } = require('./version-groups.service');

let mergeCounter = 0;
function seedProgramWithTwoVersions() {
  mergeCounter += 1;
  const prefix = `MERGE${mergeCounter}`;
  const programId = db.prepare('INSERT INTO programs (name, github_repo, jira_project_key) VALUES (?, ?, ?)').run(prefix, `org/${prefix}`, prefix).lastInsertRowid;
  const v1 = db.prepare(`
    INSERT INTO versions (program_id, version, branch, jira_fix_version, jql, detection_mode, pr_mode)
    VALUES (?, '29.1.3', 'release/29.1.3', '29.1.3', ?, 'polling_only', 'on_demand')
  `).run(programId, `project=${prefix}`).lastInsertRowid;
  const v2 = db.prepare(`
    INSERT INTO versions (program_id, version, branch, jira_fix_version, jql, detection_mode, pr_mode)
    VALUES (?, '29.1.4', 'release/29.1.4', '29.1.4', ?, 'polling_only', 'on_demand')
  `).run(programId, `project=${prefix}`).lastInsertRowid;
  db.prepare('INSERT INTO tickets (jira_key, program_id, version_id, issue_type, summary) VALUES (?, ?, ?, ?, ?)').run(`${prefix}-1`, programId, v1, 'QA', 'ticket de la 29.1.3');
  db.prepare('INSERT INTO tickets (jira_key, program_id, version_id, issue_type, summary) VALUES (?, ?, ?, ?, ?)').run(`${prefix}-2`, programId, v2, 'QA', 'ticket de la 29.1.4');
  return { programId, v1, v2, prefix };
}

test('fusionar dos versiones: los tickets salen una sola vez, con su etiqueta de origen', () => {
  const { programId, v1, v2, prefix } = seedProgramWithTwoVersions();
  const groupId = createVersionGroup(programId, '29.1.3+29.1.4', [v1, v2], null);

  const tickets = getGroupTickets(groupId);
  assert.equal(tickets.length, 2);
  const byKey = Object.fromEntries(tickets.map((t) => [t.jira_key, t.origin_version]));
  assert.equal(byKey[`${prefix}-1`], '29.1.3');
  assert.equal(byKey[`${prefix}-2`], '29.1.4');

  // Único por versión -- no aparece duplicado ni cruzado.
  const uniqueKeys = new Set(tickets.map((t) => t.jira_key));
  assert.equal(uniqueKeys.size, 2);
});

test('separar (deleteVersionGroup) deja todo exactamente como estaba', () => {
  const { programId, v1, v2, prefix } = seedProgramWithTwoVersions();
  const groupId = createVersionGroup(programId, '29.1.3+29.1.4', [v1, v2], null);

  deleteVersionGroup(groupId);

  const groupRow = db.prepare('SELECT * FROM version_groups WHERE id = ?').get(groupId);
  assert.equal(groupRow, undefined);

  const version1 = db.prepare('SELECT * FROM versions WHERE id = ?').get(v1);
  const version2 = db.prepare('SELECT * FROM versions WHERE id = ?').get(v2);
  assert.equal(version1.group_id, null);
  assert.equal(version2.group_id, null);

  // Los tickets nunca se tocaron -- siguen en su versión original.
  const ticket1 = db.prepare('SELECT * FROM tickets WHERE jira_key = ?').get(`${prefix}-1`);
  const ticket2 = db.prepare('SELECT * FROM tickets WHERE jira_key = ?').get(`${prefix}-2`);
  assert.equal(ticket1.version_id, v1);
  assert.equal(ticket2.version_id, v2);
});

test('createVersionGroup rechaza fusionar con menos de 2 versiones', () => {
  const { programId, v1 } = seedProgramWithTwoVersions();
  assert.throws(() => createVersionGroup(programId, 'solo una', [v1], null), /al menos 2/);
});

test('createVersionGroup rechaza una versión que no pertenece al programa', () => {
  const { programId, v1 } = seedProgramWithTwoVersions();
  const otherProgramId = db.prepare(`INSERT INTO programs (name, github_repo, jira_project_key) VALUES ('OTRO','org/otro','OTRO')`).run().lastInsertRowid;
  const otherVersion = db.prepare(`
    INSERT INTO versions (program_id, version, branch, jira_fix_version, jql, detection_mode, pr_mode)
    VALUES (?, '1.0.0', 'release/1.0.0', '1.0.0', 'project=OTRO', 'polling_only', 'on_demand')
  `).run(otherProgramId).lastInsertRowid;

  assert.throws(() => createVersionGroup(programId, 'mezcla inválida', [v1, otherVersion], null), /no pertenece/);
});
