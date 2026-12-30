import type {
  AISettings,
  AISuggestedIdea,
  AITaskProfile,
  ChatArtifact,
  ChatAttachment,
  ChatMessage,
  EditorSkillItem,
  IdeaEvaluation,
  IdeaItem,
  IssueItem,
  PriorityLevel,
  ProjectAudit,
  ProjectCritique,
  ProjectReview,
  ProjectRoadmap,
  RepoSummary,
  StageItem,
  SyncReport,
  TreeEntry,
} from '../types';
import {
  getImagePoolEntries,
  getPoolEntriesForProfile,
  hasExplicitImageKeysInPool,
  isActiveKeyImageOnly,
  resolveEffectiveMultiMode,
  sanitizeApiKey,
  validateHeaderSafeToken,
} from './aiKeyConfig';
import { normalizeGitHubRepoUrl } from './githubUrl';
import {
  captureAndSaveRepoSnapshot,
  deleteRepoSnapshot,
  ensureRepoSnapshotSaved,
  isRepoMissingErrorPayload,
  restoreRepoSnapshotToServer,
  updateSnapshotFile,
} from './repoSnapshotVault';

function serializeHistoryForApi(
  history: Array<{ role: 'user' | 'assistant'; content: string; attachments?: ChatAttachment[] }>
) {
  const len = history.length;
  return history.map((m, idx) => {
    const keepPayloads = idx >= len - 3;
    return {
      role: m.role,
      content: m.content,
      attachments:
        m.attachments && m.attachments.length > 0 && keepPayloads
          ? m.attachments
              .filter((a) => (a.kind === 'text' ? Boolean(a.textContent) : Boolean(a.data)))
              .map((a) => ({
                name: a.name,
                mimeType: a.mimeType,
                kind: a.kind,
                data: a.data,
                textContent: a.textContent,
              }))
          : undefined,
    };
  });
}

function buildAIHeaders(
  settings: AISettings,
  defaultProfile: AITaskProfile = 'simple'
): Record<string, string> {
  const effectiveProfile = settings.activeTaskProfile || defaultProfile;
  const effectiveMode = resolveEffectiveMultiMode(settings, effectiveProfile);
  const activeIsImageOnly = effectiveProfile !== 'image' && isActiveKeyImageOnly(settings);
  const effectiveProvider = activeIsImageOnly ? 'server_gemini' : settings.provider;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-ai-provider': effectiveProvider,
    'x-ai-multi-mode': effectiveMode,
    'x-ai-task-profile': effectiveProfile,
  };
  if (effectiveProvider !== 'server_gemini') {
    const keyErr = validateHeaderSafeToken(settings.apiKey, 'کلید API');
    if (keyErr) throw new Error(keyErr);
    const cleanedKey = sanitizeApiKey(settings.apiKey);
    if (cleanedKey) {
      headers['x-ai-api-key'] = cleanedKey;
    }
  }
  const cleanedGh = sanitizeApiKey(settings.githubToken);
  if (cleanedGh && !validateHeaderSafeToken(cleanedGh, 'توکن گیت‌هاب')) {
    headers['x-github-token'] = cleanedGh;
  }
  return headers;
}

function buildRepoHeaders(settings: AISettings): {
  headers: Record<string, string>;
  skippedInvalidToken: boolean;
} {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const cleanedGh = sanitizeApiKey(settings.githubToken);
  if (!cleanedGh) {
    return { headers, skippedInvalidToken: false };
  }
  const ghErr = validateHeaderSafeToken(cleanedGh, 'توکن گیت‌هاب');
  if (ghErr) {
    // Do not block public repository clone/pull when a corrupted token is stored locally
    return { headers, skippedInvalidToken: true };
  }
  headers['x-github-token'] = cleanedGh;
  return { headers, skippedInvalidToken: false };
}

function mapPoolEntryToBody(entry: NonNullable<AISettings['keyPool']>[number]) {
  return {
    id: entry.id,
    label: entry.label,
    provider: entry.provider,
    apiKey: sanitizeApiKey(entry.apiKey),
    model: entry.model.trim() || undefined,
    baseUrl: entry.baseUrl.trim() || undefined,
    ...(Array.isArray(entry.discoveredModels) && entry.discoveredModels.length > 0
      ? { discoveredModels: entry.discoveredModels.slice(0, 500) }
      : {}),
    ...(Array.isArray(entry.freeModels) && entry.freeModels.length > 0
      ? { freeModels: entry.freeModels.slice(0, 200) }
      : {}),
    useForSimple: entry.useForSimple !== false,
    useForCoding: entry.useForCoding !== false,
    ...(entry.useForReview !== undefined ? { useForReview: entry.useForReview } : {}),
    ...(entry.useForChat !== undefined ? { useForChat: entry.useForChat } : {}),
    ...(entry.useForRoadmap !== undefined ? { useForRoadmap: entry.useForRoadmap } : {}),
    ...(entry.useForImage !== undefined ? { useForImage: entry.useForImage } : {}),
  };
}

function buildAIConfigBody(
  settings: AISettings,
  defaultProfile: AITaskProfile = 'simple'
) {
  const effectiveProfile = settings.activeTaskProfile || defaultProfile;
  const effectiveMode = resolveEffectiveMultiMode(settings, effectiveProfile);
  const keyPool = getPoolEntriesForProfile(settings, effectiveProfile).map(mapPoolEntryToBody);
  const hasExplicitImageKeys = hasExplicitImageKeysInPool(settings);
  // Always include the dedicated image pool so every AI endpoint can both
  // (a) block image-only keys from text/chat calls and (b) invoke them whenever an image is needed.
  const imagePoolEntries = getImagePoolEntries(settings).map(mapPoolEntryToBody);
  const activeIsImageOnly = effectiveProfile !== 'image' && isActiveKeyImageOnly(settings);
  const effectiveProvider = activeIsImageOnly ? 'server_gemini' : settings.provider;

  const cleanedActiveKey =
    effectiveProvider !== 'server_gemini' ? sanitizeApiKey(settings.apiKey) : '';

  return {
    provider: effectiveProvider,
    model: activeIsImageOnly ? undefined : settings.model.trim() || undefined,
    baseUrl: activeIsImageOnly ? undefined : settings.baseUrl.trim() || undefined,
    ...(cleanedActiveKey ? { apiKey: cleanedActiveKey } : {}),
    multiModelMode: effectiveMode,
    taskProfile: effectiveProfile,
    ...(settings.parallelKeyCount !== undefined
      ? { parallelKeyCount: settings.parallelKeyCount }
      : {}),
    keyPool,
    ...(imagePoolEntries.length > 0 ? { imageKeyPool: imagePoolEntries } : {}),
    hasExplicitImageKeys,
  };
}

export function isAbortError(err: unknown): boolean {
  if (!err) return false;
  if (typeof DOMException !== 'undefined' && err instanceof DOMException) {
    return err.name === 'AbortError';
  }
  if (err instanceof Error) {
    return err.name === 'AbortError';
  }
  return false;
}

function makeAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('Request aborted by user', 'AbortError');
  }
  const err = new Error('Request aborted by user');
  err.name = 'AbortError';
  return err;
}

function formatClientNetworkError(err: unknown): Error {
  if (isAbortError(err)) {
    return new Error('زمان ارتباط با سرور به پایان رسید. اتصال اینترنت گوشی را بررسی کنید و دوباره تلاش کنید.');
  }
  const msg = err instanceof Error ? err.message : String(err || '');
  const lower = msg.toLowerCase();
  if (
    lower.includes('failed to fetch') ||
    lower.includes('load failed') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed')
  ) {
    return new Error(
      'ارتباط مرورگر با سرور قطع شد. اگر صفحه از قبل باز بوده یا اینترنت/VPN ناپایدار است، صفحه را رفرش کنید و دوباره امتحان کنید.'
    );
  }
  return err instanceof Error ? err : new Error('خطای غیرمنتظره در ارتباط با سرور.');
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const externalSignal = init.signal ?? undefined;
  if (externalSignal?.aborted) {
    throw makeAbortError();
  }
  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (externalSignal?.aborted && !timedOut) {
      throw makeAbortError();
    }
    throw formatClientNetworkError(err);
  } finally {
    window.clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Runs a repo-aware API request and, if the server lost its ephemeral disk copy
 * (e.g. after restart or Vercel cold start), transparently restores the repo and
 * all local edits from browser IndexedDB and retries once — never pulling from GitHub.
 */
async function fetchWithRepoRestore(
  repoId: string | undefined,
  url: string,
  init: RequestInit = {},
  timeoutMs?: number
): Promise<Response> {
  const doRequest = () =>
    timeoutMs ? fetchWithTimeout(url, init, timeoutMs) : fetch(url, init);

  let res = await doRequest();
  if (init.signal?.aborted) {
    throw makeAbortError();
  }
  if (!repoId || res.ok) return res;
  if (res.status !== 404 && res.status !== 400 && res.status !== 410) return res;

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) return res;

  const cloned = res.clone();
  const errPayload = await cloned.json().catch(() => null);
  if (!isRepoMissingErrorPayload(res.status, errPayload)) {
    return res;
  }

  const restored = await restoreRepoSnapshotToServer(repoId);
  if (!restored) return res;
  if (init.signal?.aborted) {
    throw makeAbortError();
  }

  res = await doRequest();
  return res;
}

