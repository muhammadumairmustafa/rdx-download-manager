$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $RepoRoot
try {
    # 1. Build frontend production bundle
    Push-Location (Join-Path $RepoRoot "frontend")
    try {
        cmd /c npm run build
        if ($LASTEXITCODE -ne 0) { throw "Frontend build failed" }
    } finally {
        Pop-Location
    }

    # 2. Build native messaging host binary in release mode
    cargo build --release -p rdx-browser-bridge
    if ($LASTEXITCODE -ne 0) { throw "rdx-browser-bridge release build failed" }

    # 3. Copy sidecar with target-triple suffix expected by Tauri externalBin
    $BinDir = Join-Path $RepoRoot "apps\desktop\src-tauri\binaries"
    New-Item -ItemType Directory -Force -Path $BinDir | Out-Null

    $Src = Join-Path $RepoRoot "target\release\rdx-browser-bridge.exe"
    $Dst = Join-Path $BinDir "rdx-browser-bridge-x86_64-pc-windows-msvc.exe"
    Copy-Item -Path $Src -Destination $Dst -Force

    Write-Host "Prepared sidecar: $Dst"
} finally {
    Pop-Location
}
