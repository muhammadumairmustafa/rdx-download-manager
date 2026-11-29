import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileCode2,
  Plug,
  Plus,
  RefreshCw,
  Shield,
  Terminal,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { AppConfig, BrowserBridgeStatus } from '../types';
import { api, isTauriRuntime } from '../api';
import { Button, Input } from '../components/ui';
import { extractDomain, formatTimestamp } from '../utils/format';

interface BrowserIntegrationViewProps {
  bridgeStatus: BrowserBridgeStatus | null;
  config: AppConfig | null;
  onRefreshBridgeStatus: () => Promise<void>;
  onConfigUpdated: (config: AppConfig) => void;
  onNotify?: (
    tone: 'info' | 'success' | 'warning' | 'error',
    title: string,
    description?: string
  ) => void;
}

const DIRECT_MEDIA_EXTENSIONS = [
  '.mp4',
  '.webm',
  '.mkv',
  '.mov',
  '.mp3',
  '.m4a',
  '.flac',
  '.ogg',
  '.wav',
];

export function BrowserIntegrationView({
  bridgeStatus,
  config,
  onRefreshBridgeStatus,
  onConfigUpdated,
  onNotify,
}: BrowserIntegrationViewProps) {
  const [busy, setBusy] = useState(false);
  const [originInput, setOriginInput] = useState('');
  const [originError, setOriginError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  const handleReregister = async () => {
    if (!isTauriRuntime()) return;
    setBusy(true);
    try {
      await api.reregisterBrowserBridge();
      await onRefreshBridgeStatus();
      onNotify?.(
        'success',
        'Native Messaging host refreshed',
        'Verified manifest JSON and Chromium/Edge registry entries.'
      );
    } catch (err) {
      onNotify?.(
        'error',
        'Re-registration failed',
        err instanceof Error ? err.message : 'Unable to register Native Messaging host'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCopyExtensionId = async () => {
    const id = bridgeStatus?.extension_id ?? 'hnmhnfbllklmjfoejaheocgbfjmfpfha';
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  const updateTrustedConfig = async (next: AppConfig) => {
    if (!isTauriRuntime()) return;
    try {
      const updated = await api.updateSettings(next);
      onConfigUpdated(updated);
      onNotify?.('success', 'Browser handoff settings updated');
    } catch (err) {
      onNotify?.(
        'error',
        'Failed to update trusted origins',
        err instanceof Error ? err.message : 'Settings update error'
      );
    }
  };

  const handleAddOrigin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config) return;
    setOriginError(null);
    const trimmed = originInput.trim();
    if (!trimmed) return;

    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        setOriginError('Only http:// or https:// origins are allowed');
        return;
      }
      if (config.trusted_origins.includes(parsed.origin)) {
        setOriginError('Origin is already trusted');
        return;
      }
      await updateTrustedConfig({
        ...config,
        trusted_origins: [...config.trusted_origins, parsed.origin],
      });
      setOriginInput('');
    } catch {
      setOriginError('Enter a valid URL such as https://releases.ubuntu.com');
    }
  };

  const registeredCount =
    bridgeStatus?.registered_browsers.filter((b) => b.registered && b.points_to_manifest)
      .length ?? 0;

  const overallHealthy = Boolean(
    bridgeStatus?.ipc_listening &&
      bridgeStatus.bridge_binary_exists &&
      bridgeStatus.manifest_exists &&
      registeredCount > 0
  );

  return (
    <div className="flex flex-col h-full overflow-y-auto">
      {/* Header */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b shrink-0"
        style={{ borderColor: 'var(--border)' }}
      >
        <div>
          <h1
            className="font-semibold tracking-tight text-[16px]"
            style={{ color: 'var(--text-primary)' }}
          >
            Browser Integration
          </h1>
          <p className="text-[12px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
            Real-time Chrome, Edge, and Brave Native Messaging diagnostics and handoff controls.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            icon={<RefreshCw size={13} />}
            onClick={() => void onRefreshBridgeStatus()}
            disabled={!isTauriRuntime()}
          >
            Refresh
          </Button>
          <Button
            variant="primary"
            size="sm"
            icon={<Wrench size={13} />}
            loading={busy}
            disabled={!isTauriRuntime()}
            onClick={() => void handleReregister()}
          >
            Re-register Native Host
          </Button>
        </div>
      </div>

      <div className="p-6 flex flex-col gap-5 max-w-5xl">
        {/* Live Connection Banner */}
        <section
          className="p-4 rounded-[var(--radius-lg)] flex flex-wrap items-center justify-between gap-4"
          style={{
            background: 'var(--bg-raised)',
            border: `1px solid ${
              overallHealthy ? 'var(--status-completed-border)' : 'var(--border)'
            }`,
          }}
        >
          <div className="flex items-start gap-3">
            <div
              className="flex items-center justify-center w-9 h-9 rounded-[var(--radius-md)] shrink-0"
              style={{
                background: overallHealthy
                  ? 'var(--status-completed-bg)'
                  : 'var(--status-paused-bg)',
                color: overallHealthy
                  ? 'var(--status-completed)'
                  : 'var(--status-paused)',
              }}
            >
              <Plug size={17} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2
                  className="text-[13.5px] font-semibold"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {!isTauriRuntime()
                    ? 'Desktop Runtime Required'
                    : overallHealthy
                      ? 'Bridge Active & Registered'
                      : 'Setup Attention Needed'}
                </h2>
                {bridgeStatus?.ipc_listening && bridgeStatus.ipc_port && (
                  <span
                    className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-[var(--radius-sm)]"
                    style={{
                      background: 'var(--bg-sunken)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    127.0.0.1:{bridgeStatus.ipc_port}
                  </span>
                )}
              </div>
              <p className="text-[12px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                {!isTauriRuntime()
                  ? 'Native Messaging status can only be inspected inside the desktop application.'
                  : overallHealthy
                    ? `Local IPC token server is listening and ${registeredCount} Chromium browser key(s) point to com.rdx.bridge.json.`
                    : !bridgeStatus?.bridge_binary_exists
                      ? 'rdx-browser-bridge.exe sidecar was not found next to rdx-desktop.exe. Reinstall with the NSIS setup or build rdx-browser-bridge.'
                      : 'Click Re-register Native Host to write the manifest and Windows registry entries.'}
              </p>
            </div>
          </div>

          <div className="text-right text-[11.5px]">
            <div style={{ color: 'var(--text-tertiary)' }}>Last Extension Ping</div>
            <div
              className="font-mono tabular-nums mt-0.5"
              style={{ color: 'var(--text-primary)' }}
            >
              {bridgeStatus?.last_ping_at_ms
                ? formatTimestamp(bridgeStatus.last_ping_at_ms)
                : 'No ping yet this session'}
            </div>
          </div>
        </section>

        {/* Diagnostics Grid: Host Checks & Browser Registry */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section
            className="p-4 rounded-[var(--radius-lg)] flex flex-col gap-3"
            style={{
              background: 'var(--bg-raised)',
              border: '1px solid var(--border)',
            }}
          >
            <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Native Host Health Checks
            </h3>

            <DiagnosticCheck
              ok={Boolean(bridgeStatus?.ipc_listening)}
              label="Authenticated Localhost IPC"
              detail={
                bridgeStatus?.ipc_listening && bridgeStatus.ipc_port
                  ? `Listening on 127.0.0.1:${bridgeStatus.ipc_port} (per-session bearer token)`
                  : 'IPC server offline'
              }
            />

            <DiagnosticCheck
              ok={Boolean(bridgeStatus?.bridge_binary_exists)}
              label="Native Bridge Binary (rdx-browser-bridge)"
              detail={
                bridgeStatus?.bridge_binary_path ??
                'Not found next to rdx-desktop.exe'
              }
              mono
            />

            <DiagnosticCheck
              ok={Boolean(bridgeStatus?.manifest_exists)}
              label="Native Messaging Manifest (com.rdx.bridge.json)"
              detail={bridgeStatus?.manifest_path ?? 'Unavailable'}
              mono
            />

            <div
              className="pt-2 border-t flex items-center justify-between gap-2"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="min-w-0">
                <div className="text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
                  Pinned Extension ID
                </div>
                <div
                  className="text-[11.5px] font-mono truncate"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {bridgeStatus?.extension_id ?? 'hnmhnfbllklmjfoejaheocgbfjmfpfha'}
                </div>
              </div>
              <Button
                variant="ghost"
                size="xs"
                icon={copiedId ? <Check size={12} /> : <Copy size={12} />}
                onClick={() => void handleCopyExtensionId()}
              >
                {copiedId ? 'Copied' : 'Copy ID'}
              </Button>
            </div>
          </section>

          <section
            className="p-4 rounded-[var(--radius-lg)] flex flex-col gap-3"
            style={{
              background: 'var(--bg-raised)',
              border: '1px solid var(--border)',
            }}
          >
            <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Browser Registry Entries (HKCU)
            </h3>

            {!bridgeStatus || bridgeStatus.registered_browsers.length === 0 ? (
              <p className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>
                Registry inspection unavailable outside the Windows desktop runtime.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {bridgeStatus.registered_browsers.map((entry) => {
                  const ok = entry.registered && entry.points_to_manifest;
                  return (
                    <div
                      key={entry.registry_key}
                      className="flex items-center justify-between gap-3 px-3 py-2 rounded-[var(--radius-md)]"
                      style={{
                        background: 'var(--bg-sunken)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <div className="min-w-0">
                        <div
                          className="text-[12.5px] font-medium"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {entry.browser}
                        </div>
                        <div
                          className="text-[10.5px] font-mono truncate"
                          style={{ color: 'var(--text-tertiary)' }}
                          title={entry.registry_key}
                        >
                          {entry.registry_key}
                        </div>
                      </div>
                      <span
                        className="inline-flex items-center gap-1 text-[11px] font-medium shrink-0"
                        style={{
                          color: ok
                            ? 'var(--status-completed)'
                            : entry.registered
                              ? 'var(--status-paused)'
                              : 'var(--text-tertiary)',
                        }}
                      >
                        {ok ? (
                          <>
                            <CheckCircle2 size={12} />
                            Registered
                          </>
                        ) : entry.registered ? (
                          <>
                            <AlertTriangle size={12} />
                            Stale Path
                          </>
                        ) : (
                          <>
                            <XCircle size={12} />
                            Not Set
                          </>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Recent Captured Handoff Requests */}
        <section
          className="rounded-[var(--radius-lg)] overflow-hidden"
          style={{
            background: 'var(--bg-raised)',
            border: '1px solid var(--border)',
          }}
        >
          <div
            className="flex items-center justify-between px-4 py-3 border-b"
            style={{ borderColor: 'var(--border)' }}
          >
            <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Recent Captured Browser Handoffs (This Session)
            </h3>
            <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
              {bridgeStatus?.recent_handoffs.length ?? 0} received
            </span>
          </div>

          {!bridgeStatus || bridgeStatus.recent_handoffs.length === 0 ? (
            <div className="px-4 py-6 text-[12px]" style={{ color: 'var(--text-tertiary)' }}>
              No download handoffs have arrived from Chrome/Edge during this desktop session yet.
              Start a file download in Chrome or use &ldquo;Download with RDX&rdquo; to see live IPC handoffs here.
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
              {bridgeStatus.recent_handoffs.map((h, i) => (
                <div
                  key={`${h.received_at_ms}-${i}`}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 text-[12px]"
                >
                  <div className="min-w-0">
                    <div
                      className="font-medium truncate"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {h.suggested_filename || extractDomain(h.url)}
                    </div>
                    <div
                      className="text-[11px] font-mono truncate"
                      style={{ color: 'var(--text-tertiary)' }}
                    >
                      {h.origin || extractDomain(h.url)} · {formatTimestamp(h.received_at_ms)}
                    </div>
                  </div>
                  <span
                    className="text-[11px] px-2 py-0.5 rounded-[var(--radius-sm)] shrink-0"
                    style={{
                      background: h.auto_started
                        ? 'var(--status-completed-bg)'
                        : 'var(--status-active-bg)',
                      color: h.auto_started
                        ? 'var(--status-completed)'
                        : 'var(--status-active)',
                    }}
                  >
                    {h.outcome}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Auto-Start & Interception Behavior + Supported File Types */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section
            className="p-4 rounded-[var(--radius-lg)] flex flex-col gap-3"
            style={{
              background: 'var(--bg-raised)',
              border: '1px solid var(--border)',
            }}
          >
            <div className="flex items-center gap-2">
              <Shield size={15} style={{ color: 'var(--accent-ink)' }} />
              <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Trusted Origins & Auto-Start Policy
              </h3>
            </div>

            <label
              className="flex items-center gap-2 text-[12.5px] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <input
                type="checkbox"
                checked={config?.auto_start_trusted_handoffs ?? true}
                disabled={!config || !isTauriRuntime()}
                onChange={(e) => {
                  if (!config) return;
                  void updateTrustedConfig({
                    ...config,
                    auto_start_trusted_handoffs: e.target.checked,
                  });
                }}
              />
              <span>Auto-start handoffs from trusted origins without dialog</span>
            </label>

            <form onSubmit={handleAddOrigin} className="flex items-start gap-2">
              <div className="flex-1">
                <Input
                  type="url"
                  mono
                  value={originInput}
                  onChange={(e) => {
                    setOriginInput(e.target.value);
                    setOriginError(null);
                  }}
                  placeholder="https://releases.ubuntu.com"
                  hasError={Boolean(originError)}
                />
                {originError && (
                  <p className="text-[11px] mt-1" style={{ color: 'var(--status-failed)' }}>
                    {originError}
                  </p>
                )}
              </div>
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                icon={<Plus size={13} />}
                disabled={!config || !isTauriRuntime()}
              >
                Trust
              </Button>
            </form>

            {config && config.trusted_origins.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {config.trusted_origins.map((orig) => (
                  <span
                    key={orig}
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[var(--radius-sm)] text-[11px] font-mono"
                    style={{
                      background: 'var(--bg-sunken)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {orig}
                    <button
                      type="button"
                      onClick={() =>
                        void updateTrustedConfig({
                          ...config,
                          trusted_origins: config.trusted_origins.filter((o) => o !== orig),
                        })
                      }
                      className="cursor-pointer hover:text-[var(--status-failed)]"
                      aria-label={`Remove ${orig}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-[11.5px]" style={{ color: 'var(--text-tertiary)' }}>
                No trusted origins added yet — incoming browser handoffs prompt for confirmation by default.
              </p>
            )}

            <p
              className="text-[11.5px] pt-2 border-t"
              style={{ borderColor: 'var(--border)', color: 'var(--text-tertiary)' }}
            >
              Extension capture toggles (<em>Intercept browser downloads</em> and{' '}
              <em>Detect direct media files</em>) live inside the RDX Chrome/Edge extension popup.
            </p>
          </section>

          <section
            className="p-4 rounded-[var(--radius-lg)] flex flex-col gap-3"
            style={{
              background: 'var(--bg-raised)',
              border: '1px solid var(--border)',
            }}
          >
            <div className="flex items-center gap-2">
              <FileCode2 size={15} style={{ color: 'var(--accent-ink)' }} />
              <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Supported Transfers & Policy Boundaries
              </h3>
            </div>

            <div className="text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              <p>
                <strong>Automatic Interception:</strong> Standard HTTP/HTTPS downloads initiated in
                Chrome or Edge are handed off to RDX; the browser transfer is cancelled only after
                RDX confirms receipt.
              </p>
              <p className="mt-2">
                <strong>Opt-in Direct Media Detection:</strong> Detects non-DRM direct HTTP/HTTPS
                media streams matching:
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {DIRECT_MEDIA_EXTENSIONS.map((ext) => (
                <code
                  key={ext}
                  className="px-2 py-0.5 rounded-[var(--radius-sm)] text-[11px] font-mono"
                  style={{
                    background: 'var(--bg-sunken)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {ext}
                </code>
              ))}
            </div>

            <p className="text-[11.5px]" style={{ color: 'var(--text-tertiary)' }}>
              Encrypted/DRM adaptive streams (such as YouTube, Netflix, and Spotify) are
              intentionally excluded and never bypassed.
            </p>
          </section>
        </div>

        {/* Installation & Troubleshooting */}
        <section
          className="p-4 rounded-[var(--radius-lg)] flex flex-col gap-3"
          style={{
            background: 'var(--bg-raised)',
            border: '1px solid var(--border)',
          }}
        >
          <div className="flex items-center gap-2">
            <Terminal size={15} style={{ color: 'var(--text-tertiary)' }} />
            <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Extension Setup & Troubleshooting
            </h3>
          </div>

          <ol
            className="list-decimal list-inside flex flex-col gap-1.5 text-[12px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <li>
              Open <code className="font-mono">chrome://extensions</code> or{' '}
              <code className="font-mono">edge://extensions</code> and enable{' '}
              <strong>Developer mode</strong>.
            </li>
            <li>
              Click <strong>Load unpacked</strong> and choose the extracted{' '}
              <code className="font-mono">browser-extension/</code> folder.
            </li>
            <li>
              Open the RDX extension popup and confirm it shows{' '}
              <strong>Connected to RDX</strong>. If it reports <em>Bridge not registered</em>, click{' '}
              <strong>Re-register Native Host</strong> above and click <strong>Reload</strong> on the
              extension card.
            </li>
          </ol>
        </section>
      </div>
    </div>
  );
}

function DiagnosticCheck({
  ok,
  label,
  detail,
  mono = false,
}: {
  ok: boolean;
  label: string;
  detail: string;
  mono?: boolean;
}) {
  return (
    <div className="flex items-start gap-2.5">
      {ok ? (
        <CheckCircle2
          size={14}
          className="mt-0.5 shrink-0"
          style={{ color: 'var(--status-completed)' }}
        />
      ) : (
        <XCircle
          size={14}
          className="mt-0.5 shrink-0"
          style={{ color: 'var(--status-failed)' }}
        />
      )}
      <div className="min-w-0 flex-1">
        <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
          {label}
        </div>
        <div
          className={`text-[11px] break-all ${mono ? 'font-mono' : ''}`}
          style={{ color: 'var(--text-tertiary)' }}
        >
          {detail}
        </div>
      </div>
    </div>
  );
}
