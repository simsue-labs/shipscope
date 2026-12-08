# Shipscope — release confidence for Jira, with evidence

Shipscope answers the question every delivery team argues about: **is this release going to land, and what exactly is in the way?**

It reads the work graph Jira already holds — blocker links, changelog rework, estimate drift, ownership gaps, due dates — and turns it into a release confidence score (0–100). Every point of risk comes with a fact you can open: *AUR-56 is blocked by NEB-11, in review on another team; its estimate moved 5 → 8 points after commitment; due in 5 days.*

## The score

Deterministic, not a model guess. Each driver costs `weight × share^0.8` of remaining scope — blocked work 30, deadline pressure 15, rework loops 15, unassigned work 10, estimate drift 10, missing estimates 10, status churn 10 — and unresolved critical issues remove 3 points each (high 1.5). 80+ on track · 65–79 holding · 50–64 slipping · below 50 at risk.