function extractFilenameFromHeader(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const match = header.match(/filename\*?=(?:UTF-8''|")?([^";\r\n]+)/i);
  if (match && match[1]) {
    try {
      return decodeURIComponent(match[1].replace(/"/g, '').trim()) || fallback;
    } catch {
      return match[1].replace(/"/g, '').trim() || fallback;
    }
  }
  return fallback;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);
}

async function parseResponse<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    if (!data.error && (res.status === 502 || res.status === 503 || res.status === 504)) {
      throw new Error(
        `سرور موقتاً پاسخ نداد (${res.status}). چند ثانیه صبر کنید و دوباره امتحان کنید.`
      );
    }
    throw new Error(data.error || `خطای سرور (${res.status})`);
  }
  return data;
}

async function readKeepAliveJsonResponse<T>(
  res: Response,
  signal?: AbortSignal
): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/x-ndjson') || !res.body) {
    return parseResponse<T>(res);
  }
  if (!res.ok) {
    return parseResponse<T>(res);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let resultData: T | undefined;
  let hasResult = false;

  const handleLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line) return;
    let parsed: { type?: string; data?: T; error?: string };
    try {
      parsed = JSON.parse(line) as { type?: string; data?: T; error?: string };
    } catch {
      return;
    }
    if (parsed.type === 'error') {
      throw new Error(parsed.error || 'خطا در پردازش درخواست در سرور.');
    }
    if (parsed.type === 'result') {
      resultData = parsed.data as T;
      hasResult = true;
    }
  };

  try {
    while (true) {
      if (signal?.aborted) {
        try {
          await reader.cancel();
        } catch {
          // Ignore stream cancel errors
        }
        throw makeAbortError();
      }
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newlineIdx = buffer.indexOf('\n');
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx);
        buffer = buffer.slice(newlineIdx + 1);
        handleLine(line);
        newlineIdx = buffer.indexOf('\n');
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      handleLine(buffer);
    }
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) {
      throw makeAbortError();
    }
    throw formatClientNetworkError(err);
  } finally {
    reader.releaseLock();
  }

  if (!hasResult) {
    if (signal?.aborted) {
      throw makeAbortError();
    }
    throw new Error(
      'ارتباط با سرور قبل از تکمیل پاسخ قطع شد. دوباره امتحان کنید.'
    );
  }
  return resultData as T;
}

export async function fetchHealth(): Promise<{ ok: boolean; hasServerGeminiKey: boolean }> {
  const res = await fetch('/api/health');
  return parseResponse(res);
}

export async function fetchClonedRepos(): Promise<{ repos: RepoSummary[] }> {
  const res = await fetch('/api/repos');
  return parseResponse(res);
}

export async function createScratchWorkspaceApi(params: {
  name: string;
  template?: 'blank' | 'static-html';
}): Promise<{ repo: RepoSummary }> {
  const res = await fetch('/api/repos/scratch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    cache: 'no-store',
  });
  const data = await parseResponse<{ repo: RepoSummary }>(res);
  if (data.repo?.id) {
    void captureAndSaveRepoSnapshot(data.repo.id);
  }
  return data;
}

export async function cloneRepoApi(
  url: string,
  settings: AISettings,
  opts?: { confirmOverwriteLocalChanges?: boolean }
): Promise<{
  repo: RepoSummary;
  action: 'cloned' | 'pulled';
  tokenIgnored?: boolean;
  discardedLocalChanges?: boolean;
}> {
  const normalizedUrl = normalizeGitHubRepoUrl(url);
  const { headers, skippedInvalidToken } = buildRepoHeaders(settings);
  const res = await fetchWithTimeout(
    '/api/repos/clone',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        url: normalizedUrl,
        confirmOverwriteLocalChanges: opts?.confirmOverwriteLocalChanges === true,
      }),
      cache: 'no-store',
    },
    90_000
  );
  if (res.status === 409) {
    const conflict = (await res.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
      repoId?: string;
      modifiedFiles?: import('../types').CommitChangedFile[];
    };
    if (conflict.code === 'LOCAL_CHANGES_PRESENT') {
      throw new PullBlockedByLocalChangesError(
        conflict.error || 'تغییرات محلی وجود دارد و قبل از کلون/Pull باید تأیید شود.',
        conflict.repoId || '',
        Array.isArray(conflict.modifiedFiles) ? conflict.modifiedFiles : []
      );
    }
  }
  const data = await parseResponse<{
    repo: RepoSummary;
    action: 'cloned' | 'pulled';
    tokenIgnored?: boolean;
    discardedLocalChanges?: boolean;
  }>(res);
  if (data.repo?.id) {
    void captureAndSaveRepoSnapshot(data.repo.id);
  }
  return {
    ...data,
    tokenIgnored: Boolean(data.tokenIgnored || skippedInvalidToken),
  };
}

export class PullBlockedByLocalChangesError extends Error {
  readonly code = 'LOCAL_CHANGES_PRESENT' as const;
  readonly repoId: string;
  readonly modifiedFiles: import('../types').CommitChangedFile[];

  constructor(
    message: string,
    repoId: string,
    modifiedFiles: import('../types').CommitChangedFile[]
  ) {
    super(message);
    this.name = 'PullBlockedByLocalChangesError';
    this.repoId = repoId;
    this.modifiedFiles = modifiedFiles;
  }
}

export async function pullRepoApi(
  repoId: string,
  settings: AISettings,
  opts?: { confirmOverwriteLocalChanges?: boolean }
): Promise<{ repo: RepoSummary; tokenIgnored?: boolean; discardedLocalChanges?: boolean }> {
  const { headers, skippedInvalidToken } = buildRepoHeaders(settings);
  const res = await fetchWithRepoRestore(
    repoId,
    `/api/repos/${encodeURIComponent(repoId)}/pull`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        confirmOverwriteLocalChanges: opts?.confirmOverwriteLocalChanges === true,
      }),
      cache: 'no-store',
    },
    60_000
  );
  if (res.status === 409) {
    const conflict = (await res.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
      modifiedFiles?: import('../types').CommitChangedFile[];
    };
    if (conflict.code === 'LOCAL_CHANGES_PRESENT') {
      throw new PullBlockedByLocalChangesError(
        conflict.error || 'تغییرات محلی وجود دارد و قبل از Pull باید تأیید شود.',
        repoId,
        Array.isArray(conflict.modifiedFiles) ? conflict.modifiedFiles : []
      );
    }
  }
  const data = await parseResponse<{
    repo: RepoSummary;
    tokenIgnored?: boolean;
    discardedLocalChanges?: boolean;
  }>(res);
  if (data.repo?.id) {
    void captureAndSaveRepoSnapshot(data.repo.id);
  }
  return {
    ...data,
    tokenIgnored: Boolean(data.tokenIgnored || skippedInvalidToken),
  };
}

export async function fetchRepoTreeApi(repoId: string): Promise<{
  tree: TreeEntry[];
  latestCommitChanges?: import('../types').CommitChangedFile[];
  latestCommitHash?: string;
}> {
  const res = await fetchWithRepoRestore(repoId, `/api/repos/${encodeURIComponent(repoId)}/tree`);
  const data = await parseResponse<{
    tree: TreeEntry[];
    latestCommitChanges?: import('../types').CommitChangedFile[];
    latestCommitHash?: string;
  }>(res);
  void ensureRepoSnapshotSaved(repoId);
  return data;
}

