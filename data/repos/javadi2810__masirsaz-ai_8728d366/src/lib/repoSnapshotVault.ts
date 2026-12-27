import type { CommitChangedFile } from '../types';
import {
  deleteMeta,
  deleteRepoFiles,
  getFileRecord,
  getMeta,
  saveFileRecord,
  setMeta,
} from './idb';

export interface BrowserRepoSnapshotMeta {
  id: string;
  url: string;
  owner: string;
  repo: string;
  mode?: 'git' | 'github_api' | 'local_scratch';
  isLocalScratch?: boolean;
  branch?: string;
  headSha?: string;
  lastSyncedAt?: string;
  lastEditedAt?: string;
  commits?: Array<{ hash: string; fullHash?: string; date: string; message: string }>;
  latestCommitFiles?: CommitChangedFile[];
  filePaths: string[];
  totalBytes: number;
  truncated?: boolean;
  savedAt: string;
}

const SNAPSHOT_META_PREFIX = 'repo_snapshot_meta:';
const MAX_RESTORE_CHUNK_BYTES = 1_800_000;

const inFlightCaptures = new Map<string, Promise<boolean>>();
const inFlightRestores = new Map<string, Promise<boolean>>();

function makeSnapshotMetaKey(repoId: string): string {
  return `${SNAPSHOT_META_PREFIX}${repoId}`;
}

export async function hasRepoSnapshot(repoId: string): Promise<boolean> {
  if (!repoId) return false;
  try {
    const meta = await getMeta<BrowserRepoSnapshotMeta>(makeSnapshotMetaKey(repoId));
    return Boolean(meta && Array.isArray(meta.filePaths) && meta.filePaths.length > 0);
  } catch {
    return false;
  }
}

/**
 * Saves a complete text snapshot of the cloned/edited repository into browser IndexedDB
 * so server restarts or Vercel serverless cold-starts can restore it without pulling from GitHub.
 */
export function captureAndSaveRepoSnapshot(repoId: string): Promise<boolean> {
  if (!repoId) return Promise.resolve(false);
  const existing = inFlightCaptures.get(repoId);
  if (existing) return existing;

  const task = (async () => {
    try {
      const res = await fetch(`/api/repos/${encodeURIComponent(repoId)}/snapshot`, {
        method: 'GET',
        cache: 'no-store',
      });
      if (!res.ok) return false;
      const data = (await res.json()) as {
        meta?: Omit<BrowserRepoSnapshotMeta, 'filePaths' | 'totalBytes' | 'savedAt'>;
        files?: Array<{ path: string; content: string }>;
        totalBytes?: number;
        truncated?: boolean;
      };
      if (!data.meta || !Array.isArray(data.files)) return false;

      // Remove stale records first so deleted files are never restored later
      await deleteRepoFiles(repoId);

      const filePaths: string[] = [];
      for (const file of data.files) {
        if (!file || typeof file.path !== 'string' || typeof file.content !== 'string') continue;
        await saveFileRecord(repoId, file.path, file.content);
        filePaths.push(file.path);
      }

      const storedMeta: BrowserRepoSnapshotMeta = {
        ...data.meta,
        id: repoId,
        filePaths,
        totalBytes: typeof data.totalBytes === 'number' ? data.totalBytes : 0,
        truncated: Boolean(data.truncated),
        savedAt: new Date().toISOString(),
      };
      await setMeta(makeSnapshotMetaKey(repoId), storedMeta);
      return true;
    } catch (err) {
      console.warn('[repoSnapshotVault] snapshot capture skipped:', err);
      return false;
    } finally {
      inFlightCaptures.delete(repoId);
    }
  })();

  inFlightCaptures.set(repoId, task);
  return task;
}

export async function ensureRepoSnapshotSaved(repoId: string): Promise<void> {
  if (!repoId) return;
  const alreadySaved = await hasRepoSnapshot(repoId);
  if (!alreadySaved) {
    void captureAndSaveRepoSnapshot(repoId);
  }
}

/**
 * Updates a single edited or newly created file in the browser snapshot vault immediately
 * so local edits survive server restarts or serverless cold starts even before any Pull.
 */
