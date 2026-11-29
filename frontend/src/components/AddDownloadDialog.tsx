import { useState, useRef, useEffect } from 'react';
import { ChevronDown, ChevronRight, Link as LinkIcon, X } from 'lucide-react';
import type { CollisionPolicy, CreateDownloadRequest } from '../types';

interface AddDownloadDialogProps {
  open: boolean;
  defaultDir?: string;
  defaultConnections?: number;
  initialUrl?: string;
  initialFilename?: string;
  handoffOrigin?: string | null;
  onClose: () => void;
  onSubmit: (request: CreateDownloadRequest, trustOrigin?: string) => Promise<void>;
}

export function AddDownloadDialog({
  open,
  defaultDir = '',
  defaultConnections = 4,
  initialUrl = '',
  initialFilename = '',
  handoffOrigin = null,
  onClose,
  onSubmit,
}: AddDownloadDialogProps) {
  const [url, setUrl] = useState('');
  const [filename, setFilename] = useState('');
  const [destinationDir, setDestinationDir] = useState('');
  const [trustOrigin, setTrustOrigin] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [connections, setConnections] = useState(defaultConnections);
  const [speedLimitKb, setSpeedLimitKb] = useState('');
  const [expectedSha256, setExpectedSha256] = useState('');
  const [collisionPolicy, setCollisionPolicy] = useState<CollisionPolicy>('rename');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setUrl(initialUrl);
      setFilename(initialFilename);
      setDestinationDir(defaultDir);
      setTrustOrigin(false);
      setConnections(defaultConnections);
      setSpeedLimitKb('');
      setExpectedSha256('');
      setCollisionPolicy('rename');
      setShowAdvanced(false);
      setSubmitting(false);
      setError(null);
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open, defaultDir, defaultConnections, initialUrl, initialFilename]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      setError('Please enter a URL');
      return;
    }

    try {
      const parsed = new URL(trimmedUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        setError('Only HTTP and HTTPS URLs are supported');
        return;
      }
    } catch {
      setError('Please enter a valid HTTP or HTTPS URL');
      return;
    }

    const sha = expectedSha256.trim();
    if (sha && !/^[a-fA-F0-9]{64}$/.test(sha)) {
      setError('Expected SHA-256 must be a 64-character hex digest');
      return;
    }

    const kb = parseInt(speedLimitKb.trim(), 10);
    const speedLimitBytes = !isNaN(kb) && kb > 0 ? kb * 1024 : undefined;

    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(
        {
          url: trimmedUrl,
          destination_dir: destinationDir.trim() || undefined,
          filename: filename.trim() || undefined,
          connection_count: connections,
          speed_limit_bytes_per_sec: speedLimitBytes,
          expected_sha256: sha || undefined,
          collision_policy: collisionPolicy,
        },
        trustOrigin && handoffOrigin ? handoffOrigin : undefined
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create download');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0, 0, 0, 0.35)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Add download"
    >
      <div
        className="w-full max-w-md rounded-[var(--radius-lg)] overflow-hidden"
        style={{
          background: 'var(--bg-overlay)',
          boxShadow: 'var(--shadow-lg)',
          border: '1px solid var(--border)',
        }}
      >
        <div
          className="flex items-center justify-between px-5 py-3 border-b"
          style={{ borderColor: 'var(--border)' }}
        >
          <h2
            className="font-semibold"
            style={{ fontSize: '14px', color: 'var(--text-primary)' }}
          >
            Add Download
          </h2>
          <button
            onClick={onClose}
            className="p-1 rounded-[var(--radius-sm)] transition-colors cursor-pointer"
            style={{ color: 'var(--text-tertiary)' }}
            aria-label="Close dialog"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 flex flex-col gap-3.5">
          {/* URL */}
          <div className="flex flex-col gap-1">
            <label
              htmlFor="download-url"
              className="text-[12px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              URL
            </label>
            <div className="relative">
              <LinkIcon
                size={14}
                strokeWidth={1.5}
                className="absolute left-3 top-1/2 -translate-y-1/2"
                style={{ color: 'var(--text-tertiary)' }}
              />
              <input
                ref={inputRef}
                id="download-url"
                type="url"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                  setError(null);
                }}
                placeholder="https://example.com/archive.zip"
                className="w-full pl-9 pr-3 py-2 rounded-[var(--radius-md)] text-[13px] outline-none"
                style={{
                  background: 'var(--bg-sunken)',
                  border: `1px solid ${error ? 'var(--status-failed)' : 'var(--border)'}`,
                  color: 'var(--text-primary)',
                }}
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            {error && (
              <p className="text-[11px]" style={{ color: 'var(--status-failed)' }}>
                {error}
              </p>
            )}
          </div>

          {/* Filename */}
          <div className="flex flex-col gap-1">
            <label
              htmlFor="download-filename"
              className="text-[12px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              Filename <span style={{ color: 'var(--text-tertiary)' }}>(optional)</span>
            </label>
            <input
              id="download-filename"
              type="text"
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
              placeholder="Auto-detected from server"
              className="w-full px-3 py-1.5 rounded-[var(--radius-md)] text-[13px] outline-none"
              style={{
                background: 'var(--bg-sunken)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          {/* Destination folder */}
          <div className="flex flex-col gap-1">
            <label
              htmlFor="download-dest"
              className="text-[12px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              Destination Folder
            </label>
            <input
              id="download-dest"
              type="text"
              value={destinationDir}
              onChange={(e) => setDestinationDir(e.target.value)}
              placeholder="Default downloads directory"
              className="w-full px-3 py-1.5 rounded-[var(--radius-md)] text-[12px] font-mono outline-none"
              style={{
                background: 'var(--bg-sunken)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          {/* Advanced disclosure */}
          <div>
            <button
              type="button"
              onClick={() => setShowAdvanced(!showAdvanced)}
              className="flex items-center gap-1 text-[12px] font-medium cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              {showAdvanced ? (
                <ChevronDown size={14} strokeWidth={1.75} />
              ) : (
                <ChevronRight size={14} strokeWidth={1.75} />
              )}
              Advanced Options
            </button>

            {showAdvanced && (
              <div
                className="mt-2.5 p-3 rounded-[var(--radius-md)] border flex flex-col gap-3"
                style={{
                  background: 'var(--bg-sunken)',
                  borderColor: 'var(--border)',
                }}
              >
                <div className="flex items-center justify-between gap-3">
                  <label
                    htmlFor="adv-conns"
                    className="text-[12px]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Connections (1–16)
                  </label>
                  <input
                    id="adv-conns"
                    type="number"
                    min={1}
                    max={16}
                    value={connections}
                    onChange={(e) =>
                      setConnections(Math.max(1, Math.min(16, Number(e.target.value) || 1)))
                    }
                    className="w-20 px-2 py-1 rounded-[var(--radius-sm)] text-[12px] tabular-nums outline-none"
                    style={{
                      background: 'var(--bg-raised)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <label
                    htmlFor="adv-limit"
                    className="text-[12px]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Speed Limit (KB/s)
                  </label>
                  <input
                    id="adv-limit"
                    type="number"
                    min={0}
                    value={speedLimitKb}
                    onChange={(e) => setSpeedLimitKb(e.target.value)}
                    placeholder="Unlimited"
                    className="w-28 px-2 py-1 rounded-[var(--radius-sm)] text-[12px] tabular-nums outline-none"
                    style={{
                      background: 'var(--bg-raised)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <label
                    htmlFor="adv-collision"
                    className="text-[12px]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    If File Exists
                  </label>
                  <select
                    id="adv-collision"
                    value={collisionPolicy}
                    onChange={(e) => setCollisionPolicy(e.target.value as CollisionPolicy)}
                    className="px-2 py-1 rounded-[var(--radius-sm)] text-[12px] outline-none"
                    style={{
                      background: 'var(--bg-raised)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="rename">Auto-rename</option>
                    <option value="ask">Fail / ask</option>
                    <option value="overwrite">Overwrite</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="adv-sha"
                    className="text-[12px]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Expected SHA-256 (optional)
                  </label>
                  <input
                    id="adv-sha"
                    type="text"
                    value={expectedSha256}
                    onChange={(e) => setExpectedSha256(e.target.value)}
                    placeholder="64-char hex digest"
                    className="w-full px-2 py-1 rounded-[var(--radius-sm)] text-[11px] font-mono outline-none"
                    style={{
                      background: 'var(--bg-raised)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-primary)',
                    }}
                    spellCheck={false}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Browser handoff origin trust option */}
          {handoffOrigin && (
            <label
              className="flex items-center gap-2 text-[12px] cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <input
                type="checkbox"
                checked={trustOrigin}
                onChange={(e) => setTrustOrigin(e.target.checked)}
              />
              <span>
                Always start future downloads from{' '}
                <code className="font-mono text-[11px]">{handoffOrigin}</code> without prompting
              </span>
            </label>
          )}

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 mt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-[var(--radius-md)] text-[13px] font-medium cursor-pointer"
              style={{
                background: 'var(--bg-sunken)',
                color: 'var(--text-secondary)',
                border: '1px solid var(--border)',
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-1.5 rounded-[var(--radius-md)] text-[13px] font-medium cursor-pointer disabled:opacity-60"
              style={{
                background: 'var(--accent)',
                color: 'var(--text-inverse)',
              }}
            >
              {submitting ? 'Adding…' : 'Download'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