export type EditorFileKind = 'text' | 'image' | 'svg' | 'pdf' | 'audio' | 'video' | 'binary';

export interface RepoFilePayload {
  path: string;
  content: string;
  truncated: boolean;
  size: number;
  kind?: EditorFileKind;
  mimeType?: string;
  ext?: string;
  rawUrl?: string;
  downloadUrl?: string;
  hexPreview?: string;
}

export async function fetchRepoFileApi(
  repoId: string,
  filePath: string
): Promise<{ file: RepoFilePayload }> {
  const res = await fetchWithRepoRestore(
    repoId,
    `/api/repos/${encodeURIComponent(repoId)}/file?path=${encodeURIComponent(filePath)}`
  );
  return parseResponse(res);
}

export async function fetchRepoFileUniversalApi(
  repoId: string,
  filePath: string
): Promise<{ file: RepoFilePayload }> {
  const res = await fetchWithRepoRestore(
    repoId,
    `/api/repos/${encodeURIComponent(repoId)}/file?path=${encodeURIComponent(filePath)}&allowBinary=1`,
    { cache: 'no-store' }
  );
  return parseResponse(res);
}

export interface PreviewCheckItem {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface PreviewDetection {
  framework: 'static-html' | 'vite' | 'nextjs' | 'react-cra' | 'express-node' | 'unknown';
  frameworkLabel: string;
  recommendedMode: 'static' | 'dev_server' | 'none';
  staticRoot: string | null;
  hasPackageJson: boolean;
  hasNodeModules: boolean;
  hasEnvExample: boolean;
  scripts: Record<string, string>;
  canRunDevServer: boolean;
  canRunBuild: boolean;
}

export interface PreviewSnapshot {
  repoId: string;
  status: 'idle' | 'installing' | 'building' | 'starting' | 'running' | 'error' | 'stopped';
  mode: 'static' | 'dev_server' | 'none';
  framework: PreviewDetection['framework'];
  frameworkLabel: string;
  previewUrl: string | null;
  port: number | null;
  logs: string[];
  error: string | null;
  startedAt: string | null;
  detection: PreviewDetection;
  checks: PreviewCheckItem[];
}

export async function fetchRepoPreviewApi(repoId: string): Promise<{ preview: PreviewSnapshot }> {
  const res = await fetchWithRepoRestore(
    repoId,
    `/api/repos/${encodeURIComponent(repoId)}/preview`,
    { cache: 'no-store' }
  );
  return parseResponse(res);
}

export async function controlRepoPreviewApi(
  repoId: string,
  action: 'start' | 'stop' | 'check' | 'repair' | 'build',
  mode?: 'static' | 'dev_server'
): Promise<{ preview: PreviewSnapshot }> {
  const res = await fetchWithRepoRestore(
    repoId,
    `/api/repos/${encodeURIComponent(repoId)}/preview`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, mode }),
    }
  );
  return parseResponse(res);
}

export async function saveRepoFileApi(
  repoId: string,
  filePath: string,
  content: string
): Promise<{ saved: { path: string; size: number; savedAt: string } }> {
  const res = await fetchWithRepoRestore(
    repoId,
    `/api/repos/${encodeURIComponent(repoId)}/file`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: filePath, content }),
    }
  );
  const data = await parseResponse<{ saved: { path: string; size: number; savedAt: string } }>(res);
  void updateSnapshotFile(repoId, data.saved?.path || filePath, content);
  return data;
}

export async function fetchRepoChangesApi(repoId: string): Promise<{
  modifiedFiles: import('../types').CommitChangedFile[];
  headHash?: string;
  isGitRepo: boolean;
}> {
  const res = await fetchWithRepoRestore(
    repoId,
    `/api/repos/${encodeURIComponent(repoId)}/diff`,
    { cache: 'no-store' }
  );
  return parseResponse(res);
}

export async function fetchRepoDiffApi(
  repoId: string,
  filePath: string
): Promise<{
  diff: {
    path: string;
    original: string;
    current: string;
    isNew: boolean;
    hasChanges: boolean;
    diff: string;
  };
}> {
  const res = await fetchWithRepoRestore(
    repoId,
    `/api/repos/${encodeURIComponent(repoId)}/diff?path=${encodeURIComponent(filePath)}`,
    { cache: 'no-store' }
  );
  return parseResponse(res);
}

export async function revertRepoFileApi(
  repoId: string,
  filePath: string
): Promise<{ path: string; content: string; reverted: boolean }> {
  const res = await fetchWithRepoRestore(
    repoId,
    `/api/repos/${encodeURIComponent(repoId)}/revert`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: filePath }),
    }
  );
  const data = await parseResponse<{ path: string; content: string; reverted: boolean }>(res);
  if (typeof data.content === 'string') {
    void updateSnapshotFile(repoId, data.path || filePath, data.content);
  }
  return data;
}

export interface CommitWithFilesItem {
  hash: string;
  fullHash: string;
  date: string;
  message: string;
  isHead: boolean;
  files: import('../types').CommitChangedFile[];
}

export async function fetchRepoCommitsWithFilesApi(
  repoId: string,
  limit = 3
): Promise<{ commits: CommitWithFilesItem[] }> {
  const res = await fetchWithRepoRestore(
    repoId,
    `/api/repos/${encodeURIComponent(repoId)}/commits?limit=${encodeURIComponent(String(limit))}`,
    { cache: 'no-store' }
  );
  return parseResponse(res);
}

export function getCommitFileDownloadUrl(repoId: string, hash: string, filePath: string): string {
  return `/api/repos/${encodeURIComponent(repoId)}/commit-file?hash=${encodeURIComponent(hash)}&path=${encodeURIComponent(filePath)}&download=1`;
}

export function getCommitArchiveDownloadUrl(repoId: string, hash: string): string {
  return `/api/repos/${encodeURIComponent(repoId)}/commit-archive?hash=${encodeURIComponent(hash)}`;
}

export function getRepoDownloadZipUrl(
  repoId: string,
  opts?: { flat?: boolean }
): string {
  const base = `/api/repos/${encodeURIComponent(repoId)}/download`;
  return opts?.flat ? `${base}?flat=1` : base;
}

export async function downloadRepoZipApi(
  repoId: string,
  opts?: { flat?: boolean }
): Promise<void> {
  const url = getRepoDownloadZipUrl(repoId, opts);
  const res = await fetchWithRepoRestore(repoId, url, { method: 'GET', cache: 'no-store' }, 90_000);
  if (!res.ok) {
    await parseResponse(res);
    return;
  }
  const blob = await res.blob();
  const filename = extractFilenameFromHeader(
    res.headers.get('content-disposition'),
    `${repoId}-edited.zip`
  );
  triggerBlobDownload(blob, filename);
}

export async function downloadCommitArchiveApi(
  repoId: string,
  hash: string,
  settings?: AISettings
): Promise<void> {
  const headers: Record<string, string> = {};
  if (settings?.githubToken) {
    const cleanedGh = sanitizeApiKey(settings.githubToken);
    if (cleanedGh && !validateHeaderSafeToken(cleanedGh, 'توکن گیت‌هاب')) {
      headers['x-github-token'] = cleanedGh;
    }
  }
  const url = getCommitArchiveDownloadUrl(repoId, hash);
  const res = await fetchWithRepoRestore(
    repoId,
    url,
    { method: 'GET', headers, cache: 'no-store' },
    90_000
  );
  if (!res.ok) {
    await parseResponse(res);
    return;
  }
  const blob = await res.blob();
  const filename = extractFilenameFromHeader(
    res.headers.get('content-disposition'),
    `${repoId}-${hash.slice(0, 7)}.zip`
  );
  triggerBlobDownload(blob, filename);
}

