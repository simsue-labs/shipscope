# Shipscope privacy notice

Shipscope is a Forge app for Jira Cloud that shows delivery risk for the work already in your Jira site.

**What it reads.** Jira data through Atlassian APIs, always as the signed-in user (`asUser()`), so it sees only issues and fields that the user can already open: summary, status, priority, assignee, due date, labels, sprint, fix versions, parent, issue links, story points, plus the changelog of those issues and the project's statuses and versions.

**What it stores.** Nothing. No database, no object store, no key-value store. The score is computed on request and returned to the page.

**What leaves Atlassian.** Nothing. No third-party calls, no analytics, no external model inference. All scoring runs in the app's Forge function.

**Writes.** One optional action, *Post risk note to Jira*, adds a comment on explicit click. The text is shown to the user before it is posted and can be deleted like any comment.

**Retention.** Nothing is retained; removing the app removes its behaviour.

**Contact.** simsue1234@gmail.com
