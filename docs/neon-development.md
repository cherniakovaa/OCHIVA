# Shared Neon development database

This setup connects each developer's existing local backend to the shared
project_management Neon database. It does not run migrations. The backend
uses DATABASE_URL when set and otherwise uses the POSTGRES_* settings.

## Supply credentials locally

Use the Neon console to copy the connection URL for the development branch.
For ordinary backend traffic, use the pooled endpoint with sslmode=require and
channel_binding=require. For the read-only preflight, use the direct endpoint
with pooling disabled. Percent-encode reserved characters in the URL
username or password. Never put the URL in this document, source code, frontend
variables, shell command arguments, or Git.

For the read-only preflight, paste the direct Neon URL into a hidden prompt:

~~~powershell
$secureUrl = Read-Host "Paste the Neon connection URL" -AsSecureString
$urlPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureUrl)
try {
    $env:DATABASE_URL = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($urlPtr)
}
finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($urlPtr)
    $secureUrl.Dispose()
}
$env:ATTACHMENT_CLEANUP_ENABLED = "false"
~~~

The URL is held in that terminal's process environment so Compose can pass it
to the backend. Docker administrators on the same machine can inspect
container environment values. Use a trusted development machine and clear the
variables when finished:

~~~powershell
Remove-Item Env:DATABASE_URL
Remove-Item Env:ATTACHMENT_CLEANUP_ENABLED
~~~

For direct Python use outside Docker, set POSTGRES_HOST to localhost and
POSTGRES_PORT to the port published on the host. Inside Compose, the backend
uses DOCKER_POSTGRES_HOST and DOCKER_POSTGRES_PORT, which default to db and
5432. They can be explicitly set when using component settings for another
database. URL.create safely handles raw special
characters supplied through the separate POSTGRES_* settings. When using a
single DATABASE_URL, reserved characters in its credentials must be
percent-encoded.

## Read-only Neon preflight

Run from the isolated Neon configuration worktree after setting the session
variables above. Build the backend image from that worktree and use a unique
Compose project name so this one-off check does not join or remove resources
from another OCHIVA Compose project:

~~~powershell
$preflightProject = 'ochiva-neon-preflight-' + [guid]::NewGuid().ToString('N')
docker compose --env-file .env.example -p $preflightProject run --build --rm --no-deps --entrypoint python backend -m app.db.neon_readonly_check
docker compose --env-file .env.example -p $preflightProject down --volumes
~~~

The unique project name scopes its temporary container, network, and media
volume. `--build` uses the current worktree's backend source, `--no-deps`
prevents starting the local db service, and `run` does not publish the
service's configured ports. The checker must use the direct Neon endpoint
because it opens a read-only transaction. It verifies the Neon host, database
name, PostgreSQL major version, Alembic revision, a basic SELECT, and a user
row count. It marks its transaction read-only and rolls it back. The explicit
Python entrypoint runs only the checker; it does not start FastAPI or its
background cleanup worker. Run the `down --volumes` cleanup for the same
project name after the check, including when the check fails.

## Switch between local PostgreSQL and Neon

Local Docker PostgreSQL remains the default. Clear the cloud variables in the
terminal, set ATTACHMENT_CLEANUP_ENABLED=true, then use:

~~~powershell
$env:DATABASE_URL = ""
$env:DOCKER_POSTGRES_HOST = "db"
$env:ATTACHMENT_CLEANUP_ENABLED = "true"
docker compose up --build
~~~

At this stage, `ochiva_app` is still SELECT-only and has
`default_transaction_read_only=on`. Use it only for the read-only preflight and
integration test. Do not start the normal backend against Neon with this role:
API mutations will fail. The runtime steps below apply only after a separately
reviewed and approved change grants the dedicated app role its required write
permissions.

For backend runtime, replace DATABASE_URL with the pooled Neon URL using the
same hidden prompt, keep ATTACHMENT_CLEANUP_ENABLED=false, and start only the
app services:

~~~powershell
docker compose up --build --no-deps backend frontend
~~~

The --no-deps option prevents Compose from starting the local db dependency.
The cleanup worker defaults off when DATABASE_URL targets Neon and on for
local PostgreSQL; ATTACHMENT_CLEANUP_ENABLED can explicitly override this.
Keep it disabled for the shared database because the worker can update
cleanup-job rows and delete local attachment files. Normal API operations
still write application data when users make changes.

## Migration and runtime roles

Do not run Alembic against Neon as part of startup or this preflight. Keep
schema changes as an explicit, separately reviewed operation. For normal
backend access, create a dedicated application role with only the required
CONNECT to the database, USAGE on the public schema, SELECT/INSERT/UPDATE/DELETE
on application tables, and sequence usage. Do not use the owner role for routine runtime access or grant schema
creation, ownership, role-management, or migration privileges. Keep any future
migration role separate and use it only for approved migrations.

## Attachments

Neon stores database rows, not the files in Docker's ochiva_media volume.
Each developer's local volume is separate. Shared attachment access and
deletion require a shared object-storage service and a reviewed migration plan;
until then, attachments are not shared across teammates.