export async function downloadCommitFileApi(
  repoId: string,
  hash: string,
  filePath: string,
  settings?: AISettings
): Promise<void> {
  const headers: Record<string, string> = {};
  if (settings?.githubToken) {
    const cleanedGh = sanitizeApiKey(settings.githubToken);
    if (cleanedGh && !validateHeaderSafeToken(cleanedGh, 'توکن گیت‌هاب')) {
      headers['x-github-token'] = cleanedGh;
    }
  }
  const url = getCommitFileDownloadUrl(repoId, hash, filePath);
  const res = await fetchWithRepoRestore(
    repoId,
    url,
    { method: 'GET', headers, cache: 'no-store' },
    60_000
  );
  if (!res.ok) {
    await parseResponse(res);
    return;
  }
  const blob = await res.blob();
  const baseName = filePath.split('/').pop() || 'file';
  const filename = extractFilenameFromHeader(res.headers.get('content-disposition'), baseName);
  triggerBlobDownload(blob, filename);
}

export interface CodeEditorProposedEdit {
  path: string;
  summary: string;
  content: string;
}

export interface CodeEditorProposedDelete {
  path: string;
  reason?: string;
}

export interface AIAttemptTrace {
  label: string;
  ok: boolean;
  reason?: string;
}

export type CodeEditorPipelineMode =
  | 'multi_ai_council'
  | 'single_ai_refined'
  | 'single_ai_direct';

export type CodeEditorSpeedMode = 'fast' | 'deep' | 'council';

export interface CodeEditorGeneratedImage {
  path: string;
  prompt: string;
  aspectRatio: string;
  alt?: string;
  mimeType: string;
  size: number;
  rawUrl: string;
}

export async function runCodeEditorApi(params: {
  settings: AISettings;
  projectName: string;
  mainGoal?: string;
  repoId?: string;
  activeFilePath?: string;
  activeFileContent?: string;
  activeFolderPath?: string;
  activeFolderFiles?: string[];
  includeActiveFile?: boolean;
  deepReview?: boolean;
  speedMode?: CodeEditorSpeedMode;
  openFiles?: string[];
  roadmap?: ProjectRoadmap;
  ideaItems?: IdeaItem[];
  review?: ProjectReview;
  editorSkills?: EditorSkillItem[];
  roadmapPrompt?: string;
  history: Array<{ role: 'user' | 'assistant'; content: string; attachments?: ChatAttachment[] }>;
  signal?: AbortSignal;
}): Promise<{
  reply: string;
  edits: CodeEditorProposedEdit[];
  deletes?: CodeEditorProposedDelete[];
  generatedImages?: CodeEditorGeneratedImage[];
  imageErrors?: Array<{ path: string; error: string }>;
  referencedFiles: string[];
  activeSkills?: string[];
  modelsUsed?: string[];
  attempts?: AIAttemptTrace[];
  pipelineMode?: CodeEditorPipelineMode;
  draftCount?: number;
}> {
  const clientTimeoutMs = 300_000;
  const res = await fetchWithRepoRestore(
    params.repoId,
    '/api/ai/code-editor',
    {
      method: 'POST',
      signal: params.signal,
      headers: {
        ...buildAIHeaders(params.settings, 'coding'),
        'x-stream-keepalive': '1',
      },
      body: JSON.stringify({
        aiConfig: buildAIConfigBody(params.settings, 'coding'),
        projectName: params.projectName,
        mainGoal: params.mainGoal || '',
        repoId: params.repoId,
        activeFilePath: params.activeFilePath || '',
        activeFileContent: params.activeFileContent || '',
        activeFolderPath: params.activeFolderPath || '',
        activeFolderFiles: Array.isArray(params.activeFolderFiles)
          ? params.activeFolderFiles.slice(0, 250)
          : [],
        includeActiveFile: params.includeActiveFile !== false,
        deepReview: params.deepReview !== false,
        speedMode: params.speedMode,
        openFiles: params.openFiles || [],
        roadmap: params.roadmap || null,
        ideaItems: params.ideaItems || [],
        review: stripReviewForMonetizationContext(params.review),
        editorSkills: Array.isArray(params.editorSkills) ? params.editorSkills.slice(0, 60) : [],
        roadmapPrompt: params.roadmapPrompt || '',
        history: params.history.slice(-40).map((m) => ({
          role: m.role,
          content: m.content,
          ...(m.attachments && m.attachments.length > 0 ? { attachments: m.attachments } : {}),
        })),
      }),
    },
    clientTimeoutMs
  );
  return readKeepAliveJsonResponse(res, params.signal);
}

export interface TestAIConnectionResponse {
  ok: boolean;
  reply: string;
  provider?: string;
  modelUsed?: string;
  baseUrlUsed?: string;
  discoveredModels?: string[];
  freeModels?: string[];
  totalModelsCount?: number;
}

export interface AIConnectionTestClientError extends Error {
  suggestedModels?: string[];
  discoveredModels?: string[];
  freeModels?: string[];
  totalModelsCount?: number;
  baseUrlUsed?: string;
}

export async function testAIConnectionApi(
  settings: AISettings
): Promise<TestAIConnectionResponse> {
  const testSettings: AISettings = {
    ...settings,
    keyPool: [],
    multiModelMode: 'failover',
  };
  const res = await fetch('/api/ai/test', {
    method: 'POST',
    headers: buildAIHeaders(testSettings),
    body: JSON.stringify({ aiConfig: buildAIConfigBody(testSettings) }),
  });
  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as {
      error?: string;
      suggestedModels?: unknown;
      discoveredModels?: unknown;
      freeModels?: unknown;
      totalModelsCount?: unknown;
      baseUrlUsed?: unknown;
    };
    const err = new Error(
      payload?.error || `خطا در ارتباط با سرور (${res.status})`
    ) as AIConnectionTestClientError;
    if (Array.isArray(payload?.suggestedModels)) {
      err.suggestedModels = payload.suggestedModels.filter(
        (m): m is string => typeof m === 'string' && Boolean(m.trim())
      );
    }
    if (Array.isArray(payload?.discoveredModels)) {
      err.discoveredModels = payload.discoveredModels.filter(
        (m): m is string => typeof m === 'string' && Boolean(m.trim())
      );
    }
    if (Array.isArray(payload?.freeModels)) {
      err.freeModels = payload.freeModels.filter(
        (m): m is string => typeof m === 'string' && Boolean(m.trim())
      );
    }
    if (typeof payload?.totalModelsCount === 'number' && Number.isFinite(payload.totalModelsCount)) {
      err.totalModelsCount = payload.totalModelsCount;
    }
    if (typeof payload?.baseUrlUsed === 'string' && payload.baseUrlUsed.trim()) {
      err.baseUrlUsed = payload.baseUrlUsed.trim();
    }
    throw err;
  }
  return res.json();
}

export async function syncProviderModelsApi(
  settings: AISettings
): Promise<{
  ok: true;
  baseUrlUsed: string;
  models: string[];
  freeModels: string[];
  totalCount: number;
}> {
  const syncSettings: AISettings = {
    ...settings,
    keyPool: [],
    multiModelMode: 'failover',
  };
  const res = await fetch('/api/ai/models', {
    method: 'POST',
    headers: buildAIHeaders(syncSettings),
    body: JSON.stringify({ aiConfig: buildAIConfigBody(syncSettings) }),
  });
  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload?.error || `خطا در دریافت فهرست مدل‌ها (${res.status})`);
  }
  return res.json();
}

export interface PruneModelsResponse {
  ok: true;
  baseUrlUsed: string;
  testedCount: number;
  workingModels: string[];
  rateLimitedModels: string[];
  removedModels: Array<{ id: string; statusCode?: number; reason: string }>;
  allFailed: boolean;
  primaryError?: string;
}

export async function pruneProviderModelsApi(
  settings: AISettings,
  models?: string[]
): Promise<PruneModelsResponse> {
  const pruneSettings: AISettings = {
    ...settings,
    keyPool: [],
    multiModelMode: 'failover',
  };
  const res = await fetch('/api/ai/prune-models', {
    method: 'POST',
    headers: buildAIHeaders(pruneSettings),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(pruneSettings),
      ...(Array.isArray(models) && models.length > 0 ? { models } : {}),
    }),
  });
  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload?.error || `خطا در تست و پاکسازی مدل‌ها (${res.status})`);
  }
  return res.json();
}

