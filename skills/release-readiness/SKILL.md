---
name: release-readiness
description: Score and explain Jira release confidence. Use when someone asks whether a release or sprint will land, what is blocking delivery, which tickets are risky, or why a specific issue is at risk.
---

# Release readiness

Shipscope scores how likely a Jira release (a fix version or the open sprint) is
to land as committed, using evidence from the work itself: blocker links,
changelog rework, estimate drift, ownership gaps and deadline pressure. It never
guesses from issue text alone.

## When to use this skill

- "Is the 2026.12 release on track?" / "How risky is this sprint?"
- "What is blocking AUR?" / "Where should we look first?"
- "Why is AUR-34 at risk?" / "Should we drop anything from the release?"

## Tools

- `shipscope-release-brief` — confidence score, verdict, the drivers costing the
  most confidence, and the top risks. Call this first for any release-level question.
- `shipscope-risk-list` — the ranked risk register with the evidence behind each score.
- `shipscope-issue-risk` — one issue, scored inside its own release or sprint.

## How to answer

1. Lead with the verdict and the score, for example "AUR 2026.12 is At risk — 42/100".
2. Name at most three drivers, each with the concrete evidence and issue keys
   ("Blocked work: AUR-33 waits on NEB-6, which has no owner").
3. Close with the smallest action that would raise confidence — assign the
   blocker, defer a specific issue, or re-estimate the drifting one.
4. If a tool returns no data, say so plainly; do not invent issue keys.

## Interpretation

- Confidence is 0-100. Below 50 means the release will not land as scoped without
  a scope or staffing decision; 50-64 is slipping; 65-79 is holding; 80+ is on track.
- A driver's "cost" is how many confidence points it removes; the drivers sum with
  per-issue penalties for critical work.
- Everything is read as the asking user, so an issue they cannot open is not used.
