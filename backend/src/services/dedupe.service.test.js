process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-secret';
process.env.DB_PATH = ':memory:';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const db = require('../db/connection');
db.exec(fs.readFileSync(path.join(__dirname, '..', 'db', 'migrations', '0001_init.sql'), 'utf8'));

const { upsertTicketFromIssue, mapIssueTypeToColumn } = require('./dedupe.service');

let counter = 0;
function seedProgramAndVersion() {
  counter += 1;
  const programId = db.prepare(`INSERT INTO programs (name, github_repo, jira_project_key) VALUES (?, ?, ?)`)
    .run(`PROG${counter}`, `org/repo${counter}`, `PRJ${counter}`).lastInsertRowid;
  const versionId = db.prepare(`
    INSERT INTO versions (program_id, version, branch, jira_fix_version, jql, detection_mode, pr_mode)
    VALUES (?, '1.0.0', 'release/1.0.0', '1.0.0', 'project=PRJ', 'polling_only', 'on_demand')
  `).run(programId).lastInsertRowid;
  return { programId, versionId, key: `PRJ${counter}-1` };
}

function fakeIssue(key, overrides = {}) {
  return {
    jiraKey: key,
    summary: 'Crash on login',
    description: 'Steps to reproduce...',
    status: 'Open',
    priority: 'High',
    issueTypeName: 'QA',
    projectKey: 'AAF',
    fixVersions: ['1.0.0'],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('mapIssueTypeToColumn reconoce QA/QC y descarta el resto', () => {
  assert.equal(mapIssueTypeToColumn('QA'), 'QA');
  assert.equal(mapIssueTypeToColumn('QC - bug'), 'QC');
  assert.equal(mapIssueTypeToColumn('Story'), null);
  assert.equal(mapIssueTypeToColumn(undefined), null);
});

test('upsertTicketFromIssue inserta un ticket nuevo', () => {
  const { programId, versionId, key } = seedProgramAndVersion();
  const result = upsertTicketFromIssue(fakeIssue(key), { programId, versionId });
  assert.equal(result.skipped, false);
  assert.equal(result.isNew, true);
  assert.equal(result.ticket.jira_key, key);
  assert.equal(result.ticket.issue_type, 'QA');
});

test('upsertTicketFromIssue no duplica al ver el mismo ticket dos veces (webhook + polling)', () => {
  const { programId, versionId, key } = seedProgramAndVersion();
  upsertTicketFromIssue(fakeIssue(key), { programId, versionId });
  const second = upsertTicketFromIssue(fakeIssue(key), { programId, versionId });

  const count = db.prepare('SELECT COUNT(*) AS c FROM tickets WHERE jira_key = ?').get(key).c;
  assert.equal(count, 1);
  assert.equal(second.isNew, false);
  assert.equal(second.changed, false);
});

test('upsertTicketFromIssue detecta cambios de contenido sin duplicar la fila', () => {
  const { programId, versionId, key } = seedProgramAndVersion();
  upsertTicketFromIssue(fakeIssue(key), { programId, versionId });
  const changed = upsertTicketFromIssue(fakeIssue(key, { summary: 'Crash on login (reabierto)' }), { programId, versionId });

  const count = db.prepare('SELECT COUNT(*) AS c FROM tickets WHERE jira_key = ?').get(key).c;
  assert.equal(count, 1);
  assert.equal(changed.changed, true);
  assert.equal(changed.ticket.summary, 'Crash on login (reabierto)');
});

test('upsertTicketFromIssue descarta tipos que no son QA/QC', () => {
  const { programId, versionId, key } = seedProgramAndVersion();
  const result = upsertTicketFromIssue(fakeIssue(key, { issueTypeName: 'Story' }), { programId, versionId });
  assert.equal(result.skipped, true);
  const count = db.prepare('SELECT COUNT(*) AS c FROM tickets WHERE jira_key = ?').get(key).c;
  assert.equal(count, 0);
});
