# OCHIVA — Repository Instructions

## Project Overview

OCHIVA is a web application developed as a Computer
Science engineering diploma project at Collegium Da Vinci.

Diploma topic:
System wspomagający zarządzanie projektami
i komunikacją w zespołach IT.

The application supports project management,
task tracking, team communication, meetings,
bug reporting, and analytics.

The goal is to develop a functional, maintainable
application suitable for an engineering thesis.

## Technology Stack

Frontend:

- React
- TypeScript
- Vite
- React Router

Backend:

- Python
- FastAPI
- SQLAlchemy
- REST API
- WebSocket

Database:

- PostgreSQL

Infrastructure:

- Docker
- Docker Compose
- GitHub Actions

Do not introduce additional frameworks or major
dependencies without explaining why they are necessary.

## Team Responsibilities

Karina:

- Docker and infrastructure
- CI/CD
- Testing
- Integration
- Architecture and UML
- Frontend and backend development

Alina:

- Primary backend development
- Database design
- Authentication
- SQLAlchemy models
- API development

Nastya:

- Primary frontend development
- React and TypeScript
- UI design
- Figma
- Authentication pages
- Onboarding

Responsibilities are flexible.

Avoid unnecessary changes to components owned
by other team members.

## Core Architecture

### Users and Workspaces

Each newly registered user automatically receives
a personal Workspace.

Example:
Karina's Workspace

The creator becomes the Workspace Admin.

Users can belong to multiple Workspaces.

Each Workspace can contain multiple projects.

### Critical Access Control Rule

Workspace membership DOES NOT grant access
to every project in that Workspace.

Users can access only projects in which they
are explicitly included as project members.

Project membership must be represented
through the project_members relationship.

This restriction applies to:

- Projects
- Tasks
- Project chats
- Meetings
- Bugs
- Statistics
- Dashboard data

Authorization MUST be enforced by the backend.

Never rely only on frontend visibility restrictions.

### Roles

Workspace roles:

- Admin
- PM (Project Manager)
- Employee
- Tester

Workspace roles are scoped to a membership. Employee and Tester positions include a
qualification. Default qualifications are available in every Workspace, and custom
qualifications are available only in the Workspace where an Admin creates them.
Show the qualification as the person's position when available.

Project roles:

- PM
- Employee
- Tester

A user may have different roles in different projects.

Project roles belong to project_members,
not directly to users.

The complete permissions matrix is not finalized.

Do not invent administrative permissions.

## Invitations

Workspace Admin manages Workspace invitations.

Workspace invitations assign PM, Employee, or Tester. Employee and Tester invitations
require a qualification. Accepting an invitation creates Workspace membership.
Project access and project roles are assigned separately.

Project Manager can add existing Workspace members
to their projects.

Email-based invitations are planned.

For new users, secure registration links are preferred
over sending temporary passwords.

One email address corresponds to one user account.

## Main Modules

### Dashboard

Displays:

- My Tasks
- My Projects
- Upcoming Deadlines
- Upcoming Meetings
- Notifications
- Statistics

Only data accessible to the current user
should be included.

### Projects

Projects belong to Workspaces.

Project sections:

- Overview
- Tasks
- Members
- Chat
- Meetings
- Bugs
- Statistics

A Project Chat is automatically created
when a project is created.

### Tasks

Tasks belong to projects.

Main task workflow:

New -> In Progress -> In Testing -> Done

If testing fails:

In Testing -> Needs Fixes -> In Progress

A comment explaining the problem is required
when a task is returned for fixes.

Tasks support:

- Assignees
- Optional testers
- Priorities
- Deadlines
- Comments
- Status history
- Attachments

### Time Tracking

Users manually record time spent working on tasks.

Deadline and Time Spent are separate concepts.

Use individual time entries rather than storing
only the total duration in the task record.

Time entries should include:

- Task
- User
- Duration in minutes
- Work date
- Optional description

Total Time Spent is calculated from time entries.

### Chat

Supported chat types:

- Project Chat
- Group Chat
- Private Chat

Use WebSocket for real-time message delivery.

Persist messages in PostgreSQL.

Always validate chat access on the backend.

### Meetings

Meetings belong to projects.

They contain:

- Title
- Date and time
- Participants
- External meeting link

Built-in video conferencing is not planned.

### Calendar

Displays task deadlines and project meetings.

### Bugs

Use one Bug entity for:

- Report Bug
- Report Problem

Bugs may optionally reference tasks.

Returning a task to Needs Fixes does not
automatically require creating a Bug.

### Notifications

In-app notifications are planned.

Email and push notifications are optional extensions.

### Statistics

Statistics should be derived from existing data
where practical.

Avoid unnecessary duplicated data.

## Database Design

Expected entities include:

- users
- workspaces
- workspace_members
- invitations
- projects
- project_members
- tasks
- task_comments
- task_status_history
- time_entries
- attachments
- bugs
- chats
- chat_members
- chat_messages
- meetings
- meeting_participants
- notifications

This list is preliminary.

Inspect existing SQLAlchemy models before
proposing or implementing new database structures.

