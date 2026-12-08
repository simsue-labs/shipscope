/**
 * Shipscope risk engine.
 *
 * Pure functions: everything takes plain data in and returns plain data out,
 * so the same model backs the Jira UI, the Rovo agent actions and the MCP
 * tools. Nothing here calls the network.
 *
 * The model is deliberately explainable. Every point of risk comes from a
 * fact that a delivery lead could verify in Jira: a blocker link, a reopen in
 * the changelog, an estimate that moved, an owner that is missing, or a due
 * date that is close. There is no black-box model score to argue with.
 */

const DEFAULT_POINTS = 3;

const LEVELS = [
  { key: 'critical', min: 65, label: 'Critical' },
  { key: 'high', min: 45, label: 'High' },
  { key: 'medium', min: 25, label: 'Medium' },
  { key: 'low', min: 0, label: 'Low' },
];

export function levelFor(score) {
  return LEVELS.find((l) => score >= l.min) || LEVELS[LEVELS.length - 1];
}

/**
 * Status names arrive in the site's language. The dashboard is in English, so
 * show the English name when we know it and fall back to the category label
 * for names we cannot translate.
 */
const STATUS_EN = {
  '해야 할 일': 'To do',
  '할 일': 'To do',
  '진행 중': 'In progress',
  '검토 중': 'In review',
  '완료': 'Done',
  '해결됨': 'Resolved',
  '닫힘': 'Closed',
  '대기 중': 'Waiting',
  '차단됨': 'Blocked',
  '할일': 'To do',
  '하는 중': 'In progress',
  '검토중': 'In review',
};

export function displayStatus(name, category) {
  if (!name) return category === 'done' ? 'Done' : category === 'new' ? 'Not started' : 'In progress';
  if (/^[\x20-\x7E]+$/.test(name)) return name;
  return STATUS_EN[name] || (category === 'done' ? 'Done' : category === 'new' ? 'Not started' : 'In progress');
}

export function statusCategoryOf(issue, statusCategories) {
  const status = issue.fields.status || {};
  if (status.statusCategory && status.statusCategory.key) return status.statusCategory.key;
  return statusCategories[status.name] || 'indeterminate';
}

export function pointsOf(issue, storyPointField) {
  const raw = storyPointField ? issue.fields[storyPointField] : null;
  const n = typeof raw === 'number' ? raw : parseFloat(raw);
  return Number.isFinite(n) ? n : null;
}

/** Blocker keys for an issue ("this issue is blocked by ..."). */
export function blockerKeysOf(issue) {
  return (issue.fields.issuelinks || [])
    .filter((link) => link.outwardIssue && link.type && ['Blocks', 'Dependency', 'Depends'].includes(link.type.name))
    .map((link) => link.outwardIssue.key);
}

function daysUntil(dateString, now) {
  if (!dateString) return null;
  const due = new Date(`${dateString}T00:00:00Z`).getTime();
  return Math.round((due - now.getTime()) / 86400000);
}

/**
 * Changelog entries carry the language-independent status name ("Done",
 * "In Progress") while the status objects we read elsewhere are localised.
 * Map both, and fall back to the common names when a site is unusual.
 */
const DONE_NAMES = ['done', 'closed', 'resolved', 'complete', 'completed', '완료', '해결됨', '닫힘'];
const NEW_NAMES = ['to do', 'open', 'backlog', 'todo', '해야 할 일', '할 일', '열림'];

export function categoryOfName(name, statusCategories) {
  if (!name) return 'indeterminate';
  if (statusCategories[name]) return statusCategories[name];
  const lower = String(name).trim().toLowerCase();
  if (DONE_NAMES.includes(lower)) return 'done';
  if (NEW_NAMES.includes(lower)) return 'new';
  return 'indeterminate';
}

