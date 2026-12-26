import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { parseGitHubRepoUrl } from '@/lib/githubUrl';
import {
  downloadRepoViaGitHubApi,
  fetchGitHubRemoteHeadSha,
  type StoredCommitEntry,
} from './githubArchive';
import { isSensitiveRepoFile } from './fileTypes';

const execFileAsync = promisify(execFile);

function resolveInitialReposBaseDir(): string {
  const custom = process.env.MASIRSAZ_REPOS_DIR?.trim();
  if (custom) {
    return path.resolve(custom);
  }
  const isServerless = Boolean(
    process.env.VERCEL ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.LAMBDA_TASK_ROOT ||
      process.env.NETLIFY
  );
  if (isServerless) {
    return path.join(os.tmpdir(), 'masirsaz-repos');
  }
  const defaultDir = path.resolve(process.cwd(), 'data', 'repos');
  try {
    fsSync.mkdirSync(defaultDir, { recursive: true });
    fsSync.accessSync(defaultDir, fsSync.constants.W_OK);
    return defaultDir;
  } catch (err) {
    console.warn('[gitService] default repos dir not writable, falling back to tmpdir:', err instanceof Error ? err.message : err);
    return path.join(os.tmpdir(), 'masirsaz-repos');
  }
}

export let REPOS_BASE_DIR = resolveInitialReposBaseDir();

export class RepoNotFoundOnDiskError extends Error {
  readonly code = 'REPO_MISSING_ON_DISK' as const;
  readonly repoId: string;
  readonly needsReclone = true;

  constructor(repoId: string, detail?: string) {
    super(
      detail ||
        `ریپازیتوری «${repoId}» روی دیسک موقت سرور یافت نشد (احتمالاً سرور ری‌استارت شده یا پوشه موقت پاک شده است). لطفاً دوباره کلون کنید.`
    );
    this.name = 'RepoNotFoundOnDiskError';
    this.repoId = repoId;
  }
}

export function isEnoentError(err: unknown): boolean {
  return (err as { code?: string })?.code === 'ENOENT';
}

async function ensureWritableReposBaseDir(): Promise<string> {
  try {
    await fs.mkdir(REPOS_BASE_DIR, { recursive: true });
    await fs.access(REPOS_BASE_DIR, fsSync.constants.W_OK);
    return REPOS_BASE_DIR;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'EROFS' || code === 'EACCES' || code === 'EPERM') {
      const tmpBase = path.join(os.tmpdir(), 'masirsaz-repos');
      await fs.mkdir(tmpBase, { recursive: true });
      REPOS_BASE_DIR = tmpBase;
      console.warn(`[gitService] switched REPOS_BASE_DIR to ${tmpBase} (${code})`);
      return REPOS_BASE_DIR;
    }
    throw err;
  }
}

interface StoredRepoMeta {
  id: string;
  url: string;
  owner: string;
  repo: string;
  lastSyncedAt?: string;
  lastEditedAt?: string;
  mode?: 'git' | 'github_api' | 'local_scratch';
  isLocalScratch?: boolean;
  branch?: string;
  headSha?: string;
  commits?: StoredCommitEntry[];
  latestCommitFiles?: CommitChangedFile[];
}

function isGitUnavailableError(err: unknown): boolean {
  const e = err as { code?: string; message?: string };
  const raw = String(e?.message || '').toLowerCase();
  return e?.code === 'ENOENT' || raw.includes('spawn git enoent');
}

async function readStoredRepoMeta(repoDir: string): Promise<StoredRepoMeta | null> {
  try {
    const raw = await fs.readFile(path.join(repoDir, '.masirsaz-meta.json'), 'utf-8');
    return JSON.parse(raw) as StoredRepoMeta;
  } catch (err) {
    if (!isEnoentError(err)) {
      console.warn(`[gitService] failed to read metadata in ${repoDir}:`, err instanceof Error ? err.message : err);
    }
    return null;
  }
}

async function hasGitDirectory(repoDir: string): Promise<boolean> {
  try {
    const st = await fs.stat(/*turbopackIgnore: true*/ path.join(repoDir, '.git'));
    return st.isDirectory();
  } catch (err) {
    if (!isEnoentError(err)) {
      console.warn(`[gitService] failed to inspect .git in ${repoDir}:`, err instanceof Error ? err.message : err);
    }
    return false;
  }
}

let cachedHasGitBinary: boolean | null = null;
async function isGitBinaryAvailable(): Promise<boolean> {
  if (cachedHasGitBinary !== null) return cachedHasGitBinary;
  try {
    await execFileAsync('git', ['--version'], { timeout: 5_000, shell: false });
    cachedHasGitBinary = true;
  } catch (err) {
    console.warn('[gitService] git binary unavailable, will use GitHub API fallback:', err instanceof Error ? err.message : err);
    cachedHasGitBinary = false;
  }
  return cachedHasGitBinary;
}

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.output',
  '.cache',
  'coverage',
  '.turbo',
  '__pycache__',
  '.venv',
  'venv',
]);

const TEXT_EXTENSIONS = new Set([
  '.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json', '.md', '.mdx',
  '.css', '.scss', '.sass', '.less', '.html', '.htm', '.xml', '.svg', '.yml', '.yaml',
  '.toml', '.sql', '.prisma', '.sh', '.txt', '.py', '.go', '.rs', '.java', '.kt',
  '.swift', '.php', '.rb', '.vue', '.svelte', '.astro', '.graphql', '.gql', '.proto',
]);

export type CommitFileChangeStatus = 'added' | 'modified' | 'deleted' | 'renamed';

export interface CommitChangedFile {
  path: string;
  status: CommitFileChangeStatus;
}

export interface RepoSummary {
  id: string;
  url: string;
  owner: string;
  repo: string;
  branch: string;
  lastSyncedAt: string;
  lastEditedAt?: string;
  fileCount: number;
  lastCommit: string;
  commits: Array<{ hash: string; date: string; message: string }>;
  latestCommitFiles?: CommitChangedFile[];
  isLocalScratch?: boolean;
}

export interface TreeEntry {
  path: string;
  name: string;
  type: 'file' | 'dir';
  size?: number;
  changeStatus?: CommitFileChangeStatus;
}


export function parseAndValidateGitHubUrl(rawUrl: string): {
  url: string;
  owner: string;
  repo: string;
  id: string;
} {
  const parsed = parseGitHubRepoUrl(rawUrl);
  if (!parsed) {
    throw new Error(
      'آدرس ریپازیتوری نامعتبر است. مثلاً https://github.com/owner/repo یا owner/repo را وارد کنید.'
    );
  }
  const { url: normalizedUrl, owner, repo } = parsed;
  const id = `${owner}__${repo}`
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .slice(0, 80);
  const hash = crypto.createHash('sha256').update(normalizedUrl.toLowerCase()).digest('hex').slice(0, 8);
  return {
    url: normalizedUrl,
    owner,
    repo,
    id: `${id}_${hash}`,
  };
}

export function resolveSafeRepoDir(repoId: string): string {
  const safeId = String(repoId || '').trim();
  if (!/^[a-z0-9_-]{3,100}$/.test(safeId)) {
    throw new Error('شناسه ریپازیتوری نامعتبر است.');
  }
  const resolved = path.resolve(REPOS_BASE_DIR, safeId);
  if (!resolved.startsWith(REPOS_BASE_DIR + path.sep)) {
    throw new Error('مسیر ریپازیتوری غیرمجاز است.');
  }
  return resolved;
}

export function resolveSafeFileInRepo(repoId: string, relPath: string): {
  repoDir: string;
  filePath: string;
  normalizedRel: string;
} {
  const repoDir = resolveSafeRepoDir(repoId);
  const cleaned = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!cleaned || cleaned.includes('\0')) {
    throw new Error('مسیر فایل نامعتبر است.');
  }
  const parts = cleaned.split('/');
  if (parts.some((p) => p === '..' || p.toLowerCase() === '.git')) {
    throw new Error('دسترسی به این مسیر مجاز نیست.');
  }
  const filePath = path.resolve(repoDir, cleaned);
  if (!filePath.startsWith(repoDir + path.sep)) {
    throw new Error('دسترسی خارج از محدوده ریپازیتوری مجاز نیست.');
  }
  return { repoDir, filePath, normalizedRel: cleaned };
}

const repoLocks = new Map<string, Promise<unknown>>();

async function withRepoLock<T>(repoId: string, task: () => Promise<T>): Promise<T> {
  const previous = repoLocks.get(repoId) || Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.catch(() => undefined).then(() => gate);
  repoLocks.set(repoId, chained);
  await previous.catch(() => undefined);
  try {
    return await task();
  } finally {
    release();
    if (repoLocks.get(repoId) === chained) {
      repoLocks.delete(repoId);
    }
  }
}

function buildGitEnv(githubToken?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_ASKPASS: 'echo',
    LC_ALL: 'C',
  };
  if (githubToken && githubToken.trim()) {
    const cleanToken = githubToken.trim();
    const basic = Buffer.from(`x-access-token:${cleanToken}`).toString('base64');
    env.GIT_CONFIG_COUNT = '1';
    env.GIT_CONFIG_KEY_0 = 'http.https://github.com/.extraheader';
    env.GIT_CONFIG_VALUE_0 = `AUTHORIZATION: basic ${basic}`;
  }
  return env;
}

function getRawGitErrorText(err: unknown): string {
  const e = err as { stderr?: string; stdout?: string; message?: string };
  return [e?.stderr, e?.stdout, e?.message].filter(Boolean).join('\n').toLowerCase();
}

function isAuthOrNotFoundGitError(err: unknown): boolean {
  const raw = getRawGitErrorText(err);
  return (
    raw.includes('repository not found') ||
    raw.includes('could not read username') ||
    raw.includes('authentication failed') ||
    raw.includes('invalid username or password') ||
    raw.includes('bad credentials') ||
    raw.includes('returned error: 401') ||
    raw.includes('returned error: 403') ||
    raw.includes('permission denied')
  );
}

function isHttp2OrTlsTransientError(err: unknown): boolean {
  const raw = getRawGitErrorText(err);
  return (
    raw.includes('http2 framing layer') ||
    raw.includes('curl 92') ||
    raw.includes('curl 56') ||
    raw.includes('curl 16') ||
    raw.includes('gnutls_handshake') ||
    raw.includes('rpc failed') ||
    raw.includes('early eof')
  );
}

