import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import {
  AlertCircle,
  Copy,
  FolderOpen,
  Info,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppConfig,
  Download,
  DownloadCategory,
  ProgressSnapshot,
} from '../types';
import { DownloadRow } from '../components/DownloadRow';
import { EmptyState } from '../components/EmptyState';
import { DownloadDetailsPanel } from '../components/DownloadDetailsPanel';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  Button,
  ContextMenu,
  DropdownMenu,
  SearchField,
  type ContextMenuItem,
  type DropdownOption,
} from '../components/ui';
import { api, isTauriRuntime } from '../api';
import { formatBytes } from '../utils/format';

export type StatusFilter =
  | 'all'
  | 'active'
  | 'queued'
  | 'paused'
  | 'completed'
  | 'issues';

type SortOption = 'queue' | 'newest' | 'name' | 'size' | 'progress';

interface DownloadsViewProps {
  downloads: Download[];
  progressMap: Record<string, ProgressSnapshot>;
  loading: boolean;
  error: string | null;
  config: AppConfig | null;
  selectedId: string | null;
  onSelectId: (id: string | null) => void;
  onOpenAddDialog: () => void;
  onRefresh: () => Promise<void>;
  onNotify?: (tone: 'info' | 'success' | 'warning' | 'error', title: string, description?: string) => void;
  mode?: 'downloads' | 'queue' | 'completed';
}

type ConfirmAction =
  | { kind: 'cancel'; download: Download }
  | { kind: 'remove'; download: Download };

const categoryOptions: DropdownOption<'all' | DownloadCategory>[] = [
  { value: 'all', label: 'All Types' },
  { value: 'software', label: 'Software' },
  { value: 'archives', label: 'Archives' },
  { value: 'video', label: 'Video' },
  { value: 'audio', label: 'Audio' },
  { value: 'documents', label: 'Documents' },
  { value: 'images', label: 'Images' },
  { value: 'other', label: 'Other' },
];

const sortOptions: DropdownOption<SortOption>[] = [
  { value: 'newest', label: 'Newest' },
  { value: 'queue', label: 'Queue Order' },
  { value: 'name', label: 'Name (A–Z)' },
  { value: 'size', label: 'Size' },
  { value: 'progress', label: 'Progress' },
];

