function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, i);
  return `${val.toFixed(val >= 10 ? 1 : 2)} ${units[i]}`;
}

function isRestrictedPage(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (
      host === 'youtube.com' ||
      host.endsWith('.youtube.com') ||
      host === 'youtu.be' ||
      host.includes('netflix.com') ||
      host.includes('spotify.com')
    );
  } catch {
    return false;
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  const statusEl = document.getElementById('bridge-status');
  const interceptToggle = document.getElementById('intercept-toggle');
  const mediaToggle = document.getElementById('media-toggle');
  const manualForm = document.getElementById('manual-form');
  const manualUrl = document.getElementById('manual-url');
  const feedbackEl = document.getElementById('feedback');
  const mediaListEl = document.getElementById('media-list');
  const mediaEmptyEl = document.getElementById('media-empty');
  const restrictedNoteEl = document.getElementById('restricted-note');

  // Load settings
  const stored = await chrome.storage.sync.get({
    interceptDownloads: true,
    detectDirectMedia: true,
  });
  interceptToggle.checked = stored.interceptDownloads;
  mediaToggle.checked = stored.detectDirectMedia;

  interceptToggle.addEventListener('change', () => {
    chrome.storage.sync.set({ interceptDownloads: interceptToggle.checked });
  });
  mediaToggle.addEventListener('change', () => {
    chrome.storage.sync.set({ detectDirectMedia: mediaToggle.checked });
  });

  // Ping native host
  chrome.runtime.sendMessage({ type: 'ping' }, (resp) => {
    if (resp && resp.ok) {
      statusEl.textContent = resp.desktop_running
        ? 'Connected to RDX'
        : 'Bridge ready (RDX closed)';
      statusEl.className = 'badge ok';
    } else {
      statusEl.textContent = 'Bridge not registered';
      statusEl.className = 'badge err';
      feedbackEl.textContent = resp && resp.error ? resp.error : 'Run scripts/install-native-host.ps1';
    }
  });

  // Current tab media
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let tabOrigin = null;
  if (activeTab && activeTab.url) {
    try {
      tabOrigin = new URL(activeTab.url).origin;
    } catch {
      tabOrigin = null;
    }
    if (isRestrictedPage(activeTab.url)) {
      restrictedNoteEl.classList.remove('hidden');
    }
  }

  if (activeTab && activeTab.id >= 0) {
    chrome.runtime.sendMessage({ type: 'get_tab_media', tabId: activeTab.id }, (res) => {
      const items = (res && res.items) || [];
      if (items.length === 0) {
        mediaEmptyEl.classList.remove('hidden');
        return;
      }
      mediaEmptyEl.classList.add('hidden');
      for (const item of items) {
        const li = document.createElement('li');
        li.className = 'media-item';

        const info = document.createElement('div');
        info.className = 'media-info';

        const name = document.createElement('div');
        name.className = 'media-name';
        name.textContent = item.filename;
        name.title = item.url;

        const meta = document.createElement('div');
        meta.className = 'media-meta';
        meta.textContent = [item.contentType, formatBytes(item.sizeBytes)]
          .filter(Boolean)
          .join(' · ');

        info.appendChild(name);
        info.appendChild(meta);

        const btn = document.createElement('button');
        btn.className = 'media-btn';
        btn.textContent = 'Download';
        btn.addEventListener('click', () => {
          btn.disabled = true;
          btn.textContent = 'Sending…';
          chrome.runtime.sendMessage(
            {
              type: 'enqueue',
              url: item.url,
              filename: item.filename,
              referrerOrigin: item.origin || tabOrigin,
            },
            (resp) => {
              if (resp && resp.ok) {
                btn.textContent = 'Sent';
                feedbackEl.textContent = resp.auto_started
                  ? 'Started in RDX'
                  : 'Waiting for confirmation in RDX';
              } else {
                btn.disabled = false;
                btn.textContent = 'Retry';
                feedbackEl.textContent = (resp && resp.error) || 'Failed to hand off';
              }
            }
          );
        });

        li.appendChild(info);
        li.appendChild(btn);
        mediaListEl.appendChild(li);
      }
    });
  }

  // Manual URL form
  manualForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const url = manualUrl.value.trim();
    if (!url) return;
    feedbackEl.textContent = 'Sending to RDX…';
    chrome.runtime.sendMessage(
      { type: 'enqueue', url, referrerOrigin: tabOrigin },
      (resp) => {
        if (resp && resp.ok) {
          manualUrl.value = '';
          feedbackEl.textContent = resp.auto_started
            ? 'Download started in RDX.'
            : 'Opened confirmation dialog in RDX.';
        } else {
          feedbackEl.textContent = (resp && resp.error) || 'Handoff failed.';
        }
      }
    );
  });
});
