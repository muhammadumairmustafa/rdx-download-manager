import { useCallback, useState } from 'react';
import { api } from '../api';
import type { Download } from '../types';

export type ConfirmAction =
  | { kind: 'cancel'; download: Download }
  | { kind: 'remove'; download: Download };

export function useDownloadActions({
  onRefresh,
  selectedId,
  onSelectId,
  onNotify,
}: {
  onRefresh: () => Promise<void>;
  selectedId: string | null;
  onSelectId: (id: string | null) => void;
  onNotify?: (
    tone: 'info' | 'success' | 'warning' | 'error',
    title: string,
    description?: string
  ) => void;
}) {
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);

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

  const pause = useCallback(
    (id: string) => void runAction(() => api.pauseDownload(id)),
    [runAction]
  );

  const resume = useCallback(
    (id: string) => void runAction(() => api.resumeDownload(id)),
    [runAction]
  );

  const retry = useCallback(
    (id: string) => void runAction(() => api.retryDownload(id)),
    [runAction]
  );

  const openFolder = useCallback(
    (id: string) => void runAction(() => api.openDownloadFolder(id)),
    [runAction]
  );

  const setSpeedLimit = useCallback(
    async (id: string, limit: number | null) => {
      await runAction(
        () => api.setDownloadSpeedLimit(id, limit),
        limit ? `Speed limited to ${Math.round(limit / 1024)} KB/s` : 'Speed limit removed'
      );
    },
    [runAction]
  );

  const confirmPrimary = useCallback(() => {
    if (!confirmAction) return;
    if (confirmAction.kind === 'cancel') {
      void runAction(() => api.cancelDownload(confirmAction.download.id, true));
    } else {
      void runAction(() => api.removeDownload(confirmAction.download.id, true));
      if (selectedId === confirmAction.download.id) onSelectId(null);
    }
  }, [confirmAction, runAction, selectedId, onSelectId]);

  const confirmSecondary = useCallback(() => {
    if (!confirmAction) return;
    if (confirmAction.kind === 'cancel') {
      void runAction(() => api.cancelDownload(confirmAction.download.id, false));
    } else {
      void runAction(() => api.removeDownload(confirmAction.download.id, false));
      if (selectedId === confirmAction.download.id) onSelectId(null);
    }
  }, [confirmAction, runAction, selectedId, onSelectId]);

  return {
    actionError,
    setActionError,
    confirmAction,
    setConfirmAction,
    runAction,
    pause,
    resume,
    retry,
    openFolder,
    setSpeedLimit,
    confirmPrimary,
    confirmSecondary,
  };
}
