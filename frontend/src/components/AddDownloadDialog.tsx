import { useState, useRef, useEffect } from 'react';
import { ChevronDown, ChevronRight, Link as LinkIcon, ShieldCheck } from 'lucide-react';
import type { CollisionPolicy, CreateDownloadRequest } from '../types';
import { Button, Input, Modal } from './ui';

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      setError('Please enter an HTTP or HTTPS URL');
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
    <Modal
      open={open}
      title={handoffOrigin ? 'Confirm Browser Download' : 'Add Download'}
      subtitle={
        handoffOrigin
          ? `Handed off from ${handoffOrigin}`
          : 'Probe server capabilities and queue an HTTP/HTTPS transfer'
      }
      onClose={onClose}
      maxWidthClass="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="p-5 flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="download-url"
            className="text-[12px] font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            Source URL
          </label>
          <Input
            ref={inputRef}
            id="download-url"
            type="url"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setError(null);
            }}
            leftIcon={<LinkIcon size={13} strokeWidth={1.75} />}
            hasError={Boolean(error)}
            placeholder="https://example.com/archive.tar.gz"
            autoComplete="off"
            spellCheck={false}
          />
          {error && (
            <p className="text-[11.5px]" style={{ color: 'var(--status-failed)' }}>
              {error}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="download-filename"
              className="text-[12px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              Filename <span style={{ color: 'var(--text-tertiary)' }}>(optional)</span>
            </label>
            <Input
              id="download-filename"
              type="text"
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
              placeholder="Auto-detected"
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="download-collision"
              className="text-[12px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              If File Exists
            </label>
            <select
              id="download-collision"
              value={collisionPolicy}
              onChange={(e) => setCollisionPolicy(e.target.value as CollisionPolicy)}
              className="h-8 px-2.5 rounded-[var(--radius-md)] text-[12.5px] outline-none cursor-pointer"
              style={{
                background: 'var(--bg-sunken)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="rename">Auto-rename (-1, -2)</option>
              <option value="ask">Stop & report collision</option>
              <option value="overwrite">Overwrite existing file</option>
              <option value="cancel">Cancel transfer</option>
            </select>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="download-dest"
            className="text-[12px] font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            Destination Folder
          </label>
          <Input
            id="download-dest"
            type="text"
            mono
            value={destinationDir}
            onChange={(e) => setDestinationDir(e.target.value)}
            placeholder="Default downloads directory"
            autoComplete="off"
            spellCheck={false}
          />
        </div>

        {handoffOrigin && (
          <label
            className="flex items-start gap-2.5 p-3 rounded-[var(--radius-md)] text-[12px] cursor-pointer"
            style={{
              background: 'var(--bg-sunken)',
              border: '1px solid var(--border)',
              color: 'var(--text-secondary)',
            }}
          >
            <input
              type="checkbox"
              className="mt-0.5"
              checked={trustOrigin}
              onChange={(e) => setTrustOrigin(e.target.checked)}
            />
            <span>
              Trust future downloads from{' '}
              <code
                className="font-mono text-[11px]"
                style={{ color: 'var(--text-primary)' }}
              >
                {handoffOrigin}
              </code>{' '}
              so browser handoffs auto-start without asking.
            </span>
          </label>
        )}

        <div>
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="inline-flex items-center gap-1.5 text-[12px] font-medium cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            {showAdvanced ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <span>Engine & Verification Options</span>
          </button>

          {showAdvanced && (
            <div
              className="mt-2.5 p-3.5 rounded-[var(--radius-md)] flex flex-col gap-3"
              style={{
                background: 'var(--bg-sunken)',
                border: '1px solid var(--border)',
              }}
            >
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="add-connections"
                  className="text-[12px]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Max Connections
                </label>
                <div className="flex items-center gap-2.5">
                  <input
                    id="add-connections"
                    type="range"
                    min={1}
                    max={16}
                    value={connections}
                    onChange={(e) => setConnections(parseInt(e.target.value, 10))}
                    className="w-28"
                  />
                  <span className="w-6 text-right font-mono tabular-nums text-[12px]">
                    {connections}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="add-speed-limit"
                  className="text-[12px]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Speed Limit (KB/s)
                </label>
                <Input
                  id="add-speed-limit"
                  type="number"
                  min={0}
                  value={speedLimitKb}
                  onChange={(e) => setSpeedLimitKb(e.target.value)}
                  placeholder="Unlimited"
                  className="w-32 text-right tabular-nums"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="add-sha256"
                  className="inline-flex items-center gap-1.5 text-[12px]"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <ShieldCheck size={13} />
                  Expected SHA-256 Digest (optional)
                </label>
                <Input
                  id="add-sha256"
                  type="text"
                  mono
                  value={expectedSha256}
                  onChange={(e) => setExpectedSha256(e.target.value)}
                  placeholder="64-character hex digest"
                  spellCheck={false}
                  autoComplete="off"
                />
              </div>
            </div>
          )}
        </div>

        <div
          className="flex items-center justify-end gap-2 pt-3 border-t"
          style={{ borderColor: 'var(--border)' }}
        >
          <Button variant="ghost" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" size="md" type="submit" loading={submitting}>
            {submitting ? 'Starting…' : 'Start Download'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