export async function generateRoadmapApi(params: {
  settings: AISettings;
  projectName: string;
  mainGoal?: string;
  ideas: string;
  goals?: import('../types').GoalItem[];
  ideaItems?: IdeaItem[];
  goalChatHistory?: Array<{ role: 'user' | 'assistant'; content: string }>;
  ideasChatHistory?: Array<{ role: 'user' | 'assistant'; content: string }>;
  editorSkills?: EditorSkillItem[];
  repoId?: string;
  mode: 'create' | 'update';
  currentRoadmap?: ProjectRoadmap;
  review?: import('../types').ProjectReview | null;
  designReviews?: Record<string, import('../types').ComponentDesignReview>;
}): Promise<{
  roadmap: Omit<ProjectRoadmap, 'updatedAt'>;
  referencedFiles: string[];
  modelsUsed?: string[];
}> {
  const res = await fetchWithRepoRestore(params.repoId, '/api/ai/generate-roadmap', {
    method: 'POST',
    headers: buildAIHeaders(params.settings, 'roadmap'),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(params.settings, 'roadmap'),
      projectName: params.projectName,
      mainGoal: params.mainGoal || '',
      ideas: params.ideas,
      goals: params.goals || [],
      ideaItems: params.ideaItems || [],
      goalChatHistory: Array.isArray(params.goalChatHistory)
        ? params.goalChatHistory.slice(-18).map((m) => ({ role: m.role, content: m.content }))
        : [],
      ideasChatHistory: Array.isArray(params.ideasChatHistory)
        ? params.ideasChatHistory.slice(-16).map((m) => ({ role: m.role, content: m.content }))
        : [],
      editorSkills: Array.isArray(params.editorSkills) ? params.editorSkills.slice(0, 60) : [],
      repoId: params.repoId,
      mode: params.mode,
      currentRoadmap: params.currentRoadmap,
      review: params.review || null,
      monetization: params.review?.monetization || null,
      backendAnalysis: params.review?.backendAnalysis || null,
      designReviews: params.designReviews
        ? Object.fromEntries(
            Object.entries(params.designReviews).map(([k, v]) => [
              k,
              {
                filePath: v.filePath,
                mode: v.mode,
                score: v.score,
                summary: v.summary,
                styleIssues: v.styleIssues,
              },
            ])
          )
        : null,
    }),
  });
  return parseResponse(res);
}

export async function linkIdeasToRoadmapApi(params: {
  settings: AISettings;
  projectName: string;
  ideaItems: IdeaItem[];
  roadmap: ProjectRoadmap;
}): Promise<{
  links: Record<string, { relatedIdeaIds: string[]; relatedIdeaNumbers: number[] }>;
  linkedStageCount: number;
  missingIdeaNumbers: number[];
}> {
  const res = await fetch('/api/ai/link-ideas-roadmap', {
    method: 'POST',
    headers: buildAIHeaders(params.settings, 'roadmap'),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(params.settings, 'roadmap'),
      projectName: params.projectName,
      ideaItems: params.ideaItems,
      roadmap: params.roadmap,
    }),
  });
  return parseResponse(res);
}

export async function brainstormIdeaApi(params: {
  settings: AISettings;
  projectName: string;
  ideas: string;
  goals?: import('../types').GoalItem[];
  ideaItems: IdeaItem[];
  roadmap: ProjectRoadmap;
  review?: ProjectReview;
  repoMeta?: RepoSummary;
  repoId?: string;
  history: Array<{ role: 'user' | 'assistant'; content: string; attachments?: ChatAttachment[] }>;
}): Promise<{
  reply: string;
  evaluation: IdeaEvaluation;
  referencedFiles: string[];
}> {
  const res = await fetchWithRepoRestore(params.repoId, '/api/ai/brainstorm-idea', {
    method: 'POST',
    headers: buildAIHeaders(params.settings, 'roadmap'),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(params.settings, 'roadmap'),
      projectName: params.projectName,
      ideas: params.ideas,
      goals: params.goals || [],
      ideaItems: params.ideaItems,
      roadmap: params.roadmap,
      review: params.review,
      repoMeta: params.repoMeta,
      repoId: params.repoId,
      history: serializeHistoryForApi(params.history),
    }),
  });
  return parseResponse(res);
}

export async function refineIdeaApi(params: {
  settings: AISettings;
  projectName: string;
  repoId?: string;
  repoMeta?: RepoSummary;
  ideas: string;
  goals?: import('../types').GoalItem[];
  ideaItems?: IdeaItem[];
  roadmap?: ProjectRoadmap;
  review?: ProjectReview;
  idea: IdeaItem;
  history: Array<{ role: 'user' | 'assistant'; content: string; attachments?: ChatAttachment[] }>;
}): Promise<{
  reply: string;
  shouldUpdate: boolean;
  updatedIdea: {
    title: string;
    description: string;
    priority: PriorityLevel;
    targetFiles: string[];
    commitMessage: string;
    prompt: string;
  } | null;
  referencedFiles: string[];
}> {
  const res = await fetchWithRepoRestore(params.repoId, '/api/ai/refine-idea', {
    method: 'POST',
    headers: buildAIHeaders(params.settings, 'roadmap'),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(params.settings, 'roadmap'),
      projectName: params.projectName,
      repoId: params.repoId,
      repoMeta: params.repoMeta,
      ideas: params.ideas,
      goals: params.goals || [],
      ideaItems: (params.ideaItems || []).map((i) => ({
        id: i.id,
        number: i.number,
        title: i.title,
        description: i.description,
        priority: i.priority,
        status: i.status,
        prompt: i.prompt,
        targetFiles: i.targetFiles,
        commitMessage: i.commitMessage,
      })),
      roadmap: params.roadmap,
      review: params.review,
      idea: {
        id: params.idea.id,
        number: params.idea.number,
        title: params.idea.title,
        description: params.idea.description,
        priority: params.idea.priority,
        status: params.idea.status,
        prompt: params.idea.prompt,
        targetFiles: params.idea.targetFiles,
        commitMessage: params.idea.commitMessage,
      },
      history: serializeHistoryForApi(params.history),
    }),
  });
  return parseResponse(res);
}

export async function reviewProjectApi(params: {
  settings: AISettings;
  projectName: string;
  mainGoal?: string;
  goals?: import('../types').GoalItem[];
  ideas: string;
  ideaItems?: IdeaItem[];
  roadmap?: ProjectRoadmap;
  monetization?: import('../types').MonetizationAnalysis | null;
  backendAnalysis?: import('../types').BackendAnalysis | null;
  designReviews?: Record<string, import('../types').ComponentDesignReview>;
  lastSyncReport?: SyncReport | null;
  repoId?: string;
  existingIssues?: IssueItem[];
}): Promise<{
  critique: ProjectCritique;
  issues: Array<Partial<IssueItem> & { title: string }>;
  headCommitHash?: string;
  referencedFiles: string[];
  analysisMode?: 'plan_only' | 'code_and_plan';
  modelsUsed?: string[];
  attempts?: AIAttemptTrace[];
}> {
  const res = await fetchWithRepoRestore(params.repoId, '/api/ai/review-project', {
    method: 'POST',
    headers: buildAIHeaders(params.settings, 'review'),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(params.settings, 'review'),
      projectName: params.projectName,
      mainGoal: params.mainGoal || '',
      goals: params.goals || [],
      ideas: params.ideas,
      ideaItems: params.ideaItems || [],
      roadmap: params.roadmap || null,
      monetization: params.monetization || null,
      backendAnalysis: params.backendAnalysis || null,
      designReviews: params.designReviews
        ? Object.fromEntries(
            Object.entries(params.designReviews).map(([k, v]) => [
              k,
              {
                filePath: v.filePath,
                mode: v.mode,
                score: v.score,
                summary: v.summary,
                styleIssues: v.styleIssues,
                updatedCode: v.updatedCode ? 'present' : undefined,
              },
            ])
          )
        : null,
      lastSyncReport: params.lastSyncReport || null,
      repoId: params.repoId,
      existingIssues: params.existingIssues || [],
    }),
  });
  return parseResponse(res);
}

export async function runFinalAuditApi(params: {
  settings: AISettings;
  projectName: string;
  ideas: string;
  ideaItems?: IdeaItem[];
  roadmap: ProjectRoadmap;
  issues?: IssueItem[];
  repoId?: string;
}): Promise<{ audit: ProjectAudit }> {
  const res = await fetchWithRepoRestore(params.repoId, '/api/ai/final-audit', {
    method: 'POST',
    headers: buildAIHeaders(params.settings, 'review'),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(params.settings, 'review'),
      projectName: params.projectName,
      ideas: params.ideas,
      ideaItems: params.ideaItems || [],
      roadmap: params.roadmap,
      issues: params.issues || [],
      repoId: params.repoId,
    }),
  });
  return parseResponse(res);
}

