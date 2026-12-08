import Resolver from '@forge/resolver';
import { addComment, getProjects, getUnreleasedVersions, hasOpenSprint } from '../lib/jira';
import { loadIssueModel, loadModel } from '../lib/model';
import { briefFor } from '../lib/risk';

const resolver = new Resolver();

function failure(e) {
  return { error: e && e.message ? e.message : 'Something went wrong talking to Jira.' };
}

/** Projects plus the scopes the person can look at inside the first one. */
resolver.define('getBootstrap', async () => {
  try {
    const projects = await getProjects();
    if (!projects.length) {
      return { projects: [], error: 'No Jira projects are visible to you yet.' };
    }
    const project = projects[0];
    const [versions, sprintExists] = await Promise.all([getUnreleasedVersions(project.key), hasOpenSprint(project.key)]);
    const scopes = [];
    if (sprintExists) scopes.push({ id: 'sprint', type: 'sprint', label: 'Open sprint' });
    for (const version of versions) {
      scopes.push({ id: `version:${version.name}`, type: 'version', value: version.name, label: `Release ${version.name}` });
    }
    scopes.push({ id: 'all', type: 'all', label: 'All unresolved work' });
    return { projects, project, scopes };
  } catch (e) {
    return failure(e);
  }
});

/** Scopes for a project the person just switched to. */
resolver.define('getScopes', async (req) => {
  try {
    const projectKey = req.payload.projectKey;
    const [versions, sprintExists] = await Promise.all([getUnreleasedVersions(projectKey), hasOpenSprint(projectKey)]);
    const scopes = [];
    if (sprintExists) scopes.push({ id: 'sprint', type: 'sprint', label: 'Open sprint' });
    for (const version of versions) {
      scopes.push({ id: `version:${version.name}`, type: 'version', value: version.name, label: `Release ${version.name}` });
    }
    scopes.push({ id: 'all', type: 'all', label: 'All unresolved work' });
    return { scopes };
  } catch (e) {
    return failure(e);
  }
});

/** The dashboard payload. */
resolver.define('getOverview', async (req) => {
  try {
    const { projectKey, scope, deferredKeys } = req.payload || {};
    const model = await loadModel({ projectKey, scope, deferredKeys: deferredKeys || [] });
    return model;
  } catch (e) {
    return failure(e);
  }
});

/** The issue panel payload. */
resolver.define('getIssueRisk', async (req) => {
  try {
    return await loadIssueModel(req.payload.issueKey);
  } catch (e) {
    return failure(e);
  }
});

/**
 * Posts the readiness note the person just reviewed as a Jira comment.
 * The text comes from the UI, so nothing is written that they did not see.
 */
resolver.define('postNote', async (req) => {
  try {
    const { issueKey, text } = req.payload || {};
    if (!issueKey || !text) return { error: 'Missing issue or text.' };
    await addComment(issueKey, text);
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
});

export const handler = resolver.getDefinitions();
export { briefFor };