function sanitizeGitStderr(err: unknown, githubToken?: string): string {
  const e = err as { stderr?: string; message?: string };
  let text = String(e?.stderr || e?.message || '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('Cloning into') && !l.startsWith('Command failed:'))
    .slice(0, 2)
    .join(' | ');
  if (githubToken && githubToken.trim()) {
    text = text.split(githubToken.trim()).join('[TOKEN]');
  }
  text = text.replace(/AUTHORIZATION:\s*basic\s+[A-Za-z0-9+/=]+/gi, 'AUTHORIZATION: [REDACTED]');
  return text.slice(0, 180);
}

function formatGitError(
  err: unknown,
  context: 'clone' | 'pull' | 'check',
  opts?: { githubToken?: string; hadToken?: boolean }
): Error {
  const e = err as { stderr?: string; stdout?: string; message?: string; killed?: boolean; code?: string };
  const raw = getRawGitErrorText(err);

  if (e?.killed || raw.includes('timed out') || raw.includes('etimedout')) {
    return new Error(
      context === 'clone'
        ? 'کلون کردن ریپازیتوری بیش از حد طول کشید. اینترنت یا حجم مخزن را بررسی کنید و دوباره تلاش کنید.'
        : 'ارتباط با گیت‌هاب بیش از حد طول کشید. لطفاً دوباره امتحان کنید.'
    );
  }
  if (isAuthOrNotFoundGitError(err)) {
    return new Error(
      opts?.hadToken
        ? 'دسترسی به ریپازیتوری رد شد یا مخزن پیدا نشد. توکن گیت‌هاب ذخیره‌شده در تنظیمات را بررسی/به‌روز کنید (یا اگر مخزن عمومی است آن را پاک کنید).'
        : 'دسترسی به ریپازیتوری رد شد یا مخزن پیدا نشد. اگر ریپازیتوری خصوصی (Private) است، یک توکن فقط‌خواندنی گیت‌هاب در بخش تنظیمات وارد کنید. اگر عمومی است، نام مالک و ریپازیتوری را چک کنید.'
    );
  }
  if (
    raw.includes('could not resolve host') ||
    raw.includes('failed to connect') ||
    raw.includes('network is unreachable') ||
    raw.includes('connection reset') ||
    raw.includes('unable to access')
  ) {
    return new Error(
      'امکان اتصال سرور به گیت‌هاب وجود نداشت. لطفاً چند لحظه بعد دوباره تلاش کنید.'
    );
  }
  if (raw.includes('not found') && context === 'check') {
    return new Error('ریپازیتوری روی گیت‌هاب پیدا نشد.');
  }
  if (e?.code === 'ENOENT' || raw.includes('spawn git enoent')) {
    return new Error('ابزار git روی سرور در دسترس نیست.');
  }
  const detail = sanitizeGitStderr(err, opts?.githubToken);
  const base =
    context === 'clone'
      ? 'خطا در کلون کردن ریپازیتوری از گیت‌هاب. آدرس مخزن و دسترسی آن را بررسی کنید.'
      : context === 'pull'
      ? 'خطا در دریافت تغییرات جدید از گیت‌هاب.'
      : 'خطا در بررسی وضعیت گیت‌هاب.';
  return new Error(detail ? `${base} (${detail})` : base);
}

async function runReadOnlyGit(
  args: string[],
  opts: { cwd?: string; githubToken?: string; timeoutMs?: number } = {}
): Promise<string> {
  const execOpts = {
    cwd: opts.cwd,
    env: buildGitEnv(opts.githubToken),
    shell: false as const,
    timeout: opts.timeoutMs ?? 60_000,
    maxBuffer: 8 * 1024 * 1024,
  };
  try {
    const { stdout } = await execFileAsync('git', args, execOpts);
    return String(stdout || '').trim();
  } catch (err) {
    if (isHttp2OrTlsTransientError(err) && !args.includes('http.version=HTTP/1.1')) {
      const { stdout } = await execFileAsync(
        'git',
        ['-c', 'http.version=HTTP/1.1', ...args],
        execOpts
      );
      return String(stdout || '').trim();
    }
    throw err;
  }
}

async function cloneIntoDir(
  url: string,
  targetDir: string,
  githubToken?: string
): Promise<{ tokenIgnored: boolean }> {
  try {
    await runReadOnlyGit(
      ['clone', '--depth', '20', '--single-branch', '--', url, targetDir],
      { githubToken, timeoutMs: 75_000 }
    );
    return { tokenIgnored: false };
  } catch (err) {
    // If a stale/expired token was saved locally (common on mobile), retry once anonymously for public repos
    if (githubToken && githubToken.trim() && isAuthOrNotFoundGitError(err)) {
      await fs.rm(targetDir, { recursive: true, force: true }).catch((cleanupErr) => {
        console.warn('[gitService] caught error:', cleanupErr);
      });
      try {
        await runReadOnlyGit(
          ['clone', '--depth', '20', '--single-branch', '--', url, targetDir],
          { timeoutMs: 75_000 }
        );
        return { tokenIgnored: true };
      } catch (fallbackErr) {
        console.warn('[gitService] tokenless clone fallback failed:', fallbackErr instanceof Error ? fallbackErr.message : fallbackErr);
        throw err;
      }
    }
    throw err;
  }
}

export class LocalChangesProtectedError extends Error {
  code = 'LOCAL_CHANGES_PRESENT' as const;
  repoId: string;
  modifiedFiles: CommitChangedFile[];

  constructor(repoId: string, modifiedFiles: CommitChangedFile[]) {
    super(
      'این ریپازیتوری دارای تغییرات ویرایش‌شده محلی است. برای جلوگیری از پاک‌شدن کدهای شما، Pull یا بازنویسی خودکار متوقف شد. ابتدا فایل‌های تغییریافته را دانلود کنید.'
    );
    this.name = 'LocalChangesProtectedError';
    this.repoId = repoId;
    this.modifiedFiles = modifiedFiles;
  }
}

async function listWorkingTreeModifiedFiles(repoDir: string): Promise<CommitChangedFile[]> {
  const hasGit = await hasGitDirectory(repoDir);
  if (!hasGit) return [];
  const raw = await runReadOnlyGit(
    ['-c', 'core.quotepath=false', 'status', '--porcelain', '-uall'],
    { cwd: repoDir, timeoutMs: 10_000 }
  ).catch(() => '');
  const files: CommitChangedFile[] = [];
  for (const line of raw.split('\n')) {
    if (line.length < 4) continue;
    const statusCode = line.slice(0, 2);
    let filePath = line.slice(3).trim();
    if (filePath.includes(' -> ')) {
      filePath = filePath.split(' -> ').pop()?.trim() || filePath;
    }
    const normalized = filePath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (
      !normalized ||
      normalized === '.masirsaz-meta.json' ||
      normalized.endsWith('/.masirsaz-meta.json') ||
      normalized.startsWith('.git/')
    ) {
      continue;
    }
    let status: CommitFileChangeStatus = 'modified';
    if (statusCode.includes('?') || statusCode.includes('A')) status = 'added';
    else if (statusCode.includes('D')) status = 'deleted';
    else if (statusCode.includes('R')) status = 'renamed';
    files.push({ path: normalized, status });
  }
  return files;
}

async function pullOrResetReadOnlyClone(
  repoDir: string,
  githubToken?: string,
  opts?: { forceReset?: boolean; repoId?: string }
): Promise<{ tokenIgnored: boolean }> {
  if (!opts?.forceReset) {
    const dirtyFiles = await listWorkingTreeModifiedFiles(repoDir);
    if (dirtyFiles.length > 0) {
      throw new LocalChangesProtectedError(opts?.repoId || path.basename(repoDir), dirtyFiles);
    }
  }

  const forceSyncToRemote = async (token?: string) => {
    const branch = await runReadOnlyGit(['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: repoDir,
      timeoutMs: 8_000,
    }).catch(() => 'HEAD');
    await runReadOnlyGit(
      ['fetch', '--depth', '20', 'origin', branch === 'HEAD' ? 'HEAD' : branch],
      {
        cwd: repoDir,
        githubToken: token,
      }
    );
    await runReadOnlyGit(['reset', '--hard', 'FETCH_HEAD'], {
      cwd: repoDir,
      timeoutMs: 15_000,
    });
    await runReadOnlyGit(['clean', '-fd', '-e', '.masirsaz-meta.json'], {
      cwd: repoDir,
      timeoutMs: 15_000,
    }).catch((err) => {
      console.warn('[gitService] caught error:', err);
    });
  };

  const attempt = async (token?: string) => {
    if (opts?.forceReset) {
      await forceSyncToRemote(token);
      return;
    }
    try {
      await runReadOnlyGit(['pull', '--ff-only', '--no-edit'], {
        cwd: repoDir,
        githubToken: token,
      });
    } catch (err) {
      const raw = getRawGitErrorText(err);

      // If history diverged / force-pushed on remote, re-sync ONLY when no local edits exist
      if (
        raw.includes('not possible to fast-forward') ||
        raw.includes('divergent branches') ||
        raw.includes('fatal: refusing to merge unrelated') ||
        raw.includes("couldn't find remote ref")
      ) {
        const dirtyFiles = await listWorkingTreeModifiedFiles(repoDir);
        if (dirtyFiles.length > 0) {
          throw new LocalChangesProtectedError(opts?.repoId || path.basename(repoDir), dirtyFiles);
        }
        await forceSyncToRemote(token);
        return;
      }
      throw err;
    }
  };

  try {
    await attempt(githubToken);
    return { tokenIgnored: false };
  } catch (err) {
    if (githubToken && githubToken.trim() && isAuthOrNotFoundGitError(err)) {
      try {
        await attempt(undefined);
        return { tokenIgnored: true };
      } catch (fallbackErr) {
        console.warn('[gitService] tokenless pull/reset fallback failed:', fallbackErr instanceof Error ? fallbackErr.message : fallbackErr);
        throw err;
      }
    }
    throw err;
  }
}

async function writeRepoMeta(
  repoDir: string,
  summary: RepoSummary,
  extra?: Pick<StoredRepoMeta, 'mode' | 'branch' | 'headSha' | 'commits' | 'latestCommitFiles'>
): Promise<void> {
  const metaPath = path.join(repoDir, '.masirsaz-meta.json');
  const payload: StoredRepoMeta = {
    id: summary.id,
    url: summary.url,
    owner: summary.owner,
    repo: summary.repo,
    lastSyncedAt: summary.lastSyncedAt,
    ...(extra || {}),
  };
  await fs.writeFile(metaPath, JSON.stringify(payload, null, 2), 'utf-8');
}

async function recloneAtomically(
  url: string,
  repoDir: string,
  githubToken?: string
): Promise<{ tokenIgnored: boolean }> {
  const baseDir = await ensureWritableReposBaseDir();
  const tmpDir = path.join(
    baseDir,
    `.tmp_${path.basename(repoDir)}_${crypto.randomBytes(4).toString('hex')}`
  );
  await fs.rm(tmpDir, { recursive: true, force: true }).catch((err) => {
    console.warn('[gitService] caught error:', err);
  });
  try {
    const res = await cloneIntoDir(url, tmpDir, githubToken);
    await fs.rm(repoDir, { recursive: true, force: true });
    await fs.rename(tmpDir, repoDir);
    return res;
  } catch (err) {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch((cleanupErr) => {
      console.warn('[gitService] caught error:', cleanupErr);
    });
    throw err;
  }
}

async function syncViaGitHubArchiveAtomically(
  parsed: { id: string; url: string; owner: string; repo: string },
  repoDir: string,
  githubToken?: string,
  context: 'clone' | 'pull' = 'clone'
): Promise<{ summary: RepoSummary; tokenIgnored: boolean }> {
  const baseDir = await ensureWritableReposBaseDir();
  const tmpDir = path.join(
    baseDir,
    `.tmp_${path.basename(repoDir)}_${crypto.randomBytes(4).toString('hex')}`
  );
  await fs.rm(tmpDir, { recursive: true, force: true }).catch((err) => {
    console.warn('[gitService] caught error:', err);
  });
  try {
    const archive = await downloadRepoViaGitHubApi(
      parsed.owner,
      parsed.repo,
      tmpDir,
      githubToken,
      context
    );
    await fs.rm(repoDir, { recursive: true, force: true });
    await fs.rename(tmpDir, repoDir);

    const tree = await getRepoTree(parsed.id, 5000).catch((err) => {
      console.warn('[gitService] caught error:', err);
      return [];
    });
    const fileCount = tree.filter((t) => t.type === 'file').length;
    const summary: RepoSummary = {
      id: parsed.id,
      url: parsed.url,
      owner: parsed.owner,
      repo: parsed.repo,
      branch: archive.branch,
      lastSyncedAt: new Date().toISOString(),
      fileCount,
      lastCommit: archive.commits[0]
        ? `${archive.commits[0].hash} — ${archive.commits[0].message}`
        : 'بدون کامیت',
      commits: archive.commits,
      latestCommitFiles: archive.latestCommitFiles.slice(0, 120),
    };
    await writeRepoMeta(repoDir, summary, {
      mode: 'github_api',
      branch: archive.branch,
      headSha: archive.headSha,
      commits: archive.commits,
      latestCommitFiles: archive.latestCommitFiles.slice(0, 120),
    });
    return { summary, tokenIgnored: archive.tokenIgnored };
  } catch (err) {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch((cleanupErr) => {
      console.warn('[gitService] caught error:', cleanupErr);
    });
    throw err;
  }
}

export async function cloneOrPullRepo(
  rawUrl: string,
  githubToken?: string,
  opts?: { forceReset?: boolean }
): Promise<{ summary: RepoSummary; action: 'cloned' | 'pulled'; tokenIgnored?: boolean }> {
  const parsed = parseAndValidateGitHubUrl(rawUrl);
  await ensureWritableReposBaseDir();
  const repoDir = resolveSafeRepoDir(parsed.id);
  const hadToken = Boolean(githubToken && githubToken.trim());

  return withRepoLock(parsed.id, async () => {
    const existingMeta = await readStoredRepoMeta(repoDir);
    const hasGitDir = await hasGitDirectory(repoDir);
    const gitAvailable = await isGitBinaryAvailable();

    // Serverless / read-only host without git binary → pure Node.js GitHub tarball API
    if (!gitAvailable) {
      const action: 'cloned' | 'pulled' = existingMeta ? 'pulled' : 'cloned';
      const { summary, tokenIgnored } = await syncViaGitHubArchiveAtomically(
        parsed,
        repoDir,
        githubToken,
        action === 'pulled' ? 'pull' : 'clone'
      );
      return { summary, action, ...(tokenIgnored ? { tokenIgnored: true } : {}) };
    }

    let action: 'cloned' | 'pulled' = 'cloned';
    let tokenIgnored = false;
    if (hasGitDir) {
      action = 'pulled';
      try {
        const pullRes = await pullOrResetReadOnlyClone(repoDir, githubToken, {
          forceReset: opts?.forceReset,
          repoId: parsed.id,
        });
        tokenIgnored = pullRes.tokenIgnored;
      } catch (pullErr) {
        if (pullErr instanceof LocalChangesProtectedError) {
          throw pullErr;
        }
        if (isGitUnavailableError(pullErr)) {
          cachedHasGitBinary = false;
          const { summary, tokenIgnored: archIgnored } = await syncViaGitHubArchiveAtomically(
            parsed,
            repoDir,
            githubToken,
            'pull'
          );
          return { summary, action: 'pulled', ...(archIgnored ? { tokenIgnored: true } : {}) };
        }
        // Recover cleanly from corrupted local clones ONLY when no local edits exist (or forceReset was explicitly confirmed)
        if (!isAuthOrNotFoundGitError(pullErr)) {
          if (!opts?.forceReset) {
            const dirtyFiles = await listWorkingTreeModifiedFiles(repoDir);
            if (dirtyFiles.length > 0) {
              throw new LocalChangesProtectedError(parsed.id, dirtyFiles);
            }
          }
          try {
            const recloneRes = await recloneAtomically(parsed.url, repoDir, githubToken);
            action = 'cloned';
            tokenIgnored = recloneRes.tokenIgnored;
          } catch (recloneErr) {
            throw formatGitError(recloneErr, 'clone', { githubToken, hadToken });
          }
        } else {
          throw formatGitError(pullErr, 'pull', { githubToken, hadToken });
        }
      }
    } else {
      try {
        const cloneRes = await recloneAtomically(parsed.url, repoDir, githubToken);
        tokenIgnored = cloneRes.tokenIgnored;
      } catch (err) {
        if (isGitUnavailableError(err)) {
          cachedHasGitBinary = false;
          const { summary, tokenIgnored: archIgnored } = await syncViaGitHubArchiveAtomically(
            parsed,
            repoDir,
            githubToken,
            'clone'
          );
          return { summary, action: 'cloned', ...(archIgnored ? { tokenIgnored: true } : {}) };
        }
        await fs.rm(repoDir, { recursive: true, force: true }).catch((cleanupErr) => {
          console.warn('[gitService] caught error:', cleanupErr);
        });
        throw formatGitError(err, 'clone', { githubToken, hadToken });
      }
    }

    const summary = await buildRepoSummary(parsed.id, parsed.url, parsed.owner, parsed.repo);
    await writeRepoMeta(repoDir, summary, { mode: 'git' });
    invalidateRepoContextCache(parsed.id);
    return { summary, action, ...(tokenIgnored ? { tokenIgnored: true } : {}) };
  });
}

export async function pullExistingRepoDetailed(
  repoId: string,
  githubToken?: string,
  opts?: { forceReset?: boolean }
): Promise<{ summary: RepoSummary; tokenIgnored?: boolean }> {
  await ensureWritableReposBaseDir();
  const repoDir = resolveSafeRepoDir(repoId);
  const hadToken = Boolean(githubToken && githubToken.trim());

  return withRepoLock(path.basename(repoDir), async () => {
    const meta = await readStoredRepoMeta(repoDir);
    if (!meta) {
      throw new Error('این ریپازیتوری روی سرور یافت نشد. لطفاً دوباره کلون کنید.');
    }
    if (meta.mode === 'local_scratch' || meta.isLocalScratch) {
      throw new Error('این پروژه به‌صورت محلی ساخته شده و هنوز به گیت‌هاب متصل نیست.');
    }

    // Validate stored URL before calling pull
    const parsed = parseAndValidateGitHubUrl(meta.url);
    const hasGitDir = await hasGitDirectory(repoDir);
    const gitAvailable = await isGitBinaryAvailable();

    if (!gitAvailable || meta.mode === 'github_api' || !hasGitDir) {
      const { summary, tokenIgnored } = await syncViaGitHubArchiveAtomically(
        { id: meta.id, url: parsed.url, owner: meta.owner, repo: meta.repo },
        repoDir,
        githubToken,
        'pull'
      );
      return { summary, ...(tokenIgnored ? { tokenIgnored: true } : {}) };
    }

    let tokenIgnored = false;
    try {
      const pullRes = await pullOrResetReadOnlyClone(repoDir, githubToken, {
        forceReset: opts?.forceReset,
        repoId: meta.id,
      });
      tokenIgnored = pullRes.tokenIgnored;
    } catch (err) {
      if (err instanceof LocalChangesProtectedError) {
        throw err;
      }
      if (isGitUnavailableError(err)) {
        cachedHasGitBinary = false;
        const { summary, tokenIgnored: archIgnored } = await syncViaGitHubArchiveAtomically(
          { id: meta.id, url: parsed.url, owner: meta.owner, repo: meta.repo },
          repoDir,
          githubToken,
          'pull'
        );
        return { summary, ...(archIgnored ? { tokenIgnored: true } : {}) };
      }
      throw formatGitError(err, 'pull', { githubToken, hadToken });
    }

    const summary = await buildRepoSummary(meta.id, meta.url, meta.owner, meta.repo);
    await writeRepoMeta(repoDir, summary, { mode: 'git' });
    invalidateRepoContextCache(meta.id);
    return { summary, ...(tokenIgnored ? { tokenIgnored: true } : {}) };
  });
}

export async function pullExistingRepo(
  repoId: string,
  githubToken?: string
): Promise<RepoSummary> {
  const { summary } = await pullExistingRepoDetailed(repoId, githubToken);
  return summary;
}

export interface RemoteUpdateStatus {
  repoId: string;
  url: string;
  branch: string;
  localHash: string;
  remoteHash: string | null;
  hasUpdates: boolean;
  localModifiedCount?: number;
  localModifiedFiles?: CommitChangedFile[];
  checkedAt: string;
}

const REMOTE_UPDATE_CACHE_TTL_MS = 15_000;
const remoteUpdateCache = new Map<string, { expiresAt: number; value: RemoteUpdateStatus }>();

/**
 * Strictly read-only remote check via `git ls-remote` (or GitHub API fallback on serverless)
 * — never modifies the working tree, never merges, never pushes.
 */
export async function checkRepoRemoteUpdates(
  repoId: string,
  githubToken?: string,
  opts?: { forceRefresh?: boolean }
): Promise<RemoteUpdateStatus> {
  await ensureWritableReposBaseDir();
  const repoDir = resolveSafeRepoDir(repoId);
  const hadToken = Boolean(githubToken && githubToken.trim());
  const cacheKey = `${repoId}:${hadToken ? 'auth' : 'anon'}`;

  if (!opts?.forceRefresh) {
    const cached = remoteUpdateCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
  }

  const meta = await readStoredRepoMeta(repoDir);
  if (!meta) {
    throw new Error('این ریپازیتوری روی سرور یافت نشد. لطفاً دوباره کلون کنید.');
  }
  if (meta.mode === 'local_scratch' || meta.isLocalScratch) {
    return {
      repoId: meta.id,
      url: '',
      branch: 'local',
      localHash: '',
      remoteHash: null,
      hasUpdates: false,
      checkedAt: new Date().toISOString(),
    };
  }
  const parsed = parseAndValidateGitHubUrl(meta.url);
  const hasGitDir = await hasGitDirectory(repoDir);
  const gitAvailable = await isGitBinaryAvailable();

  if (!gitAvailable || meta.mode === 'github_api' || !hasGitDir) {
    const branch = meta.branch || 'main';
    const localHash = String(meta.headSha || meta.commits?.[0]?.hash || '');
    const remoteHash = await fetchGitHubRemoteHeadSha(
      parsed.owner,
      parsed.repo,
      branch,
      githubToken
    );
    const result: RemoteUpdateStatus = {
      repoId: meta.id,
      url: meta.url,
      branch,
      localHash: localHash.slice(0, 7),
      remoteHash: remoteHash ? remoteHash.slice(0, 7) : null,
      hasUpdates: Boolean(
        remoteHash &&
          localHash &&
          !remoteHash.toLowerCase().startsWith(localHash.toLowerCase().slice(0, 7))
      ),
      checkedAt: new Date().toISOString(),
    };
    remoteUpdateCache.set(cacheKey, {
      expiresAt: Date.now() + REMOTE_UPDATE_CACHE_TTL_MS,
      value: result,
    });
    return result;
  }

  const [branch, localHash] = await Promise.all([
    runReadOnlyGit(['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: repoDir,
      timeoutMs: 8_000,
    }).catch(() => 'main'),
    runReadOnlyGit(['rev-parse', 'HEAD'], {
      cwd: repoDir,
      timeoutMs: 8_000,
    }),
  ]);

  let remoteRaw: string;
  try {
    remoteRaw = await runReadOnlyGit(['ls-remote', '--heads', 'origin', branch], {
      cwd: repoDir,
      githubToken,
      timeoutMs: 12_000,
    });
  } catch (err) {
    if (hadToken && isAuthOrNotFoundGitError(err)) {
      try {
        remoteRaw = await runReadOnlyGit(['ls-remote', '--heads', 'origin', branch], {
          cwd: repoDir,
          timeoutMs: 12_000,
        });
      } catch (fallbackErr) {
        console.warn('[gitService] tokenless ls-remote fallback failed:', fallbackErr instanceof Error ? fallbackErr.message : fallbackErr);
        throw formatGitError(err, 'check', { githubToken, hadToken });
      }
    } else {
      throw formatGitError(err, 'check', { githubToken, hadToken });
    }
  }

  let remoteHash: string | null = null;
  const firstLine = remoteRaw.split('\n').map((l) => l.trim()).find(Boolean);
  if (firstLine) {
    const candidate = firstLine.split(/\s+/)[0]?.trim();
    if (candidate && /^[0-9a-f]{7,40}$/i.test(candidate)) {
      remoteHash = candidate;
    }
  }

  const result: RemoteUpdateStatus = {
    repoId: meta.id,
    url: meta.url,
    branch,
    localHash: localHash.slice(0, 7),
    remoteHash: remoteHash ? remoteHash.slice(0, 7) : null,
    hasUpdates: Boolean(remoteHash && localHash && remoteHash.toLowerCase() !== localHash.toLowerCase()),
    checkedAt: new Date().toISOString(),
  };
  remoteUpdateCache.set(cacheKey, {
    expiresAt: Date.now() + REMOTE_UPDATE_CACHE_TTL_MS,
    value: result,
  });
  return result;
}

export async function listClonedRepos(): Promise<RepoSummary[]> {
  let baseDir: string;
  try {
    baseDir = await ensureWritableReposBaseDir();
  } catch (err) {
    console.warn('[gitService] listClonedRepos failed to prepare base dir:', err instanceof Error ? err.message : err);
    return [];
  }
  const entries = await fs.readdir(baseDir, { withFileTypes: true }).catch((err) => {
    console.warn('[gitService] listClonedRepos readdir failed:', err instanceof Error ? err.message : err);
    return [];
  });
  const results: RepoSummary[] = [];

  const candidateEntries = entries.filter(
    (entry) => entry.isDirectory() && !entry.name.startsWith('.tmp_')
  );
  const settled = await Promise.all(
    candidateEntries.map(async (entry): Promise<RepoSummary | null> => {
      try {
        const repoDir = resolveSafeRepoDir(entry.name);
        const meta = await readStoredRepoMeta(repoDir);
        if (!meta) return null;
        return await buildRepoSummary(
          meta.id,
          meta.url,
          meta.owner,
          meta.repo,
          meta.lastSyncedAt
        );
      } catch (err) {
        console.warn(`[gitService] skipped incomplete repo dir ${entry.name}:`, err instanceof Error ? err.message : err);
        return null;
      }
    })
  );
  for (const item of settled) {
    if (item) results.push(item);
  }

  return results.sort((a, b) => b.lastSyncedAt.localeCompare(a.lastSyncedAt));
}

export async function getRepoTree(
  repoId: string,
  maxEntries = 1200
): Promise<TreeEntry[]> {
  const repoDir = resolveSafeRepoDir(repoId);
  const collected: TreeEntry[] = [];

  async function walk(currentDir: string, depth: number) {
    if (depth > 12 || collected.length >= maxEntries) return;
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    entries.sort((a, b) => {
      if (a.isDirectory() && !b.isDirectory()) return -1;
      if (!a.isDirectory() && b.isDirectory()) return 1;
      return a.name.localeCompare(b.name);
    });

    const fileBatch: Array<{ entryName: string; full: string; rel: string }> = [];
    for (const entry of entries) {
      if (collected.length + fileBatch.length >= maxEntries) break;
      if (entry.name === '.masirsaz-meta.json') continue;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        if (fileBatch.length > 0) {
          const stats = await Promise.all(
            fileBatch.map((f) => fs.stat(f.full).catch(() => null))
          );
          for (let i = 0; i < fileBatch.length; i++) {
            collected.push({
              path: fileBatch[i].rel,
              name: fileBatch[i].entryName,
              type: 'file',
              size: stats[i]?.size,
            });
          }
          fileBatch.length = 0;
        }
        const full = path.join(currentDir, entry.name);
        const rel = path.relative(repoDir, full).replace(/\\/g, '/');
        collected.push({ path: rel, name: entry.name, type: 'dir' });
        await walk(full, depth + 1);
      } else if (entry.isFile()) {
        const full = path.join(currentDir, entry.name);
        const rel = path.relative(repoDir, full).replace(/\\/g, '/');
        fileBatch.push({ entryName: entry.name, full, rel });
      }
    }
    if (fileBatch.length > 0) {
      const stats = await Promise.all(
        fileBatch.map((f) => fs.stat(f.full).catch(() => null))
      );
      for (let i = 0; i < fileBatch.length; i++) {
        if (collected.length >= maxEntries) break;
        collected.push({
          path: fileBatch[i].rel,
          name: fileBatch[i].entryName,
          type: 'file',
          size: stats[i]?.size,
        });
      }
    }
  }

  try {
    await walk(repoDir, 0);
  } catch (err) {
    if (isEnoentError(err)) {
      console.warn(`[gitService] repo directory missing during getRepoTree (${repoId}):`, repoDir);
      throw new RepoNotFoundOnDiskError(repoId);
    }
    throw err;
  }
  return collected;
}

