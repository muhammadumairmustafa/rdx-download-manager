import { useState, useMemo, useCallback } from 'react';
import { AlertCircle, RefreshCw, Search } from 'lucide-react';
import type {
  AppConfig,
  BrowserHandoffEvent,
  CreateDownloadRequest,
  Download,
  DownloadCategory,
  ProgressSnapshot,
} from '../types';
import { DownloadRow } from '../components/DownloadRow';
import { EmptyState } from '../components/EmptyState';
import { AddDownloadDialog } from '../components/AddDownloadDialog';
import { DownloadDetailsPanel } from '../components/DownloadDetailsPanel';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { api, isTauriRuntime } from '../api';

interface DownloadsViewProps {
  downloads: Download[];
  progressMap: Record<string, ProgressSnapshot>;
  loading: boolean;
  error: string | null;
  config: AppConfig | null;
  showAddDialog: boolean;
  pendingHandoff?: BrowserHandoffEvent | null;
  onCloseAddDialog: () => void;
  onTrustOrigin?: (origin: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  filter?: 'queued' | 'completed';
}

type ConfirmAction =
  | { kind: 'cancel'; download: Download }
  | { kind: 'remove'; download: Download };

const categories: Array<{ id: 'all' | DownloadCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'documents', label: 'Docs' },
  { id: 'archives', label: 'Archives' },
  { id: 'software', label: 'Software' },
  { id: 'video', label: 'Video' },
  { id: 'audio', label: 'Audio' },
  { id: 'images', label: 'Images' },
];

