import {
  getChangelogsByIssueId,
  getStatusCategories,
  getEpicTypeIds,
  getUnreleasedVersions,
  hasOpenSprint,
  resolveSprintField,
  resolveStoryPointField,
  searchIssues,
} from './jira';
import { analyzeScope, blockerKeysOf, levelFor, scoreIssue, readHistory, statusCategoryOf, pointsOf } from './risk';

/**
 * Assembles everything the risk engine needs for one scope, in as few Jira
 * calls as possible: one search, one bulk changelog read, one status map and
 * (only when blockers live outside the scope) one follow-up search.
 */

function versionJql(projectKey, versionName) {
  return `project = "${projectKey}" AND fixVersion = "${versionName.replace(/"/g, '\\"')}"`;
}

export function scopeJql(projectKey, scope) {
  if (!scope || scope.type === 'sprint') return `project = "${projectKey}" AND sprint IN openSprints()`;
  if (scope.type === 'version') return versionJql(projectKey, scope.value);
  return `project = "${projectKey}" AND resolution = Unresolved`;
}

export function scopeLabelFor(projectKey, scope) {
  if (!scope || scope.type === 'sprint') return `${projectKey} · open sprint`;
  if (scope.type === 'version') return `${projectKey} · release ${scope.value}`;
  return `${projectKey} · all unresolved work`;
}

/**
 * @param {object} opts
 * @param {string} opts.projectKey
 * @param {{type:string,value?:string}} [opts.scope]
 * @param {string[]} [opts.deferredKeys] issues to simulate removing
 */
export async function loadModel({ projectKey, scope, deferredKeys = [] }) {
  const storyPointField = await resolveStoryPointField();

  // "Default" means: the open sprint if there is one, otherwise the backlog.
  let effective = scope;
  if (!effective) {
    const sprintExists = await hasOpenSprint(projectKey);
    effective = sprintExists ? { type: 'sprint' } : { type: 'all' };
  }
  const jql = scopeJql(projectKey, effective);

  const LIMIT = 300;
  const [found, epicTypeIds] = await Promise.all([
    searchIssues(jql, [storyPointField].filter(Boolean), LIMIT),
    getEpicTypeIds(projectKey),
  ]);
  // Epics are containers, not deliverable work: counting them would double
  // count scope and always show them as "unestimated".
  const issues = found.filter((i) => {
    const type = i.fields.issuetype || {};
    return !(epicTypeIds.includes(type.id) || (type.hierarchyLevel || 0) >= 1 || type.subtask);
  });
  if (!issues.length) {
    return {
      empty: true,
      scopeLabel: scopeLabelFor(projectKey, effective),
      projectKey,
      reason: 'No issues match this scope yet.',
      issues: [],
    };
  }

  const [changelogs, statusCategories] = await Promise.all([
    getChangelogsByIssueId(issues),
    getStatusCategories(projectKey),
  ]);

  // Collect blockers that live outside the scope (usually another team's
  // project) and look them up so the graph is complete one hop out.
  const inScope = new Set(issues.map((i) => i.key));
  const external = new Set();
  for (const issue of issues) {
    for (const key of blockerKeysOf(issue)) {
      if (!inScope.has(key)) external.add(key);
    }
  }
  let externalIssues = [];
  if (external.size) {
    try {
      externalIssues = await searchIssues(`key IN (${[...external].join(', ')})`, [storyPointField].filter(Boolean), 100);
    } catch (e) {
      externalIssues = [];
    }
  }

  const blockerFacts = {};
  const graph = {};
  for (const issue of [...issues, ...externalIssues]) {
    const category = statusCategoryOf(issue, statusCategories);
    blockerFacts[issue.key] = {
      key: issue.key,
      status: (issue.fields.status || {}).name || 'Unknown',
      category,
      assignee: issue.fields.assignee ? issue.fields.assignee.displayName || 'assigned' : null,
      projectKey: issue.key.split('-')[0],
      summary: issue.fields.summary,
      points: pointsOf(issue, storyPointField),
    };
    graph[issue.key] = blockerKeysOf(issue);
  }
  blockerFacts.__graph = graph;

  const model = analyzeScope({
    issues,
    changelogs,
    statusCategories,
    blockerFacts,
    storyPointField,
    projectKey,
    scopeLabel: scopeLabelFor(projectKey, effective),
    deferredKeys,
  });

  // Tell the user when a scope is bigger than what we score, instead of
  // silently scoring part of it.
  const capped = found.length >= LIMIT;
  return { ...model, empty: false, storyPointField, scopeUsed: effective, capped, limit: LIMIT };
}

/**
 * Risk for a single issue, scored inside its own release/sprint context so the
 * panel agrees with the dashboard.
 */
export async function loadIssueModel(issueKey) {
  const { getIssue } = await import('./jira');
  const storyPointField = await resolveStoryPointField();
  const sprintField = await resolveSprintField();
  const issue = await getIssue(issueKey, [storyPointField, sprintField].filter(Boolean));
  const projectKey = issueKey.split('-')[0];

  // Pick the scope this issue ships with: its sprint, else its fix version.
  let scope = { type: 'all' };
  const sprints = sprintField ? issue.fields[sprintField] : null;
  const sprint = Array.isArray(sprints) ? sprints[sprints.length - 1] : null;
  const versions = issue.fields.fixVersions || [];
  if (sprint && sprint.state === 'active') scope = { type: 'sprint' };
  else if (versions.length) scope = { type: 'version', value: versions[versions.length - 1].name };

  const model = await loadModel({ projectKey, scope });
  const row = model.riskIssues.find((r) => r.key === issueKey);
  return {
    issueKey,
    projectKey,
    scopeLabel: model.scopeLabel,
    confidence: model.confidence,
    verdict: model.verdict,
    rank: model.riskIssues.findIndex((r) => r.key === issueKey) + 1,
    total: model.riskIssues.length,
    risk: row || null,
    mix: model.mix,
    drivers: model.drivers.slice(0, 3),
  };
}