export async function readRepoFile(
  repoId: string,
  relPath: string,
  maxBytes = 90_000
): Promise<{ path: string; content: string; truncated: boolean; size: number }> {
  const { repoDir, filePath, normalizedRel } = resolveSafeFileInRepo(repoId, relPath);
  if (isSensitiveRepoFile(normalizedRel)) {
    throw new Error('دسترسی به این فایل حساس مجاز نیست.');
  }
  let realRepo: string;
  let realFile: string;
  try {
    realRepo = await fs.realpath(/*turbopackIgnore: true*/ repoDir);
    realFile = await fs.realpath(/*turbopackIgnore: true*/ filePath);
  } catch (err) {
    if (isEnoentError(err)) {
      const repoExists = await fs.access(repoDir).then(() => true).catch(() => false);
      if (!repoExists) {
        console.warn(`[gitService] repo directory missing during readRepoFile (${repoId})`);
        throw new RepoNotFoundOnDiskError(repoId);
      }
      throw new Error(`فایل «${normalizedRel}» در مخزن «${repoId}» یافت نشد.`);
    }
    throw err;
  }
  if (!realFile.startsWith(realRepo + path.sep)) {
    throw new Error('مسیر فایل خارج از محدوده مخزن است.');
  }
  const realRel = path.relative(realRepo, realFile).replace(/\\/g, '/');
  if (isSensitiveRepoFile(realRel)) {
    throw new Error('دسترسی به این فایل حساس مجاز نیست.');
  }
  const st = await fs.stat(/*turbopackIgnore: true*/ realFile);
  if (!st.isFile()) {
    throw new Error('مسیر انتخاب‌شده یک فایل نیست.');
  }

  const readLen = Math.min(st.size, maxBytes);
  const handle = await fs.open(/*turbopackIgnore: true*/ realFile, 'r');
  try {
    const buffer = Buffer.alloc(readLen);
    await handle.read(buffer, 0, readLen, 0);
    if (buffer.includes(0)) {
      throw new Error('این فایل باینری است و قابل نمایش متنی نیست.');
    }
    return {
      path: normalizedRel,
      content: buffer.toString('utf-8'),
      truncated: st.size > maxBytes,
      size: st.size,
    };
  } finally {
    await handle.close();
  }
}

