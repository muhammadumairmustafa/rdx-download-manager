import { useState, useEffect, useCallback, useMemo } from 'react';
import type {
  AppConfig,
  BrowserHandoffEvent,
  Download,
  NavigationView,
  ProgressSnapshot,
} from './types';
import { Sidebar } from './components/Sidebar';
import { TitleBar } from './components/TitleBar';
import { StatusBar } from './components/StatusBar';
import { DownloadsView } from './views/DownloadsView';
import { SettingsView } from './views/SettingsView';
import { api, isTauriRuntime } from './api';

export default function App() {
  const [activeView, setActiveView] = useState<NavigationView>('downloads');
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [pendingHandoff, setPendingHandoff] = useState<BrowserHandoffEvent | null>(null);
  const [downloads, setDownloads] = useState<Download[]>([]);
  const [progressMap, setProgressMap] = useState<Record<string, ProgressSnapshot>>({});
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  // Apply theme preference to <html>
  useEffect(() => {
    const pref = config?.theme ?? 'system';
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

  // Initial load + Tauri event subscriptions with cleanup
  useEffect(() => {
    void refreshDownloads();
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
        onCompleted: () => {
          void refreshDownloads();
        },
        onFailed: () => {
          void refreshDownloads();
        },
        onQueueChanged: () => {
          void refreshDownloads();
        },
        onBrowserHandoff: (ev) => {
          if (ev.auto_started) {
            void refreshDownloads();
          } else {
            setPendingHandoff(ev);
            setActiveView('downloads');
            setShowAddDialog(true);
          }
        },
        onOpenAddDialog: () => {
          setPendingHandoff(null);
          setActiveView('downloads');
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
  }, [refreshDownloads]);

  // Global keyboard shortcut: Ctrl+N opens Add Download dialog
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        if (activeView === 'settings') setActiveView('downloads');
        setShowAddDialog(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeView]);

  const counts = useMemo(() => {
    const queued = downloads.filter((d) =>
      ['created', 'probing', 'queued', 'downloading', 'paused', 'retrying', 'verifying'].includes(
        d.state
      )
    ).length;
    const completed = downloads.filter((d) =>
      ['completed', 'cancelled', 'failed'].includes(d.state)
    ).length;
    return {
      all: downloads.length,
      queued,
      completed,
    };
  }, [downloads]);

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
      } else if (state === 'queued') {
        queuedCount += 1;
      }
    }

    return { activeCount, totalSpeed, queuedCount };
  }, [downloads, progressMap]);

  const handleTrustOrigin = useCallback(
    async (origin: string) => {
      if (!config) return;
      if (config.trusted_origins.includes(origin)) return;
      const updated = await api.updateSettings({
        ...config,
        trusted_origins: [...config.trusted_origins, origin],
      });
      setConfig(updated);
    },
    [config]
  );

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-[var(--bg)]">
      <TitleBar
        onAddDownload={() => {
          if (activeView === 'settings') setActiveView('downloads');
          setPendingHandoff(null);
          setShowAddDialog(true);
        }}
      />

      <div className="flex flex-1 min-h-0">
        <Sidebar
          activeView={activeView}
          onNavigate={setActiveView}
          counts={counts}
        />

        <main className="flex-1 min-w-0 overflow-hidden">
          {activeView === 'settings' ? (
            <SettingsView config={config} onConfigUpdated={setConfig} />
          ) : (
            <DownloadsView
              downloads={downloads}
              progressMap={progressMap}
              loading={loading}
              error={error}
              config={config}
              showAddDialog={showAddDialog}
              pendingHandoff={pendingHandoff}
              onCloseAddDialog={() => {
                setShowAddDialog(false);
                setPendingHandoff(null);
              }}
              onTrustOrigin={handleTrustOrigin}
              onRefresh={refreshDownloads}
              filter={
                activeView === 'queue'
                  ? 'queued'
                  : activeView === 'completed'
                    ? 'completed'
                    : undefined
              }
            />
          )}
        </main>
      </div>

      <StatusBar
        activeDownloads={statusSummary.activeCount}
        totalSpeed={statusSummary.totalSpeed}
        queuedCount={statusSummary.queuedCount}
      />
    </div>
  );
}