export async function refineIssueApi(params: {
  settings: AISettings;
  repoId?: string;
  ideas: string;
  issue: IssueItem;
  history: Array<{ role: 'user' | 'assistant'; content: string; attachments?: ChatAttachment[] }>;
}): Promise<{
  reply: string;
  shouldUpdate: boolean;
  updatedIssue: Partial<{
    title: string;
    severity: PriorityLevel;
    category: string;
    whyProblem: string;
    solution: string;
    targetFiles: string[];
    prompt: string;
    commitMessage: string;
  }> | null;
  referencedFiles: string[];
}> {
  const res = await fetchWithRepoRestore(params.repoId, '/api/ai/refine-issue', {
    method: 'POST',
    headers: buildAIHeaders(params.settings, 'review'),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(params.settings, 'review'),
      repoId: params.repoId,
      ideas: params.ideas,
      issue: {
        id: params.issue.id,
        title: params.issue.title,
        severity: params.issue.severity,
        category: params.issue.category,
        whyProblem: params.issue.whyProblem,
        solution: params.issue.solution,
        targetFiles: params.issue.targetFiles,
        prompt: params.issue.prompt,
        commitMessage: params.issue.commitMessage,
      },
      history: serializeHistoryForApi(params.history),
    }),
  });
  return parseResponse(res);
}

export async function syncAfterPullApi(params: {
  settings: AISettings;
  projectName: string;
  repoId?: string;
  roadmap: ProjectRoadmap;
  ideaItems: IdeaItem[];
  issues: IssueItem[];
  monetizationSteps?: import('../types').MonetizationActionStep[];
}): Promise<{ report: SyncReport }> {
  const res = await fetchWithRepoRestore(params.repoId, '/api/ai/sync-after-pull', {
    method: 'POST',
    headers: buildAIHeaders(params.settings, 'review'),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(params.settings, 'review'),
      projectName: params.projectName,
      repoId: params.repoId,
      roadmap: params.roadmap,
      ideaItems: params.ideaItems,
      issues: params.issues,
      monetizationSteps: params.monetizationSteps || [],
    }),
  });
  return parseResponse(res);
}

export async function refineStageApi(params: {
  settings: AISettings;
  repoId?: string;
  mainGoal?: string;
  goals?: import('../types').GoalItem[];
  ideas: string;
  ideaItems?: IdeaItem[];
  editorSkills?: EditorSkillItem[];
  targetStack?: string[];
  phaseTitle: string;
  stage: StageItem;
  history: Array<{ role: 'user' | 'assistant'; content: string; attachments?: ChatAttachment[] }>;
}): Promise<{
  reply: string;
  shouldUpdate: boolean;
  updatedStage: {
    title: string;
    description: string;
    priority?: PriorityLevel;
    aiTask?: string;
    userTask?: string;
    stackTags?: string[];
    skillsUsed?: string[];
    acceptanceCriteria?: string[];
    targetFiles: string[];
    prompt: string;
    commitMessage: string;
    relatedIdeaIds?: string[];
    relatedIdeaNumbers?: number[];
  } | null;
  referencedFiles: string[];
}> {
  const res = await fetchWithRepoRestore(params.repoId, '/api/ai/refine-stage', {
    method: 'POST',
    headers: buildAIHeaders(params.settings, 'roadmap'),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(params.settings, 'roadmap'),
      repoId: params.repoId,
      mainGoal: params.mainGoal || '',
      goals: Array.isArray(params.goals) ? params.goals : [],
      ideas: params.ideas,
      ideaItems: params.ideaItems || [],
      editorSkills: Array.isArray(params.editorSkills) ? params.editorSkills.slice(0, 60) : [],
      targetStack: Array.isArray(params.targetStack) ? params.targetStack.slice(0, 12) : [],
      phaseTitle: params.phaseTitle,
      stage: {
        id: params.stage.id,
        title: params.stage.title,
        description: params.stage.description,
        priority: params.stage.priority,
        aiTask: params.stage.aiTask,
        userTask: params.stage.userTask,
        stackTags: params.stage.stackTags || [],
        skillsUsed: params.stage.skillsUsed || [],
        acceptanceCriteria: params.stage.acceptanceCriteria,
        targetFiles: params.stage.targetFiles,
        prompt: params.stage.prompt,
        commitMessage: params.stage.commitMessage,
        relatedIdeaIds: params.stage.relatedIdeaIds || [],
        relatedIdeaNumbers: params.stage.relatedIdeaNumbers || [],
      },
      history: serializeHistoryForApi(params.history),
    }),
  });
  return parseResponse(res);
}

export async function chatWithProjectApi(params: {
  settings: AISettings;
  projectName: string;
  mainGoal?: string;
  ideas: string;
  goals?: import('../types').GoalItem[];
  ideaItems?: IdeaItem[];
  review?: ProjectReview;
  repoMeta?: RepoSummary;
  lastSyncReport?: SyncReport | null;
  repoId?: string;
  roadmap: ProjectRoadmap;
  history: ChatMessage[];
  signal?: AbortSignal;
}): Promise<{
  reply: string;
  referencedFiles: string[];
  artifacts?: ChatArtifact[];
  imageRequest?: { prompt: string; aspectRatio: string } | null;
  modelsUsed?: string[];
}> {
  const res = await fetchWithRepoRestore(
    params.repoId,
    '/api/ai/chat',
    {
      method: 'POST',
      signal: params.signal,
      headers: {
        ...buildAIHeaders(params.settings, 'chat'),
        'x-stream-keepalive': '1',
      },
      body: JSON.stringify({
        aiConfig: buildAIConfigBody(params.settings, 'chat'),
        projectName: params.projectName,
        mainGoal: params.mainGoal || '',
        ideas: params.ideas,
        goals: params.goals || [],
        ideaItems: params.ideaItems || [],
        review: params.review,
        repoMeta: params.repoMeta,
        lastSyncReport: params.lastSyncReport || null,
        repoId: params.repoId,
        roadmap: params.roadmap,
        history: serializeHistoryForApi(params.history),
      }),
    },
    180_000
  );
  return readKeepAliveJsonResponse(res, params.signal);
}

export type SuggestedReviewIssue = Omit<IssueItem, 'id' | 'status' | 'chatHistory'>;

export async function chatWithReviewApi(params: {
  settings: AISettings;
  projectName: string;
  ideas: string;
  ideaItems?: IdeaItem[];
  review?: ProjectReview;
  lastSyncReport?: SyncReport | null;
  repoId?: string;
  roadmap: ProjectRoadmap;
  history: ChatMessage[];
}): Promise<{
  reply: string;
  suggestedIssue: SuggestedReviewIssue | null;
  referencedFiles: string[];
}> {
  const res = await fetchWithRepoRestore(params.repoId, '/api/ai/review-chat', {
    method: 'POST',
    headers: buildAIHeaders(params.settings, 'review'),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(params.settings, 'review'),
      projectName: params.projectName,
      ideas: params.ideas,
      ideaItems: params.ideaItems || [],
      review: params.review,
      lastSyncReport: params.lastSyncReport || null,
      repoId: params.repoId,
      roadmap: params.roadmap,
      history: serializeHistoryForApi(params.history),
    }),
  });
  return parseResponse(res);
}

export async function reviewComponentApi(params: {
  settings: AISettings;
  projectName: string;
  repoId: string;
  filePath: string;
  mode: 'critique' | 'restyle';
  userRequest?: string;
}): Promise<{
  review: import('../types').ComponentDesignReview;
  originalTruncated: boolean;
}> {
  const res = await fetchWithRepoRestore(params.repoId, '/api/ai/review-component', {
    method: 'POST',
    headers: buildAIHeaders(params.settings, 'review'),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(params.settings, 'review'),
      projectName: params.projectName,
      repoId: params.repoId,
      filePath: params.filePath,
      mode: params.mode,
      userRequest: params.userRequest || '',
    }),
  });
  return parseResponse(res);
}

export interface RemoteUpdateStatus {
  repoId: string;
  url: string;
  branch: string;
  localHash: string;
  remoteHash: string | null;
  hasUpdates: boolean;
  localModifiedCount?: number;
  localModifiedFiles?: import('../types').CommitChangedFile[];
  checkedAt: string;
}

