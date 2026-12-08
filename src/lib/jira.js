import { asUser, route } from '@forge/api';

/**
 * Thin wrapper around the Jira Cloud REST API.
 *
 * Every request runs `asUser()`, so the app only reads what the person looking
 * at the page is already allowed to see. Requests are built with Forge's
 * `route` tag so paths are escaped the way the platform expects.
 */

const JSON_HEADERS = {
  Accept: 'application/json',
  'Content-Type': 'application/json',
};

async function readJson(res, label) {
  if (!res.ok) {
    let detail = '';
    try {
      detail = (await res.text()).slice(0, 200);
    } catch (e) {
      detail = '';
    }
    throw new Error(`${label} failed with ${res.status}${detail ? `: ${detail}` : ''}`);
  }
  const raw = await res.text();
  return raw ? JSON.parse(raw) : {};
}

async function getJson(r, label) {
  const res = await asUser().requestJira(r, { headers: { Accept: 'application/json' } });
  return readJson(res, label);
}

async function postJson(r, body, label) {
  const res = await asUser().requestJira(r, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
  });
  return readJson(res, label);
}

/** Fields we need for scoring. Kept tight so the search stays fast. */
const ISSUE_CORE_FIELDS = [
  'summary',
  'status',
  'priority',
  'assignee',
  'duedate',
  'labels',
  'issuelinks',
  'issuetype',
  'fixVersions',
  'parent',
  'created',
];

/** All custom fields, used to find the story point and sprint fields. */
async function allFields() {
  return getJson(route`/rest/api/3/field`, 'field list');
}

/**
 * Story point field ids differ per site (team-managed vs company-managed),
 * so we look up whichever one the site actually exposes.
 */
export async function resolveStoryPointField() {
  const fields = await allFields();
  const candidates = fields.filter((f) => {
    const name = (f.name || '').toLowerCase();
    const custom = (f.schema && f.schema.custom) || '';
    return (
      custom === 'com.pyxis.greenhopper.jira:jsw-story-points' ||
      custom === 'com.pyxis.greenhopper.jira:gh-story-points' ||
      name === 'story points' ||
      name === 'story point estimate'
    );
  });
  return candidates.length ? candidates[0].id : null;
}

/** Sprint field id (team-managed and company-managed sites differ). */
export async function resolveSprintField() {
  const fields = await allFields();
  const found = fields.find((f) => (f.schema && f.schema.custom) === 'com.pyxis.greenhopper.jira:gh-sprint');
  return found ? found.id : null;
}

/** Search issues with a JQL query, following pagination up to `limit`. */
export async function searchIssues(jql, extraFields, limit = 200) {
  const fields = [...ISSUE_CORE_FIELDS, ...(extraFields || []).filter(Boolean)];
  const issues = [];
  let nextPageToken;
  do {
    const body = { jql, fields, maxResults: Math.min(100, limit - issues.length) };
    if (nextPageToken) body.nextPageToken = nextPageToken;
    const page = await postJson(route`/rest/api/3/search/jql`, body, 'issue search');
    for (const issue of page.issues || []) {
      issues.push({ id: issue.id, key: issue.key, fields: issue.fields });
    }
    nextPageToken = page.nextPageToken;
  } while (nextPageToken && issues.length < limit);
  return issues;
}

/** Bulk changelog fetch: one request instead of one per issue. Keyed by issue id. */
export async function getChangelogsByIssueId(issues) {
  if (!issues.length) return {};
  const out = {};
  for (let i = 0; i < issues.length; i += 1000) {
    const chunk = issues.slice(i, i + 1000);
    const result = await postJson(
      route`/rest/api/3/changelog/bulkfetch`,
      { issueIdsOrKeys: chunk.map((it) => it.key), maxResults: 1000 },
      'changelog bulk fetch',
    );
    for (const entry of result.issueChangeLogs || []) {
      out[entry.issueId] = entry.changeHistories || [];
    }
  }
  return out;
}

/** Status name -> status category (new / indeterminate / done), per project. */
export async function getStatusCategories(projectKey) {
  try {
    const data = await getJson(route`/rest/api/3/project/${projectKey}/statuses`, 'project statuses');
    const map = {};
    for (const type of data || []) {
      for (const status of type.statuses || []) {
        map[status.name] = status.statusCategory ? status.statusCategory.key : 'indeterminate';
      }
    }
    return map;
  } catch (e) {
    return {};
  }
}

/**
 * Ids of the project's epic issue type. Epics are containers rather than
 * deliverable work, so the model leaves them out of scope.
 */
export async function getEpicTypeIds(projectKey) {
  try {
    const project = await getJson(route`/rest/api/3/project/${projectKey}`, 'project');
    return (project.issueTypes || []).filter((t) => t.hierarchyLevel === 1).map((t) => t.id);
  } catch (e) {
    return [];
  }
}

export async function getProjects() {
  const data = await getJson(
    route`/rest/api/3/project/search?maxResults=50&orderBy=lastIssueUpdatedTime`,
    'projects',
  );
  return (data.values || []).map((p) => ({
    id: p.id,
    key: p.key,
    name: p.name,
    avatar: p.avatarUrls ? p.avatarUrls['24x24'] : null,
  }));
}

export async function getUnreleasedVersions(projectKey) {
  try {
    const versions = await getJson(route`/rest/api/3/project/${projectKey}/versions`, 'versions');
    return (versions || [])
      .filter((v) => !v.released && !v.archived)
      .map((v) => ({ id: String(v.id), name: v.name, releaseDate: v.releaseDate || null }));
  } catch (e) {
    return [];
  }
}

export async function hasOpenSprint(projectKey) {
  const data = await postJson(
    route`/rest/api/3/search/jql`,
    { jql: `project = "${projectKey}" AND sprint IN openSprints()`, fields: ['key'], maxResults: 1 },
    'open sprint probe',
  );
  return (data.issues || []).length > 0;
}

export async function getIssue(issueKey, extraFields) {
  const fields = [...ISSUE_CORE_FIELDS, ...(extraFields || []).filter(Boolean)];
  const data = await getJson(
    route`/rest/api/3/issue/${issueKey}?fields=${fields.join(',')}`,
    `issue ${issueKey}`,
  );
  return { id: data.id, key: data.key, fields: data.fields };
}

export async function addComment(issueKey, text) {
  const res = await asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({
      body: {
        type: 'doc',
        version: 1,
        content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
      },
    }),
  });
  return readJson(res, 'comment');
}
