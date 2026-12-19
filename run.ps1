<#
.SYNOPSIS
    Runs the savings tracker locally.

.DESCRIPTION
    Default (dev mode): starts the Spring Boot backend on :8080 and the Vite dev server
    on :5173 with hot reload, and opens the browser.

    With -Prod: builds the frontend + backend jar if needed (or when -Rebuild is given)
    and serves the app from the single jar at http://localhost:8080.

.PARAMETER Prod
    Serve the production build from the Spring Boot jar instead of the dev servers.

.PARAMETER Rebuild
    Force a fresh frontend build and backend package before running in -Prod mode.

.PARAMETER NoBrowser
    Do not open the browser automatically.

.EXAMPLE
    .\run.ps1

.EXAMPLE
    .\run.ps1 -Prod -Rebuild

.NOTES
    If PowerShell blocks the script, run:
    powershell -ExecutionPolicy Bypass -File .\run.ps1
#>
param(
    [switch]$Prod,
    [switch]$Rebuild,
    [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$backendDir = Join-Path $root 'backend'
$frontendDir = Join-Path $root 'frontend'
$jar = Join-Path $backendDir 'target\savings-tracker-backend-1.0.0.jar'

# Throws when a required CLI tool is not on PATH.
function Assert-Command([string]$name) {
    if (-not (Get-Command $name -ErrorAction SilentlyContinue)) {
        throw "Required command '$name' was not found on PATH."
    }
}

# Start-Process cannot launch .ps1 shims, so prefer the .cmd wrapper when present.
function Resolve-Executable([string]$name) {
    $cmd = Get-Command "$name.cmd" -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    return (Get-Command $name).Source
}

# Throws if a local TCP port is already bound (the app is probably already running).
function Assert-PortFree([int]$port) {
    $listener = $null
    try {
        $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $port)
        $listener.Start()
    } catch {
        throw "Port $port is already in use. Stop the process using it first."
    } finally {
        if ($listener) { $listener.Stop() }
    }
}

# Opens a URL in the default browser unless -NoBrowser was passed.
function Open-Url([string]$url) {
    if (-not $NoBrowser) {
        Start-Process $url
    }
}

# Installs frontend dependencies on first run.
function Install-FrontendDeps {
    if (-not (Test-Path (Join-Path $frontendDir 'node_modules'))) {
        Assert-Command npm
        Write-Host 'Installing frontend dependencies...' -ForegroundColor Yellow
        Push-Location $frontendDir
        try { npm install } finally { Pop-Location }
    }
}

if ($Prod) {
    # ---------------------------------------------------------------- production
    Assert-Command java
    Assert-PortFree 8080

    if ($Rebuild -or -not (Test-Path $jar)) {
        Assert-Command mvn
        $dist = Join-Path $frontendDir 'dist'

        if ($Rebuild -or -not (Test-Path $dist)) {
            Install-FrontendDeps
            Assert-Command npm
            Write-Host 'Building frontend...' -ForegroundColor Yellow
            Push-Location $frontendDir
            try { npm run build } finally { Pop-Location }
        }

        # make sure the backend jar contains the latest frontend build
        $static = Join-Path $backendDir 'src\main\resources\static'
        Remove-Item $static -Recurse -ErrorAction SilentlyContinue
        New-Item -ItemType Directory -Force -Path $static | Out-Null
        Copy-Item (Join-Path $dist '*') $static -Recurse -Force

        Write-Host 'Packaging backend jar...' -ForegroundColor Yellow
        Push-Location $backendDir
        try { mvn -DskipTests package } finally { Pop-Location }
    }

    Write-Host 'Savings Tracker running at http://localhost:8080 (Ctrl+C to stop)' -ForegroundColor Green
    Open-Url 'http://localhost:8080'
    Push-Location $backendDir
    try { & java -jar $jar } finally { Pop-Location }
} else {
    # ----------------------------------------------------------------------- dev
    Assert-Command mvn
    Assert-Command npm
    Assert-PortFree 8080
    Assert-PortFree 5173
    Install-FrontendDeps

    $mvn = Resolve-Executable mvn
    $npm = Resolve-Executable npm

    Write-Host 'Starting backend on :8080 and frontend on :5173...' -ForegroundColor Yellow
    $backend = Start-Process -FilePath $mvn -ArgumentList 'spring-boot:run' `
        -WorkingDirectory $backendDir -NoNewWindow -PassThru
    $frontend = Start-Process -FilePath $npm -ArgumentList 'run', 'dev' `
        -WorkingDirectory $frontendDir -NoNewWindow -PassThru

    Start-Sleep -Seconds 3
    Open-Url 'http://localhost:5173'
    Write-Host 'Savings Tracker (dev) running at http://localhost:5173 - Ctrl+C stops both.' -ForegroundColor Green

    try {
        while (-not $backend.HasExited -and -not $frontend.HasExited) {
            Start-Sleep -Seconds 1
        }
        Write-Host 'One of the processes exited, stopping the other...' -ForegroundColor Yellow
    } finally {
        foreach ($process in @($backend, $frontend)) {
            if ($process -and -not $process.HasExited) {
                & taskkill.exe /PID $process.Id /T /F | Out-Null
            }
        }
    }
}
