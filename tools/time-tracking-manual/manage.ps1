param(
    [ValidateSet('start', 'stop', 'status')]
    [string]$Action = 'start'
)

$ErrorActionPreference = 'Stop'
$envFile = Join-Path $PSScriptRoot '.env.manual'
if (-not (Test-Path -LiteralPath $envFile)) {
    if ($Action -ne 'start') { throw 'Start the manual test environment first.' }
    $dbPassword = [Guid]::NewGuid().ToString('N')
    $jwtSecret = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
    Set-Content -LiteralPath $envFile -Encoding ascii -Value @(
        "OCHIVA_MANUAL_DB_PASSWORD=$dbPassword"
        "OCHIVA_MANUAL_JWT_SECRET=$jwtSecret"
    )
}

$composeArgs = @(
    'compose', '--project-name', 'ochiva-time-manual',
    '--env-file', $envFile, '--file', (Join-Path $PSScriptRoot 'compose.yml')
)

function Invoke-ManualCompose {
    docker @composeArgs @args
    if ($LASTEXITCODE -ne 0) { throw "Manual test Compose command failed (status $LASTEXITCODE)." }
}

switch ($Action) {
    'start' {
        Invoke-ManualCompose up -d --wait db
        Invoke-ManualCompose run --rm --no-deps backend python /manual/seed.py --verify
        Invoke-ManualCompose run --rm --no-deps backend python -m alembic upgrade e94f3a7c2d10
        Invoke-ManualCompose run --rm --no-deps backend python /manual/seed.py
        Invoke-ManualCompose up -d backend frontend
        Invoke-ManualCompose ps
    }
    'stop' { Invoke-ManualCompose stop frontend backend db }
    'status' { Invoke-ManualCompose ps }
}