/** Read rework / churn / estimate history out of a changelog. */
export function readHistory(histories, statusCategories, storyPointField) {
  const stats = {
    statusChanges: 0,
    reopens: 0,
    estimateChanges: 0,
    estimateFirst: null,
    estimateLast: null,
    firstStatus: null,
    lastStatus: null,
  };
  const ordered = [...(histories || [])].sort((a, b) => {
    const ai = Number(a.id);
    const bi = Number(b.id);
    if (Number.isFinite(ai) && Number.isFinite(bi) && ai !== bi) return ai - bi;
    return new Date(a.created) - new Date(b.created);
  });
  for (const history of ordered) {
    for (const item of history.items || []) {
      if (item.field === 'status') {
        stats.statusChanges += 1;
        const from = categoryOfName(item.fromString, statusCategories);
        const to = categoryOfName(item.toString, statusCategories);
        if (!stats.firstStatus) stats.firstStatus = item.fromString;
        stats.lastStatus = item.toString;
        if (from === 'done' && to !== 'done') stats.reopens += 1;
      }
      const isEstimate =
        (storyPointField && item.fieldId === storyPointField) ||
        /story point/i.test(item.field || '');
      if (isEstimate) {
        stats.estimateChanges += 1;
        const from = parseFloat(item.fromString);
        const to = parseFloat(item.toString);
        if (stats.estimateFirst === null && Number.isFinite(from)) stats.estimateFirst = from;
        if (Number.isFinite(to)) stats.estimateLast = to;
      }
    }
  }
  return stats;
}

/**
 * Score one issue 0-100 from evidence, and return the reasons behind the score.
 * `facts` carries what we know about the issue's blockers (possibly from
 * another project).
 */
