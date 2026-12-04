# Time tracking integration

## Database review

This feature starts at integration commit `ca67d08`. Revision `f1b83ea27d64` follows `d27e6a914c31`, which already includes personal tasks (`a7c9e1f2b4d6`) and project-head designation. The onboarding persistence revision `d610be3c2a94` was absent from the fetched graph. Review parallel heads and coordinate their integration before applying shared migrations.

| Table | Data and integrity |
| --- | --- |
| `work_sessions` | Owner, start/end timestamps, status, timestamps for persistence, start request UUID and state version. A partial unique index on the owner limits unfinished sessions to one. The state check requires completed sessions to end after their start. |
| `time_entries` | Owner and optional session, Workspace, project, project task or personal task. Stores UTC start/end, work or break, timer or manual source, saved context kind and title, optional description, creation and modification timestamps, request UUID, edit version and void timestamp. The composite session foreign key enforces ownership. Checks enforce positive closed intervals and consistent sources, and the partial unique index limits open intervals to one per owner. |
| `time_entry_revisions` | Entry, actor, timestamp, action, previous and new values in JSONB, and optional reason. Corrections and voids commit atomically with the audit record. |

History indexes cover user, Workspace and project with start time, and index both task references and the session. Revisions are indexed by entry. Project, task and Workspace references can become null on deletion. The saved context label and kind preserve the owner's readable history and keep deleted personal tasks out of team totals. Project deletion leaves history in personal totals, while project-filtered reports require a live project and current access. Owner and audit actor foreign keys use ordinary referential restrictions. A future user-erasure policy needs an explicit rule for anonymizing or removing time and revision records.

The application serializes changes by locking the user row in PostgreSQL before checking the session or overlaps. This includes first start, timer changes, manual entry creation and correction, and voids. The main state transition uses one timestamp for closing and opening intervals. Breaks remain open while paused and may be split when context changes. Only work intervals participate in overlap checks, so a manual entry can cover time within a pause. Break totals describe timer pauses even when some of that period was recorded manually. PostgreSQL extensions are unnecessary. Writes from future integrations should use the same service and locking invariant.

Start and manual creation are idempotent by owner and client request UUID. Reusing the key returns the original resource. Timer changes target a session ID and version. Entries target an entry ID and version. A stale mutation gets HTTP 409 so retries cannot affect a newer session.

## API

All routes below are under `/api/time-tracking` and require authentication.

| Route | Request and result |
| --- | --- |
| `GET /current` | Returns the unfinished session, the latest completed session if available, or idle. Provides version, status, UTC server time, open interval start, current context, and whole-session and context working seconds. |
| `POST /start` | Accepts a request UUID and an optional context. Returns timer state. |
| `POST /pause`, `/resume`, `/stop`, `/switch-context` | Accept session ID and version. Resume accepts optional context, and switch requires context. Stop returns the completed state and totals. |
| `GET /entries` | Returns the owner's newest entries first. Supports `before_id`, `limit` and optional `source`. |
| `POST /entries` | Creates manual time with explicit timezone-aware start/end, a request UUID, context and optional description. The end must be in the past and after the start. |
| `PATCH /entries/{id}` | Corrects a manual entry. Accepts replacement values, current version and optional reason. |
| `POST /entries/{id}/void` | Voids closed work with current version and optional reason. |
| `GET /entries/{id}/revisions` | Returns owner-only correction and void snapshots, with `before_id` and `limit` pagination. |
| `GET /summary` | Requires timezone-aware `start` and `end`. Supports `workspace_id`, `project_id`, `task_id`, `personal_task_id`, `user_id`, `source`, `scope`, `timezone_name` and `period` filters. |

Context selection checks current Workspace membership and project membership. Project tasks must belong to the requested project. Personal tasks require ownership and any linked project must remain accessible. Time history, revisions, corrections and voiding are owner-only. Team summaries require current Workspace Admin access or project management rights in the selected project. Workspace Admin totals include Workspace-only work and work on currently accessible projects. Team reporting excludes private personal tasks and returns totals with no entry details.

Summary ranges are half-open and support up to 367 days. Overlapping portions are clipped to the range, and currently open intervals are clipped to current server time. Voids and breaks are excluded from working seconds. Breaks have a separate total. Day, Monday-based week and month buckets use IANA local calendar boundaries, including daylight-saving changes. Date labels are the local bucket start.

## App integration

The shared work timer restores through the API on mount, focus and reconnection. It polls every 15 seconds and uses BroadcastChannel to request a refresh in nearby tabs. The display extrapolates only while the acknowledged timer is running. An unavailable connection leaves state unconfirmed, with recovery from the server on reconnect. Closing a tab or signing out does not stop work. Browsing another Workspace leaves the tracking context in place. The timer dialog is where users select or apply a new context, view histories and manage manual entries. Track time in a project task or My Work opens the same dialog with that particular task selected for confirmation.

For Dashboard and personal Reports, query personal summaries over the desired local date range. Use task and project filters for My Work and project totals. PM Work can use team scope with a permitted project and manager user filter. Workspace Admin reports can use team scope with a Workspace filter. Team statistics should continue to use summary outputs rather than querying another user's entries or storing duplicate totals.

Earlier browser timer values have no verified timestamps or attribution and remain separate from server data. If a user knows the original times, the manual entry form can record them subject to overlap checks.

## Review and verification

Review the parent revision and migration graph before shared integration. On a disposable PostgreSQL 16 instance, first verify the database host, name, server version and current revision. Upgrade to the known baseline and then to `f1b83ea27d64`. Review the partial indexes and checks and run the test suites. Run downgrade only in a disposable environment. It removes the three new tables and all time and audit records in them.

With the disposable database configured and verified, run:

```text
python -m alembic heads
python -m alembic current
python -m pytest -q tests/test_time_tracking_postgres.py
node --test tests/timeTracking.test.cjs
npm run build
```

The PostgreSQL suite requires explicit `OCHIVA_TIME_TRACKING_TEST=1`, a loopback PostgreSQL 16 instance using the dedicated `ochiva_time_tracking_test` database and `ochiva_test` user, and the attachment cleanup scheduler disabled. The frontend commands run from the frontend directory. The browser test exercises component behavior with mocked network and browser hooks.