export async function getLatestCommitChanges(
  repoId: string
): Promise<{ commitHash?: string; files: CommitChangedFile[] }> {
  const repoDir = resolveSafeRepoDir(repoId);
  const meta = await readStoredRepoMeta(repoDir);
  const hasGitDir = await hasGitDirectory(repoDir);
  if (meta?.mode === 'github_api' || !hasGitDir) {
    return {
      commitHash: meta?.headSha ? meta.headSha.slice(0, 7) : meta?.commits?.[0]?.hash,
      files: meta?.latestCommitFiles || [],
    };
  }
  const commitHash = await runReadOnlyGit(['rev-parse', '--short', 'HEAD'], {
    cwd: repoDir,
    timeoutMs: 8_000,
  }).catch(() => undefined);

  if (!commitHash) {
    return { files: [] };
  }

  const hasParent = await runReadOnlyGit(['rev-parse', '--verify', '--quiet', 'HEAD~1'], {
    cwd: repoDir,
    timeoutMs: 6_000,
  })
    .then(() => true)
    .catch(() => false);

  const args = hasParent
    ? ['-c', 'core.quotepath=false', 'diff-tree', '--no-commit-id', '--name-status', '-r', '-m', '--first-parent', 'HEAD']
    : ['-c', 'core.quotepath=false', 'diff-tree', '--no-commit-id', '--name-status', '-r', '--root', 'HEAD'];

  const raw = await runReadOnlyGit(args, {
    cwd: repoDir,
    timeoutMs: 12_000,
  }).catch(() => '');

  const seen = new Map<string, CommitFileChangeStatus>();
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split('\t');
    const rawStatus = (parts[0] || '').trim().toUpperCase();
    let status: CommitFileChangeStatus;
    let filePath = '';

    if (rawStatus.startsWith('R') || rawStatus.startsWith('C')) {
      status = 'renamed';
      filePath = (parts[2] || parts[1] || '').trim();
    } else if (rawStatus.startsWith('A')) {
      status = 'added';
      filePath = (parts[1] || '').trim();
    } else if (rawStatus.startsWith('D')) {
      status = 'deleted';
      filePath = (parts[1] || '').trim();
    } else {
      status = 'modified';
      filePath = (parts[1] || '').trim();
    }

    const normalized = filePath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (
      !normalized ||
      normalized === '.masirsaz-meta.json' ||
      normalized.endsWith('/.masirsaz-meta.json') ||
      normalized.startsWith('.git/')
    ) {
      continue;
    }
    seen.set(normalized, status);
  }

  const order: Record<CommitFileChangeStatus, number> = {
    modified: 0,
    added: 1,
    renamed: 2,
    deleted: 3,
  };

  const files: CommitChangedFile[] = [...seen.entries()]
    .map(([filePath, status]) => ({ path: filePath, status }))
    .sort((a, b) => order[a.status] - order[b.status] || a.path.localeCompare(b.path));

  return { commitHash, files };
}

async function buildRepoSummary(
  id: string,
  url: string,
  owner: string,
  repo: string,
  fallbackSyncedAt?: string
): Promise<RepoSummary> {
  const repoDir = resolveSafeRepoDir(id);
  const meta = await readStoredRepoMeta(repoDir);
  const hasGitDir = await hasGitDirectory(repoDir);

  let branch = meta?.branch || 'main';
  let commits: StoredCommitEntry[] = meta?.commits || [];
  let latestCommitFiles: CommitChangedFile[] = meta?.latestCommitFiles || [];

  let fileCount = 0;
  if (hasGitDir && meta?.mode !== 'github_api') {
    const [resolvedBranch, logRaw, latestChanges, tree] = await Promise.all([
      runReadOnlyGit(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repoDir }).catch(
        () => 'main'
      ),
      runReadOnlyGit(['log', '-n', '10', '--pretty=format:%h||%cs||%s'], {
        cwd: repoDir,
      }).catch(() => ''),
      getLatestCommitChanges(id).catch(() => ({
        files: [] as CommitChangedFile[],
      })),
      getRepoTree(id, 5000).catch(() => []),
    ]);
    branch = resolvedBranch;
    commits = logRaw
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [hash = '', date = '', ...msgParts] = line.split('||');
        return { hash, date, message: msgParts.join('||').trim() };
      });
    latestCommitFiles = latestChanges.files;
    fileCount = tree.filter((t) => t.type === 'file').length;
  } else {
    const tree = await getRepoTree(id, 5000).catch(() => []);
    fileCount = tree.filter((t) => t.type === 'file').length;
  }

  return {
    id,
    url,
    owner,
    repo,
    branch,
    lastSyncedAt: fallbackSyncedAt || new Date().toISOString(),
    lastEditedAt: meta?.lastEditedAt,
    fileCount,
    lastCommit:
      meta?.mode === 'local_scratch' || meta?.isLocalScratch
        ? 'فضای کاری محلی (شروع از صفر)'
        : commits[0]
        ? `${commits[0].hash} — ${commits[0].message}`
        : 'بدون کامیت',
    commits,
    latestCommitFiles: latestCommitFiles.slice(0, 120),
    isLocalScratch: Boolean(meta?.mode === 'local_scratch' || meta?.isLocalScratch),
  };
}

