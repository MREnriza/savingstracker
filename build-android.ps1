<#
.SYNOPSIS
    Builds the standalone Android APK of the Savings Tracker.

.DESCRIPTION
    Runs the frontend offline-backend tests, builds the React frontend with Vite,
    copies the static build into the Android WebView shell
    (android/app/src/main/assets/www), and assembles the APK with Gradle. The
    finished APK is copied to dist\SavingsTracker-<version>.apk (or -debug.apk
    with -Debug).

    The release build is signed with android/keystore.properties when present;
    otherwise it falls back to the local debug key so the APK is installable.

.PARAMETER Debug
    Build the debug variant (android:debuggable=true) instead of release.

.PARAMETER SkipTests
    Skip the frontend offline-backend tests.

.EXAMPLE
    .\build-android.ps1

.EXAMPLE
    .\build-android.ps1 -Debug -SkipTests

.NOTES
    Requires Node 18+, Java 17+ and an Android SDK with platform 35 and
    build-tools 35.0.0 (build-tools 34+ is also fine). Set ANDROID_HOME or
    ANDROID_SDK_ROOT if the SDK is not in %LOCALAPPDATA%\Android\Sdk.
#>
param(
    [switch]$Debug,
    [switch]$SkipTests
)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$frontendDir = Join-Path $root 'frontend'
$androidDir = Join-Path $root 'android'
$distDir = Join-Path $root 'dist'
$version = '1.0.0'

function Assert-Command([string]$name) {
    if (-not (Get-Command $name -ErrorAction SilentlyContinue)) {
        throw "Required command '$name' was not found on PATH."
    }
}

function Resolve-AndroidSdk {
    $candidates = @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT)
    if ($env:LOCALAPPDATA) {
        $candidates += (Join-Path $env:LOCALAPPDATA 'Android\Sdk')
    }
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path (Join-Path $candidate 'platforms\android-35'))) {
            return $candidate
        }
    }
    throw 'Android SDK with platform 35 was not found. Set ANDROID_HOME to your SDK location.'
}

Assert-Command npm
Assert-Command java
$sdk = Resolve-AndroidSdk
Write-Host "Using Android SDK: $sdk" -ForegroundColor Yellow

# Point Gradle at the local SDK (local.properties is machine-specific and ignored by git).
$sdkProperty = $sdk -replace '\\', '/'
Set-Content -Path (Join-Path $androidDir 'local.properties') -Value "sdk.dir=$sdkProperty" -Encoding ASCII

Push-Location $frontendDir
try {
    if (-not (Test-Path (Join-Path $frontendDir 'node_modules'))) {
        Write-Host 'Installing frontend dependencies...' -ForegroundColor Yellow
        & npm ci
        if ($LASTEXITCODE -ne 0) { throw 'npm ci failed.' }
    }
    if (-not $SkipTests) {
        Write-Host 'Running frontend tests...' -ForegroundColor Yellow
        & npm test
        if ($LASTEXITCODE -ne 0) { throw 'Frontend tests failed.' }
    }
    Write-Host 'Building frontend...' -ForegroundColor Yellow
    & npm run build
    if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
} finally {
    Pop-Location
}

# Bundle the web build as WebView assets.
$assets = Join-Path $androidDir 'app\src\main\assets\www'
if (Test-Path $assets) {
    Remove-Item $assets -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $assets | Out-Null
Copy-Item (Join-Path $frontendDir 'dist\*') $assets -Recurse -Force

$task = 'assembleRelease'
if ($Debug) { $task = 'assembleDebug' }
$gradlew = Join-Path $androidDir 'gradlew.bat'
if (-not (Test-Path $gradlew)) { $gradlew = Join-Path $androidDir 'gradlew' }

Write-Host "Building Android APK ($task)..." -ForegroundColor Yellow
Push-Location $androidDir
try {
    & $gradlew $task
    if ($LASTEXITCODE -ne 0) { throw "Gradle $task failed." }
} finally {
    Pop-Location
}

if ($Debug) {
    $apk = Join-Path $androidDir 'app\build\outputs\apk\debug\app-debug.apk'
    $artifact = Join-Path $distDir "SavingsTracker-$version-debug.apk"
} else {
    $apk = Join-Path $androidDir 'app\build\outputs\apk\release\app-release.apk'
    $artifact = Join-Path $distDir "SavingsTracker-$version.apk"
}
if (-not (Test-Path $apk)) {
    throw "Expected APK was not produced: $apk"
}
New-Item -ItemType Directory -Force -Path $distDir | Out-Null
Copy-Item $apk $artifact -Force

$sizeMb = [Math]::Round((Get-Item $artifact).Length / 1MB, 2)
Write-Host "APK built: $artifact ($sizeMb MB)" -ForegroundColor Green
