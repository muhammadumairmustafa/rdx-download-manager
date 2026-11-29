import { useMemo, useState } from 'react';
import { FolderKanban, Plus } from 'lucide-react';
import type { Download, DownloadCategory, ProgressSnapshot } from '../types';
import { DownloadRow } from '../components/DownloadRow';
import { DownloadDetailsPanel } from '../components/DownloadDetailsPanel';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EmptyState } from '../components/EmptyState';
import { Button, FileTypeIcon, SearchField } from '../components/ui';
import { useDownloadActions } from '../hooks/useDownloadActions';
import { categoryLabel, formatBytes } from '../utils/format';

interface CategoriesViewProps {
  downloads: Download[];
  progressMap: Record<string, ProgressSnapshot>;
  selectedId: string | null;
  onSelectId: (id: string | null) => void;
  onOpenAddDialog: () => void;
  onRefresh: () => Promise<void>;
  onNotify?: (
    tone: 'info' | 'success' | 'warning' | 'error',
    title: string,
    description?: string
  ) => void;
}

const orderedCategories: DownloadCategory[] = [
  'software',
  'archives',
  'video',
  'audio',
  'documents',
  'images',
  'other',
];

export function CategoriesView({
  downloads,
  progressMap,
  selectedId,
  onSelectId,
  onOpenAddDialog,
  onRefresh,
  onNotify,
}: CategoriesViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<'all' | DownloadCategory>('all');
  const [query, setQuery] = useState('');

  const actions = useDownloadActions({
    onRefresh,
    selectedId,
    onSelectId,
    onNotify,
  });

  const categoryStats = useMemo(() => {
    const stats = new Map<DownloadCategory, { count: number; bytes: number }>();
    for (const c of orderedCategories) {
      stats.set(c, { count: 0, bytes: 0 });
    }
    let totalBytes = 0;
    for (const dl of downloads) {
      const size = dl.total_bytes ?? dl.downloaded_bytes;
      totalBytes += size;
      const cur = stats.get(dl.category) ?? { count: 0, bytes: 0 };
      cur.count += 1;
      cur.bytes += size;
      stats.set(dl.category, cur);
    }
    return { stats, totalBytes };
  }, [downloads]);

  const filtered = useMemo(() => {
    return downloads.filter((dl) => {
      if (selectedCategory !== 'all' && dl.category !== selectedCategory) {
        return false;
      }
      if (query.trim()) {
        const q = query.toLowerCase();
        return (
          dl.display_name.toLowerCase().includes(q) ||
          dl.url.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [downloads, selectedCategory, query]);

  const selectedDownload = useMemo(
    () => downloads.find((d) => d.id === selectedId) ?? null,
    [downloads, selectedId]
  );

  return (
    <div className="flex flex-col md:flex-row h-full min-w-0">
      {/* Category Selector Rail */}
      <div
        className="w-full md:w-[208px] border-b md:border-b-0 md:border-r flex flex-col shrink-0 overflow-x-auto md:overflow-y-auto"
        style={{
          borderColor: 'var(--border)',
          background: 'var(--bg-sunken)',
        }}
        aria-label="Download categories"
      >
        <div
          className="hidden md:block px-3.5 py-3 border-b"
          style={{ borderColor: 'var(--border)' }}
        >
          <h2 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            Categories
          </h2>
          <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
            Auto-classified from MIME type & filename
          </p>
        </div>

        <div className="p-2 flex flex-row md:flex-col gap-1 overflow-x-auto md:overflow-x-visible">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-[var(--radius-md)] text-left cursor-pointer transition-colors hover:bg-[var(--bg-surface-hover)]"
            style={{
              background:
                selectedCategory === 'all' ? 'var(--accent-light)' : 'transparent',
              border:
                selectedCategory === 'all'
                  ? '1px solid var(--accent-border)'
                  : '1px solid transparent',
            }}
          >
            <span className="flex items-center gap-2 min-w-0">
              <FolderKanban
                size={15}
                style={{
                  color:
                    selectedCategory === 'all'
                      ? 'var(--accent-ink)'
                      : 'var(--text-tertiary)',
                }}
              />
              <span
                className="text-[12.5px] font-medium truncate"
                style={{ color: 'var(--text-primary)' }}
              >
                All Categories
              </span>
            </span>
            <span
              className="text-[11px] font-mono tabular-nums"
              style={{ color: 'var(--text-tertiary)' }}
            >
              {downloads.length}
            </span>
          </button>

          {orderedCategories.map((cat) => {
            const st = categoryStats.stats.get(cat) ?? { count: 0, bytes: 0 };
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-[var(--radius-md)] text-left cursor-pointer transition-colors hover:bg-[var(--bg-surface-hover)]"
                style={{
                  background: active ? 'var(--accent-light)' : 'transparent',
                  border: active
                    ? '1px solid var(--accent-border)'
                    : '1px solid transparent',
                }}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <FileTypeIcon category={cat} size={15} />
                  <span className="min-w-0">
                    <span
                      className="block text-[12.5px] font-medium truncate"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {categoryLabel(cat)}
                    </span>
                    <span
                      className="block text-[10.5px] font-mono tabular-nums"
                      style={{ color: 'var(--text-tertiary)' }}
                    >
                      {st.bytes > 0 ? formatBytes(st.bytes) : '0 B'}
                    </span>
                  </span>
                </span>
                <span
                  className="text-[11px] font-mono tabular-nums"
                  style={{
                    color: active ? 'var(--accent-ink)' : 'var(--text-tertiary)',
                  }}
                >
                  {st.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Category Transfers List */}
      <div className="flex flex-col flex-1 min-w-0 h-full">
        <div
          className="flex items-center justify-between gap-3 px-4 py-3 border-b shrink-0"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2.5">
            <h1
              className="font-semibold text-[15px]"
              style={{ color: 'var(--text-primary)' }}
            >
              {selectedCategory === 'all'
                ? 'All Categories'
                : categoryLabel(selectedCategory)}
            </h1>
            <span
              className="text-[11.5px] font-mono tabular-nums px-2 py-0.5 rounded-[var(--radius-sm)]"
              style={{
                background: 'var(--bg-raised)',
                border: '1px solid var(--border)',
                color: 'var(--text-secondary)',
              }}
            >
              {filtered.length} {filtered.length === 1 ? 'file' : 'files'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <SearchField
              value={query}
              onChange={setQuery}
              placeholder="Filter category…"
              className="w-52"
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

        <div className="flex-1 overflow-y-auto">
          {filtered.length === 0 ? (
            <EmptyState
              title={`No ${
                selectedCategory === 'all' ? '' : `${categoryLabel(selectedCategory).toLowerCase()} `
              }downloads yet`}
              description="Files downloaded via RDX are automatically sorted here by MIME content type and file extension."
              actionLabel="Add Download"
              onAction={onOpenAddDialog}
            />
          ) : (
            filtered.map((dl) => (
              <DownloadRow
                key={dl.id}
                download={dl}
                liveProgress={progressMap[dl.id]}
                selected={selectedId === dl.id}
                onSelect={(id) => onSelectId(selectedId === id ? null : id)}
                onPause={actions.pause}
                onResume={actions.resume}
                onRetry={actions.retry}
                onOpenFolder={actions.openFolder}
                onCancel={(id) => {
                  const found = downloads.find((d) => d.id === id);
                  if (found) actions.setConfirmAction({ kind: 'cancel', download: found });
                }}
                onRemove={(id) => {
                  const found = downloads.find((d) => d.id === id);
                  if (found) actions.setConfirmAction({ kind: 'remove', download: found });
                }}
              />
            ))
          )}
        </div>
      </div>

      {selectedDownload && (
        <DownloadDetailsPanel
          download={selectedDownload}
          liveProgress={progressMap[selectedDownload.id]}
          onClose={() => onSelectId(null)}
          onPause={actions.pause}
          onResume={actions.resume}
          onRetry={actions.retry}
          onOpenFolder={actions.openFolder}
          onSetSpeedLimit={actions.setSpeedLimit}
        />
      )}

      <ConfirmDialog
        open={actions.confirmAction !== null}
        title={
          actions.confirmAction?.kind === 'cancel'
            ? 'Cancel Download'
            : 'Remove Download Record'
        }
        description={
          actions.confirmAction?.kind === 'cancel'
            ? `Cancel "${actions.confirmAction.download.display_name}"?`
            : `Remove "${actions.confirmAction?.download.display_name ?? ''}" from the list?`
        }
        primaryLabel={
          actions.confirmAction?.kind === 'cancel'
            ? 'Cancel & Delete Partial'
            : 'Remove & Delete File'
        }
        primaryDestructive
        secondaryActionLabel={
          actions.confirmAction?.kind === 'cancel'
            ? 'Cancel & Keep Partial'
            : 'Remove Record Only'
        }
        onPrimary={actions.confirmPrimary}
        onSecondaryAction={actions.confirmSecondary}
        onClose={() => actions.setConfirmAction(null)}
      />
    </div>
  );
}