export async function checkRepoUpdatesApi(
  repoId: string,
  settings: AISettings,
  opts?: { force?: boolean }
): Promise<RemoteUpdateStatus> {
  const headers: Record<string, string> = {};
  const cleanedGh = sanitizeApiKey(settings.githubToken);
  if (cleanedGh && !validateHeaderSafeToken(cleanedGh, 'توکن گیت‌هاب')) {
    headers['x-github-token'] = cleanedGh;
  }
  const qs = opts?.force ? '?force=1' : '';
  const res = await fetch(`/api/repos/${encodeURIComponent(repoId)}/check-updates${qs}`, {
    method: 'GET',
    headers,
    cache: 'no-store',
  });
  return parseResponse(res);
}

export function stripReviewForMonetizationContext(review?: ProjectReview | null) {
  if (!review) return null;
  return {
    critique: review.critique || null,
    issues: Array.isArray(review.issues)
      ? review.issues.slice(0, 50).map((iss) => ({
          id: iss.id,
          title: iss.title,
          severity: iss.severity,
          category: iss.category,
          status: iss.status,
          whyProblem: iss.whyProblem,
          solution: iss.solution,
          targetFiles: iss.targetFiles,
          resolvedNote: iss.resolvedNote,
        }))
      : [],
    audit: review.audit || null,
  };
}

export async function analyzeMonetizationApi(params: {
  settings: AISettings;
  projectName: string;
  ideas: string;
  ideaItems?: IdeaItem[];
  roadmap?: ProjectRoadmap;
  review?: ProjectReview;
  repoId?: string;
}): Promise<{ analysis: import('../types').MonetizationAnalysis }> {
  const res = await fetchWithRepoRestore(params.repoId, '/api/ai/analyze-monetization', {
    method: 'POST',
    headers: buildAIHeaders(params.settings, 'review'),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(params.settings, 'review'),
      projectName: params.projectName,
      ideas: params.ideas,
      ideaItems: params.ideaItems || [],
      roadmap: params.roadmap || null,
      review: stripReviewForMonetizationContext(params.review),
      repoId: params.repoId || '',
    }),
  });
  return parseResponse(res);
}

export async function chatWithMonetizationApi(params: {
  settings: AISettings;
  projectName: string;
  ideas: string;
  ideaItems?: IdeaItem[];
  roadmap?: ProjectRoadmap;
  review?: ProjectReview;
  repoId?: string;
  focusTopic?: string;
  history: ChatMessage[];
}): Promise<{ reply: string; referencedFiles: string[] }> {
  const res = await fetchWithRepoRestore(params.repoId, '/api/ai/monetization-chat', {
    method: 'POST',
    headers: buildAIHeaders(params.settings, 'chat'),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(params.settings, 'chat'),
      projectName: params.projectName,
      ideas: params.ideas,
      ideaItems: params.ideaItems || [],
      roadmap: params.roadmap || null,
      review: stripReviewForMonetizationContext(params.review),
      monetization: params.review?.monetization || null,
      repoId: params.repoId,
      focusTopic: params.focusTopic || '',
      history: serializeHistoryForApi(params.history),
    }),
  });
  return parseResponse(res);
}

export async function fetchBackendScanApi(
  repoId: string
): Promise<{ scan: import('../types').BackendScanSnapshot }> {
  const res = await fetchWithRepoRestore(
    repoId,
    `/api/repos/${encodeURIComponent(repoId)}/backend-scan`,
    {
      method: 'GET',
      cache: 'no-store',
    }
  );
  return parseResponse(res);
}

export async function analyzeBackendApi(params: {
  settings: AISettings;
  projectName: string;
  ideas: string;
  ideaItems?: IdeaItem[];
  roadmap?: ProjectRoadmap;
  repoId: string;
}): Promise<{
  analysis: import('../types').BackendAnalysis;
  scan: import('../types').BackendScanSnapshot;
}> {
  const res = await fetchWithRepoRestore(params.repoId, '/api/ai/analyze-backend', {
    method: 'POST',
    headers: buildAIHeaders(params.settings, 'review'),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(params.settings, 'review'),
      projectName: params.projectName,
      ideas: params.ideas,
      ideaItems: params.ideaItems || [],
      roadmap: params.roadmap || null,
      repoId: params.repoId,
    }),
  });
  return parseResponse(res);
}

export async function chatWithBackendApi(params: {
  settings: AISettings;
  projectName: string;
  ideas: string;
  ideaItems?: IdeaItem[];
  roadmap?: ProjectRoadmap;
  backendAnalysis?: import('../types').BackendAnalysis | null;
  editorSkills?: EditorSkillItem[];
  repoId?: string;
  history: ChatMessage[];
}): Promise<{
  reply: string;
  suggestedPrompt: { title: string; prompt: string } | null;
  referencedFiles: string[];
}> {
  const res = await fetchWithRepoRestore(params.repoId, '/api/ai/backend-chat', {
    method: 'POST',
    headers: buildAIHeaders(params.settings, 'chat'),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(params.settings, 'chat'),
      projectName: params.projectName,
      ideas: params.ideas,
      ideaItems: params.ideaItems || [],
      roadmap: params.roadmap || null,
      backendAnalysis: params.backendAnalysis || null,
      editorSkills: Array.isArray(params.editorSkills) ? params.editorSkills.slice(0, 60) : [],
      repoId: params.repoId,
      history: serializeHistoryForApi(params.history),
    }),
  });
  return parseResponse(res);
}

export async function runDesignAuditApi(params: {
  settings: AISettings;
  projectName: string;
  mainGoal?: string;
  ideas?: string;
  editorSkills?: EditorSkillItem[];
  repoId: string;
}): Promise<{
  audit: import('../types').DesignResponsiveAudit;
}> {
  const res = await fetchWithRepoRestore(params.repoId, '/api/ai/design-audit', {
    method: 'POST',
    headers: buildAIHeaders(params.settings, 'review'),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(params.settings, 'review'),
      projectName: params.projectName,
      mainGoal: params.mainGoal || '',
      ideas: params.ideas || '',
      editorSkills: Array.isArray(params.editorSkills) ? params.editorSkills.slice(0, 60) : [],
      repoId: params.repoId,
    }),
  });
  return parseResponse(res);
}

export async function runBrowserTestApi(params: {
  settings: AISettings;
  projectName: string;
  url: string;
  viewport: 'mobile' | 'tablet' | 'desktop';
  notes?: string;
  repoId?: string;
  attachments?: ChatAttachment[];
}): Promise<{ report: import('../types').BrowserTestReport }> {
  const res = await fetchWithRepoRestore(params.repoId, '/api/ai/browser-test', {
    method: 'POST',
    headers: buildAIHeaders(params.settings, 'review'),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(params.settings, 'review'),
      projectName: params.projectName,
      url: params.url,
      viewport: params.viewport,
      notes: params.notes || '',
      repoId: params.repoId || undefined,
      attachments: (params.attachments || [])
        .filter((a) => (a.kind === 'text' ? Boolean(a.textContent) : Boolean(a.data)))
        .map((a) => ({
          name: a.name,
          mimeType: a.mimeType,
          kind: a.kind,
          data: a.data,
          textContent: a.textContent,
        })),
    }),
  });
  return parseResponse(res);
}

export async function deleteRepoApi(repoId: string): Promise<{ ok: boolean }> {
  const res = await fetch(`/api/repos/${encodeURIComponent(repoId)}`, {
    method: 'DELETE',
    cache: 'no-store',
  });
  const data = await parseResponse<{ ok: boolean }>(res);
  void deleteRepoSnapshot(repoId);
  return data;
}

export async function goalAdvisorApi(params: {
  settings: AISettings;
  projectName: string;
  mainGoal: string;
  repoId?: string;
  ideaItems?: IdeaItem[];
  roadmap?: ProjectRoadmap;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<{
  reply: string;
  suggestedMainGoal: string | null;
  keyHighlights: string[];
  referencedFiles: string[];
  modelsUsed?: string[];
}> {
  const res = await fetchWithRepoRestore(params.repoId, '/api/ai/goal-advisor', {
    method: 'POST',
    headers: buildAIHeaders(params.settings, 'chat'),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(params.settings, 'chat'),
      projectName: params.projectName,
      mainGoal: params.mainGoal,
      repoId: params.repoId,
      ideaItems: params.ideaItems || [],
      roadmap: params.roadmap || null,
      history: params.history.slice(-10).map((m) => ({
        role: m.role,
        content: m.content,
      })),
    }),
  });
  return parseResponse(res);
}

