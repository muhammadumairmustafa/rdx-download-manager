# RDX Browser Extension (Chromium Manifest V3)

This extension integrates Chrome and Microsoft Edge with **RDX** via the `rdx-browser-bridge` Chrome Native Messaging host.

## What It Does

1. **Automatic download handoff (`chrome.downloads.onCreated`):** When you start a file download on a website, the extension forwards the HTTP/HTTPS URL and filename hint to RDX. Chrome's duplicate download is cancelled only after RDX confirms receipt.
2. **Right-click context menu ("Download with RDX"):** Send any link, `<video>`, or `<audio>` source URL directly to RDX.
3. **Direct non-DRM media file detection (opt-in):** Lists direct, non-segmented `.mp4`, `.webm`, `.mkv`, `.mp3`, `.flac`, `.ogg`, and `.wav` files served over standard HTTP/HTTPS on the current tab.
   - **Important policy boundary:** RDX does **not** bypass DRM, cipher-protected adaptive streams, authentication, or access controls (for example, YouTube encrypted/adaptive streams are intentionally excluded).

## Permissions Explained

| Permission | Purpose |
|---|---|
| `downloads` | Detect browser file downloads and cancel the browser copy once RDX accepts the handoff. |
| `contextMenus` | Add the "Download with RDX" menu entry on links and media elements. |
| `nativeMessaging` | Communicate over Chrome Native Messaging with the local `com.rdx.bridge` binary (`rdx-browser-bridge.exe`). |
| `storage` | Persist toggle settings and per-tab detected direct media lists in memory. |
| `webRequest` + `http://*/*`, `https://*/*` | Inspect `Content-Type` / `Content-Length` headers of direct HTTP/HTTPS media responses when "Detect direct media files" is enabled. Never reads `file://` URLs or cookies. |
| `tabs` | Read the active tab's URL/origin for the popup media list and trusted-origin matching. |

## Setup on Windows

### Recommended (Installer / Packaged Build)

1. Install RDX via the NSIS installer (`RDX_0.1.0_x64-setup.exe`).
   - The installer bundles `rdx-browser-bridge.exe` alongside `rdx-desktop.exe` and starts RDX minimized in the system tray at Windows login.
   - RDX automatically writes the Native Messaging manifest (`%APPDATA%\com.rdx.download-manager\com.rdx.bridge.json`) and registers it for Chrome, Edge, Chromium, and Brave.
2. Load the extension in Chrome or Edge:
   - Open `chrome://extensions` (or `edge://extensions`)
   - Enable **Developer mode**
   - Click **Load unpacked** and select this `browser-extension/` folder
   - The extension uses a pinned manifest `"key"` (`hnmhnfbllklmjfoejaheocgbfjmfpfha`), so **no Extension ID copying or manual scripts are required**.
3. Open the extension popup — the status badge should show **Connected to RDX** (when RDX is running or in the tray) or **Bridge ready** (desktop app will wake on demand when installed).

### From Source (Standalone / Dev)

If running `cargo run -p rdx-desktop` without bundling sidecars:

```powershell
cargo build --release -p rdx-browser-bridge
powershell -ExecutionPolicy Bypass -File scripts\install-native-host.ps1
```
