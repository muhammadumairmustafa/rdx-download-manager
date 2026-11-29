param(
    [ValidatePattern('^[a-p]{32}$')]
    [string]$ExtensionId = "hnmhnfbllklmjfoejaheocgbfjmfpfha",

    [string]$BridgeExePath = ""
)

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($BridgeExePath)) {
    $ReleaseExe = Join-Path $RepoRoot "target\release\rdx-browser-bridge.exe"
    $DebugExe = Join-Path $RepoRoot "target\debug\rdx-browser-bridge.exe"
    if (Test-Path $ReleaseExe) {
        $BridgeExePath = $ReleaseExe
    } elseif (Test-Path $DebugExe) {
        $BridgeExePath = $DebugExe
    } else {
        throw "Could not find rdx-browser-bridge.exe. Run 'cargo build --release -p rdx-browser-bridge' first."
    }
}

$BridgeExePath = (Resolve-Path $BridgeExePath).Path

$HostDir = Join-Path $env:APPDATA "com.rdx.download-manager"
New-Item -ItemType Directory -Force -Path $HostDir | Out-Null

$ManifestPath = Join-Path $HostDir "com.rdx.bridge.json"
$Manifest = @{
    name = "com.rdx.bridge"
    description = "RDX Download Manager Native Messaging Host"
    path = $BridgeExePath
    type = "stdio"
    allowed_origins = @(
        "chrome-extension://$ExtensionId/"
    )
} | ConvertTo-Json -Depth 4

# Write UTF-8 WITHOUT BOM (Windows PowerShell 5.1 Set-Content -Encoding UTF8 adds a BOM that breaks Chrome's JSON parser)
[System.IO.File]::WriteAllText($ManifestPath, $Manifest, [System.Text.UTF8Encoding]::new($false))

# Register for Chrome, Edge, Chromium, and Brave (current user only — no admin required)
$RegKeys = @(
    "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.rdx.bridge",
    "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.rdx.bridge",
    "HKCU:\Software\Chromium\NativeMessagingHosts\com.rdx.bridge",
    "HKCU:\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.rdx.bridge"
)

foreach ($Key in $RegKeys) {
    New-Item -Path $Key -Force | Out-Null
    Set-ItemProperty -Path $Key -Name "(Default)" -Value $ManifestPath
}

Write-Host "Registered com.rdx.bridge Native Messaging host:"
Write-Host "  Manifest : $ManifestPath"
Write-Host "  Binary   : $BridgeExePath"
Write-Host "  Allowed  : chrome-extension://$ExtensionId/"