export async function ideasChatApi(params: {
  settings: AISettings;
  projectName: string;
  mainGoal?: string;
  repoId?: string;
  ideaItems?: IdeaItem[];
  roadmap?: ProjectRoadmap;
  focusSection?: string;
  mode?: 'chat' | 'propose_ideas';
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<{
  reply: string;
  suggestedIdeas: AISuggestedIdea[];
  referencedFiles: string[];
  modelsUsed?: string[];
}> {
  const res = await fetchWithRepoRestore(params.repoId, '/api/ai/ideas-chat', {
    method: 'POST',
    headers: buildAIHeaders(params.settings, 'chat'),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(params.settings, 'chat'),
      projectName: params.projectName,
      mainGoal: params.mainGoal || '',
      repoId: params.repoId,
      ideaItems: params.ideaItems || [],
      roadmap: params.roadmap || null,
      focusSection: params.focusSection || '',
      mode: params.mode || 'chat',
      history: params.history.slice(-14).map((m) => ({
        role: m.role,
        content: m.content,
      })),
    }),
  });
  return parseResponse(res);
}

export async function generateImageApi(params: {
  settings: AISettings;
  prompt: string;
  aspectRatio?: '1:1' | '16:9' | '9:16' | '4:3' | '3:4' | '3:2' | '2:3';
  referenceImages?: Array<{ mimeType: string; data: string }>;
  repoId?: string;
  savePath?: string;
  signal?: AbortSignal;
}): Promise<{
  dataUrl: string;
  mimeType: string;
  aspectRatio: string;
  prompt: string;
  providerUsed?: string;
  modelUsed?: string;
  savedFile?: { path: string; size: number; rawUrl: string };
}> {
  const baseAiConfig = buildAIConfigBody(params.settings, 'image');
  const res = await fetchWithTimeout(
    '/api/ai/generate-image',
    {
      method: 'POST',
      signal: params.signal,
      headers: {
        ...buildAIHeaders(params.settings, 'image'),
        'x-stream-keepalive': '1',
      },
      body: JSON.stringify({
        aiConfig: baseAiConfig,
        prompt: params.prompt,
        aspectRatio: params.aspectRatio || '16:9',
        ...(params.referenceImages && params.referenceImages.length > 0
          ? { referenceImages: params.referenceImages.slice(0, 3) }
          : {}),
        ...(params.repoId ? { repoId: params.repoId } : {}),
        ...(params.savePath ? { savePath: params.savePath } : {}),
      }),
    },
    180_000
  );
  return readKeepAliveJsonResponse(res, params.signal);
}

export async function createRepoFolderApi(repoId: string, path: string): Promise<{ ok: boolean; entry: { path: string } }> {
  const res = await fetchWithRepoRestore(
    repoId,
    `/api/repos/${encodeURIComponent(repoId)}/fs`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'mkdir', path }),
    }
  );
  const data = await parseResponse<{ ok: boolean; entry: { path: string } }>(res);
  void captureAndSaveRepoSnapshot(repoId);
  return data;
}

export async function deleteRepoEntryApi(
  repoId: string,
  path: string
): Promise<{ ok: boolean; deleted: { path: string; type: 'file' | 'dir' } }> {
  const res = await fetchWithRepoRestore(
    repoId,
    `/api/repos/${encodeURIComponent(repoId)}/fs`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'delete', path }),
    }
  );
  const data = await parseResponse<{ ok: boolean; deleted: { path: string; type: 'file' | 'dir' } }>(res);
  void captureAndSaveRepoSnapshot(repoId);
  return data;
}

export async function renameRepoEntryApi(
  repoId: string,
  fromPath: string,
  toPath: string
): Promise<{ ok: boolean; moved: { fromPath: string; toPath: string; type: 'file' | 'dir' } }> {
  const res = await fetchWithRepoRestore(
    repoId,
    `/api/repos/${encodeURIComponent(repoId)}/fs`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'rename', fromPath, toPath }),
    }
  );
  const data = await parseResponse<{ ok: boolean; moved: { fromPath: string; toPath: string; type: 'file' | 'dir' } }>(res);
  void captureAndSaveRepoSnapshot(repoId);
  return data;
}

export async function copyRepoEntryApi(
  repoId: string,
  fromPath: string,
  toPath: string,
  autoRename = true
): Promise<{ ok: boolean; copied: { fromPath: string; toPath: string; type: 'file' | 'dir' } }> {
  const res = await fetchWithRepoRestore(
    repoId,
    `/api/repos/${encodeURIComponent(repoId)}/fs`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'copy', fromPath, toPath, autoRename }),
    }
  );
  const data = await parseResponse<{ ok: boolean; copied: { fromPath: string; toPath: string; type: 'file' | 'dir' } }>(res);
  void captureAndSaveRepoSnapshot(repoId);
  return data;
}

export async function uploadRepoBinaryFileApi(
  repoId: string,
  path: string,
  base64: string
): Promise<{ ok: boolean; saved: { path: string; size: number; savedAt: string } }> {
  const res = await fetchWithRepoRestore(
    repoId,
    `/api/repos/${encodeURIComponent(repoId)}/fs`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'upload', path, base64 }),
    }
  );
  return parseResponse(res);
}

export interface RepoSearchMatch {
  path: string;
  line: number;
  column: number;
  preview: string;
}

export async function searchRepoFilesApi(
  repoId: string,
  query: string,
  caseSensitive = false
): Promise<{ matches: RepoSearchMatch[]; truncated: boolean; scannedFiles: number }> {
  const params = new URLSearchParams({ q: query });
  if (caseSensitive) params.set('cs', '1');
  const res = await fetchWithRepoRestore(
    repoId,
    `/api/repos/${encodeURIComponent(repoId)}/search?${params.toString()}`,
    { cache: 'no-store' }
  );
  return parseResponse(res);
}

export interface FetchedSkillRepoPayload {
  name: string;
  repoSlug: string;
  repoUrl: string;
  description: string;
  instructions: string;
  syncedFiles: string[];
  syncedAt: string;
  stars?: number;
}

export async function fetchSkillRepoApi(params: {
  repoUrl: string;
  githubToken?: string;
}): Promise<{ skill: FetchedSkillRepoPayload }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const cleanedGh = sanitizeApiKey(params.githubToken || '');
  if (cleanedGh && !validateHeaderSafeToken(cleanedGh, 'توکن گیت‌هاب')) {
    headers['x-github-token'] = cleanedGh;
  }
  const res = await fetchWithTimeout(
    '/api/skills/fetch-repo',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        repoUrl: params.repoUrl,
        githubToken: cleanedGh,
      }),
    },
    20_000
  );
  return parseResponse(res);
}

export async function generateLaunchGuideApi(params: {
  settings: AISettings;
  projectName: string;
  repoId?: string;
  repoUrl?: string;
  mainGoal?: string;
  targetStack?: string[];
  codeReadyPercent?: number;
  doneStagesCount?: number;
  totalStagesCount?: number;
  backendAnalysis?: import('../types').BackendAnalysis | null;
}): Promise<{ launchGuide: import('../types').ProjectLaunchGuide }> {
  const res = await fetchWithRepoRestore(params.repoId, '/api/ai/launch-guide', {
    method: 'POST',
    headers: buildAIHeaders(params.settings, 'roadmap'),
    body: JSON.stringify({
      aiConfig: buildAIConfigBody(params.settings, 'roadmap'),
      projectName: params.projectName,
      repoId: params.repoId,
      repoUrl: params.repoUrl || '',
      mainGoal: params.mainGoal || '',
      targetStack: Array.isArray(params.targetStack) ? params.targetStack : [],
      codeReadyPercent: params.codeReadyPercent ?? 0,
      doneStagesCount: params.doneStagesCount ?? 0,
      totalStagesCount: params.totalStagesCount ?? 0,
      backendAnalysis: params.backendAnalysis || null,
    }),
  });
  return parseResponse(res);
}
