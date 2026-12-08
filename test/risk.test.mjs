/**
 * Unit tests for the Shipscope risk engine.
 *
 * Run with:  node --test test/
 *
 * The engine is pure, so every case here is plain data in, assertions out -
 * no Jira, no Forge runtime.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeScope, readHistory, scoreIssue, verdictFor, levelFor, displayStatus } from '../src/lib/risk.js';

const SP = 'customfield_10016';

function issue(key, opts = {}) {
  return {
    id: key,
    key,
    fields: {
      summary: opts.summary || key,
      status: { name: opts.status || 'In Progress', statusCategory: { key: opts.category || 'indeterminate' } },
      priority: { name: opts.priority || 'Medium' },
      assignee: opts.assignee === null ? null : { displayName: 'Someone' },
      duedate: opts.due || null,
      issuelinks: opts.links || [],
      issuetype: { id: '10004', hierarchyLevel: 0 },
      [SP]: opts.points === undefined ? 3 : opts.points,
    },
  };
}

const blockedBy = (key) => ({ type: { name: 'Blocks' }, outwardIssue: { key } });

const statusCategories = { 'In Progress': 'indeterminate', 'In Review': 'indeterminate', Done: 'done', 'To Do': 'new' };

function history(statuses, estimate) {
  // statuses: array of status names in order; estimate: [[from,to], ...]
  const items = statuses.slice(1).map((to, i) => ({ field: 'status', fieldId: 'status', fromString: statuses[i], toString: to }));
  const est = (estimate || []).map(([from, to]) => ({ field: 'Story point estimate', fieldId: SP, fromString: String(from), toString: String(to) }));
  return [...items, ...est].map((items, i) => ({ id: String(i + 1), created: '2026-12-01T00:00:00Z', items: [items] }));
}

test('history: reopens are counted when an issue leaves Done', () => {
  const h = readHistory(history(['To Do', 'In Progress', 'Done', 'In Progress', 'Done']), statusCategories, SP);
  assert.equal(h.statusChanges, 4);
  assert.equal(h.reopens, 1);
});

test('history: localised status names fall back to categories', () => {
  const cats = { '해야 할 일': 'new', '진행 중': 'indeterminate', '완료': 'done' };
  const h = readHistory(history(['해야 할 일', '진행 중', '완료', '진행 중']), cats, SP);
  assert.equal(h.reopens, 1);
});

test('score: a blocked issue outranks the same issue unblocked', () => {
  const base = issue('A-1', { points: 5 });
  const facts = {
    projectKey: 'A',
    blockers: { 'B-1': { key: 'B-1', status: 'To Do', category: 'new', assignee: null, projectKey: 'B' } },
    chainDepth: 1,
  };
  const unblocked = scoreIssue({ issue: base, history: { statusChanges: 0, reopens: 0, estimateChanges: 0 }, facts: { projectKey: 'A', blockers: {}, chainDepth: 0 }, statusCategories, storyPointField: SP });
  const blocked = scoreIssue({ issue: issue('A-2', { points: 5, links: [blockedBy('B-1')] }), history: { statusChanges: 0, reopens: 0, estimateChanges: 0 }, facts, statusCategories, storyPointField: SP });
  assert.ok(blocked.score > unblocked.score);
  assert.ok(blocked.evidence.some((e) => e.label.includes('B-1')));
});

test('score: estimate drift and missing owner are both surfaced', () => {
  const i = issue('A-3', { points: 8, assignee: null });
  const h = readHistory(history(['To Do', 'In Progress'], [[3, 5], [5, 8]]), statusCategories, SP);
  const r = scoreIssue({ issue: i, history: h, facts: { projectKey: 'A', blockers: {}, chainDepth: 0 }, statusCategories, storyPointField: SP });
  assert.ok(r.evidence.some((e) => e.kind === 'drift'));
  assert.ok(r.evidence.some((e) => e.kind === 'owner'));
  assert.ok(r.score >= 30);
});

test('scope: deferring the riskiest issues raises confidence', () => {
  const issues = [
    issue('A-1', { points: 8, links: [blockedBy('B-1')] }),
    issue('A-2', { points: 5, links: [blockedBy('B-1')] }),
    issue('A-3', { points: 2 }),
    issue('A-4', { points: 3, status: 'To Do', category: 'new', assignee: null }),
  ];
  const blockerFacts = {
    'B-1': { key: 'B-1', status: 'To Do', category: 'new', assignee: null, projectKey: 'B' },
    __graph: { 'B-1': [] },
  };
  const base = analyzeScope({ issues, changelogs: {}, statusCategories, blockerFacts, storyPointField: SP, projectKey: 'A', scopeLabel: 'test' });
  const simulated = analyzeScope({ issues, changelogs: {}, statusCategories, blockerFacts, storyPointField: SP, projectKey: 'A', scopeLabel: 'test', deferredKeys: ['A-1', 'A-2'] });
  assert.ok(base.confidence < 100);
  assert.ok(simulated.confidence > base.confidence, `${simulated.confidence} should beat ${base.confidence}`);
  assert.equal(simulated.totals.deferred, 2);
});

test('scope: done issues do not count as remaining work', () => {
  const issues = [issue('A-1', { points: 5, status: 'Done', category: 'done' }), issue('A-2', { points: 3 })];
  const model = analyzeScope({ issues, changelogs: {}, statusCategories, blockerFacts: { __graph: {} }, storyPointField: SP, projectKey: 'A', scopeLabel: 'test' });
  assert.equal(model.totals.done, 1);
  assert.equal(model.totals.remaining, 1);
});

test('verdict and level bands', () => {
  assert.equal(verdictFor(85).label, 'On track');
  assert.equal(verdictFor(70).label, 'Holding');
  assert.equal(verdictFor(55).label, 'Slipping');
  assert.equal(verdictFor(30).label, 'At risk');
  assert.equal(levelFor(70).label, 'Critical');
  assert.equal(levelFor(50).label, 'High');
  assert.equal(levelFor(30).label, 'Medium');
  assert.equal(levelFor(10).label, 'Low');
});

test('status labels: localised and English names both render', () => {
  assert.equal(displayStatus('In Review', 'indeterminate'), 'In Review');
  assert.equal(displayStatus('검토 중', 'indeterminate'), 'In review');
  assert.equal(displayStatus('', 'done'), 'Done');
});