export function scoreIssue({ issue, history, facts, statusCategories, storyPointField, now = new Date() }) {
  const category = statusCategoryOf(issue, statusCategories);
  const points = pointsOf(issue, storyPointField);
  const blockerKeys = blockerKeysOf(issue);
  const blockers = blockerKeys.map((key) => facts.blockers[key]).filter(Boolean);
  const openBlockers = blockers.filter((b) => b.category !== 'done');
  const externalOpen = openBlockers.filter((b) => b.projectKey !== facts.projectKey);
  const weakBlockers = openBlockers.filter((b) => !b.assignee || b.category === 'new');

  const evidence = [];
  let score = 0;

  // 1. Blocked work. A blocker that nobody owns, or that has not started, is
  //    worse than one that is moving.
  if (openBlockers.length) {
    score += 30;
    for (const b of openBlockers.slice(0, 2)) {
      evidence.push({
        label: `Blocked by ${b.key}`,
        detail: `Blocked by ${b.key} (${displayStatus(b.status, b.category)}${b.assignee ? '' : ', no owner'})`,
        tone: b.assignee ? 'warning' : 'danger',
        kind: 'blocked',
      });
    }
    if (weakBlockers.length) {
      score += 10;
      evidence.push({
        label: weakBlockers.length > 1 ? `${weakBlockers.length} blockers unowned` : 'Blocker unowned',
        detail: `${weakBlockers.length} blocker${weakBlockers.length > 1 ? 's' : ''} without an owner or not started`,
        tone: 'danger',
        kind: 'blocked',
      });
    }
    if (externalOpen.length) {
      score += 12;
      evidence.push({
        label: `Another team: ${externalOpen.map((b) => b.key).join(', ')}`,
        detail: `Waiting on another team: ${externalOpen.map((b) => `${b.key} (${displayStatus(b.status, b.category)})`).join(', ')}`,
        tone: 'danger',
        kind: 'blocked',
      });
    }
    if (facts.chainDepth > 1) {
      evidence.push({ label: `${facts.chainDepth}-link chain`, detail: `Blocker chain is ${facts.chainDepth} links deep`, tone: 'warning', kind: 'blocked' });
    }
  }

  // 2. Rework: work that was already finished and came back.
  if (history.reopens > 0) {
    score += Math.min(30, history.reopens * 12);
    evidence.push({
      label: `Reopened ${history.reopens}×`,
      detail: `Reopened ${history.reopens}× after being marked done`,
      tone: history.reopens > 1 ? 'danger' : 'warning',
      kind: 'rework',
    });
  }

  // 3. Status churn: many transitions usually mean unclear scope or bouncing review.
  if (history.statusChanges > 2) {
    score += Math.min(12, (history.statusChanges - 2) * 4);
    evidence.push({ label: `${history.statusChanges} status changes`, tone: 'warning', kind: 'churn' });
  }

  // 4. Estimate drift: scope that grew after the commitment was made.
  if (history.estimateChanges > 0 && history.estimateFirst !== null && history.estimateLast !== null) {
    const drift = Math.abs(history.estimateLast - history.estimateFirst);
    if (drift > 0) {
      const ratio = drift / Math.max(history.estimateFirst, 1);
      score += Math.min(20, Math.round(ratio * 20));
      evidence.push({
        label: `Estimate ${history.estimateFirst} → ${history.estimateLast} pts`,
        detail: `Estimate moved ${history.estimateFirst} → ${history.estimateLast} points after commitment`,
        tone: ratio >= 1 ? 'danger' : 'warning',
        kind: 'drift',
      });
    }
  }

  // 5. Missing estimate: unestimated work is unplannable work.
  if (category !== 'done' && (points === null || points === 0)) {
    score += 10;
    evidence.push({ label: 'No estimate', tone: 'warning', kind: 'estimate' });
  }

  // 6. Ownership gap.
  if (category !== 'done' && !issue.fields.assignee) {
    score += 12;
    evidence.push({ label: 'No owner', tone: 'danger', kind: 'owner' });
  }

  // 7. Deadline pressure.
  const due = daysUntil(issue.fields.duedate, now);
  if (category !== 'done' && due !== null) {
    if (due < 0) {
      score += 20;
      evidence.push({ label: `Overdue ${Math.abs(due)}d`, detail: `Due date passed ${Math.abs(due)} days ago`, tone: 'danger', kind: 'due' });
    } else if (due <= 2) {
      score += 14;
      evidence.push({ label: `Due in ${due}d`, detail: `Due in ${due} days`, tone: 'danger', kind: 'due' });
    } else if (due <= 5) {
      score += 8;
      evidence.push({ label: `Due in ${due}d`, detail: `Due in ${due} days`, tone: 'warning', kind: 'due' });
    } else if (due <= 10) {
      score += 4;
      evidence.push({ label: `Due in ${due}d`, detail: `Due in ${due} days`, tone: 'info', kind: 'due' });
    }
  }

  // 8. Priority expectation: the higher the promise, the more it hurts to miss.
  const priority = (issue.fields.priority && issue.fields.priority.name) || '';
  if (category !== 'done') {
    if (priority === 'Highest' || priority === 'Blocker') score += 8;
    else if (priority === 'High') score += 4;
  }

  const capped = Math.max(0, Math.min(100, score));
  return {
    score: capped,
    level: levelFor(capped),
    category,
    points,
    evidence,
    blockers: openBlockers.map((b) => ({ key: b.key, status: displayStatus(b.status, b.category), assignee: b.assignee ? 'assigned' : null, projectKey: b.projectKey })),
    history,
  };
}

/** Breadth-first depth of the blocker chain (how far the wait goes). */
function chainDepth(key, blockerFacts, seen = new Set()) {
  const direct = blockerFacts[key] || [];
  let depth = 0;
  for (const next of direct) {
    if (seen.has(next)) continue;
    seen.add(next);
    depth = Math.max(depth, 1 + chainDepth(next, blockerFacts, seen));
  }
  return depth;
}

const DRIVER_DEFS = [
  { key: 'blocked', label: 'Blocked work', weight: 30, note: 'open blockers in scope' },
  { key: 'due', label: 'Deadline pressure', weight: 15, note: 'due within 10 days or overdue' },
  { key: 'rework', label: 'Rework loops', weight: 15, note: 'issues reopened after done' },
  { key: 'unassigned', label: 'Unassigned work', weight: 10, note: 'no owner yet' },
  { key: 'drift', label: 'Estimate drift', weight: 10, note: 'scope grew after commitment' },
  { key: 'estimate', label: 'Missing estimates', weight: 10, note: 'cannot be planned' },
  { key: 'churn', label: 'Status churn', weight: 10, note: 'bouncing between statuses' },
];

