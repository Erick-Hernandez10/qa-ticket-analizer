process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-secret';
process.env.DB_PATH = ':memory:';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const db = require('../db/connection');
db.exec(fs.readFileSync(path.join(__dirname, '..', 'db', 'migrations', '0001_init.sql'), 'utf8'));

const { resolveVersionForIssue, ingestNormalizedIssue } = require('./ingestion.service');

test('resolveVersionForIssue encuentra la versión por project key + fixVersion', () => {
  const programId = db.prepare(`INSERT INTO programs (name, github_repo, jira_project_key) VALUES ('STVCL','org/stvcl','STVCL')`).run().lastInsertRowid;
  const versionId = db.prepare(`
    INSERT INTO versions (program_id, version, branch, jira_fix_version, jql, detection_mode, pr_mode)
    VALUES (?, '2.0.0', 'release/2.0.0', '2.0.0', 'project=STVCL', 'webhook_polling', 'on_demand')
  `).run(programId).lastInsertRowid;

  const match = resolveVersionForIssue({ projectKey: 'STVCL', fixVersions: ['1.9.0', '2.0.0'] });
  assert.ok(match);
  assert.equal(match.version.id, versionId);
  assert.equal(match.program.id, programId);
});

test('resolveVersionForIssue regresa null si no hay versión registrada para ese fixVersion', () => {
  const match = resolveVersionForIssue({ projectKey: 'NOPE', fixVersions: ['9.9.9'] });
  assert.equal(match, null);
});

test('ingestNormalizedIssue crea el ticket cuando hay versión registrada, y lo omite si no', () => {
  const programId = db.prepare(`INSERT INTO programs (name, github_repo, jira_project_key) VALUES ('AOSPCL','org/aospcl','AOSPCL')`).run().lastInsertRowid;
  db.prepare(`
    INSERT INTO versions (program_id, version, branch, jira_fix_version, jql, detection_mode, pr_mode)
    VALUES (?, '3.0.0', 'release/3.0.0', '3.0.0', 'project=AOSPCL', 'webhook_polling', 'on_demand')
  `).run(programId);

  const okResult = ingestNormalizedIssue({
    jiraKey: 'AOSPCL-1', summary: 's', description: 'd', status: 'Open', priority: 'Low',
    issueTypeName: 'QA', projectKey: 'AOSPCL', fixVersions: ['3.0.0'], createdAt: null, updatedAt: null,
  });
  assert.equal(okResult.skipped, false);
  assert.equal(okResult.isNew, true);

  const skippedResult = ingestNormalizedIssue({
    jiraKey: 'ZZZ-1', summary: 's', description: 'd', status: 'Open', priority: 'Low',
    issueTypeName: 'QA', projectKey: 'ZZZ', fixVersions: ['9.9.9'], createdAt: null, updatedAt: null,
  });
  assert.equal(skippedResult.skipped, true);
});

test('ingestNormalizedIssue vía webhook y vía polling sobre el mismo issue no duplica', () => {
  const programId = db.prepare(`INSERT INTO programs (name, github_repo, jira_project_key) VALUES ('DEDUPE','org/dedupe','DEDUPE')`).run().lastInsertRowid;
  db.prepare(`
    INSERT INTO versions (program_id, version, branch, jira_fix_version, jql, detection_mode, pr_mode)
    VALUES (?, '4.0.0', 'release/4.0.0', '4.0.0', 'project=DEDUPE', 'webhook_polling', 'on_demand')
  `).run(programId);

  const issue = {
    jiraKey: 'DEDUPE-1', summary: 'Mismo ticket', description: 'd', status: 'Open', priority: 'Low',
    issueTypeName: 'QC', projectKey: 'DEDUPE', fixVersions: ['4.0.0'], createdAt: null, updatedAt: null,
  };
  ingestNormalizedIssue(issue); // simula que llegó por webhook
  ingestNormalizedIssue(issue); // simula que el siguiente ciclo de polling lo vuelve a ver

  const count = db.prepare('SELECT COUNT(*) AS c FROM tickets WHERE jira_key = ?').get('DEDUPE-1').c;
  assert.equal(count, 1);
});
