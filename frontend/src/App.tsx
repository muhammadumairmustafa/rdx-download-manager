import { useState, useEffect, useCallback, useMemo } from 'react';
import type {
  AppConfig,
  BrowserBridgeStatus,
  BrowserHandoffEvent,
  CreateDownloadRequest,
  Download,
  NavigationView,
  ProgressSnapshot,
  ToastMessage,
} from './types';
import { Sidebar } from './components/Sidebar';
import { TitleBar } from './components/TitleBar';
import { StatusBar } from './components/StatusBar';
import { AddDownloadDialog } from './components/AddDownloadDialog';
import { ToastContainer } from './components/ui';
import { OverviewView } from './views/OverviewView';
import { DownloadsView } from './views/DownloadsView';
import { CategoriesView } from './views/CategoriesView';
import { BrowserIntegrationView } from './views/BrowserIntegrationView';
import { SettingsView } from './views/SettingsView';
import { api, isTauriRuntime } from './api';

const viewOrder: NavigationView[] = [
  'overview',
  'downloads',
  'queue',
  'completed',
  'categories',
  'browser',
  'settings',
];

export default function App() {
  const [activeView, setActiveView] = useState<NavigationView>('downloads');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [pendingHandoff, setPendingHandoff] = useState<BrowserHandoffEvent | null>(
    null
  );
  const [downloads, setDownloads] = useState<Download[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, ProgressSnapshot>>({});
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [bridgeStatus, setBridgeStatus] = useState<BrowserBridgeStatus | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const pushToast = useCallback(
    (
      tone: ToastMessage['tone'],
      title: string,
      description?: string
    ) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, tone, title, description }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshDownloads = useCallback(async () => {
    if (!isTauriRuntime()) {
      setLoading(false);
      return;
    }
    try {
      const list = await api.getDownloads();
      setDownloads(list);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load downloads');
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshBridgeStatus = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const status = await api.getBrowserBridgeStatus();
      setBridgeStatus(status);
    } catch {
      // Non-fatal if bridge diagnostics temporarily fail
    }
  }, []);

  // Apply theme preference to <html> (RDX Graphite dark default)
  useEffect(() => {
    const pref = config?.theme ?? 'dark';
    const root = document.documentElement;
    if (pref === 'dark') {
      root.setAttribute('data-theme', 'dark');
    } else if (pref === 'light') {
      root.setAttribute('data-theme', 'light');
    } else {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const apply = () => root.setAttribute('data-theme', mq.matches ? 'dark' : 'light');
      apply();
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
  }, [config?.theme]);

  // Initial load + Tauri event subscriptions
  useEffect(() => {
    void refreshDownloads();
    void refreshBridgeStatus();
    if (isTauriRuntime()) {
      api.getSettings().then(setConfig).catch(console.error);
    }

    let cleanup: (() => void) | undefined;
    let active = true;

    api
      .subscribeEvents({
        onCreated: () => {
          void refreshDownloads();
        },
        onStateChanged: (ev) => {
          setDownloads((prev) =>
            prev.map((d) =>
              d.id === ev.download_id ? { ...d, state: ev.new_state } : d
            )
          );
          if (ev.new_state !== 'downloading') {
            setProgressMap((prev) => {
              const next = { ...prev };
              delete next[ev.download_id];
              return next;
            });
          }
          void refreshDownloads();
        },
        onProgress: (ev) => {
          setProgressMap((prev) => ({
            ...prev,
            [ev.snapshot.download_id]: ev.snapshot,
          }));
        },
        onCompleted: (ev) => {
          void refreshDownloads();
          if (config?.notifications_enabled !== false) {
            pushToast(
              'success',
              'Download completed',
              ev.destination.split(/[\\/]/).pop() ?? ev.destination
            );
          }
        },
        onFailed: (ev) => {
          void refreshDownloads();
          if (config?.notifications_enabled !== false) {
            pushToast('error', 'Download failed', ev.error_message);
          }
        },
        onQueueChanged: () => {
          void refreshDownloads();
        },
        onBrowserHandoff: (ev) => {
          void refreshBridgeStatus();
          if (ev.auto_started) {
            void refreshDownloads();
            pushToast(
              'info',
              'Browser handoff started',
              ev.suggested_filename ?? ev.url
            );
          } else {
            setPendingHandoff(ev);
            setActiveView('downloads');
            setShowAddDialog(true);
          }
        },
        onOpenAddDialog: () => {
          setPendingHandoff(null);
          setShowAddDialog(true);
        },
      })
      .then((unsub) => {
        if (active) {
          cleanup = unsub;
        } else {
          unsub();
        }
      })
      .catch(console.error);

    return () => {
      active = false;
      cleanup?.();
    };
  }, [refreshDownloads, refreshBridgeStatus, pushToast, config?.notifications_enabled]);

  // Global keyboard shortcuts: Ctrl+N (Add Download), Ctrl+1..7 (switch view)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'n') {
        e.preventDefault();
        setPendingHandoff(null);
        setShowAddDialog(true);
        return;
      }
      const num = parseInt(key, 10);
      if (num >= 1 && num <= viewOrder.length) {
        e.preventDefault();
        setActiveView(viewOrder[num - 1]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const counts = useMemo(() => {
    const active = downloads.filter((d) => {
      const s = progressMap[d.id]?.state ?? d.state;
      return ['downloading', 'probing', 'retrying', 'verifying'].includes(s);
    }).length;
    const queued = downloads.filter((d) => {
      const s = progressMap[d.id]?.state ?? d.state;
      return [
        'created',
        'probing',
        'queued',
        'downloading',
        'paused',
        'retrying',
        'verifying',
      ].includes(s);
    }).length;
    const completed = downloads.filter((d) => {
      const s = progressMap[d.id]?.state ?? d.state;
      return ['completed', 'cancelled', 'failed'].includes(s);
    }).length;
    return {
      all: downloads.length,
      active,
      queued,
      completed,
    };
  }, [downloads, progressMap]);

  const statusSummary = useMemo(() => {
    let activeCount = 0;
    let totalSpeed = 0;
    let queuedCount = 0;

    for (const d of downloads) {
      const live = progressMap[d.id];
      const state = live?.state ?? d.state;
      if (['downloading', 'probing', 'retrying', 'verifying'].includes(state)) {
        activeCount += 1;
        totalSpeed += live?.speed_bytes_per_sec ?? 0;
      } else if (state === 'queued' || state === 'created') {
        queuedCount += 1;
      }
    }

    return { activeCount, totalSpeed, queuedCount };
  }, [downloads, progressMap]);

  const bridgeReady = Boolean(
    bridgeStatus?.ipc_listening &&
      bridgeStatus.manifest_exists &&
      bridgeStatus.bridge_binary_exists
  );

  const handleTrustOrigin = useCallback(
    async (origin: string) => {
      if (!config || config.trusted_origins.includes(origin)) return;
      const updated = await api.updateSettings({
        ...config,
        trusted_origins: [...config.trusted_origins, origin],
      });
      setConfig(updated);
    },
    [config]
  );

  const handleCreateDownload = useCallback(
    async (request: CreateDownloadRequest, trustOrigin?: string) => {
      if (trustOrigin) {
        await handleTrustOrigin(trustOrigin);
      }
      const created = await api.createDownload(request);
      setSelectedId(created.id);
      if (activeView === 'settings' || activeView === 'browser') {
        setActiveView('downloads');
      }
      await refreshDownloads();
      pushToast('info', 'Transfer queued', created.display_name);
    },
    [handleTrustOrigin, activeView, refreshDownloads, pushToast]
  );

  const openAddDialog = useCallback(() => {
    setPendingHandoff(null);
    setShowAddDialog(true);
  }, []);

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-[var(--bg)] text-[var(--text-primary)]">
      <TitleBar
        activeView={activeView}
        bridgeStatus={bridgeStatus}
        onNavigate={setActiveView}
        onAddDownload={openAddDialog}
      />

      <div className="flex flex-1 min-h-0">
        <Sidebar
          activeView={activeView}
          onNavigate={setActiveView}
          counts={counts}
          bridgeReady={bridgeReady}
          config={config}
        />

        <main className="flex-1 min-w-0 overflow-hidden bg-[var(--bg)]">
          {activeView === 'overview' && (
            <OverviewView
              downloads={downloads}
              progressMap={progressMap}
              config={config}
              bridgeStatus={bridgeStatus}
              onNavigate={setActiveView}
              onInspectDownload={(id) => {
                setSelectedId(id);
                setActiveView('downloads');
              }}
              onOpenAddDialog={openAddDialog}
              onPause={(id) => void api.pauseDownload(id).then(refreshDownloads)}
              onResume={(id) => void api.resumeDownload(id).then(refreshDownloads)}
            />
          )}

          {(activeView === 'downloads' ||
            activeView === 'queue' ||
            activeView === 'completed') && (
            <DownloadsView
              downloads={downloads}
              progressMap={progressMap}
              loading={loading}
              error={error}
              config={config}
              selectedId={selectedId}
              onSelectId={setSelectedId}
              onOpenAddDialog={openAddDialog}
              onRefresh={refreshDownloads}
              onNotify={pushToast}
              mode={
                activeView === 'queue'
                  ? 'queue'
                  : activeView === 'completed'
                    ? 'completed'
                    : 'downloads'
              }
            />
          )}

          {activeView === 'categories' && (
            <CategoriesView
              downloads={downloads}
              progressMap={progressMap}
              selectedId={selectedId}
              onSelectId={setSelectedId}
              onOpenAddDialog={openAddDialog}
              onRefresh={refreshDownloads}
              onNotify={pushToast}
            />
          )}

          {activeView === 'browser' && (
            <BrowserIntegrationView
              bridgeStatus={bridgeStatus}
              config={config}
              onRefreshBridgeStatus={refreshBridgeStatus}
              onConfigUpdated={setConfig}
              onNotify={pushToast}
            />
          )}

          {activeView === 'settings' && (
            <SettingsView
              config={config}
              onConfigUpdated={setConfig}
              onNotify={pushToast}
            />
          )}
        </main>
      </div>

      <StatusBar
        activeDownloads={statusSummary.activeCount}
        totalSpeed={statusSummary.totalSpeed}
        queuedCount={statusSummary.queuedCount}
        globalSpeedLimit={config?.global_speed_limit ?? null}
        bridgeStatus={bridgeStatus}
      />

      <AddDownloadDialog
        open={showAddDialog}
        defaultDir={config?.download_dir ?? ''}
        defaultConnections={config?.default_connection_count ?? 4}
        initialUrl={pendingHandoff?.url ?? ''}
        initialFilename={pendingHandoff?.suggested_filename ?? ''}
        handoffOrigin={pendingHandoff?.origin ?? null}
        onClose={() => {
          setShowAddDialog(false);
          setPendingHandoff(null);
        }}
        onSubmit={handleCreateDownload}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
