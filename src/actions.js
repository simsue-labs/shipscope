import { loadIssueModel, loadModel } from './lib/model';
import { briefFor } from './lib/risk';

/**
 * Handlers behind the Rovo agent actions and the Atlassian MCP tools.
 * They return plain JSON so an agent can quote the numbers without parsing
 * prose, and every value traces back to an issue the person can open.
 */

function parseScope(raw) {
  if (!raw) return undefined;
  const value = String(raw).trim();
  if (!value || value.toLowerCase() === 'sprint' || value.toLowerCase() === 'open sprint') return { type: 'sprint' };
  if (value.toLowerCase() === 'all' || value.toLowerCase() === 'backlog' || value.toLowerCase() === 'project') {
    return { type: 'all' };
  }
  return { type: 'version', value };
}

export const briefHandler = async (payload) => {
  const { projectKey, scope } = payload || {};
  if (!projectKey) return { error: 'projectKey is required, for example AUR.' };
  const model = await loadModel({ projectKey: String(projectKey).toUpperCase(), scope: parseScope(scope) });
  if (model.empty) {
    return { project: projectKey, scope: model.scopeLabel, error: model.reason };
  }
  return briefFor(model);
};

export const listHandler = async (payload) => {
  const { projectKey, scope, limit } = payload || {};
  if (!projectKey) return { error: 'projectKey is required, for example AUR.' };
  const model = await loadModel({ projectKey: String(projectKey).toUpperCase(), scope: parseScope(scope) });
  if (model.empty) {
    return { project: projectKey, scope: model.scopeLabel, error: model.reason };
  }
  const take = Math.max(1, Math.min(20, Number(limit) || 8));
  return {
    scope: model.scopeLabel,
    confidence: model.confidence,
    verdict: model.verdict.label,
    risks: model.riskIssues.slice(0, take).map((r) => ({
      key: r.key,
      level: r.levelLabel,
      score: r.score,
      status: r.status,
      points: r.points,
      reason: r.evidence.map((e) => e.detail || e.label).slice(0, 3).join('; '),
    })),
  };
};

export const issueRiskHandler = async (payload) => {
  const { issueKey } = payload || {};
  if (!issueKey) return { error: 'issueKey is required, for example AUR-34.' };
  const result = await loadIssueModel(String(issueKey).toUpperCase());
  if (!result.risk) {
    return { issue: issueKey, error: 'That issue is not unresolved in its current scope, so it carries no delivery risk.' };
  }
  return {
    issue: result.issueKey,
    scope: result.scopeLabel,
    releaseConfidence: result.confidence,
    risk: {
      level: result.risk.levelLabel,
      score: result.risk.score,
      rank: `${result.rank} of ${result.total}`,
      estimate: result.risk.points,
      owner: result.risk.owner ? 'assigned' : 'unassigned',
      evidence: result.risk.evidence.map((e) => e.detail || e.label),
      blockers: result.risk.blockers.map((b) => `${b.key} (${b.status})`),
    },
  };
};
