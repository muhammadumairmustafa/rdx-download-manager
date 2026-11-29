/**
 * RDX API Service
 *
 * Typed service layer for Tauri IPC calls and event subscriptions.
 * All backend communication goes through this module.
 */

import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type {
  AppConfig,
  BrowserBridgeStatus,
  BrowserHandoffEvent,
  CommandResponse,
  CreateDownloadRequest,
  Download,
  DownloadCompletedEvent,
  DownloadCreatedEvent,
  DownloadFailedEvent,
  DownloadProgressEvent,
  DownloadStateChangedEvent,
  QueueChangedEvent,
} from './types';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export interface RdxEventHandlers {
  onCreated?: (ev: DownloadCreatedEvent) => void;
  onStateChanged?: (ev: DownloadStateChangedEvent) => void;
  onProgress?: (ev: DownloadProgressEvent) => void;
  onCompleted?: (ev: DownloadCompletedEvent) => void;
  onFailed?: (ev: DownloadFailedEvent) => void;
  onQueueChanged?: (ev: QueueChangedEvent) => void;
  onBrowserHandoff?: (ev: BrowserHandoffEvent) => void;
  onOpenAddDialog?: () => void;
}

class RdxApi {
  private async call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    if (!isTauriRuntime()) {
      throw new Error('Desktop backend is unavailable outside the Tauri window.');
    }
    const response = await invoke<CommandResponse<T>>(command, args);
    if (!response.success) {
      throw new Error(response.error || 'Unknown backend error');
    }
    return response.data as T;
  }

  async createDownload(request: CreateDownloadRequest): Promise<Download> {
    return this.call<Download>('create_download', { request });
  }

  async getDownloads(): Promise<Download[]> {
    return this.call<Download[]>('get_downloads');
  }

  async getDownloadDetails(id: string): Promise<Download> {
    return this.call<Download>('get_download_details', { id });
  }

  async pauseDownload(id: string): Promise<void> {
    await this.call<null>('pause_download', { id });
  }

  async resumeDownload(id: string): Promise<void> {
    await this.call<null>('resume_download', { id });
  }

  async cancelDownload(id: string, deletePartial: boolean): Promise<void> {
    await this.call<null>('cancel_download', { id, deletePartial });
  }

  async retryDownload(id: string): Promise<void> {
    await this.call<null>('retry_download', { id });
  }

  async removeDownload(id: string, deleteFile: boolean): Promise<void> {
    await this.call<null>('remove_download', { id, deleteFile });
  }

  async reorderQueue(orderedIds: string[]): Promise<void> {
    await this.call<null>('reorder_queue', { orderedIds });
  }

  async setGlobalSpeedLimit(limitBytesPerSec: number | null): Promise<void> {
    await this.call<null>('set_global_speed_limit', { limitBytesPerSec });
  }

  async setDownloadSpeedLimit(id: string, limitBytesPerSec: number | null): Promise<void> {
    await this.call<null>('set_download_speed_limit', { id, limitBytesPerSec });
  }

  async getSettings(): Promise<AppConfig> {
    return this.call<AppConfig>('get_settings');
  }

  async updateSettings(config: AppConfig): Promise<AppConfig> {
    return this.call<AppConfig>('update_settings', { config });
  }

  async openDownloadFolder(id: string): Promise<void> {
    await this.call<null>('open_download_folder', { id });
  }

  async getBrowserBridgeStatus(): Promise<BrowserBridgeStatus> {
    return this.call<BrowserBridgeStatus>('get_browser_bridge_status');
  }

  async reregisterBrowserBridge(): Promise<BrowserBridgeStatus> {
    return this.call<BrowserBridgeStatus>('reregister_browser_bridge');
  }

  async subscribeEvents(handlers: RdxEventHandlers): Promise<() => void> {
    if (!isTauriRuntime()) {
      return () => {};
    }

    const unlisteners: UnlistenFn[] = [];
    if (handlers.onCreated) {
      const cb = handlers.onCreated;
      unlisteners.push(await listen<DownloadCreatedEvent>('rdx://download-created', (e) => cb(e.payload)));
    }
    if (handlers.onStateChanged) {
      const cb = handlers.onStateChanged;
      unlisteners.push(
        await listen<DownloadStateChangedEvent>('rdx://download-state-changed', (e) => cb(e.payload))
      );
    }
    if (handlers.onProgress) {
      const cb = handlers.onProgress;
      unlisteners.push(
        await listen<DownloadProgressEvent>('rdx://download-progress', (e) => cb(e.payload))
      );
    }
    if (handlers.onCompleted) {
      const cb = handlers.onCompleted;
      unlisteners.push(
        await listen<DownloadCompletedEvent>('rdx://download-completed', (e) => cb(e.payload))
      );
    }
    if (handlers.onFailed) {
      const cb = handlers.onFailed;
      unlisteners.push(
        await listen<DownloadFailedEvent>('rdx://download-failed', (e) => cb(e.payload))
      );
    }
    if (handlers.onQueueChanged) {
      const cb = handlers.onQueueChanged;
      unlisteners.push(
        await listen<QueueChangedEvent>('rdx://queue-changed', (e) => cb(e.payload))
      );
    }
    if (handlers.onBrowserHandoff) {
      const cb = handlers.onBrowserHandoff;
      unlisteners.push(
        await listen<BrowserHandoffEvent>('rdx://browser-handoff', (e) => cb(e.payload))
      );
    }
    if (handlers.onOpenAddDialog) {
      const cb = handlers.onOpenAddDialog;
      unlisteners.push(
        await listen('rdx://open-add-dialog', () => cb())
      );
    }

    return () => {
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  }
}

export const api = new RdxApi();