function isReadableTextFile(relPath: string): boolean {
  const lower = relPath.toLowerCase();
  const base = path.basename(lower);
  if (
    lower.endsWith('package-lock.json') ||
    lower.endsWith('yarn.lock') ||
    lower.endsWith('pnpm-lock.yaml') ||
    base.endsWith('.pem') ||
    base.endsWith('.key') ||
    base.endsWith('.p12') ||
    base.endsWith('.pfx')
  ) {
    return false;
  }
  if (base.startsWith('.env') && base !== '.env.example' && base !== '.env.local.example') {
    return false;
  }
  if (
    base === 'dockerfile' ||
    base === 'readme' ||
    base === '.env.example' ||
    base === '.env.local.example' ||
    base === '.gitignore' ||
    base === '.editorconfig'
  ) {
    return true;
  }
  const ext = path.extname(lower);
  return TEXT_EXTENSIONS.has(ext);
}

const lastAutoSyncAt = new Map<string, number>();
const AUTO_SYNC_INTERVAL_MS = 90_000;

const CONTEXT_CACHE_TTL_MS = 60_000;
const CONTEXT_CACHE_MAX_ENTRIES = 40;

interface CachedContextEntry {
  repoId: string;
  versionKey: string;
  expiresAt: number;
  result: RepoContextResult;
}

const repoContextCache = new Map<string, CachedContextEntry>();

export function invalidateRepoContextCache(repoId?: string): void {
  if (!repoId) {
    repoContextCache.clear();
    remoteUpdateCache.clear();
    return;
  }
  for (const [key, entry] of repoContextCache.entries()) {
    if (entry.repoId === repoId) {
      repoContextCache.delete(key);
    }
  }
  for (const key of remoteUpdateCache.keys()) {
    if (key.startsWith(`${repoId}:`)) {
      remoteUpdateCache.delete(key);
    }
  }
}

function getCachedRepoContext(cacheKey: string, versionKey: string): RepoContextResult | null {
  const entry = repoContextCache.get(cacheKey);
  if (!entry) return null;
  if (entry.versionKey !== versionKey || Date.now() > entry.expiresAt) {
    repoContextCache.delete(cacheKey);
    return null;
  }
  // Refresh LRU order
  repoContextCache.delete(cacheKey);
  repoContextCache.set(cacheKey, entry);
  return { ...entry.result, cacheHit: true };
}

function setCachedRepoContext(
  cacheKey: string,
  repoId: string,
  versionKey: string,
  result: RepoContextResult
): void {
  if (result.missing) return;
  if (repoContextCache.size >= CONTEXT_CACHE_MAX_ENTRIES) {
    const oldestKey = repoContextCache.keys().next().value;
    if (oldestKey !== undefined) {
      repoContextCache.delete(oldestKey);
    }
  }
  repoContextCache.set(cacheKey, {
    repoId,
    versionKey,
    expiresAt: Date.now() + CONTEXT_CACHE_TTL_MS,
    result: { ...result, cacheHit: false },
  });
}

function buildContextCacheKey(params: {
  mode: 'full' | 'compact';
  repoId: string;
  provider?: string;
  deep?: boolean;
  queryText?: string;
  targetFiles?: string[];
  maxSnippets?: number;
  maxCharsPerSnippet?: number;
  maxTotalChars?: number;
}): string {
  const normTargets = [...(params.targetFiles || [])]
    .map((f) => f.replace(/\\/g, '/').replace(/^\/+/, '').trim())
    .filter(Boolean)
    .sort()
    .join(',');
  const normQuery = String(params.queryText || '').trim().toLowerCase().slice(0, 400);
  const raw = [
    params.mode,
    params.repoId,
    String(params.provider || 'server_gemini').toLowerCase(),
    String(params.deep !== false),
    normTargets,
    normQuery,
    String(params.maxSnippets ?? ''),
    String(params.maxCharsPerSnippet ?? ''),
    String(params.maxTotalChars ?? ''),
  ].join('|');
  return crypto.createHash('sha1').update(raw).digest('hex');
}

export function estimateTokensFromChars(charCount: number): number {
  if (!charCount || charCount <= 0) return 0;
  // ~3.5 characters per token is a reliable conservative estimate for mixed code/Persian text
  return Math.ceil(charCount / 3.5);
}

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return estimateTokensFromChars(text.length);
}

export function getContextBudget(provider?: string, deep = true): {
  maxTotalChars: number;
  maxFiles: number;
  perFileLimit: number;
  treeFetchLimit: number;
  treeShowLimit: number;
  maxTokensBudget: number;
} {
  const p = String(provider || 'server_gemini').toLowerCase();
  if (p === 'custom') {
    return {
      maxTotalChars: 700_000,
      maxFiles: deep ? 140 : 90,
      perFileLimit: 150_000,
      treeFetchLimit: 5000,
      treeShowLimit: 2500,
      maxTokensBudget: 200_000,
    };
  }
  if (p === 'openai') {
    return {
      maxTotalChars: deep ? 750_000 : 700_000,
      maxFiles: deep ? 220 : 140,
      perFileLimit: 160_000,
      treeFetchLimit: 5000,
      treeShowLimit: 3000,
      maxTokensBudget: 215_000,
    };
  }
  if (p === 'anthropic') {
    return {
      maxTotalChars: deep ? 850_000 : 750_000,
      maxFiles: deep ? 300 : 200,
      perFileLimit: 180_000,
      treeFetchLimit: 5000,
      treeShowLimit: 3500,
      maxTokensBudget: 245_000,
    };
  }
  // gemini, server_gemini — leverages large context window so small/medium/full apps load 100% verbatim
  return {
    maxTotalChars: deep ? 900_000 : 800_000,
    maxFiles: deep ? 400 : 260,
    perFileLimit: 220_000,
    treeFetchLimit: 5000,
    treeShowLimit: 4000,
    maxTokensBudget: 260_000,
  };
}

export interface SmartChunkResult {
  content: string;
  chunked: boolean;
  strategy: 'verbatim' | 'smart_chunk';
  originalChars: number;
  keptChars: number;
  omittedChunks: number;
  symbolSummary: string[];
}

function extractSymbolSummary(text: string, lineOffset: number, limit = 35): string[] {
  const symbolRe =
    /^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function|const|class|interface|type|enum)\s+([A-Za-z_][A-Za-z0-9_]*)\b/gm;
  const found: string[] = [];
  const seen = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = symbolRe.exec(text)) !== null && found.length < limit) {
    const name = match[1];
    if (seen.has(name)) continue;
    seen.add(name);
    const localLine = text.slice(0, match.index).split('\n').length;
    found.push(`L${lineOffset + localLine - 1}: ${name}`);
  }
  return found;
}

function splitIntoLogicalChunks(
  lines: string[],
  startLineNumber: number,
  targetChunkChars = 2_400
): Array<{ startLine: number; endLine: number; text: string }> {
  const chunks: Array<{ startLine: number; endLine: number; text: string }> = [];
  let buf: string[] = [];
  let bufChars = 0;
  let chunkStart = startLineNumber;
  const boundaryRe =
    /^\s*(?:export\s+(?:default\s+)?|async\s+function\s+|function\s+|class\s+|interface\s+|type\s+|router\.|app\.(?:get|post|put|patch|delete|use)\()/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineLen = line.length + 1;
    const isBoundary = bufChars >= targetChunkChars * 0.55 && boundaryRe.test(line);

    if (buf.length > 0 && (bufChars + lineLen > targetChunkChars || isBoundary)) {
      chunks.push({
        startLine: chunkStart,
        endLine: chunkStart + buf.length - 1,
        text: buf.join('\n'),
      });
      buf = [];
      bufChars = 0;
      chunkStart = startLineNumber + i;
    }

    buf.push(line);
    bufChars += lineLen;
  }

  if (buf.length > 0) {
    chunks.push({
      startLine: chunkStart,
      endLine: chunkStart + buf.length - 1,
      text: buf.join('\n'),
    });
  }

  return chunks;
}