export function DownloadsView({
  downloads,
  progressMap,
  loading,
  error,
  config,
  selectedId,
  onSelectId,
  onOpenAddDialog,
  onRefresh,
  onNotify,
  mode = 'downloads',
}: DownloadsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | DownloadCategory>('all');
  const [sortBy, setSortBy] = useState<SortOption>(
    mode === 'queue' ? 'queue' : 'newest'
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    open: boolean;
    x: number;
    y: number;
    download: Download | null;
  }>({ open: false, x: 0, y: 0, download: null });

  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (mode === 'queue') {
      setSortBy('queue');
      setStatusFilter('all');
    } else if (mode === 'completed') {
      setSortBy('newest');
      setStatusFilter('all');
    }
  }, [mode]);

  // '/' focuses search when no input is focused
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if (!inInput && e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const scopedDownloads = useMemo(() => {
    return downloads.filter((d) => {
      const state = progressMap[d.id]?.state ?? d.state;
      if (mode === 'queue') {
        return [
          'created',
          'probing',
          'queued',
          'downloading',
          'paused',
          'retrying',
          'verifying',
        ].includes(state);
      }
      if (mode === 'completed') {
        return ['completed', 'cancelled', 'failed'].includes(state);
      }
      return true;
    });
  }, [downloads, progressMap, mode]);

  const statusTabs = useMemo(() => {
    const countState = (pred: (s: string) => boolean) =>
      scopedDownloads.filter((d) => pred(progressMap[d.id]?.state ?? d.state)).length;

    if (mode === 'queue') {
      return [
        { id: 'all' as const, label: 'All Queued', count: scopedDownloads.length },
        {
          id: 'active' as const,
          label: 'Active',
          count: countState((s) =>
            ['downloading', 'probing', 'retrying', 'verifying'].includes(s)
          ),
        },
        {
          id: 'queued' as const,
          label: 'Waiting',
          count: countState((s) => s === 'queued' || s === 'created'),
        },
        { id: 'paused' as const, label: 'Paused', count: countState((s) => s === 'paused') },
      ];
    }

    if (mode === 'completed') {
      return [
        { id: 'all' as const, label: 'All History', count: scopedDownloads.length },
        {
          id: 'completed' as const,
          label: 'Completed',
          count: countState((s) => s === 'completed'),
        },
        {
          id: 'issues' as const,
          label: 'Failed / Cancelled',
          count: countState((s) => s === 'failed' || s === 'cancelled'),
        },
      ];
    }

    return [
      { id: 'all' as const, label: 'All', count: scopedDownloads.length },
      {
        id: 'active' as const,
        label: 'Downloading',
        count: countState((s) =>
          ['downloading', 'probing', 'retrying', 'verifying'].includes(s)
        ),
      },
      {
        id: 'queued' as const,
        label: 'Queued',
        count: countState((s) => s === 'queued' || s === 'created'),
      },
      { id: 'paused' as const, label: 'Paused', count: countState((s) => s === 'paused') },
      {
        id: 'completed' as const,
        label: 'Completed',
        count: countState((s) => s === 'completed'),
      },
      {
        id: 'issues' as const,
        label: 'Failed',
        count: countState((s) => s === 'failed' || s === 'cancelled'),
      },
    ];
  }, [scopedDownloads, progressMap, mode]);

  const filteredDownloads = useMemo(() => {
    const matched = scopedDownloads.filter((d) => {
      const state = progressMap[d.id]?.state ?? d.state;

      if (statusFilter === 'active') {
        if (!['downloading', 'probing', 'retrying', 'verifying'].includes(state)) {
          return false;
        }
      } else if (statusFilter === 'queued') {
        if (state !== 'queued' && state !== 'created') return false;
      } else if (statusFilter === 'paused') {
        if (state !== 'paused') return false;
      } else if (statusFilter === 'completed') {
        if (state !== 'completed') return false;
      } else if (statusFilter === 'issues') {
        if (state !== 'failed' && state !== 'cancelled') return false;
      }

      if (categoryFilter !== 'all' && d.category !== categoryFilter) {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        if (
          !d.display_name.toLowerCase().includes(q) &&
          !d.url.toLowerCase().includes(q)
        ) {
          return false;
        }
      }

      return true;
    });

    const sorted = [...matched];
    sorted.sort((a, b) => {
      switch (sortBy) {
        case 'queue':
          return a.queue_position - b.queue_position;
        case 'name':
          return a.display_name.localeCompare(b.display_name);
        case 'size':
          return (b.total_bytes ?? b.downloaded_bytes) - (a.total_bytes ?? a.downloaded_bytes);
        case 'progress': {
          const pa =
            a.total_bytes && a.total_bytes > 0
              ? (progressMap[a.id]?.downloaded_bytes ?? a.downloaded_bytes) / a.total_bytes
              : 0;
          const pb =
            b.total_bytes && b.total_bytes > 0
              ? (progressMap[b.id]?.downloaded_bytes ?? b.downloaded_bytes) / b.total_bytes
              : 0;
          return pb - pa;
        }
        case 'newest':
        default:
          return (
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          );
      }
    });
    return sorted;
  }, [scopedDownloads, progressMap, statusFilter, categoryFilter, searchQuery, sortBy]);

  const selectedDownload = useMemo(
    () => downloads.find((d) => d.id === selectedId) ?? null,
    [downloads, selectedId]
  );

  const completedVolume = useMemo(() => {
    if (mode !== 'completed') return 0;
    return filteredDownloads
      .filter((d) => d.state === 'completed')
      .reduce((acc, d) => acc + (d.total_bytes ?? d.downloaded_bytes), 0);
  }, [filteredDownloads, mode]);

  const runAction = useCallback(
    async (fn: () => Promise<void>, successToast?: string) => {
      setActionError(null);
      try {
        await fn();
        await onRefresh();
        if (successToast) onNotify?.('info', successToast);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Action failed';
        setActionError(msg);
        onNotify?.('error', 'Action failed', msg);
      }
    },
    [onRefresh, onNotify]
  );

  const handleMoveInQueue = useCallback(
    async (id: string, direction: -1 | 1) => {
      const idx = filteredDownloads.findIndex((d) => d.id === id);
      const targetIdx = idx + direction;
      if (idx < 0 || targetIdx < 0 || targetIdx >= filteredDownloads.length) return;

      const reordered = [...filteredDownloads];
      const [moved] = reordered.splice(idx, 1);
      reordered.splice(targetIdx, 0, moved);

      const reorderedSet = new Set(reordered.map((d) => d.id));
      const fullOrder = [
        ...reordered.map((d) => d.id),
        ...downloads.filter((d) => !reorderedSet.has(d.id)).map((d) => d.id),
      ];

      await runAction(() => api.reorderQueue(fullOrder));
    },
    [filteredDownloads, downloads, runAction]
  );

  const contextMenuItems: ContextMenuItem[] = useMemo(() => {
    const dl = contextMenu.download;
    if (!dl) return [];
    const state = progressMap[dl.id]?.state ?? dl.state;
    const isActive = ['downloading', 'probing', 'retrying', 'verifying'].includes(state);
    const isQueued = state === 'queued' || state === 'created';
    const isPaused = state === 'paused';
    const isTerminal = ['completed', 'cancelled', 'failed'].includes(state);

    const items: ContextMenuItem[] = [];
    if (isActive || isQueued) {
      items.push({
        id: 'pause',
        label: 'Pause Transfer',
        icon: <Pause size={13} />,
        shortcut: 'Space',
        onSelect: () => void runAction(() => api.pauseDownload(dl.id)),
      });
    }
    if (isPaused) {
      items.push({
        id: 'resume',
        label: 'Resume Transfer',
        icon: <Play size={13} />,
        shortcut: 'Space',
        onSelect: () => void runAction(() => api.resumeDownload(dl.id)),
      });
    }
    if (state === 'failed' || state === 'cancelled') {
      items.push({
        id: 'retry',
        label: 'Retry Transfer',
        icon: <RefreshCw size={13} />,
        onSelect: () => void runAction(() => api.retryDownload(dl.id)),
      });
    }
    if (state === 'completed') {
      items.push({
        id: 'folder',
        label: 'Show in Folder',
        icon: <FolderOpen size={13} />,
        onSelect: () => void runAction(() => api.openDownloadFolder(dl.id)),
      });
    }

    items.push({
      id: 'inspect',
      label: selectedId === dl.id ? 'Close Inspector' : 'Inspect Details',
      icon: <Info size={13} />,
      shortcut: 'Enter',
      onSelect: () => onSelectId(selectedId === dl.id ? null : dl.id),
    });

    items.push({
      id: 'copy-url',
      label: 'Copy Source URL',
      icon: <Copy size={13} />,
      onSelect: () => {
        void navigator.clipboard.writeText(dl.url);
        onNotify?.('info', 'Copied source URL to clipboard');
      },
    });

    if (!isTerminal && state !== 'cancelling') {
      items.push({
        id: 'cancel',
        label: 'Cancel Transfer…',
        icon: <X size={13} />,
        destructive: true,
        separatorBefore: true,
        onSelect: () => setConfirmAction({ kind: 'cancel', download: dl }),
      });
    } else if (isTerminal) {
      items.push({
        id: 'remove',
        label: 'Remove Record…',
        icon: <Trash2 size={13} />,
        destructive: true,
        separatorBefore: true,
        onSelect: () => setConfirmAction({ kind: 'remove', download: dl }),
      });
    }

    return items;
  }, [contextMenu.download, progressMap, selectedId, onSelectId, runAction, onNotify]);

  const viewTitle =
    mode === 'queue'
      ? 'Queue Manager'
      : mode === 'completed'
        ? 'Completed & History'
        : 'Downloads';

  return (
    <div className="flex h-full min-w-0">
      <div className="flex flex-col flex-1 min-w-0 h-full">
        {/* Top Workspace Header */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b shrink-0"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <h1
              className="font-semibold tracking-tight text-[15px]"
              style={{ color: 'var(--text-primary)' }}
            >
              {viewTitle}
            </h1>
            <span
              className="text-[11.5px] font-mono tabular-nums px-2 py-0.5 rounded-[var(--radius-sm)]"
              style={{
                background: 'var(--bg-raised)',
                border: '1px solid var(--border)',
                color: 'var(--text-secondary)',
              }}
            >
              {filteredDownloads.length}{' '}
              {filteredDownloads.length === 1 ? 'item' : 'items'}
            </span>
            {mode === 'queue' && config && (
              <span
                className="hidden sm:inline-block text-[11.5px] tabular-nums"
                style={{ color: 'var(--text-tertiary)' }}
              >
                Max concurrent: {config.max_active_downloads}
              </span>
            )}
            {mode === 'completed' && completedVolume > 0 && (
              <span
                className="hidden sm:inline-block text-[11.5px] tabular-nums"
                style={{ color: 'var(--text-tertiary)' }}
              >
                Total saved: {formatBytes(completedVolume)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <SearchField
              inputRef={searchInputRef}
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search transfers…"
              ariaLabel="Filter downloads"
              shortcutHint="/"
              className="w-56"
            />
            <DropdownMenu
              value={categoryFilter}
              options={categoryOptions}
              onChange={setCategoryFilter}
              ariaLabel="Filter by category"
            />
            <DropdownMenu
              value={sortBy}
              options={sortOptions}
              onChange={setSortBy}
              prefix="Sort:"
              ariaLabel="Sort downloads"
            />
            <Button
              variant="secondary"
              size="sm"
              icon={<Plus size={13} />}
              onClick={onOpenAddDialog}
            >
              Add URL
            </Button>
          </div>
        </div>

        {/* Status Filter Bar */}
        <div
          className="flex items-center justify-between gap-2 px-4 py-2 border-b overflow-x-auto shrink-0"
          style={{
            borderColor: 'var(--border)',
            background: 'var(--bg-sunken)',
          }}
        >
          <div className="flex items-center gap-1" role="tablist" aria-label="Status filters">
            {statusTabs.map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusFilter(tab.id)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-md)] text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap hover:bg-[var(--bg-surface-hover)]"
                  style={{
                    background: active ? 'var(--bg-raised)' : 'transparent',
                    border: active
                      ? '1px solid var(--border-strong)'
                      : '1px solid transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-tertiary)',
                  }}
                >
                  <span>{tab.label}</span>
                  <span
                    className="text-[10.5px] font-mono tabular-nums"
                    style={{
                      color: active ? 'var(--accent-ink)' : 'var(--text-muted)',
                    }}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Non-Tauri notice */}
        {!isTauriRuntime() && (
          <div
            className="flex items-center gap-2 px-4 py-2 border-b text-[12px]"
            style={{
              background: 'var(--status-paused-bg)',
              borderColor: 'var(--border)',
              color: 'var(--text-primary)',
            }}
          >
            <AlertCircle size={14} strokeWidth={1.75} style={{ color: 'var(--status-paused)' }} />
            <span>
              Browser preview mode detected. Launch the RDX Desktop window to run real Rust downloads.
            </span>
          </div>
        )}

        {/* Real backend error banner */}
        {(error || actionError) && (
          <div
            className="flex items-center justify-between gap-3 px-4 py-2 border-b text-[12px]"
            style={{
              background: 'var(--status-failed-bg)',
              borderColor: 'var(--status-failed-border)',
              color: 'var(--status-failed)',
            }}
            role="alert"
          >
            <span className="truncate">{actionError || error}</span>
            <Button
              variant="secondary"
              size="xs"
              icon={<RefreshCw size={11} />}
              onClick={() => {
                setActionError(null);
                void onRefresh();
              }}
            >
              Retry
            </Button>
          </div>
        )}

        {/* Table Header */}
        {filteredDownloads.length > 0 && (
          <div
            className="flex items-center gap-3 px-4 py-1.5 border-b no-select shrink-0 text-[11px] font-medium uppercase tracking-[0.04em]"
            style={{
              borderColor: 'var(--border)',
              color: 'var(--text-muted)',
            }}
          >
            <div className="w-9 shrink-0" />
            <div className="flex-1 min-w-0">File & Source</div>
            <div className="flex items-center gap-3 lg:gap-4 shrink-0">
              <span className="w-[104px] lg:w-[128px] text-right">Size</span>
              <span className="hidden sm:inline-block w-[76px] lg:w-[82px] text-right">Speed</span>
              <span className="hidden md:inline-block w-[52px] lg:w-[56px] text-right">ETA</span>
            </div>
            <div className="w-[72px] sm:w-[96px] text-right shrink-0">Actions</div>
          </div>
        )}

        {/* Download Rows / Skeleton / Empty */}
        <div
          className="flex-1 overflow-y-auto"
          role="grid"
          aria-label={viewTitle}
          onKeyDown={(e) => {
            if (filteredDownloads.length === 0) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const idx = filteredDownloads.findIndex((d) => d.id === selectedId);
              const nextIdx =
                e.key === 'ArrowDown'
                  ? Math.min(filteredDownloads.length - 1, idx + 1)
                  : Math.max(0, idx <= 0 ? 0 : idx - 1);
              onSelectId(filteredDownloads[nextIdx]?.id ?? null);
            } else if (e.key === 'Escape' && selectedId) {
              onSelectId(null);
            }
          }}
        >
          {loading && downloads.length === 0 ? (
            <div className="p-4 flex flex-col gap-2">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-14 rounded-[var(--radius-md)] animate-pulse"
                  style={{
                    background: 'var(--bg-raised)',
                    border: '1px solid var(--border)',
                  }}
                />
              ))}
            </div>
          ) : filteredDownloads.length === 0 ? (
            <EmptyState
              title={
                searchQuery || statusFilter !== 'all' || categoryFilter !== 'all'
                  ? 'No matching transfers'
                  : mode === 'queue'
                    ? 'Queue is clear'
                    : mode === 'completed'
                      ? 'No completed transfers yet'
                      : 'No downloads yet'
              }
              description={
                searchQuery || statusFilter !== 'all' || categoryFilter !== 'all'
                  ? 'Try clearing your search query or switching status and category filters.'
                  : mode === 'queue'
                    ? 'Paused, waiting, and active transfers appear here in priority order.'
                    : mode === 'completed'
                      ? 'Finished, failed, and cancelled transfers are archived here with integrity hashes.'
                      : 'Add an HTTP or HTTPS URL to start a verified multi-connection download, or hand off links from Chrome/Edge.'
              }
              actionLabel={
                searchQuery || statusFilter !== 'all' || categoryFilter !== 'all'
                  ? undefined
                  : 'Add Download'
              }
              onAction={onOpenAddDialog}
            />
          ) : (
            filteredDownloads.map((download, idx) => (
              <DownloadRow
                key={download.id}
                download={download}
                liveProgress={progressMap[download.id]}
                selected={selectedId === download.id}
                showReorder={mode === 'queue' && sortBy === 'queue'}
                canMoveUp={idx > 0}
                canMoveDown={idx < filteredDownloads.length - 1}
                onSelect={(id) => onSelectId(selectedId === id ? null : id)}
                onContextMenu={(e, dl) => {
                  onSelectId(dl.id);
                  setContextMenu({
                    open: true,
                    x: e.clientX,
                    y: e.clientY,
                    download: dl,
                  });
                }}
                onPause={(id) => void runAction(() => api.pauseDownload(id))}
                onResume={(id) => void runAction(() => api.resumeDownload(id))}
                onRetry={(id) => void runAction(() => api.retryDownload(id))}
                onOpenFolder={(id) => void runAction(() => api.openDownloadFolder(id))}
                onCancel={(id) => {
                  const dl = downloads.find((d) => d.id === id);
                  if (dl) setConfirmAction({ kind: 'cancel', download: dl });
                }}
                onRemove={(id) => {
                  const dl = downloads.find((d) => d.id === id);
                  if (dl) setConfirmAction({ kind: 'remove', download: dl });
                }}
                onMoveUp={(id) => void handleMoveInQueue(id, -1)}
                onMoveDown={(id) => void handleMoveInQueue(id, 1)}
              />
            ))
          )}
        </div>
      </div>

      {/* Contextual Right Inspector */}
      {selectedDownload && (
        <DownloadDetailsPanel
          download={selectedDownload}
          liveProgress={progressMap[selectedDownload.id]}
          onClose={() => onSelectId(null)}
          onPause={(id) => void runAction(() => api.pauseDownload(id))}
          onResume={(id) => void runAction(() => api.resumeDownload(id))}
          onRetry={(id) => void runAction(() => api.retryDownload(id))}
          onOpenFolder={(id) => void runAction(() => api.openDownloadFolder(id))}
          onSetSpeedLimit={async (id, limit) => {
            await runAction(() => api.setDownloadSpeedLimit(id, limit), 'Speed limit updated');
          }}
        />
      )}

      {/* Right-Click Context Menu */}
      <ContextMenu
        open={contextMenu.open}
        x={contextMenu.x}
        y={contextMenu.y}
        items={contextMenuItems}
        onClose={() => setContextMenu((prev) => ({ ...prev, open: false }))}
      />

      {/* Destructive Operation Confirmation */}
      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction?.kind === 'cancel'
            ? 'Cancel Download'
            : 'Remove Download Record'
        }
        description={
          confirmAction?.kind === 'cancel'
            ? `Cancel "${confirmAction.download.display_name}"? Choose whether to preserve the partial file on disk or delete it.`
            : `Remove "${confirmAction?.download.display_name ?? ''}" from your download list? You can keep the downloaded file on disk or delete it too.`
        }
        primaryLabel={
          confirmAction?.kind === 'cancel'
            ? 'Cancel & Delete Partial'
            : 'Remove & Delete File'
        }
        primaryDestructive
        secondaryActionLabel={
          confirmAction?.kind === 'cancel'
            ? 'Cancel & Keep Partial'
            : 'Remove Record Only'
        }
        onPrimary={() => {
          if (!confirmAction) return;
          if (confirmAction.kind === 'cancel') {
            void runAction(() => api.cancelDownload(confirmAction.download.id, true));
          } else {
            void runAction(() => api.removeDownload(confirmAction.download.id, true));
            if (selectedId === confirmAction.download.id) onSelectId(null);
          }
        }}
        onSecondaryAction={() => {
          if (!confirmAction) return;
          if (confirmAction.kind === 'cancel') {
            void runAction(() => api.cancelDownload(confirmAction.download.id, false));
          } else {
            void runAction(() => api.removeDownload(confirmAction.download.id, false));
            if (selectedId === confirmAction.download.id) onSelectId(null);
          }
        }}
        onClose={() => setConfirmAction(null)}
      />
    </div>
  );
}
