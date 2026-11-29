const NATIVE_HOST = 'com.rdx.bridge';
const CONTEXT_MENU_ID = 'rdx-download-link';
const MAX_MEDIA_PER_TAB = 15;

// Restricted streaming / DRM-protected hosts where adaptive encrypted streams must not be bypassed.
const RESTRICTED_STREAMING_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'googlevideo.com',
  'netflix.com',
  'www.netflix.com',
  'spotify.com',
  'open.spotify.com',
]);

const DIRECT_MEDIA_MIME_PREFIXES = [
  'video/mp4',
  'video/webm',
  'video/x-matroska',
  'video/quicktime',
  'audio/mpeg',
  'audio/mp4',
  'audio/flac',
  'audio/ogg',
  'audio/wav',
  'audio/webm',
];

const DIRECT_MEDIA_EXTENSIONS = new Set([
  '.mp4',
  '.webm',
  '.mkv',
  '.mov',
  '.mp3',
  '.m4a',
  '.flac',
  '.ogg',
  '.wav',
]);

const DEFAULT_SETTINGS = {
  interceptDownloads: true,
  detectDirectMedia: true,
};

async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored };
}

function isHttpUrl(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function isRestrictedHost(rawUrl) {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    if (RESTRICTED_STREAMING_HOSTS.has(host)) return true;
    return host.endsWith('.googlevideo.com') || host.endsWith('.youtube.com');
  } catch {
    return false;
  }
}

function sendToNativeHost(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendNativeMessage(NATIVE_HOST, payload, (response) => {
      if (chrome.runtime.lastError) {
        resolve({
          ok: false,
          error: chrome.runtime.lastError.message || 'Native host unavailable',
        });
        return;
      }
      resolve(response || { ok: false, error: 'Empty response from RDX bridge' });
    });
  });
}

async function handoffToRdx({ url, filename, referrerOrigin }) {
  if (!isHttpUrl(url)) {
    return { ok: false, error: 'Only HTTP and HTTPS URLs are supported' };
  }
  return sendToNativeHost({
    type: 'enqueue_download',
    url,
    filename: filename || null,
    referrer_origin: referrerOrigin || null,
  });
}

// Install / startup: register context menu
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: CONTEXT_MENU_ID,
    title: 'Download with RDX',
    contexts: ['link', 'video', 'audio'],
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID) return;
  const targetUrl = info.linkUrl || info.srcUrl;
  if (!targetUrl || !isHttpUrl(targetUrl)) return;

  let referrerOrigin = null;
  if (tab && tab.url && isHttpUrl(tab.url)) {
    referrerOrigin = new URL(tab.url).origin;
  }
  await handoffToRdx({ url: targetUrl, referrerOrigin });
});

// Intercept standard browser downloads and hand off to RDX
chrome.downloads.onCreated.addListener(async (item) => {
  const settings = await getSettings();
  if (!settings.interceptDownloads) return;

  const targetUrl = item.finalUrl || item.url;
  if (!isHttpUrl(targetUrl)) return;
  if (isRestrictedHost(targetUrl)) return;

  // Avoid stealing tiny data/extension artifacts or already cancelled items
  if (item.state && item.state !== 'in_progress') return;

  let referrerOrigin = null;
  if (item.referrer && isHttpUrl(item.referrer)) {
    referrerOrigin = new URL(item.referrer).origin;
  } else if (isHttpUrl(targetUrl)) {
    referrerOrigin = new URL(targetUrl).origin;
  }

  let filenameHint = null;
  if (item.filename) {
    const parts = item.filename.split(/[/\\]/);
    filenameHint = parts[parts.length - 1] || null;
  }

  const resp = await handoffToRdx({
    url: targetUrl,
    filename: filenameHint,
    referrerOrigin,
  });

  // Cancel browser duplicate ONLY if RDX accepted the handoff cleanly
  if (resp && resp.ok) {
    try {
      await chrome.downloads.cancel(item.id);
      await chrome.downloads.erase({ id: item.id });
    } catch {
      // Ignore if already finished
    }
  }
});

// Detect direct non-DRM, non-segmented media files per tab (opt-in)
chrome.webRequest.onHeadersReceived.addListener(
  async (details) => {
    if (details.tabId < 0) return;
    if (details.statusCode !== 200 && details.statusCode !== 206) return;
    if (!isHttpUrl(details.url) || isRestrictedHost(details.url)) return;

    const settings = await getSettings();
    if (!settings.detectDirectMedia) return;

    // Inspect initiator / page origin too
    if (details.initiator && isRestrictedHost(details.initiator)) return;

    const headers = details.responseHeaders || [];
    const getHeader = (name) => {
      const h = headers.find((x) => x.name && x.name.toLowerCase() === name);
      return h ? h.value || '' : '';
    };

    const contentType = getHeader('content-type').split(';')[0].trim().toLowerCase();
    const contentLength = parseInt(getHeader('content-length'), 10);

    // Skip streaming playlists (HLS/DASH) and tiny fragments
    if (
      contentType.includes('mpegurl') ||
      contentType.includes('dash+xml') ||
      details.url.toLowerCase().includes('.m3u8') ||
      details.url.toLowerCase().includes('.mpd')
    ) {
      return;
    }

    const pathname = new URL(details.url).pathname.toLowerCase();
    const hasMediaExt = Array.from(DIRECT_MEDIA_EXTENSIONS).some((ext) =>
      pathname.endsWith(ext)
    );
    const hasMediaMime = DIRECT_MEDIA_MIME_PREFIXES.some((prefix) =>
      contentType.startsWith(prefix)
    );

    if (!hasMediaMime && !hasMediaExt) return;
    if (!Number.isNaN(contentLength) && contentLength > 0 && contentLength < 256 * 1024) {
      return;
    }

    const key = `tab_media_${details.tabId}`;
    const existingObj = await chrome.storage.session.get(key);
    const list = Array.isArray(existingObj[key]) ? existingObj[key] : [];

    // Deduplicate by URL without query params
    const baseUrl = details.url.split('?')[0];
    if (list.some((entry) => entry.baseUrl === baseUrl)) return;

    const seg = pathname.split('/').pop() || 'media';
    const next = [
      {
        url: details.url,
        baseUrl,
        filename: seg,
        contentType: contentType || 'media',
        sizeBytes: Number.isNaN(contentLength) ? null : contentLength,
        origin: details.initiator && isHttpUrl(details.initiator)
          ? new URL(details.initiator).origin
          : new URL(details.url).origin,
        detectedAt: Date.now(),
      },
      ...list,
    ].slice(0, MAX_MEDIA_PER_TAB);

    await chrome.storage.session.set({ [key]: next });
  },
  { urls: ['http://*/*', 'https://*/*'] },
  ['responseHeaders']
);

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove(`tab_media_${tabId}`);
});

// Message bridge for popup UI
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;

  if (msg.type === 'ping') {
    sendToNativeHost({ type: 'ping' }).then(sendResponse);
    return true;
  }

  if (msg.type === 'enqueue') {
    handoffToRdx({
      url: msg.url,
      filename: msg.filename || null,
      referrerOrigin: msg.referrerOrigin || null,
    }).then(sendResponse);
    return true;
  }

  if (msg.type === 'get_tab_media') {
    const key = `tab_media_${msg.tabId}`;
    chrome.storage.session.get(key).then((res) => {
      sendResponse({ items: Array.isArray(res[key]) ? res[key] : [] });
    });
    return true;
  }

  return false;
});
