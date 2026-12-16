<#
.SYNOPSIS
    Manage Axiom's local development PostgreSQL (with pgvector).

.DESCRIPTION
    PostgreSQL 16 + pgvector come from the conda-forge environment "axiom-pg"
    (created once with:  conda create -n axiom-pg -c conda-forge postgresql pgvector).
    Data lives in <repo>/.pgdata (git-ignored).

    Connection details (user, password, port, database) are read from
    DATABASE_URL in backend/.env, the single source of truth shared with the backend.

.EXAMPLE
    .\scripts\db.ps1 init     # first time: create the cluster, role and database
    .\scripts\db.ps1 start    # start the server
    .\scripts\db.ps1 status   # is it running?
    .\scripts\db.ps1 psql     # open an interactive SQL shell
    .\scripts\db.ps1 stop     # stop the server
#>
param(
    [Parameter(Mandatory = $true, Position = 0)]
    [ValidateSet('init', 'start', 'stop', 'status', 'psql')]
    [string]$Command
)

$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
$DataDir  = Join-Path $RepoRoot '.pgdata'
$LogFile  = Join-Path $DataDir 'postgres.log'
$EnvFile  = Join-Path $RepoRoot 'backend\.env'

# --- Locate the PostgreSQL binaries in the conda environment -----------------
$PgBin = if ($env:AXIOM_PG_BIN) { $env:AXIOM_PG_BIN } else {
    Join-Path $env:USERPROFILE 'anaconda3\envs\axiom-pg\Library\bin'
}
if (-not (Test-Path (Join-Path $PgBin 'pg_ctl.exe'))) {
    throw "PostgreSQL binaries not found in '$PgBin'. Create the env (see this script's header) or set AXIOM_PG_BIN."
}
function Invoke-Pg([string]$Tool) { Join-Path $PgBin "$Tool.exe" }

# --- Read connection settings from DATABASE_URL in backend/.env --------------
if (-not (Test-Path $EnvFile)) { throw "Missing $EnvFile. Copy backend/.env.example to backend/.env and set DATABASE_URL." }
$line = Get-Content $EnvFile | Where-Object { $_ -match '^\s*DATABASE_URL\s*=' } | Select-Object -First 1
if (-not $line) { throw "DATABASE_URL is not set in $EnvFile." }
$url = [Uri](($line -split '=', 2)[1].Trim())
$userInfo = $url.UserInfo -split ':', 2
$DbUser     = [Uri]::UnescapeDataString($userInfo[0])
$DbPassword = [Uri]::UnescapeDataString($userInfo[1])
$DbName     = $url.AbsolutePath.TrimStart('/')
$DbPort     = if ($url.Port -gt 0) { $url.Port } else { 5432 }
if ($url.Host -notin @('localhost', '127.0.0.1')) { throw "DATABASE_URL points at '$($url.Host)'; this script only manages a local database." }
if (-not $DbPassword) { throw 'DATABASE_URL must include a password.' }

# Client tools (psql, createdb, pg_isready) read the password from PGPASSWORD,
# so it never appears on a command line. Scoped to this script's process.
$env:PGPASSWORD = $DbPassword
$env:PGHOST = 'localhost'
$env:PGPORT = "$DbPort"
$env:PGUSER = $DbUser

function Test-Running { & (Invoke-Pg 'pg_ctl') status -D $DataDir *> $null; return $LASTEXITCODE -eq 0 }

# Start the server in its own hidden console. If pg_ctl ran in this console, the
# long-lived postgres process would inherit our output handles, and a caller
# reading this script's output (an editor task, a pipe) would wait forever.
# We wait with WaitForExit() rather than Start-Process -Wait, because -Wait
# also waits for every child process, and postgres keeps running by design.
function Start-Server {
    $proc = Start-Process -FilePath (Invoke-Pg 'pg_ctl') -WindowStyle Hidden -PassThru `
        -ArgumentList @('start', '-D', "`"$DataDir`"", '-l', "`"$LogFile`"", '-w')
    $proc.WaitForExit()
    if ($proc.ExitCode -ne 0) { throw "Server failed to start; see $LogFile" }
    Write-Host "PostgreSQL is running on localhost:$DbPort (log: $LogFile)."
}

switch ($Command) {
    'init' {
        if (Test-Path $DataDir) { throw "$DataDir already exists. Refusing to overwrite an existing database." }

        # initdb reads the superuser password from a file; delete it immediately after.
        $pwFile = New-TemporaryFile
        try {
            Set-Content -Path $pwFile -Value $DbPassword -NoNewline -Encoding ascii
            & (Invoke-Pg 'initdb') -D $DataDir -U $DbUser --pwfile=$pwFile `
                --auth=scram-sha-256 --encoding=UTF8 --no-locale
            if ($LASTEXITCODE -ne 0) { throw 'initdb failed.' }
        } finally {
            Remove-Item $pwFile -Force
        }

        # Listen on the loopback interface only: not reachable from the network.
        Add-Content -Path (Join-Path $DataDir 'postgresql.conf') -Encoding ascii -Value @"

# --- Axiom local development settings ---
listen_addresses = 'localhost'
port = $DbPort
"@
        Start-Server

        & (Invoke-Pg 'createdb') $DbName
        if ($LASTEXITCODE -ne 0) { throw "createdb '$DbName' failed." }
        Write-Host "Initialized database '$DbName' (user '$DbUser') on localhost:$DbPort. Server is running."
    }
    'start' {
        if (-not (Test-Path $DataDir)) { throw "No database at $DataDir. Run: .\scripts\db.ps1 init" }
        if (Test-Running) { Write-Host 'PostgreSQL is already running.'; break }
        Start-Server
    }
    'stop' {
        if (-not (Test-Running)) { Write-Host 'PostgreSQL is not running.'; break }
        & (Invoke-Pg 'pg_ctl') stop -D $DataDir -m fast -w
    }
    'status' {
        & (Invoke-Pg 'pg_ctl') status -D $DataDir
        & (Invoke-Pg 'pg_isready') -d $DbName
    }
    'psql' {
        & (Invoke-Pg 'psql') -d $DbName
    }
}