/**
 * Analyze a whole scope (sprint, release or backlog).
 *
 * Returns the release confidence, the drivers behind it, and a ranked risk
 * register. Pass `deferredKeys` to simulate moving issues out of the release.
 */
export function analyzeScope({
  issues,
  issuesById,
  changelogs,
  statusCategories,
  blockerFacts,
  storyPointField,
  projectKey,
  scopeLabel,
  deferredKeys = [],
  now = new Date(),
}) {
  const deferred = new Set(deferredKeys);
  const scored = [];
  const blockerPoints = new Map();

  for (const issue of issues) {
    const history = readHistory(changelogs[issue.id], statusCategories, storyPointField);
    const facts = {
      projectKey,
      blockers: Object.fromEntries(
        blockerKeysOf(issue).map((key) => {
          const known = blockerFacts[key];
          if (!known) {
            return [
              key,
              { key, status: 'Unknown', category: 'indeterminate', assignee: null, projectKey: key.split('-')[0] },
            ];
          }
          return [key, known];
        }),
      ),
      chainDepth: chainDepth(issue.key, blockerFacts.__graph || {}),
    };
    const result = scoreIssue({ issue, history, facts, statusCategories, storyPointField, now });
    scored.push({ issue, ...result, deferred: deferred.has(issue.key) });
  }

  const remaining = scored.filter((s) => s.category !== 'done');
  const planned = remaining.filter((s) => !s.deferred);
  const scopePoints = planned.reduce((sum, s) => sum + (s.points || DEFAULT_POINTS), 0) || 1;

  // Share of remaining scope affected by each driver, weighted by points so a
  // blocked 8-pointer counts more than a blocked 1-pointer.
  const shares = {
    blocked: planned.filter((s) => s.blockers.length > 0),
    due: planned.filter((s) => s.evidence.some((e) => e.kind === 'due' && e.tone !== 'info')),
    rework: planned.filter((s) => s.history.reopens > 0),
    unassigned: planned.filter((s) => !s.issue.fields.assignee),
    drift: planned.filter((s) => s.history.estimateChanges > 0 && s.evidence.some((e) => e.kind === 'drift')),
    estimate: planned.filter((s) => s.points === null || s.points === 0),
    churn: planned.filter((s) => s.history.statusChanges > 2),
  };

  const drivers = DRIVER_DEFS.map((def) => {
    const affected = shares[def.key];
    const affectedPoints = affected.reduce((sum, s) => sum + (s.points || DEFAULT_POINTS), 0);
    const share = Math.min(1, affectedPoints / scopePoints);
    return {
      ...def,
      affected: affected.length,
      affectedPoints,
      share,
      // A partial share is already a real problem, so the curve is slightly
      // convex: 25% of scope blocked costs more than a quarter of the weight.
      impact: Math.round(def.weight * Math.pow(share, 0.8) * 10) / 10,
    };
  }).sort((a, b) => b.impact - a.impact);

  const totalDeduction = drivers.reduce((sum, d) => sum + d.impact, 0);
  const critical = planned.filter((s) => s.level.key === 'critical').length;
  const high = planned.filter((s) => s.level.key === 'high').length;
  // Unresolved critical work is penalised beyond its point share: a single
  // critical blocker can sink a release regardless of story points.
  const confidence = Math.round(Math.max(5, Math.min(98, 100 - totalDeduction - critical * 3 - high * 1.5)));

  const mix = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const s of planned) mix[s.level.key] += 1;

  const riskIssues = [...remaining]
    .filter((s) => !s.deferred)
    .sort((a, b) => b.score - a.score)
    .map((s) => ({
      key: s.issue.key,
      summary: s.issue.fields.summary,
      status: displayStatus((s.issue.fields.status || {}).name, s.category),
      statusCategory: s.category,
      priority: (s.issue.fields.priority || {}).name || null,
      points: s.points,
      due: s.issue.fields.duedate || null,
      owner: s.issue.fields.assignee ? true : false,
      score: s.score,
      level: s.level.key,
      levelLabel: s.level.label,
      evidence: s.evidence.slice(0, 4),
      allEvidence: s.evidence,
      blockers: s.blockers,
      reopens: s.history.reopens,
      estimateChanges: s.history.estimateChanges,
      deferred: s.deferred,
    }));

  // Blockers that live outside this project, aggregated so the dashboard can
  // show "waiting on another team" without another query.
  const externalMap = new Map();
  for (const s of planned) {
    for (const b of s.blockers) {
      if (b.projectKey === projectKey) continue;
      const entry = externalMap.get(b.key) || { ...b, blocks: [] };
      entry.blocks.push(s.issue.key);
      externalMap.set(b.key, entry);
    }
  }
  const externalBlockers = [...externalMap.values()].sort((a, b) => b.blocks.length - a.blocks.length);

  return {
    scopeLabel,
    projectKey,
    confidence,
    verdict: verdictFor(confidence),
    drivers,
    riskIssues,
    externalBlockers,
    mix,
    totals: {
      issues: issues.length,
      remaining: remaining.length,
      done: issues.length - remaining.length,
      pointsTotal: scored.reduce((sum, s) => sum + (s.points ?? 0), 0),
      pointsRemaining: remaining.reduce((sum, s) => sum + (s.points || DEFAULT_POINTS), 0),
      deferred: deferred.size,
      deferredPoints: remaining.filter((s) => s.deferred).reduce((sum, s) => sum + (s.points || DEFAULT_POINTS), 0),
    },
    metrics: {
      blocked: { issues: shares.blocked.length, points: shares.blocked.reduce((n, s) => n + (s.points || DEFAULT_POINTS), 0) },
      rework: { issues: shares.rework.length, points: shares.rework.reduce((n, s) => n + (s.points || DEFAULT_POINTS), 0) },
      unassigned: { issues: shares.unassigned.length, points: shares.unassigned.reduce((n, s) => n + (s.points || DEFAULT_POINTS), 0) },
      overdue: {
        issues: shares.due.filter((s) => s.evidence.some((e) => e.kind === 'due' && e.tone === 'danger')).length,
      },
    },
    generatedAt: now.toISOString(),
  };
}