Consider migrations, constraints, relationships,
and authorization requirements.

## Development Workflow

Git branches:

- main: stable
- develop: integration
- feature/\*: new functionality
- fix/\*: bug fixes
- chore/\*: infrastructure and maintenance

Changes are integrated through Pull Requests
into develop.

Do not commit, push, merge, or switch branches
unless explicitly requested.

## Implementation Guidelines

- Inspect relevant code before modifying it.
- Respect existing project conventions.
- Prefer simple and readable implementations.
- Avoid unnecessary dependencies.
- Do not rewrite unrelated components.
- Validate user input.
- Handle errors appropriately.
- Enforce authorization on the backend.
- Keep API contracts consistent.
- Consider frontend and backend dependencies.
- Add or suggest appropriate tests.
- Do not claim tests passed unless they were executed.

## Project Status

The repository already contains the initial
frontend, backend, Docker configuration,
PostgreSQL setup, and basic CI.

Authentication and onboarding development
have been in progress.

This status may be outdated.

Always inspect the current repository before
assuming a feature is implemented.

## Important

Distinguish between:

- Confirmed requirements
- Planned features
- Proposed ideas

Do not treat planned functionality as implemented.

When requirements are unclear, ask questions
before introducing architectural decisions.

Keep the implementation appropriate for
a three-person engineering diploma project.

## OCHIVA Frontend Design Standards

- Use the shared pill radius (`--control-radius: 9999px`) for ordinary action buttons, single-line inputs, closed selects and filter triggers.
- Use the shared multiline radius (`--control-radius-multiline: 14px`) for textareas. Place multiline descriptions after the other fields and before form actions.
- Use circular styling for icon-only buttons. Keep calendar event chips compact and retain their semantic colors.
- Use the shared pill radius on the closed Workspace selector and Work Time outer containers. Preserve their internal layouts and use the moderately rounded dropdown token for the open Workspace menu, other dropdowns and popovers.
- Use rounded rectangular sidebar highlights with the existing peach indicator.
- Use the shared field height for ordinary inputs, closed selects and search fields. Use 36px by default and 40px on coarse-pointer layouts for usable touch targets. Textareas keep their multiline height.
- Use the shared button size tokens. Default action buttons are 40px high, compact actions are 34px and emphasized actions can use 44px.
- Use compact labeled rows for Settings metadata. Show internal database identifiers only when a user-facing operation requires them.
- Style every button variant for the dark theme. Primary actions use the peach accent with dark text, secondary actions use a dark surface with a subtle border and light text, and destructive actions use the semantic red variant.
- Use the shared DatePicker for date selection and the global select styles for native selects. Keep native select semantics and the dark fallback for browsers without customizable select support.
- Reuse existing UI primitives and design tokens. Preserve the dark theme, branding and styling system.

### Form validation and notifications

- Use `ValidatedForm` for submit-driven forms. Keep native constraints such as `required`, `type`, `pattern`, and numeric ranges for accessibility and custom validation.
- Use `showFieldFeedback` for custom rules such as chronological ranges and password confirmation. Give controls API field names, and use `showApiFieldFeedback` when handling FastAPI validation errors. Keep unmatched errors visible as a form-level `Feedback` message.
- Use `useNotify` from the root notification provider for completed actions and operation-level errors that need a toast. Use `Feedback` for persistent errors, warnings, and information in context. Present the same failure once.
- Use the shared `ConfirmDialog` for new destructive prompts. Preserve an existing suitable application confirmation. Do not use JavaScript alert, confirm, or prompt dialogs.

### Task UI

- Order task fields as Name, Status, Priority, Deadline, Assignees, Tester when supported, and Description. Use shared pill controls and action buttons, with the shared multiline radius for Description and comments.
- Use project-specific roles and offer only project members as assignees, following the backend contract.
- Let the project Owner and Workspace Admins who are project members create tasks from any board column. Prefill the new task with the column's status.
- For existing tasks, offer only the next workflow actions. Enable In Testing → Needs Fixes only when a Tester can submit a nonempty reason that the backend persists as a task comment.
- Display the deadline separately from time spent. Use recorded time entries when the API supports them.

### Task visibility and permissions

- Personal tasks belong to one owner. Employees and Testers can see and manage only their own personal tasks.
- Project Managers may mark personal tasks as `work` (visible to the owner and authorized Workspace Admins) or `private` (owner only). Existing personal tasks must not become visible merely because the owner has a PM role.
- Project tasks are `project` by default and are visible to project members. `restricted` tasks may be created or managed only by the project head, a Workspace Admin who is a project member, or a PM assigned to that project.
- Restricted project tasks are visible to authorized managers, assignees, the assigned Tester, and explicitly granted project members. Access checks apply on the backend to list, detail, update, delete, attachments, calendar, progress, and work views.
- Employees may update only assigned working fields and allowed workflow transitions. Testers may complete or return assigned tasks from testing; returning a task to `Needs Fixes` requires a non-empty comment that is persisted with the task.
- Task membership and assignments remain linked to user IDs. Changing a user's email must not remove workspace or project membership.
