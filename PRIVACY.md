# Shipscope privacy notice

Shipscope is a Forge app for Jira Cloud. It helps a team see delivery risk in the
work already in their Jira site.

## What the app reads

The app reads Jira data through Atlassian's APIs **as the signed-in user**
(`asUser()`), so it can only see issues, projects and fields that the user can
already open in Jira. It reads:

- issue fields: summary, status, priority, assignee, due date, labels, sprint,
  fix versions, parent, issue links, story points
- issue changelog for those issues
- project statuses and fix versions

## What the app stores

**Nothing.** Shipscope has no database, no object store and no key-value store.
The score is computed on request from Jira data and returned to the page.

## What leaves Atlassian

**Nothing.** The app makes no requests to any third-party service. There is no
analytics, no telemetry, and no external model inference. All scoring runs in the
app's Forge function.

## Writes

The only write is the optional **Post risk note to Jira** action, which adds a
comment to a Jira issue on explicit click by the user. The comment text is shown
to the user before it is posted and can be deleted from Jira like any comment.

## Data retention

Because nothing is stored, there is nothing to retain or delete. Removing the app
removes all of its behaviour.

## Contact

simsue1234@gmail.com
