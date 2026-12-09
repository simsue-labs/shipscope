# Shipscope — release confidence for Jira, with evidence

[![ci](https://github.com/simsue-labs/shipscope/actions/workflows/ci.yml/badge.svg)](https://github.com/simsue-labs/shipscope/actions/workflows/ci.yml)

**Shipscope answers one question a delivery team argues about every week: is this release going to land, and what exactly is in the way?**

It reads the work graph Jira already holds — blocker links, changelog rework, estimate drift, ownership gaps, due dates — and turns it into a release confidence score from 0 to 100. Every point of risk comes with a fact you can open: `AUR-56 is blocked by NEB-11, which is in review on another team; its estimate moved 5 → 8 points after commitment; due in 5 days.`

The risk engine is pure and deterministic, so it is tested without a Jira tenant: `node --test test/risk.test.mjs` runs 8 cases in about 120 ms, and CI runs it on every push.

![Shipscope dashboard](docs/dashboard.png)

## Why this is different

Most delivery "health" tools ask a model to read issue text and guess. Shipscope is deterministic and explainable:

- **Evidence, not vibes.** A risk score is a sum of named signals, each traceable to a Jira record.
- **Work-graph aware.** It follows blocker chains across projects, so it can tell you the wait is on another team — not on your board.
- **Rework is visible.** A reopen in the changelog, an estimate that grew after the sprint started, a ticket that has been through five status changes — all counted.
- **It acts.** The readiness evidence can be posted back to the issue as a comment, so the conversation happens where the work is.

## The score

| Driver | Weight | What it measures |
| --- | --- | --- |
| Blocked work | 30 | open blockers, unowned or not-started blockers, cross-project waits, chain depth |
| Deadline pressure | 15 | overdue, or due within 5 / 10 days |
| Rework loops | 15 | issues reopened after being marked done |
| Unassigned work | 10 | remaining scope with no owner |
| Estimate drift | 10 | story points that moved after commitment |
| Missing estimates | 10 | remaining work that cannot be planned |
| Status churn | 10 | more than two status transitions |

Each driver's cost is `weight × share^0.8`, where share is the portion of remaining scope (by story points) it touches. Convex on purpose: 25% of a release blocked is worse than a quarter of the weight. Unresolved critical issues then remove 3 points each, high 1.5.

**Verdict bands.** 80+ on track · 65–79 holding · 50–64 slipping · below 50 at risk.

Per issue the same signals are scored 0–100 (blocked, reopened, churn, drift, missing estimate, no owner, due pressure, priority), so the register is ranked by what would hurt first.

## What you see

- **Release confidence** — the score, the verdict, and the scope it was computed from (open sprint, a fix version, or all unresolved work).
- **What is eroding confidence** — the drivers, ranked by the confidence points they cost, with the number of issues and points behind each.
- **Risk mix** — how many open issues are critical / high / medium / low.
- **Waiting on other teams** — cross-project blockers aggregated, so a dependency on the platform team is visible without opening a single ticket.
- **Where to look first** — the ranked register. `Inspect` opens the evidence inline: every signal in words, the blockers with their status and owner, and a one-click **Post risk note to Jira**.

![Risk register with inline evidence](docs/inspect.png)
- **Simulate** — move the two riskiest issues out of scope and see what the release confidence becomes.

## Built for Rovo and MCP

Shipscope ships the same model three ways, so the answer exists wherever the question is asked:

- **Rovo agent — "Release Captain"**: answers "Is the AUR release on track?" with the score, the three drivers costing the most, and the smallest next action. Actions: `shipscope-release-brief`, `shipscope-risk-list`, `shipscope-issue-risk`.
- **Rovo skill** (`skills/release-readiness/SKILL.md`): reusable skill other agents can invoke as a tool.
- **Atlassian MCP** (`rovo:mcp`): the three tools are exposed over the app's MCP server, so any MCP-compatible client can ask the same questions.

## How it is built

Forge app, Node.js 24 runtime, UI Kit 2 (`@forge/react`), no external services.

```
manifest.yml                 global page, issue panel, actions, rovo skill, rovo agent, MCP
src/frontend/app.jsx         release dashboard (Select, DonutChart, custom driver bars, register)
src/frontend/panel.jsx       issue panel
src/lib/jira.js              Jira REST access, always asUser()
src/lib/risk.js              pure scoring engine (drivers, evidence, verdict)
src/lib/model.js             scope resolution + data assembly
src/resolvers/index.js       getBootstrap / getOverview / getIssueRisk / postNote
src/actions.js               Rovo + MCP tool handlers
skills/release-readiness/     skill manifest used by Rovo
```

Design notes:

- **`asUser()` everywhere.** The app reads only what the viewer can already open. There is no privileged data path, and no data leaves Atlassian.
- **One search, one bulk changelog read.** Scored from a single JQL search (up to 200 issues), `/rest/api/3/changelog/bulkfetch` for history, and one follow-up search only for blockers outside the scope.
- **Locale-safe.** Status categories and names are handled so the score works on a Korean, Japanese or English site. Epics are excluded (they are containers, not work).
- **Bounded.** 200 issues per scope, deterministic scoring, no stored user data.

## Install (judges)

Install link: see the Devpost submission, or Distribution in the Atlassian developer console for the app.

1. Open the installation link as a Jira site admin and choose your Jira site.
2. Open **Apps → Shipscope** in the left navigation (or `https://<site>.atlassian.net/jira/apps/<appId>`).
3. Pick a project and a scope. With no fix versions, choose **All unresolved work** or a sprint.

Requirements: Jira Cloud, browse + edit permission on the project. Scopes: `read:jira-work`, `write:jira-work` (the comment action).

## Run it yourself

```bash
npm install
forge deploy -e production
forge install --site <your-site>.atlassian.net --product jira
```

## Privacy

See [PRIVACY.md](PRIVACY.md). Short version: no external calls, no stored personal data, no analytics.

## License

MIT — see [LICENSE](LICENSE).
