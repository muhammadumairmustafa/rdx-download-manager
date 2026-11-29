import assert from 'node:assert/strict';
import test from 'node:test';
import {
  categoryLabel,
  extractDomain,
  formatBytes,
  formatEta,
  formatProgress,
  formatSpeed,
  progressRatio,
  redactUrl,
  stateLabel,
  truncateFilename,
} from '../src/utils/format.ts';

test('formatBytes formats zero, bytes, KB, MB, GB', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(1024), '1.00 KB');
  assert.equal(formatBytes(15 * 1024 * 1024), '15.0 MB');
});

test('formatSpeed hides non-positive speed', () => {
  assert.equal(formatSpeed(0), '—');
  assert.equal(formatSpeed(-10), '—');
  assert.equal(formatSpeed(2048), '2.00 KB/s');
});

test('formatEta formats durations and hides null/zero', () => {
  assert.equal(formatEta(null), '—');
  assert.equal(formatEta(0), '—');
  assert.equal(formatEta(45), '45s');
  assert.equal(formatEta(125), '2m 5s');
  assert.equal(formatEta(3665), '1h 1m');
});

test('formatProgress and progressRatio handle unknown total safely', () => {
  assert.equal(formatProgress(500, null), null);
  assert.equal(progressRatio(500, null), null);
  assert.equal(formatProgress(500, 1000), '50.0%');
  assert.equal(progressRatio(500, 1000), 0.5);
});

test('truncateFilename preserves file extension', () => {
  assert.equal(truncateFilename('short.zip', 40), 'short.zip');
  const truncated = truncateFilename('very-long-archive-name-with-lots-of-characters.tar.gz', 25);
  assert.ok(truncated.endsWith('.gz'));
  assert.ok(truncated.length <= 25);
});

test('stateLabel maps known states', () => {
  assert.equal(stateLabel('downloading'), 'Downloading');
  assert.equal(stateLabel('probing'), 'Probing…');
  assert.equal(stateLabel('completed'), 'Completed');
});

test('extractDomain, redactUrl, and categoryLabel handle real URLs safely', () => {
  assert.equal(extractDomain('https://releases.ubuntu.com/24.04/ubuntu.iso'), 'releases.ubuntu.com');
  assert.equal(
    redactUrl('https://user:secret@example.com/file.zip?token=abc'),
    'https://REDACTED@example.com/file.zip?REDACTED'
  );
  assert.equal(categoryLabel('software'), 'Software');
});