export function DownloadsView({
  downloads,
  progressMap,
  loading,
  error,
  config,
  showAddDialog,
  pendingHandoff = null,
  onCloseAddDialog,
  onTrustOrigin,
  onRefresh,
  filter,
}: DownloadsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | DownloadCategory>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);

  const filteredDownloads = useMemo(() => {
    return downloads.filter((d) => {
      if (filter === 'queued') {
        const activeOrQueued = [
          'created',
          'probing',
          'queued',
          'downloading',
          'paused',
          'retrying',
          'verifying',
        ].includes(d.state);
        if (!activeOrQueued) return false;
      } else if (filter === 'completed') {
        if (!['completed', 'cancelled', 'failed'].includes(d.state)) return false;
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
  }, [downloads, filter, categoryFilter, searchQuery]);

  const selectedDownload = useMemo(
    () => downloads.find((d) => d.id === selectedId) ?? null,
    [downloads, selectedId]
  );

  const handleAddDownload = useCallback(
    async (request: CreateDownloadRequest, trustOrigin?: string) => {
      setActionError(null);
      if (trustOrigin && onTrustOrigin) {
        await onTrustOrigin(trustOrigin);
      }
      const created = await api.createDownload(request);
      setSelectedId(created.id);
      await onRefresh();
    },
    [onRefresh, onTrustOrigin]
  );

  const runAction = useCallback(
    async (fn: () => Promise<void>) => {
      setActionError(null);
      try {
        await fn();
        await onRefresh();
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Action failed');
      }
    },
    [onRefresh]
  );

  const handleMoveInQueue = useCallback(
    async (id: string, direction: -1 | 1) => {
      const idx = filteredDownloads.findIndex((d) => d.id === id);
      const targetIdx = idx + direction;
      if (idx < 0 || targetIdx < 0 || targetIdx >= filteredDownloads.length) return;

      const reordered = [...filteredDownloads];
      const [moved] = reordered.splice(idx, 1);
      reordered.splice(targetIdx, 0, moved);

      // Preserve non-filtered items at the end so global ordering stays intact
      const reorderedSet = new Set(reordered.map((d) => d.id));
      const fullOrder = [
        ...reordered.map((d) => d.id),
        ...downloads.filter((d) => !reorderedSet.has(d.id)).map((d) => d.id),
      ];

      await runAction(() => api.reorderQueue(fullOrder));
    },
    [filteredDownloads, downloads, runAction]
  );

  const viewTitle =
    filter === 'queued' ? 'Queue' : filter === 'completed' ? 'Completed' : 'Downloads';

  return (
    <div className="flex h-full min-w-0">
      <div className="flex flex-col flex-1 min-w-0 h-full">
        {/* View header */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b shrink-0"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-3">
            <h2
              className="font-semibold"
              style={{ fontSize: '14px', color: 'var(--text-primary)' }}
            >
              {viewTitle}
            </h2>
            <span
              className="text-[11px] tabular-nums"
              style={{ color: 'var(--text-tertiary)' }}
            >
              {filteredDownloads.length}{' '}
              {filteredDownloads.length === 1 ? 'item' : 'items'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Search filter */}
            <div className="relative">
              <Search
                size={13}
                strokeWidth={1.5}
                className="absolute left-2.5 top-1/2 -translate-y-1/2"
                style={{ color: 'var(--text-tertiary)' }}
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter downloads…"
                aria-label="Filter downloads"
                className="pl-7 pr-2.5 py-1 rounded-[var(--radius-md)] text-[12px] w-44 outline-none"
                style={{
                  background: 'var(--bg-sunken)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as 'all' | DownloadCategory)
              }
              aria-label="Filter by category"
              className="px-2 py-1 rounded-[var(--radius-md)] text-[12px] outline-none cursor-pointer"
              style={{
                background: 'var(--bg-sunken)',
                border: '1px solid var(--border)',
                color: 'var(--text-secondary)',
              }}
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Non-Tauri notice when previewed in plain browser */}
        {!isTauriRuntime() && (
          <div
            className="flex items-center gap-2 px-4 py-2 border-b text-[12px]"
            style={{
              background: 'var(--status-paused-bg)',
              borderColor: 'var(--border)',
              color: 'var(--text-primary)',
            }}
          >
            <AlertCircle size={14} strokeWidth={1.75} />
            <span>
              Running in standalone browser preview. Launch the Tauri desktop app to run real Rust downloads.
            </span>
          </div>
        )}

        {/* Error banner */}
        {(error || actionError) && (
          <div
            className="flex items-center justify-between gap-3 px-4 py-2 border-b text-[12px]"
            style={{
              background: 'var(--status-failed-bg)',
              borderColor: 'var(--border)',
              color: 'var(--status-failed)',
            }}
            role="alert"
          >
            <span className="truncate">{actionError || error}</span>
            <button
              onClick={() => {
                setActionError(null);
                void onRefresh();
              }}
              className="flex items-center gap-1 px-2 py-0.5 rounded-[var(--radius-sm)] text-[11px] font-medium cursor-pointer shrink-0"
              style={{
                background: 'var(--bg-raised)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border)',
              }}
            >
              <RefreshCw size={11} />
              Retry
            </button>
          </div>
        )}

        {/* Column headers */}
        {filteredDownloads.length > 0 && (
          <div
            className="flex items-center gap-3 px-4 py-1.5 border-b no-select shrink-0"
            style={{
              borderColor: 'var(--border)',
              fontSize: '11px',
              color: 'var(--text-tertiary)',
              fontWeight: 500,
            }}
          >
            <div className="w-5 shrink-0" />
            <div className="flex-1 min-w-0">Name</div>
            <div className="flex items-center gap-3 shrink-0">
              <span className="w-[116px] text-right">Size</span>
              <span className="hidden sm:inline-block w-[76px] text-right">Speed</span>
              <span className="hidden md:inline-block w-[52px] text-right">ETA</span>
            </div>
            <div className="w-[84px] shrink-0" />
          </div>
        )}

        {/* Download list / loading / empty state */}
        <div className="flex-1 overflow-y-auto" role="list">
          {loading && downloads.length === 0 ? (
            <div className="p-4 flex flex-col gap-2">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-14 rounded-[var(--radius-md)] animate-pulse"
                  style={{ background: 'var(--bg-sunken)' }}
                />
              ))}
            </div>
          ) : filteredDownloads.length === 0 ? (
            <EmptyState />
          ) : (
            filteredDownloads.map((download, idx) => (
              <DownloadRow
                key={download.id}
                download={download}
                liveProgress={progressMap[download.id]}
                selected={selectedId === download.id}
                showReorder={filter === 'queued'}
                canMoveUp={idx > 0}
                canMoveDown={idx < filteredDownloads.length - 1}
                onSelect={(id) =>
                  setSelectedId((prev) => (prev === id ? null : id))
                }
                onPause={(id) => void runAction(() => api.pauseDownload(id))}
                onResume={(id) => void runAction(() => api.resumeDownload(id))}
                onRetry={(id) => void runAction(() => api.retryDownload(id))}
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

      {/* Download Details Panel */}
      {selectedDownload && (
        <DownloadDetailsPanel
          download={selectedDownload}
          liveProgress={progressMap[selectedDownload.id]}
          onClose={() => setSelectedId(null)}
          onRetry={(id) => void runAction(() => api.retryDownload(id))}
          onOpenFolder={(id) => void runAction(() => api.openDownloadFolder(id))}
          onSetSpeedLimit={async (id, limit) => {
            await runAction(() => api.setDownloadSpeedLimit(id, limit));
          }}
        />
      )}

      {/* Add Download Dialog */}
      <AddDownloadDialog
        open={showAddDialog}
        defaultDir={config?.download_dir ?? ''}
        defaultConnections={config?.default_connection_count ?? 4}
        initialUrl={pendingHandoff?.url ?? ''}
        initialFilename={pendingHandoff?.suggested_filename ?? ''}
        handoffOrigin={pendingHandoff?.origin ?? null}
        onClose={onCloseAddDialog}
        onSubmit={handleAddDownload}
      />

      {/* Explicit confirmation for Cancel / Remove */}
      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction?.kind === 'cancel'
            ? 'Cancel Download'
            : 'Remove Download Record'
        }
        description={
          confirmAction?.kind === 'cancel'
            ? `Cancel "${confirmAction.download.display_name}"? Choose whether to keep the partial file for later or delete it.`
            : `Remove "${confirmAction?.download.display_name ?? ''}" from the list? You can keep the file on disk or delete it too.`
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
            if (selectedId === confirmAction.download.id) setSelectedId(null);
          }
        }}
        onSecondaryAction={() => {
          if (!confirmAction) return;
          if (confirmAction.kind === 'cancel') {
            void runAction(() => api.cancelDownload(confirmAction.download.id, false));
          } else {
            void runAction(() => api.removeDownload(confirmAction.download.id, false));
            if (selectedId === confirmAction.download.id) setSelectedId(null);
          }
        }}
        onClose={() => setConfirmAction(null)}
      />
    </div>
  );
}