export function verdictFor(confidence) {
  if (confidence >= 80) return { key: 'ontrack', label: 'On track', line: 'Scope, ownership and dependencies are in shape.' };
  if (confidence >= 65) return { key: 'holding', label: 'Holding', line: 'Delivery is possible, but the open risks need owners.' };
  if (confidence >= 50) return { key: 'slipping', label: 'Slipping', line: 'At least one driver is likely to push the date.' };
  return { key: 'atrisk', label: 'At risk', line: 'This release will not land as scoped without a decision.' };
}

/** The one paragraph a Rovo agent or MCP client can read out loud. */
export function briefFor(model) {
  const top = model.drivers.filter((d) => d.impact > 0).slice(0, 3);
  const risks = model.riskIssues.slice(0, 5);
  return {
    scope: model.scopeLabel,
    project: model.projectKey,
    confidence: model.confidence,
    verdict: model.verdict.label,
    verdictLine: model.verdict.line,
    remaining: `${model.totals.remaining} issues / ${model.totals.pointsRemaining} pts`,
    drivers: top.map((d) => ({ driver: d.label, affects: `${d.affected} issues`, cost: `${d.impact} pts of confidence` })),
    topRisks: risks.map((r) => ({
      key: r.key,
      level: r.levelLabel,
      score: r.score,
      reason: r.evidence.map((e) => e.detail || e.label).slice(0, 3).join('; '),
    })),
  };
}

export const __test = { DRIVER_DEFS, daysUntil };
