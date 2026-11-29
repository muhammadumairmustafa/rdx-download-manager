import { useMemo } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  FolderDown,
  Gauge,
  HardDrive,
  ListOrdered,
  Plug,
  Plus,
} from 'lucide-react';
import type {
  AppConfig,
  BrowserBridgeStatus,
  Download,
  NavigationView,
  ProgressSnapshot,
} from '../types';
import { Button, FileTypeIcon, ProgressBar, StatusIndicator } from '../components/ui';
import {
  extractDomain,
  formatBytes,
  formatEta,
  formatProgress,
  formatSpeed,
  formatTimestamp,
  progressRatio,
  stateColor,
} from '../utils/format';

interface OverviewViewProps {
  downloads: Download[];
  progressMap: Record<string, ProgressSnapshot>;
  config: AppConfig | null;
  bridgeStatus: BrowserBridgeStatus | null;
  onNavigate: (view: NavigationView) => void;
  onInspectDownload: (id: string) => void;
  onOpenAddDialog: () => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
}

export function OverviewView({
  downloads,
  progressMap,
  config,
  bridgeStatus,
  onNavigate,
  onInspectDownload,
  onOpenAddDialog,
  onPause,
  onResume,
}: OverviewViewProps) {
  const summary = useMemo(() => {
    const active: Download[] = [];
    let queuedCount = 0;
    let pausedCount = 0;
    let completedCount = 0;
    let failedCount = 0;
    let totalSpeed = 0;
    let completedBytes = 0;

    for (const dl of downloads) {
      const live = progressMap[dl.id];
      const state = live?.state ?? dl.state;
      if (['downloading', 'probing', 'retrying', 'verifying'].includes(state)) {
        active.push(dl);
        totalSpeed += live?.speed_bytes_per_sec ?? 0;
      } else if (state === 'queued' || state === 'created') {
        queuedCount += 1;
      } else if (state === 'paused') {
        pausedCount += 1;
      } else if (state === 'completed') {
        completedCount += 1;
        completedBytes += dl.total_bytes ?? dl.downloaded_bytes;
      } else if (state === 'failed') {
        failedCount += 1;
      }
    }

    const recent = [...downloads]
      .sort(
        (a, b) =>
          new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
      )
      .slice(0, 6);

    return {
      active,
      queuedCount,
      pausedCount,
      completedCount,
      failedCount,
      totalSpeed,
      completedBytes,
      recent,
    };
  }, [downloads, progressMap]);

  const bridgeReady = Boolean(
    bridgeStatus?.ipc_listening &&
      bridgeStatus.manifest_exists &&
      bridgeStatus.bridge_binary_exists
  );

  return (
    <div className="flex flex-col h-full overflow-y-auto">
      {/* Page Header */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b shrink-0"
        style={{ borderColor: 'var(--border)' }}
      >
        <div>
          <h1
            className="font-semibold tracking-tight text-[16px]"
            style={{ color: 'var(--text-primary)' }}
          >
            Overview
          </h1>
          <p className="text-[12px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
            Live engine throughput, active transfers, and desktop integration posture.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onNavigate('downloads')}
          >
            All Downloads
          </Button>
          <Button
            variant="primary"
            size="sm"
            icon={<Plus size={14} />}
            onClick={onOpenAddDialog}
          >
            Add Download
          </Button>
        </div>
      </div>

      <div className="p-6 flex flex-col gap-6 max-w-6xl">
        {/* Segmented Telemetry Strip (No flashy hero metric cards) */}
        <section
          className="grid grid-cols-2 lg:grid-cols-4 rounded-[var(--radius-lg)] overflow-hidden"
          style={{
            background: 'var(--bg-raised)',
            border: '1px solid var(--border)',
          }}
          aria-label="Real-time transfer summary"
        >
          <TelemetryCell
            icon={<Activity size={14} style={{ color: 'var(--status-active)' }} />}
            label="Active Throughput"
            value={
              summary.active.length > 0
                ? formatSpeed(summary.totalSpeed)
                : '0 B/s'
            }
            detail={
              summary.active.length > 0
                ? `${summary.active.length} active transfer${summary.active.length === 1 ? '' : 's'}`
                : 'Engine idle'
            }
            onClick={() => onNavigate('downloads')}
          />

          <TelemetryCell
            icon={<ListOrdered size={14} style={{ color: 'var(--status-paused)' }} />}
            label="Queue & Paused"
            value={String(summary.queuedCount + summary.pausedCount)}
            detail={`${summary.queuedCount} queued · ${summary.pausedCount} paused`}
            borderedLeft
            onClick={() => onNavigate('queue')}
          />

          <TelemetryCell
            icon={
              <CheckCircle2 size={14} style={{ color: 'var(--status-completed)' }} />
            }
            label="Completed Volume"
            value={formatBytes(summary.completedBytes)}
            detail={`${summary.completedCount} completed${summary.failedCount > 0 ? ` · ${summary.failedCount} failed` : ''}`}
            borderedLeft
            onClick={() => onNavigate('completed')}
          />

          <TelemetryCell
            icon={
              <Plug
                size={14}
                style={{
                  color: bridgeReady
                    ? 'var(--status-completed)'
                    : 'var(--status-paused)',
                }}
              />
            }
            label="Browser Bridge"
            value={bridgeReady ? 'Ready' : bridgeStatus?.ipc_listening ? 'Partial' : 'Offline'}
            detail={
              bridgeStatus?.ipc_port
                ? `IPC 127.0.0.1:${bridgeStatus.ipc_port}`
                : 'Inspect registration'
            }
            borderedLeft
            onClick={() => onNavigate('browser')}
          />
        </section>

        {/* Active Transfers Table */}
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
            <h2
              className="text-[13px] font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              Active Transfers ({summary.active.length})
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('downloads')}
              className="inline-flex items-center gap-1 text-[12px] cursor-pointer hover:underline"
              style={{ color: 'var(--accent-ink)' }}
            >
              <span>Open Downloads</span>
              <ArrowRight size={12} />
            </button>
          </div>

          {summary.active.length === 0 ? (
            <div className="flex items-center justify-between gap-4 px-4 py-6">
              <div className="flex items-center gap-3">
                <div
                  className="flex items-center justify-center w-9 h-9 rounded-[var(--radius-md)]"
                  style={{
                    background: 'var(--bg-sunken)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-tertiary)',
                  }}
                >
                  <FolderDown size={17} />
                </div>
                <div>
                  <p className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                    No active downloads right now
                  </p>
                  <p className="text-[12px]" style={{ color: 'var(--text-tertiary)' }}>
                    Start a transfer with Add Download (Ctrl+N) or hand off a link from Chrome/Edge.
                  </p>
                </div>
              </div>
              <Button variant="secondary" size="sm" onClick={onOpenAddDialog}>
                Add URL
              </Button>
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
              {summary.active.map((dl) => {
                const live = progressMap[dl.id];
                const state = live?.state ?? dl.state;
                const downloaded = live?.downloaded_bytes ?? dl.downloaded_bytes;
                const total = live?.total_bytes ?? dl.total_bytes;
                const speed = live?.speed_bytes_per_sec ?? 0;
                const eta = live?.eta_seconds ?? null;
                const ratio = progressRatio(downloaded, total);
                const pct = formatProgress(downloaded, total);

                return (
                  <div
                    key={dl.id}
                    onClick={() => onInspectDownload(dl.id)}
                    className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-[var(--bg-surface-hover)] transition-colors"
                  >
                    <FileTypeIcon category={dl.category} filename={dl.display_name} size={17} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="text-[13px] font-medium truncate"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {dl.display_name}
                        </span>
                        <StatusIndicator state={state} />
                      </div>
                      <div className="mt-1.5">
                        <ProgressBar
                          ratio={ratio}
                          indeterminate={ratio === null}
                          color={stateColor(state)}
                          height={3}
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-4 text-[12px] font-mono tabular-nums shrink-0">
                      <span style={{ color: 'var(--text-secondary)' }}>
                        {pct ?? formatBytes(downloaded)}
                      </span>
                      <span className="w-20 whitespace-nowrap text-right" style={{ color: 'var(--status-active)' }}>
                        {formatSpeed(speed)}
                      </span>
                      <span className="w-16 whitespace-nowrap text-right" style={{ color: 'var(--text-tertiary)' }}>
                        {formatEta(eta)}
                      </span>
                    </div>
                    <div onClick={(e) => e.stopPropagation()}>
                      {state === 'paused' ? (
                        <Button size="xs" variant="secondary" onClick={() => onResume(dl.id)}>
                          Resume
                        </Button>
                      ) : (
                        <Button size="xs" variant="ghost" onClick={() => onPause(dl.id)}>
                          Pause
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Bottom 2-Column Split: Recent Activity + Engine Configuration */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <section
            className="lg:col-span-2 rounded-[var(--radius-lg)] overflow-hidden"
            style={{
              background: 'var(--bg-raised)',
              border: '1px solid var(--border)',
            }}
          >
            <div
              className="flex items-center justify-between px-4 py-3 border-b"
              style={{ borderColor: 'var(--border)' }}
            >
              <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Recent Activity
              </h2>
              <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
                {downloads.length} total recorded
              </span>
            </div>

            {summary.recent.length === 0 ? (
              <div className="px-4 py-8 text-center text-[12.5px]" style={{ color: 'var(--text-tertiary)' }}>
                Download history will appear here once your first transfer starts.
              </div>
            ) : (
              <div>
                {summary.recent.map((dl) => {
                  const state = progressMap[dl.id]?.state ?? dl.state;
                  return (
                    <button
                      key={dl.id}
                      type="button"
                      onClick={() => onInspectDownload(dl.id)}
                      className="w-full flex items-center justify-between gap-3 px-4 py-2.5 border-b last:border-b-0 text-left cursor-pointer hover:bg-[var(--bg-surface-hover)] transition-colors"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileTypeIcon
                          category={dl.category}
                          filename={dl.display_name}
                          size={15}
                        />
                        <div className="min-w-0">
                          <div
                            className="text-[12.5px] font-medium truncate"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {dl.display_name}
                          </div>
                          <div
                            className="text-[11px] font-mono truncate"
                            style={{ color: 'var(--text-tertiary)' }}
                          >
                            {extractDomain(dl.url)} · {formatTimestamp(dl.updated_at)}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span
                          className="text-[11.5px] font-mono tabular-nums"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {dl.total_bytes
                            ? formatBytes(dl.total_bytes)
                            : dl.downloaded_bytes > 0
                              ? formatBytes(dl.downloaded_bytes)
                              : '—'}
                        </span>
                        <StatusIndicator state={state} />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section
            className="rounded-[var(--radius-lg)] overflow-hidden flex flex-col justify-between"
            style={{
              background: 'var(--bg-raised)',
              border: '1px solid var(--border)',
            }}
          >
            <div>
              <div
                className="flex items-center justify-between px-4 py-3 border-b"
                style={{ borderColor: 'var(--border)' }}
              >
                <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Engine Configuration
                </h2>
                <Gauge size={14} style={{ color: 'var(--text-tertiary)' }} />
              </div>

              <dl className="p-4 flex flex-col gap-3 text-[12px]">
                <ConfigRow
                  icon={<HardDrive size={13} />}
                  label="Download Directory"
                  value={config?.download_dir || 'System Downloads'}
                  mono
                />
                <ConfigRow
                  label="Default Connections"
                  value={`${config?.default_connection_count ?? 4} concurrent streams`}
                />
                <ConfigRow
                  label="Max Active Transfers"
                  value={`${config?.max_active_downloads ?? 3} simultaneous`}
                />
                <ConfigRow
                  label="Global Speed Limit"
                  value={
                    config?.global_speed_limit
                      ? formatSpeed(config.global_speed_limit)
                      : 'Unlimited'
                  }
                />
                <ConfigRow
                  label="Windows Startup & Tray"
                  value={
                    config
                      ? `${config.launch_at_startup ? 'Auto-start' : 'Manual'} · ${
                          config.minimize_to_tray_on_close ? 'Close to tray' : 'Exit on close'
                        }`
                      : '—'
                  }
                />
              </dl>
            </div>

            <div
              className="px-4 py-3 border-t flex items-center justify-between"
              style={{ borderColor: 'var(--border)', background: 'var(--bg-sunken)' }}
            >
              <Button size="xs" variant="secondary" onClick={() => onNavigate('settings')}>
                Configure Settings
              </Button>
              <Button size="xs" variant="ghost" onClick={() => onNavigate('browser')}>
                Extension Setup
              </Button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function TelemetryCell({
  icon,
  label,
  value,
  detail,
  borderedLeft = false,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  detail: string;
  borderedLeft?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-start text-left p-4 cursor-pointer transition-colors hover:bg-[var(--bg-surface-hover)]"
      style={{
        borderLeft: borderedLeft ? '1px solid var(--border)' : undefined,
      }}
    >
      <span
        className="inline-flex items-center gap-1.5 text-[11.5px] font-medium"
        style={{ color: 'var(--text-tertiary)' }}
      >
        {icon}
        <span>{label}</span>
      </span>
      <span
        className="text-[19px] font-semibold tracking-tight tabular-nums mt-1.5"
        style={{ color: 'var(--text-primary)' }}
      >
        {value}
      </span>
      <span
        className="text-[11.5px] tabular-nums mt-0.5 truncate max-w-full"
        style={{ color: 'var(--text-secondary)' }}
      >
        {detail}
      </span>
    </button>
  );
}

function ConfigRow({
  icon,
  label,
  value,
  mono = false,
}: {
  icon?: React.ReactNode;
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <dt
        className="inline-flex items-center gap-1.5 text-[11px]"
        style={{ color: 'var(--text-tertiary)' }}
      >
        {icon}
        <span>{label}</span>
      </dt>
      <dd
        className={`truncate ${mono ? 'font-mono text-[11.5px]' : 'text-[12.5px]'}`}
        style={{ color: 'var(--text-primary)' }}
        title={value}
      >
        {value}
      </dd>
    </div>
  );
}