function scoreCodeChunk(text: string, queryTokens: string[]): number {
  const lower = text.toLowerCase();
  let score = 0;

  for (const tok of queryTokens) {
    if (lower.includes(tok)) score += 12;
  }

  const signals: Array<[RegExp, number]> = [
    [/^\s*export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|interface|type)/gm, 4],
    [/\b(?:app|router)\.(?:get|post|put|patch|delete|use)\s*\(/g, 5],
    [/\b(?:throw\s+new|catch\s*\()/g, 2],
    [/\b(?:fetch|SELECT|INSERT|UPDATE|DELETE)\b/g, 2],
    [/\breturn\s*\(/g, 1],
  ];

  for (const [re, weight] of signals) {
    const matches = text.match(re);
    if (matches) {
      score += Math.min(matches.length, 4) * weight;
    }
  }

  return score;
}

/**
 * Smart Chunking + structural summarization for oversized source files.
 * Preserves head (imports/types/setup), highest-signal middle chunks (scored by
 * query keywords and architectural symbols), tail (exports/entrypoints/returns),
 * and a compact line-numbered outline of any omitted declarations.
 */
export function smartChunkCode(
  fullContent: string,
  maxChars: number,
  opts: { queryText?: string; filePath?: string } = {}
): SmartChunkResult {
  const originalChars = fullContent.length;
  if (originalChars <= maxChars || maxChars <= 0) {
    return {
      content: fullContent,
      chunked: false,
      strategy: 'verbatim',
      originalChars,
      keptChars: originalChars,
      omittedChunks: 0,
      symbolSummary: [],
    };
  }

  // Reserve space for structural headers and summary note
  const markerReserve = Math.min(500, Math.floor(maxChars * 0.14));
  const usableBudget = Math.max(200, maxChars - markerReserve);
  const lines = fullContent.split('\n');

  if (lines.length < 12) {
    const headLen = Math.floor(usableBudget * 0.55);
    const tailLen = Math.max(0, usableBudget - headLen);
    const head = fullContent.slice(0, headLen);
    const tail = tailLen > 0 ? fullContent.slice(originalChars - tailLen) : '';
    const omittedChars = Math.max(0, originalChars - head.length - tail.length);
    const content = `${head}\n/* [... SMART-CHUNK: ${omittedChars.toLocaleString('en-US')} chars omitted ...] */\n${tail}`;
    return {
      content,
      chunked: true,
      strategy: 'smart_chunk',
      originalChars,
      keptChars: content.length,
      omittedChunks: 1,
      symbolSummary: [],
    };
  }

  const headBudget = Math.floor(usableBudget * 0.34);
  const tailBudget = Math.floor(usableBudget * 0.28);
  const middleBudget = Math.max(0, usableBudget - headBudget - tailBudget);

  // Build line-bounded head
  let headEndIdx = 0;
  let headChars = 0;
  while (headEndIdx < lines.length && headChars + lines[headEndIdx].length + 1 <= headBudget) {
    headChars += lines[headEndIdx].length + 1;
    headEndIdx++;
  }
  if (headEndIdx === 0) headEndIdx = 1;

  // Build line-bounded tail
  let tailStartIdx = lines.length;
  let tailChars = 0;
  while (
    tailStartIdx > headEndIdx &&
    tailChars + lines[tailStartIdx - 1].length + 1 <= tailBudget
  ) {
    tailStartIdx--;
    tailChars += lines[tailStartIdx].length + 1;
  }

  const headText = lines.slice(0, headEndIdx).join('\n');
  const tailText = lines.slice(tailStartIdx).join('\n');
  const middleLines = lines.slice(headEndIdx, tailStartIdx);

  if (middleLines.length === 0) {
    return {
      content: fullContent,
      chunked: false,
      strategy: 'verbatim',
      originalChars,
      keptChars: originalChars,
      omittedChunks: 0,
      symbolSummary: [],
    };
  }

  const queryTokens = String(opts.queryText || '')
    .toLowerCase()
    .split(/[\s,،.:;()\[\]"'`/\\?!؟]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);

  const chunks = splitIntoLogicalChunks(
    middleLines,
    headEndIdx + 1,
    Math.max(400, Math.min(2_600, Math.floor(middleBudget / 2) || 400))
  );

  const scored = chunks.map((chunk, idx) => ({
    idx,
    chunk,
    score: scoreCodeChunk(chunk.text, queryTokens),
  }));
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);

  const selectedIndices = new Set<number>();
  let usedMiddle = 0;
  for (const item of scored) {
    if (usedMiddle + item.chunk.text.length <= middleBudget) {
      selectedIndices.add(item.idx);
      usedMiddle += item.chunk.text.length;
    }
  }

  const selectedChunks = chunks.filter((_, idx) => selectedIndices.has(idx));
  const omittedChunks = chunks.filter((_, idx) => !selectedIndices.has(idx));
  const omittedSymbols: string[] = [];
  let omittedChars = 0;

  for (const oc of omittedChunks) {
    omittedChars += oc.text.length;
    if (omittedSymbols.length < 30) {
      const syms = extractSymbolSummary(oc.text, oc.startLine, 30 - omittedSymbols.length);
      omittedSymbols.push(...syms);
    }
  }

  const parts: string[] = [headText];

  let prevEndLine = headEndIdx;
  for (const sc of selectedChunks) {
    if (sc.startLine > prevEndLine + 1) {
      parts.push(
        `\n/* [... SMART-CHUNK: lines L${prevEndLine + 1}-L${sc.startLine - 1} summarized below ...] */\n`
      );
    }
    parts.push(sc.text);
    prevEndLine = sc.endLine;
  }

  const summaryText =
    omittedSymbols.length > 0 ? ` | Symbols: ${omittedSymbols.join(', ')}` : '';
  let emittedSummary = false;

  if (tailStartIdx + 1 > prevEndLine + 1) {
    parts.push(
      `\n/* [... SMART-CHUNK: ${omittedChunks.length} middle section(s) (~${Math.max(1, Math.round(omittedChars / 1024))} KB, lines L${prevEndLine + 1}-L${tailStartIdx}) omitted${summaryText} ...] */\n`
    );
    emittedSummary = true;
  } else if (omittedChunks.length > 0) {
    parts.push(
      `\n/* [... SMART-CHUNK SUMMARY: ${omittedChunks.length} middle section(s) (~${Math.max(1, Math.round(omittedChars / 1024))} KB) omitted${summaryText} ...] */\n`
    );
    emittedSummary = true;
  }

  parts.push(tailText);

  let combined = parts.join('\n');
  if (combined.length > maxChars && !emittedSummary) {
    combined = combined.slice(0, maxChars);
  }
  return {
    content: combined,
    chunked: true,
    strategy: 'smart_chunk',
    originalChars,
    keptChars: combined.length,
    omittedChunks: omittedChunks.length,
    symbolSummary: omittedSymbols,
  };
}

function isUsefulSourceFile(relPath: string): boolean {
  if (!isReadableTextFile(relPath)) return false;
  const lower = relPath.toLowerCase();
  if (
    lower.endsWith('.min.js') ||
    lower.endsWith('.min.css') ||
    lower.endsWith('.map') ||
    lower.endsWith('.svg') ||
    lower.endsWith('bun.lock') ||
    lower.endsWith('bun.lockb') ||
    lower.endsWith('next-env.d.ts')
  ) {
    return false;
  }
  return true;
}

export interface RepoContextResult {
  text: string;
  referencedFiles: string[];
  headCommitHash?: string;
  missing?: boolean;
  needsReclone?: boolean;
  totalFiles?: number;
  truncatedFiles?: string[];
  smartChunkedFiles?: string[];
  omittedFiles?: string[];
  estimatedTokens?: number;
  cacheHit?: boolean;
  repoIdentity?: {
    repoId: string;
    owner?: string;
    repo?: string;
    url?: string;
    branch?: string;
  };
}

/**
 * Ensures a cloned repository is present on disk (ephemeral /tmp recovery).
 * If missing and a valid repoUrl is supplied, attempts an automatic re-clone.
 */
export async function ensureRepoAvailableOrReclone(
  repoId: string,
  repoUrl?: string,
  githubToken?: string
): Promise<{ exists: boolean; recloned: boolean; summary?: RepoSummary; error?: string }> {
  try {
    const repoDir = resolveSafeRepoDir(repoId);
    const hasDir = await hasGitDirectory(repoDir);
    const meta = await readStoredRepoMeta(repoDir);
    if (hasDir || meta) {
      return { exists: true, recloned: false };
    }
  } catch (err) {
    console.warn(`[gitService] invalid repoId in ensureRepoAvailableOrReclone (${repoId}):`, err instanceof Error ? err.message : err);
    return {
      exists: false,
      recloned: false,
      error: `شناسه مخزن (${repoId}) نامعتبر است.`,
    };
  }

  if (!repoUrl) {
    return {
      exists: false,
      recloned: false,
      error: `مخزن «${repoId}» روی دیسک موقت سرور یافت نشد. لطفاً دوباره کلون کنید.`,
    };
  }

  try {
    const res = await cloneOrPullRepo(repoUrl, githubToken);
    return { exists: true, recloned: true, summary: res.summary };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'خطا در کلون خودکار مجدد مخزن.';
    console.warn(`[gitService] auto re-clone failed for ${repoId}:`, msg);
    return { exists: false, recloned: false, error: msg };
  }
}

/**
 * Builds a comprehensive, grounded, and optionally freshly-pulled repository
 * context snapshot for AI calls, scaling automatically with the active provider.
 */
export async function buildRepoContext(
  repoId: string | undefined,
  opts: {
    queryText?: string;
    targetFiles?: string[];
    deep?: boolean;
    provider?: string;
    githubToken?: string;
    autoSync?: boolean;
    bypassCache?: boolean;
  } = {}
): Promise<RepoContextResult> {
  if (!repoId) {
    return {
      text: 'هنوز هیچ ریپازیتوری گیت‌هابی کلون نشده است.',
      referencedFiles: [],
      missing: false,
      totalFiles: 0,
      truncatedFiles: [],
      omittedFiles: [],
    };
  }
  let repoDir: string;
  let storedMeta: StoredRepoMeta | null = null;
  let hasGitDir = false;
  try {
    repoDir = resolveSafeRepoDir(repoId);
    hasGitDir = await hasGitDirectory(repoDir);
    storedMeta = await readStoredRepoMeta(repoDir);
    if (!hasGitDir && !storedMeta) {
      return {
        text: `خطا: ریپازیتوری انتخاب‌شده (repoId: ${repoId}) روی دیسک موقت سرور یافت نشد. احتمالاً سرور ری‌استارت شده یا هنوز کلون نشده است؛ لازم است دوباره کلون شود.`,
        referencedFiles: [],
        missing: true,
        needsReclone: true,
        totalFiles: 0,
        truncatedFiles: [],
        omittedFiles: [],
        repoIdentity: { repoId },
      };
    }
  } catch (err) {
    console.warn(`[gitService] buildRepoContext failed to resolve ${repoId}:`, err instanceof Error ? err.message : err);
    return {
      text: `خطا: شناسه ریپازیتوری انتخاب‌شده (${repoId}) نامعتبر است یا روی سرور موجود نیست.`,
      referencedFiles: [],
      missing: true,
      needsReclone: true,
      totalFiles: 0,
      truncatedFiles: [],
      omittedFiles: [],
      repoIdentity: { repoId },
    };
  }

  // Strictly read the latest local code on disk unless caller explicitly opts into autoSync.
  let autoSyncNote =
    'خوانده‌شده مستقیم از آخرین کد و تغییرات محلی پروژه روی دیسک (بدون Pull خودکار از گیت‌هاب).';
  if (opts.autoSync === true) {
    const prevSync = lastAutoSyncAt.get(repoId) || 0;
    if (Date.now() - prevSync > AUTO_SYNC_INTERVAL_MS) {
      lastAutoSyncAt.set(repoId, Date.now());
      try {
        const dirtyRaw = hasGitDir
          ? await runReadOnlyGit(['status', '--porcelain', '-uall'], {
              cwd: repoDir,
              timeoutMs: 8_000,
            }).catch((err) => {
              console.warn(`[gitService] git status check failed for ${repoId}:`, err instanceof Error ? err.message : err);
              return '';
            })
          : '';
        const hasLocalEdits = dirtyRaw
          .split('\n')
          .map((l) => l.trim())
          .some((l) => l && !l.endsWith('.masirsaz-meta.json'));
        if (hasLocalEdits) {
          autoSyncNote =
            'به دلیل وجود تغییرات ویرایش‌شده محلی، همگام‌سازی خودکار متوقف شد تا کدهای شما حفظ شوند.';
        } else {
          await pullExistingRepo(repoId, opts.githubToken);
          autoSyncNote = 'آخرین تغییرات از گیت‌هاب بررسی و همگام‌سازی شد.';
        }
      } catch (err) {
        console.warn(`[gitService] autoSync skipped for ${repoId}:`, err instanceof Error ? err.message : err);
      }
    }
  }

  const deep = opts.deep !== false;
  const budget = getContextBudget(opts.provider, deep);
  const useGitHistory = hasGitDir && storedMeta?.mode !== 'github_api';

  const headCommitHash = useGitHistory
    ? await runReadOnlyGit(['rev-parse', '--short', 'HEAD'], { cwd: repoDir }).catch(
        () => undefined
      )
    : storedMeta?.headSha
    ? storedMeta.headSha.slice(0, 7)
    : storedMeta?.commits?.[0]?.hash;

  const localModifiedFiles = useGitHistory
    ? await listWorkingTreeModifiedFiles(repoDir).catch(() => [])
    : [];
  const localEditSig = localModifiedFiles.map((f) => `${f.status}:${f.path}`).join('|');
  const cacheVersionKey = `${headCommitHash || 'nohead'}::${storedMeta?.lastSyncedAt || ''}::${storedMeta?.lastEditedAt || ''}::${localEditSig}`;
  const cacheKey = buildContextCacheKey({
    mode: 'full',
    repoId,
    provider: opts.provider,
    deep,
    queryText: opts.queryText,
    targetFiles: opts.targetFiles,
  });

  if (!opts.bypassCache && opts.autoSync !== true) {
    const cached = getCachedRepoContext(cacheKey, cacheVersionKey);
    if (cached) {
      return cached;
    }
  }

  const tree = await getRepoTree(repoId, budget.treeFetchLimit);
  const files = tree.filter((t) => t.type === 'file').map((t) => t.path);

  const commitsRaw = useGitHistory
    ? await runReadOnlyGit(['log', '-n', deep ? '25' : '15', '--pretty=format:%h (%cs) %s'], {
        cwd: repoDir,
      }).catch(() => '')
    : (storedMeta?.commits || [])
        .map((c) => `${c.hash} (${c.date}) ${c.message}`)
        .join('\n');

  const recentChangedRaw = useGitHistory
    ? await runReadOnlyGit(
        ['log', '-n', deep ? '10' : '6', '--name-only', '--pretty=format:---COMMIT %h %s---'],
        { cwd: repoDir }
      ).catch(() => '')
    : (storedMeta?.latestCommitFiles || []).map((f) => f.path).join('\n');

  const branch = useGitHistory
    ? await runReadOnlyGit(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repoDir }).catch(
        () => 'main'
      )
    : storedMeta?.branch || 'main';

  // Ordered priority selection so critical, queried, and changed files always fit first
  const candidateSet = new Set<string>();
  const referencedFiles: string[] = [];

  const tryAdd = (rel: string) => {
    if (candidateSet.size >= budget.maxFiles) return;
    if (files.includes(rel) && isUsefulSourceFile(rel)) {
      candidateSet.add(rel);
    }
  };

  // 1. Explicitly requested target files
  for (const tf of opts.targetFiles || []) {
    const clean = tf.replace(/\\/g, '/').replace(/^\/+/, '').trim();
    if (clean) tryAdd(clean);
  }

  // 1b. Locally edited / uncommitted working-tree files (highest priority after explicit targets)
  for (const lf of localModifiedFiles) {
    if (lf.status !== 'deleted') tryAdd(lf.path);
  }

  // 2. Exact path / basename matches mentioned in the user's prompt/query
  const query = String(opts.queryText || '').toLowerCase();
  if (query) {
    for (const f of files) {
      if (candidateSet.size >= budget.maxFiles) break;
      const lowerF = f.toLowerCase();
      const base = path.basename(lowerF);
      if (query.includes(lowerF) || (base.length >= 5 && query.includes(base))) {
        tryAdd(f);
      }
    }
  }

  // 3. Core project config, schemas, entry points, and rules
  const priorityFiles = [
    'package.json',
    'README.md',
    'next.config.ts',
    'next.config.js',
    'next.config.mjs',
    'postcss.config.mjs',
    'postcss.config.js',
    'vite.config.ts',
    'tsconfig.json',
    '.env.example',
    'firestore.rules',
    'src/db/schema.ts',
    'prisma/schema.prisma',
    'src/types.ts',
    'src/app/layout.tsx',
    'src/app/page.tsx',
    'src/app/globals.css',
    'src/App.tsx',
    'server.ts',
  ];
  for (const pf of priorityFiles) {
    tryAdd(pf);
  }

  // 4. Recently modified files in latest commits
  if (recentChangedRaw) {
    const changedLines = recentChangedRaw
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('---COMMIT '));
    for (const rel of changedLines) {
      tryAdd(rel);
    }
  }

  // 5. Keyword-matched files from user query
  if (query) {
    const tokens = query
      .split(/[\s,،.:;()\[\]"'`/\\?!؟]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 3);
    for (const f of files) {
      if (candidateSet.size >= budget.maxFiles) break;
      if (!isUsefulSourceFile(f)) continue;
      const lowerF = f.toLowerCase();
      if (tokens.some((tok) => lowerF.includes(tok))) {
        candidateSet.add(f);
      }
    }
  }

  // 6. High-value architectural files (API routes, server helpers, auth, security, middleware, schemas)
  for (const f of files) {
    if (candidateSet.size >= budget.maxFiles) break;
    const lower = f.toLowerCase();
    if (
      isUsefulSourceFile(f) &&
      (lower.includes('/api/') ||
        lower.includes('/server/') ||
        lower.includes('auth') ||
        lower.includes('middleware') ||
        lower.includes('schema') ||
        lower.includes('security') ||
        lower.includes('rules') ||
        lower.includes('sitemap') ||
        lower.includes('robots') ||
        lower.includes('/lib/'))
    ) {
      candidateSet.add(f);
    }
  }

  // 7. Primary application directories & root files
  for (const f of files) {
    if (candidateSet.size >= budget.maxFiles) break;
    if (
      isUsefulSourceFile(f) &&
      (f.startsWith('src/') ||
        f.startsWith('app/') ||
        f.startsWith('pages/') ||
        f.startsWith('components/') ||
        f.startsWith('lib/') ||
        f.startsWith('server/') ||
        !f.includes('/'))
    ) {
      candidateSet.add(f);
    }
  }

  // 8. Every remaining readable source file anywhere in the repo (100% coverage)
  for (const f of files) {
    if (candidateSet.size >= budget.maxFiles) break;
    if (isUsefulSourceFile(f)) {
      candidateSet.add(f);
    }
  }

  const snippets: string[] = [];
  const truncatedFiles: string[] = [];
  const smartChunkedFiles: string[] = [];
  const omittedFiles: string[] = [];
  let totalChars = 0;

  for (const rel of candidateSet) {
    if (!isUsefulSourceFile(rel)) continue;
    const remainingBudget = budget.maxTotalChars - totalChars;
    if (remainingBudget < 1_000) {
      omittedFiles.push(rel);
      continue;
    }
    try {
      // Read enough bytes (up to 500 KB) so Smart Chunking sees head, middle, and tail of large files
      const f = await readRepoFile(repoId, rel, Math.min(500_000, budget.perFileLimit + 280_000));
      const allowed = Math.min(budget.perFileLimit, remainingBudget);
      const chunkResult = smartChunkCode(f.content, allowed, {
        queryText: opts.queryText,
        filePath: rel,
      });
      const isCut = f.truncated || chunkResult.chunked;
      const label = chunkResult.chunked
        ? ' [SMART-CHUNKED]'
        : f.truncated
        ? ' [TRUNCATED]'
        : ' [FULL]';
      const diskTruncatedNote = f.truncated
        ? `\n/* [... File exceeded 500 KB read cap on disk (${Math.round(f.size / 1024)} KB total) ...] */`
        : '';

      if (isCut) {
        truncatedFiles.push(rel);
      }
      if (chunkResult.chunked) {
        smartChunkedFiles.push(rel);
      }

      snippets.push(
        `--- FILE: ${rel}${label} (${f.size.toLocaleString('en-US')} bytes) ---\n${chunkResult.content}${diskTruncatedNote}`
      );
      referencedFiles.push(rel);
      totalChars += chunkResult.content.length;
    } catch (err) {
      console.warn(`[gitService] skipped unreadable file ${rel} in buildRepoContext:`, err instanceof Error ? err.message : err);
    }
  }

  const loadedSet = new Set(referencedFiles);
  for (const f of files) {
    if (isUsefulSourceFile(f) && !loadedSet.has(f) && !omittedFiles.includes(f)) {
      omittedFiles.push(f);
    }
  }

  const repoIdentity = {
    repoId,
    owner: storedMeta?.owner,
    repo: storedMeta?.repo,
    url: storedMeta?.url,
    branch,
  };
  const identityLabel =
    storedMeta?.owner && storedMeta?.repo
      ? `${storedMeta.owner}/${storedMeta.repo}`
      : repoId;

  const text = [
    `=== ACTIVE REPOSITORY IDENTITY (STRICTLY ISOLATED) ===`,
    `Repository: ${identityLabel}`,
    storedMeta?.url ? `URL: ${storedMeta.url}` : '',
    `Repo ID: ${repoId}`,
    `Branch: ${branch}`,
    headCommitHash ? `HEAD Commit: ${headCommitHash}` : '',
    `Source: ${autoSyncNote}`,
    `Rule: ONLY analyze, critique, and reference files from THIS repository (${identityLabel}). NEVER mix facts or filenames from any other repository.`,
    `Coverage: ${files.length} files discovered${tree.length >= budget.treeFetchLimit ? ' (tree capped)' : ''} | ${referencedFiles.length} readable source files loaded (${totalChars.toLocaleString('en-US')} chars, ~${estimateTokensFromChars(totalChars).toLocaleString('en-US')} code tokens)${omittedFiles.length > 0 ? ` | ${omittedFiles.length} readable files NOT loaded in body` : ' | 100% of readable source files loaded'}`,
    smartChunkedFiles.length > 0
      ? `Smart-chunked large files (${smartChunkedFiles.length}): ${smartChunkedFiles.slice(0, 20).join(', ')} (head + relevant middle + tail + symbol outline preserved)`
      : truncatedFiles.length > 0
      ? `Truncated large files (${truncatedFiles.length}): ${truncatedFiles.slice(0, 20).join(', ')}`
      : 'Truncation: NONE — every loaded file is 100% verbatim.',
    omittedFiles.length > 0
      ? `Omitted readable files (tree-only): ${omittedFiles.slice(0, 25).join(', ')}`
      : '',
    localModifiedFiles.length > 0
      ? `Latest local working-tree edits on disk (PRIORITIZE these over old commit history):\n${localModifiedFiles
          .map((f) => `- [${f.status}] ${f.path}`)
          .join('\n')}`
      : '',
    `Recent commits:\n${commitsRaw || 'N/A'}`,
    recentChangedRaw ? `Recently modified files in latest commits:\n${recentChangedRaw.slice(0, 6_000)}` : '',
    `Full file tree:\n${files.slice(0, budget.treeShowLimit).join('\n')}`,
    snippets.length > 0 ? `\nActual source files:\n${snippets.join('\n\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const result: RepoContextResult = {
    text,
    referencedFiles,
    headCommitHash,
    missing: false,
    totalFiles: files.length,
    truncatedFiles,
    smartChunkedFiles,
    omittedFiles,
    estimatedTokens: estimateTokens(text),
    cacheHit: false,
    repoIdentity,
  };

  setCachedRepoContext(cacheKey, repoId, cacheVersionKey, result);
  return result;
}

/**
 * Parses relative and `@/`/`~/` imports from a source file and resolves them
 * against the local cloned repository file list (no external/GitHub access).
 */
export function resolveLocalImports(
  sourceFilePath: string,
  sourceContent: string,
  allFilePaths: Set<string>,
  maxImports = 25
): string[] {
  const importRegex =
    /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  const specifiers = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = importRegex.exec(sourceContent)) !== null) {
    const spec = (match[1] || match[2] || '').trim();
    if (spec.startsWith('./') || spec.startsWith('../') || spec.startsWith('@/') || spec.startsWith('~/')) {
      specifiers.add(spec);
    }
  }

  const dir = path.posix.dirname(sourceFilePath.replace(/\\/g, '/'));
  const candidateExts = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.css', '.scss', '.json'];
  const indexExts = ['/index.ts', '/index.tsx', '/index.js', '/index.jsx'];
  const resolved: string[] = [];
  const seen = new Set<string>();

  for (const spec of specifiers) {
    if (resolved.length >= maxImports) break;
    const baseCandidates: string[] = [];
    if (spec.startsWith('@/') || spec.startsWith('~/')) {
      const stripped = spec.slice(2);
      baseCandidates.push(`src/${stripped}`, stripped);
    } else {
      baseCandidates.push(path.posix.normalize(path.posix.join(dir, spec)));
    }

    let found: string | null = null;
    for (const base of baseCandidates) {
      for (const ext of candidateExts) {
        const cand = base + ext;
        if (allFilePaths.has(cand)) {
          found = cand;
          break;
        }
      }
      if (found) break;
      for (const idx of indexExts) {
        const cand = base + idx;
        if (allFilePaths.has(cand)) {
          found = cand;
          break;
        }
      }
      if (found) break;
    }

    if (found && found !== sourceFilePath && !seen.has(found)) {
      seen.add(found);
      resolved.push(found);
    }
  }

  return resolved;
}

/**
 * Safely deletes a cloned repository folder from disk (strictly inside REPOS_BASE_DIR).
 */
export async function deleteClonedRepo(repoId: string): Promise<{ deleted: boolean }> {
  const repoDir = resolveSafeRepoDir(repoId);
  return withRepoLock(path.basename(repoDir), async () => {
    try {
      await fs.access(repoDir);
    } catch (err) {
      if (!isEnoentError(err)) {
        console.warn(`[gitService] access check failed before deleting ${repoId}:`, err instanceof Error ? err.message : err);
      }
      return { deleted: false };
    }
    await fs.rm(repoDir, { recursive: true, force: true });
    invalidateRepoContextCache(repoId);
    return { deleted: true };
  });
}

/**
 * Token-efficient whole-project context builder: provides the full file tree,
 * recent commits, package.json summary, and targeted short snippets only for the
 * files relevant to the current query — minimizing token usage while keeping full visibility.
 */
export async function buildCompactRepoContext(
  repoId: string | undefined,
  opts: {
    queryText?: string;
    maxSnippets?: number;
    maxCharsPerSnippet?: number;
    maxTotalChars?: number;
  } = {}
): Promise<RepoContextResult> {
  if (!repoId) {
    return {
      text: 'این پروژه مستقل است و هنوز ریپازیتوری گیت‌هابی متصل نشده است (حالت ساخت از صفر).',
      referencedFiles: [],
      missing: false,
      totalFiles: 0,
      truncatedFiles: [],
      omittedFiles: [],
    };
  }

  let repoDir: string;
  let storedMeta: StoredRepoMeta | null = null;
  let hasGitDir = false;
  try {
    repoDir = resolveSafeRepoDir(repoId);
    hasGitDir = await hasGitDirectory(repoDir);
    storedMeta = await readStoredRepoMeta(repoDir);
    if (!hasGitDir && !storedMeta) {
      return {
        text: `ریپازیتوری ${repoId} روی دیسک موقت سرور یافت نشد. لطفاً دوباره کلون کنید.`,
        referencedFiles: [],
        missing: true,
        needsReclone: true,
        totalFiles: 0,
        truncatedFiles: [],
        omittedFiles: [],
        repoIdentity: { repoId },
      };
    }
  } catch (err) {
    console.warn(`[gitService] buildCompactRepoContext failed to resolve ${repoId}:`, err instanceof Error ? err.message : err);
    return {
      text: `شناسه ریپازیتوری ${repoId} نامعتبر است.`,
      referencedFiles: [],
      missing: true,
      needsReclone: true,
      totalFiles: 0,
      truncatedFiles: [],
      omittedFiles: [],
      repoIdentity: { repoId },
    };
  }

  const maxSnippets = opts.maxSnippets ?? 10;
  const maxCharsPerSnippet = opts.maxCharsPerSnippet ?? 3_200;
  const maxTotalChars = opts.maxTotalChars ?? 28_000;

  const headCommitHash = storedMeta?.headSha?.slice(0, 7) || storedMeta?.commits?.[0]?.hash;
  const localModifiedFiles = await listWorkingTreeModifiedFiles(repoDir).catch(() => []);
  const localEditSig = localModifiedFiles.map((f) => `${f.status}:${f.path}`).join('|');
  const cacheVersionKey = `${headCommitHash || 'nohead'}::${storedMeta?.lastSyncedAt || ''}::${storedMeta?.lastEditedAt || ''}::${localEditSig}`;
  const cacheKey = buildContextCacheKey({
    mode: 'compact',
    repoId,
    queryText: opts.queryText,
    maxSnippets,
    maxCharsPerSnippet,
    maxTotalChars,
  });

  const cached = getCachedRepoContext(cacheKey, cacheVersionKey);
  if (cached) {
    return cached;
  }

  const tree = await getRepoTree(repoId, 1500);
  const files = tree.filter((t) => t.type === 'file').map((t) => t.path);
  const commits = (storedMeta?.commits || [])
    .slice(0, 6)
    .map((c) => `${c.hash}: ${c.message}`)
    .join(' | ');

  const queryTokens = String(opts.queryText || '')
    .toLowerCase()
    .split(/[\s,،.:;()\[\]"'`/\\?!؟]+/)
    .filter((t) => t.length >= 3);

  const picked: string[] = [];
  const tryPick = (rel: string) => {
    if (picked.length >= maxSnippets || picked.includes(rel)) return;
    if (files.includes(rel) && isUsefulSourceFile(rel)) picked.push(rel);
  };

  // Locally edited files first so AI always sees latest changes immediately
  for (const lf of localModifiedFiles) {
    if (lf.status !== 'deleted') tryPick(lf.path);
  }

  // Core metadata & entry points first
  for (const core of [
    'package.json',
    'README.md',
    'src/types.ts',
    'src/app/layout.tsx',
    'src/app/page.tsx',
    'src/App.tsx',
    'server.ts',
  ]) {
    tryPick(core);
  }

  // Query-matched files
  if (queryTokens.length > 0) {
    for (const f of files) {
      if (picked.length >= maxSnippets) break;
      const lower = f.toLowerCase();
      if (queryTokens.some((tok) => lower.includes(tok))) {
        tryPick(f);
      }
    }
  }

  // Recent commit files
  for (const cf of storedMeta?.latestCommitFiles || []) {
    if (picked.length >= maxSnippets) break;
    tryPick(cf.path);
  }

  const snippets: string[] = [];
  const referencedFiles: string[] = [];
  const smartChunkedFiles: string[] = [];
  let usedChars = 0;

  for (const rel of picked) {
    const remaining = maxTotalChars - usedChars;
    if (remaining < 400) break;
    try {
      const f = await readRepoFile(repoId, rel, Math.min(180_000, maxCharsPerSnippet * 12));
      const allowance = Math.min(maxCharsPerSnippet, remaining);
      const chunkResult = smartChunkCode(f.content, allowance, {
        queryText: opts.queryText,
        filePath: rel,
      });
      if (chunkResult.chunked) {
        smartChunkedFiles.push(rel);
      }
      const tag = chunkResult.chunked ? ' [SMART-CHUNKED]' : '';
      snippets.push(`--- ${rel}${tag} ---\n${chunkResult.content}`);
      referencedFiles.push(rel);
      usedChars += chunkResult.content.length;
    } catch (err) {
      console.warn(`[gitService] skipped unreadable file ${rel} in buildCompactRepoContext:`, err instanceof Error ? err.message : err);
    }
  }

  const identityLabel =
    storedMeta?.owner && storedMeta?.repo ? `${storedMeta.owner}/${storedMeta.repo}` : repoId;

  const text = [
    `ریپازیتوری فعال (خوانده‌شده مستقیم از آخرین تغییرات کد محلی): ${identityLabel} (${files.length} فایل)`,
    localModifiedFiles.length > 0
      ? `فایل‌های ویرایش‌شده محلی (آخرین تغییرات روی دیسک): ${localModifiedFiles.map((f) => `[${f.status}] ${f.path}`).join(', ')}`
      : '',
    commits ? `آخرین کامیت‌ها: ${commits}` : '',
    `درخت فایل‌ها (ساختار کامل):\n${files.slice(0, 600).join('\n')}`,
    snippets.length > 0 ? `نمونه کدهای کلیدی و مرتبط:\n${snippets.join('\n\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const result: RepoContextResult = {
    text,
    referencedFiles,
    headCommitHash,
    missing: false,
    totalFiles: files.length,
    truncatedFiles: smartChunkedFiles,
    smartChunkedFiles,
    omittedFiles: [],
    estimatedTokens: estimateTokens(text),
    cacheHit: false,
    repoIdentity: {
      repoId,
      owner: storedMeta?.owner,
      repo: storedMeta?.repo,
      url: storedMeta?.url,
      branch: storedMeta?.branch,
    },
  };

  setCachedRepoContext(cacheKey, repoId, cacheVersionKey, result);
  return result;
}

function escapeHtmlBasic(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function createLocalScratchWorkspace(params: {
  name: string;
  template?: 'blank' | 'static-html';
}): Promise<RepoSummary> {
  const rawName = String(params.name || 'my-site').trim().slice(0, 80);
  const slug =
    rawName
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'site';
  const suffix = crypto.randomBytes(4).toString('hex');
  const id = `local_${slug}_${suffix}`.replace(/[^a-z0-9_-]/g, '_');

  await ensureWritableReposBaseDir();
  const repoDir = resolveSafeRepoDir(id);
  await fs.mkdir(repoDir, { recursive: true });

  const template = params.template === 'static-html' ? 'static-html' : 'blank';
  const safeTitle = escapeHtmlBasic(rawName);

  if (template === 'static-html') {
    await fs.writeFile(
      path.join(repoDir, 'index.html'),
      `<!doctype html>
<html lang="fa" dir="rtl">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeTitle}</title>
    <link rel="stylesheet" href="styles.css" />
  </head>
  <body>
    <main class="container">
      <h1>${safeTitle}</h1>
      <p>پروژه محلی آماده است. می‌توانید از همین‌جا کد را ویرایش کنید یا از هوش مصنوعی بخواهید صفحات و قابلیت‌ها را پیاده‌سازی کند.</p>
      <button id="demo-btn" type="button">تست تعامل</button>
      <p id="status" class="status"></p>
    </main>
    <script src="app.js"></script>
  </body>
</html>
`,
      'utf-8'
    );
    await fs.writeFile(
      path.join(repoDir, 'styles.css'),
      `:root {
  color-scheme: dark;
  --bg: #0f172a;
  --card: #1e293b;
  --text: #f1f5f9;
  --muted: #94a3b8;
  --accent: #00d294;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 24px;
  font-family: Vazirmatn, system-ui, sans-serif;
  background: var(--bg);
  color: var(--text);
}

.container {
  max-width: 560px;
  width: 100%;
  padding: 28px;
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: var(--card);
}

h1 {
  margin: 0 0 12px;
  font-size: 24px;
}

p {
  margin: 0 0 18px;
  line-height: 1.8;
  color: var(--muted);
}

button {
  border: 0;
  border-radius: 10px;
  padding: 10px 18px;
  font: inherit;
  font-weight: 700;
  background: var(--accent);
  color: #09090b;
  cursor: pointer;
}

.status {
  margin-top: 14px;
  margin-bottom: 0;
  color: var(--accent);
  font-size: 14px;
}
`,
      'utf-8'
    );
    await fs.writeFile(
      path.join(repoDir, 'app.js'),
      `const btn = document.getElementById('demo-btn');
const status = document.getElementById('status');

let clicks = 0;
if (btn && status) {
  btn.addEventListener('click', () => {
    clicks += 1;
    status.textContent = \`تعداد کلیک‌ها: \${clicks} — اسکریپت با موفقیت اجرا شد.\`;
  });
}
`,
      'utf-8'
    );
  } else {
    // Blank scratch workspace: single empty index.html ready to write or let AI build from scratch
    await fs.writeFile(path.join(repoDir, 'index.html'), '', 'utf-8');
  }

  const now = new Date().toISOString();
  const meta: StoredRepoMeta = {
    id,
    url: '',
    owner: 'local',
    repo: slug,
    branch: 'local',
    mode: 'local_scratch',
    isLocalScratch: true,
    lastSyncedAt: now,
    commits: [],
    latestCommitFiles: [],
  };
  await fs.writeFile(
    path.join(repoDir, '.masirsaz-meta.json'),
    JSON.stringify(meta, null, 2),
    'utf-8'
  );

  return buildRepoSummary(id, '', 'local', slug, now);
}

