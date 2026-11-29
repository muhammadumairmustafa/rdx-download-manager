import { useState, useEffect } from 'react';
import { Save } from 'lucide-react';
import type { AppConfig, ThemePreference } from '../types';
import { api, isTauriRuntime } from '../api';

interface SettingsViewProps {
  config: AppConfig | null;
  onConfigUpdated: (config: AppConfig) => void;
}

export function SettingsView({ config: initialConfig, onConfigUpdated }: SettingsViewProps) {
  const [config, setConfig] = useState<AppConfig>(
    initialConfig ?? {
      download_dir: '',
      default_connection_count: 4,
      max_active_downloads: 3,
      global_speed_limit: null,
      collision_policy: 'ask',
      clipboard_monitoring: false,
      theme: 'system',
      notifications_enabled: true,
      trusted_origins: [],
      auto_start_trusted_handoffs: true,
      launch_at_startup: true,
      start_minimized: true,
      minimize_to_tray_on_close: true,
    }
  );
  const [newOrigin, setNewOrigin] = useState('');

  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialConfig) {
      setConfig(initialConfig);
    } else if (isTauriRuntime()) {
      api
        .getSettings()
        .then((loaded) => {
          setConfig(loaded);
          onConfigUpdated(loaded);
        })
        .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load settings'));
    }
  }, [initialConfig, onConfigUpdated]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const updated = await api.updateSettings(config);
      setConfig(updated);
      onConfigUpdated(updated);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div
        className="flex items-center justify-between px-4 py-2.5 border-b shrink-0"
        style={{ borderColor: 'var(--border)' }}
      >
        <h2
          className="font-semibold"
          style={{ fontSize: '14px', color: 'var(--text-primary)' }}
        >
          Settings
        </h2>
      </div>

      <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 max-w-xl">
        <div className="flex flex-col gap-5">
          {error && (
            <div
              className="p-2.5 rounded-[var(--radius-md)] border text-[12px]"
              style={{
                background: 'var(--status-failed-bg)',
                borderColor: 'var(--border)',
                color: 'var(--status-failed)',
              }}
              role="alert"
            >
              {error}
            </div>
          )}

          {/* Download Directory */}
          <SettingGroup
            label="Default Download Directory"
            description="Folder where completed downloads are saved by default."
          >
            <input
              type="text"
              value={config.download_dir}
              onChange={(e) => setConfig({ ...config, download_dir: e.target.value })}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] text-[12px] font-mono outline-none"
              style={{
                background: 'var(--bg-sunken)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
            />
          </SettingGroup>

          {/* Connections */}
          <SettingGroup
            label="Default Connections per Download"
            description="Number of concurrent byte-range requests when the server verifies 206 Partial Content support. Single-stream fallback is automatic."
          >
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={1}
                max={16}
                value={config.default_connection_count}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    default_connection_count: parseInt(e.target.value, 10),
                  })
                }
                className="flex-1"
              />
              <span
                className="w-8 text-center tabular-nums font-medium"
                style={{ fontSize: '13px', color: 'var(--text-primary)' }}
              >
                {config.default_connection_count}
              </span>
            </div>
          </SettingGroup>

          {/* Max Active Downloads */}
          <SettingGroup
            label="Max Simultaneous Downloads"
            description="Maximum number of queued downloads active at once."
          >
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={1}
                max={10}
                value={config.max_active_downloads}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    max_active_downloads: parseInt(e.target.value, 10),
                  })
                }
                className="flex-1"
              />
              <span
                className="w-8 text-center tabular-nums font-medium"
                style={{ fontSize: '13px', color: 'var(--text-primary)' }}
              >
                {config.max_active_downloads}
              </span>
            </div>
          </SettingGroup>

          {/* Global Speed Limit */}
          <SettingGroup
            label="Global Speed Limit"
            description="Cap combined download throughput across all active transfers. Leave blank for unlimited."
          >
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                value={
                  config.global_speed_limit
                    ? Math.round(config.global_speed_limit / 1024)
                    : ''
                }
                onChange={(e) => {
                  const parsed = parseInt(e.target.value, 10);
                  const val = !isNaN(parsed) && parsed > 0 ? parsed * 1024 : null;
                  setConfig({ ...config, global_speed_limit: val });
                }}
                placeholder="Unlimited"
                className="w-36 px-3 py-1.5 rounded-[var(--radius-md)] text-[13px] tabular-nums outline-none"
                style={{
                  background: 'var(--bg-sunken)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                }}
              />
              <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                KB/s
              </span>
            </div>
          </SettingGroup>

          {/* Collision Policy */}
          <SettingGroup
            label="File Collision Policy"
            description="Behavior when a destination file already exists."
          >
            <select
              value={config.collision_policy}
              onChange={(e) =>
                setConfig({
                  ...config,
                  collision_policy: e.target.value as AppConfig['collision_policy'],
                })
              }
              className="px-3 py-1.5 rounded-[var(--radius-md)] text-[13px] outline-none cursor-pointer"
              style={{
                background: 'var(--bg-sunken)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="ask">Stop & report collision (never overwrite)</option>
              <option value="rename">Auto-rename with numeric suffix</option>
              <option value="overwrite">Overwrite existing destination</option>
              <option value="cancel">Cancel download</option>
            </select>
          </SettingGroup>

          {/* Theme */}
          <SettingGroup label="Appearance">
            <select
              value={config.theme}
              onChange={(e) =>
                setConfig({
                  ...config,
                  theme: e.target.value as ThemePreference,
                })
              }
              className="px-3 py-1.5 rounded-[var(--radius-md)] text-[13px] outline-none cursor-pointer"
              style={{
                background: 'var(--bg-sunken)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="system">System default</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </SettingGroup>

          {/* Startup & System Tray */}
          <SettingGroup
            label="Startup & System Tray"
            description="Control Windows startup behavior and keeping RDX running in the tray for browser extension handoffs."
          >
            <div className="flex flex-col gap-2">
              <label className="flex items-center gap-2 text-[12px] cursor-pointer" style={{ color: 'var(--text-primary)' }}>
                <input
                  type="checkbox"
                  checked={config.launch_at_startup}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      launch_at_startup: e.target.checked,
                    })
                  }
                />
                Launch RDX automatically when Windows starts
              </label>
              <label className="flex items-center gap-2 text-[12px] cursor-pointer" style={{ color: 'var(--text-primary)' }}>
                <input
                  type="checkbox"
                  checked={config.start_minimized}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      start_minimized: e.target.checked,
                    })
                  }
                />
                Start minimized in the system tray when launched at startup
              </label>
              <label className="flex items-center gap-2 text-[12px] cursor-pointer" style={{ color: 'var(--text-primary)' }}>
                <input
                  type="checkbox"
                  checked={config.minimize_to_tray_on_close}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      minimize_to_tray_on_close: e.target.checked,
                    })
                  }
                />
                Minimize to system tray when clicking the window close button (X)
              </label>
            </div>
          </SettingGroup>

          {/* Browser Handoff Trusted Origins */}
          <SettingGroup
            label="Browser Handoff — Trusted Origins"
            description="Origins allowed to start downloads captured by the browser extension without showing the confirmation dialog."
          >
            <label className="flex items-center gap-2 text-[12px] mb-2 cursor-pointer" style={{ color: 'var(--text-primary)' }}>
              <input
                type="checkbox"
                checked={config.auto_start_trusted_handoffs}
                onChange={(e) =>
                  setConfig({ ...config, auto_start_trusted_handoffs: e.target.checked })
                }
              />
              <span>Auto-start handoffs from trusted origins</span>
            </label>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newOrigin}
                onChange={(e) => setNewOrigin(e.target.value)}
                placeholder="https://releases.ubuntu.com"
                className="flex-1 px-3 py-1.5 rounded-[var(--radius-md)] text-[12px] font-mono outline-none"
                style={{
                  background: 'var(--bg-sunken)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                onClick={() => {
                  const trimmed = newOrigin.trim();
                  if (!trimmed) return;
                  try {
                    const u = new URL(trimmed);
                    if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
                    const origin = u.origin;
                    if (!config.trusted_origins.includes(origin)) {
                      setConfig({
                        ...config,
                        trusted_origins: [...config.trusted_origins, origin],
                      });
                    }
                    setNewOrigin('');
                  } catch {
                    // ignore invalid origin input
                  }
                }}
                className="px-3 py-1.5 rounded-[var(--radius-md)] text-[12px] font-medium cursor-pointer"
                style={{
                  background: 'var(--bg-sunken)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                }}
              >
                Add
              </button>
            </div>

            {config.trusted_origins.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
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
                        setConfig({
                          ...config,
                          trusted_origins: config.trusted_origins.filter((o) => o !== orig),
                        })
                      }
                      className="cursor-pointer font-sans"
                      aria-label={`Remove ${orig}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </SettingGroup>

          {/* Save button */}
          <div className="flex items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={saving || !isTauriRuntime()}
              className="flex items-center gap-2 px-4 py-2 rounded-[var(--radius-md)] text-[13px] font-medium transition-colors cursor-pointer disabled:opacity-50"
              style={{
                background: 'var(--accent)',
                color: 'var(--text-inverse)',
              }}
            >
              <Save size={14} strokeWidth={2} />
              {saving ? 'Saving…' : 'Save Settings'}
            </button>
            {saved && (
              <span
                className="text-[12px] font-medium"
                style={{ color: 'var(--status-completed)' }}
              >
                Settings saved
              </span>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}

function SettingGroup({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label
        className="text-[12px] font-medium"
        style={{ color: 'var(--text-secondary)' }}
      >
        {label}
      </label>
      {description && (
        <p className="text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
          {description}
        </p>
      )}
      {children}
    </div>
  );
}
