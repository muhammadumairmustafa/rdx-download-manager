import { useState, useEffect } from 'react';
import { Check, RotateCcw, Save } from 'lucide-react';
import type { AppConfig, ThemePreference } from '../types';
import { api, isTauriRuntime } from '../api';
import { Button, Input } from '../components/ui';

interface SettingsViewProps {
  config: AppConfig | null;
  onConfigUpdated: (config: AppConfig) => void;
  onNotify?: (
    tone: 'info' | 'success' | 'warning' | 'error',
    title: string,
    description?: string
  ) => void;
}

const fallbackConfig: AppConfig = {
  download_dir: '',
  default_connection_count: 4,
  max_active_downloads: 3,
  global_speed_limit: null,
  collision_policy: 'ask',
  clipboard_monitoring: false,
  theme: 'dark',
  notifications_enabled: true,
  trusted_origins: [],
  auto_start_trusted_handoffs: true,
  launch_at_startup: true,
  start_minimized: true,
  minimize_to_tray_on_close: true,
};

export function SettingsView({
  config: initialConfig,
  onConfigUpdated,
  onNotify,
}: SettingsViewProps) {
  const [config, setConfig] = useState<AppConfig>(initialConfig ?? fallbackConfig);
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
        .catch((err) =>
          setError(err instanceof Error ? err.message : 'Failed to load settings')
        );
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
      onNotify?.('success', 'Settings saved');
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save settings';
      setError(msg);
      onNotify?.('error', 'Failed to save settings', msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div
        className="flex items-center justify-between gap-3 px-6 py-4 border-b shrink-0"
        style={{ borderColor: 'var(--border)' }}
      >
        <div>
          <h1
            className="font-semibold tracking-tight text-[16px]"
            style={{ color: 'var(--text-primary)' }}
          >
            Settings
          </h1>
          <p className="text-[12px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
            Persistent engine limits, storage paths, Windows tray preferences, and trusted browser origins.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {initialConfig && (
            <Button
              variant="ghost"
              size="sm"
              icon={<RotateCcw size={13} />}
              onClick={() => setConfig(initialConfig)}
            >
              Revert
            </Button>
          )}
          <Button
            variant="primary"
            size="sm"
            type="submit"
            form="rdx-settings-form"
            loading={saving}
            disabled={!isTauriRuntime()}
            icon={saved ? <Check size={13} /> : <Save size={13} />}
          >
            {saving ? 'Saving…' : saved ? 'Saved' : 'Save Changes'}
          </Button>
        </div>
      </div>

      <form
        id="rdx-settings-form"
        onSubmit={handleSave}
        className="flex-1 overflow-y-auto p-6"
      >
        <div className="max-w-3xl flex flex-col gap-5">
          {error && (
            <div
              className="p-3 rounded-[var(--radius-md)] text-[12px]"
              style={{
                background: 'var(--status-failed-bg)',
                border: '1px solid var(--status-failed-border)',
                color: 'var(--status-failed)',
              }}
              role="alert"
            >
              {error}
            </div>
          )}

          {/* Section 1: Storage & Filesystem */}
          <SettingsSection
            title="Storage & File Handling"
            description="Default download location and destination collision rules."
          >
            <SettingRow
              label="Default Download Directory"
              description="Directory where finalized files are saved."
            >
              <Input
                type="text"
                mono
                value={config.download_dir}
                onChange={(e) =>
                  setConfig({ ...config, download_dir: e.target.value })
                }
              />
            </SettingRow>

            <SettingRow
              label="File Collision Policy"
              description="Action taken if a destination file already exists on disk."
            >
              <select
                value={config.collision_policy}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    collision_policy: e.target.value as AppConfig['collision_policy'],
                  })
                }
                className="h-8 px-2.5 rounded-[var(--radius-md)] text-[12.5px] outline-none cursor-pointer w-full sm:w-80"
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
            </SettingRow>
          </SettingsSection>

          {/* Section 2: Download Engine & Queue */}
          <SettingsSection
            title="Download Engine & Bandwidth"
            description="Concurrency limits and global token-bucket throttling."
          >
            <SettingRow
              label="Connections per Download"
              description="Concurrent HTTP 206 byte-range connections (1–16). Automatic single-stream fallback applies if unsupported."
            >
              <div className="flex items-center gap-3 w-full sm:w-72">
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
                  className="w-8 text-right font-mono tabular-nums font-medium"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {config.default_connection_count}
                </span>
              </div>
            </SettingRow>

            <SettingRow
              label="Max Simultaneous Downloads"
              description="Maximum active transfers executed concurrently by the queue scheduler."
            >
              <div className="flex items-center gap-3 w-full sm:w-72">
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
                  className="w-8 text-right font-mono tabular-nums font-medium"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {config.max_active_downloads}
                </span>
              </div>
            </SettingRow>

            <SettingRow
              label="Global Speed Limit"
              description="Combined bandwidth limit across all active transfers (KB/s). Leave empty for unlimited."
            >
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={0}
                  mono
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
                  className="w-36 tabular-nums"
                />
                <span className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>
                  KB/s
                </span>
              </div>
            </SettingRow>
          </SettingsSection>

          {/* Section 3: Windows Startup, Tray & Theme */}
          <SettingsSection
            title="Desktop Behavior & Appearance"
            description="Windows Run-key registration, system tray lifecycle, and visual theme."
          >
            <SettingRow label="Theme">
              <select
                value={config.theme}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    theme: e.target.value as ThemePreference,
                  })
                }
                className="h-8 px-2.5 rounded-[var(--radius-md)] text-[12.5px] outline-none cursor-pointer w-full sm:w-64"
                style={{
                  background: 'var(--bg-sunken)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="dark">RDX Graphite (Dark)</option>
                <option value="light">Light</option>
                <option value="system">Follow System</option>
              </select>
            </SettingRow>

            <div className="flex flex-col gap-2.5 pt-1">
              <CheckboxRow
                checked={config.launch_at_startup}
                onChange={(checked) =>
                  setConfig({ ...config, launch_at_startup: checked })
                }
                label="Launch RDX automatically when Windows starts"
              />
              <CheckboxRow
                checked={config.start_minimized}
                onChange={(checked) =>
                  setConfig({ ...config, start_minimized: checked })
                }
                label="Start minimized in the system tray at login (--minimized)"
              />
              <CheckboxRow
                checked={config.minimize_to_tray_on_close}
                onChange={(checked) =>
                  setConfig({ ...config, minimize_to_tray_on_close: checked })
                }
                label="Minimize to system tray instead of quitting when clicking close (X)"
              />
              <CheckboxRow
                checked={config.notifications_enabled}
                onChange={(checked) =>
                  setConfig({ ...config, notifications_enabled: checked })
                }
                label="Show in-app toast notifications when downloads complete or fail"
              />
            </div>
          </SettingsSection>

          {/* Section 4: Browser Handoff Trusted Origins */}
          <SettingsSection
            title="Browser Handoff — Trusted Origins"
            description="Origins permitted to start extension-captured downloads immediately without showing the confirmation modal."
          >
            <CheckboxRow
              checked={config.auto_start_trusted_handoffs}
              onChange={(checked) =>
                setConfig({ ...config, auto_start_trusted_handoffs: checked })
              }
              label="Auto-start handoffs from trusted origins"
            />

            <div className="flex items-center gap-2 pt-1">
              <Input
                type="text"
                mono
                value={newOrigin}
                onChange={(e) => setNewOrigin(e.target.value)}
                placeholder="https://releases.ubuntu.com"
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  const trimmed = newOrigin.trim();
                  if (!trimmed) return;
                  try {
                    const u = new URL(trimmed);
                    if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
                    if (!config.trusted_origins.includes(u.origin)) {
                      setConfig({
                        ...config,
                        trusted_origins: [...config.trusted_origins, u.origin],
                      });
                    }
                    setNewOrigin('');
                  } catch {
                    // ignore invalid input
                  }
                }}
              >
                Add Origin
              </Button>
            </div>

            {config.trusted_origins.length > 0 && (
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
                        setConfig({
                          ...config,
                          trusted_origins: config.trusted_origins.filter(
                            (o) => o !== orig
                          ),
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
            )}
          </SettingsSection>
        </div>
      </form>
    </div>
  );
}

function SettingsSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section
      className="p-4 rounded-[var(--radius-lg)] flex flex-col gap-4"
      style={{
        background: 'var(--bg-raised)',
        border: '1px solid var(--border)',
      }}
    >
      <div className="border-b pb-3" style={{ borderColor: 'var(--border)' }}>
        <h2 className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
          {title}
        </h2>
        <p className="text-[12px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
          {description}
        </p>
      </div>
      {children}
    </section>
  );
}

function SettingRow({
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
      <div>
        <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
          {label}
        </div>
        {description && (
          <p className="text-[11.5px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
            {description}
          </p>
        )}
      </div>
      {children}
    </div>
  );
}

function CheckboxRow({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}) {
  return (
    <label
      className="flex items-center gap-2.5 text-[12.5px] cursor-pointer"
      style={{ color: 'var(--text-primary)' }}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}