export async function updateSnapshotFile(
  repoId: string,
  filePath: string,
  content: string
): Promise<void> {
  if (!repoId || !filePath || typeof content !== 'string') return;
  const normalized = filePath.replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!normalized) return;

  try {
    await saveFileRecord(repoId, normalized, content);
    const key = makeSnapshotMetaKey(repoId);
    const meta = await getMeta<BrowserRepoSnapshotMeta>(key);
    const now = new Date().toISOString();
    if (meta) {
      const nextPaths = meta.filePaths.includes(normalized)
        ? meta.filePaths
        : [...meta.filePaths, normalized];
      await setMeta(key, {
        ...meta,
        filePaths: nextPaths,
        lastEditedAt: now,
        savedAt: now,
      });
    } else {
      await setMeta(key, {
        id: repoId,
        url: '',
        owner: '',
        repo: repoId,
        filePaths: [normalized],
        totalBytes: content.length,
        lastEditedAt: now,
        savedAt: now,
      } satisfies BrowserRepoSnapshotMeta);
    }
  } catch (err) {
    console.warn('[repoSnapshotVault] single-file update skipped:', err);
  }
}

export async function deleteRepoSnapshot(repoId: string): Promise<void> {
  if (!repoId) return;
  try {
    await deleteMeta(makeSnapshotMetaKey(repoId));
    await deleteRepoFiles(repoId);
  } catch (err) {
    console.warn('[repoSnapshotVault] delete snapshot failed:', err);
  }
}

/**
 * Restores a missing repository (plus every saved local edit) from browser IndexedDB
 * back onto the current server instance in safe chunks under Vercel's request size cap.
 * Never pulls from GitHub.
 */
export function restoreRepoSnapshotToServer(repoId: string): Promise<boolean> {
  if (!repoId) return Promise.resolve(false);
  const existing = inFlightRestores.get(repoId);
  if (existing) return existing;

  const task = (async () => {
    try {
      const meta = await getMeta<BrowserRepoSnapshotMeta>(makeSnapshotMetaKey(repoId));
      if (!meta || !Array.isArray(meta.filePaths) || meta.filePaths.length === 0) {
        return false;
      }

      const files: Array<{ path: string; content: string }> = [];
      for (const relPath of meta.filePaths) {
        const rec = await getFileRecord(repoId, relPath);
        if (rec && typeof rec.content === 'string') {
          files.push({ path: relPath, content: rec.content });
        }
      }
      if (files.length === 0) {
        return false;
      }

      // Split into ~1.8MB JSON chunks so even large projects stay safely under Vercel's 4.5MB limit.
      const chunks: Array<Array<{ path: string; content: string }>> = [];
      let currentChunk: Array<{ path: string; content: string }> = [];
      let currentBytes = 0;

      for (const file of files) {
        const estimated = file.path.length + file.content.length + 64;
        if (currentChunk.length > 0 && currentBytes + estimated > MAX_RESTORE_CHUNK_BYTES) {
          chunks.push(currentChunk);
          currentChunk = [];
          currentBytes = 0;
        }
        currentChunk.push(file);
        currentBytes += estimated;
      }
      if (currentChunk.length > 0) {
        chunks.push(currentChunk);
      }

      for (let i = 0; i < chunks.length; i += 1) {
        const res = await fetch(`/api/repos/${encodeURIComponent(repoId)}/restore-snapshot`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            meta: i === 0 ? meta : undefined,
            files: chunks[i],
            append: i > 0,
            onlyIfMissing: i === 0,
          }),
        });
        if (!res.ok) return false;
        const result = (await res.json().catch(() => ({}))) as {
          restored?: boolean;
          alreadyExists?: boolean;
        };
        if (i === 0 && result.alreadyExists) {
          return true;
        }
      }

      return true;
    } catch (err) {
      console.warn('[repoSnapshotVault] restore snapshot failed:', err);
      return false;
    } finally {
      inFlightRestores.delete(repoId);
    }
  })();

  inFlightRestores.set(repoId, task);
  return task;
}

export function isRepoMissingErrorPayload(status: number, data: unknown): boolean {
  if (status !== 404 && status !== 400 && status !== 410) return false;
  if (!data || typeof data !== 'object') return false;
  const obj = data as { repoMissing?: boolean; code?: string; error?: string };
  if (obj.repoMissing === true || obj.code === 'REPO_MISSING_ON_DISK') return true;
  const msg = String(obj.error || '');
  return (
    msg.includes('روی سرور یافت نشد') ||
    msg.includes('روی دیسک موقت سرور یافت نشد') ||
    msg.includes('ریپازیتوری یافت نشد') ||
    msg.includes('ENOENT')
  );
}
