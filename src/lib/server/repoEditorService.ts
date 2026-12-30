import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  invalidateRepoContextCache,
  resolveSafeFileInRepo,
  resolveSafeRepoDir,
  type CommitChangedFile,
  type CommitFileChangeStatus,
} from './gitService';
import { buildZipBuffer, type ZipEntry } from './projectZip';
import { isSensitiveRepoFile } from './fileTypes';
import { fetchCommitZipballViaGitHubApi } from './githubArchive';

const execFileAsync = promisify(execFile);

const MAX_EDIT_BYTES = 1_000_000;
const MAX_ZIP_FILE_BYTES = 5 * 1024 * 1024;
const MAX_ZIP_TOTAL_BYTES = 45 * 1024 * 1024;

const ZIP_IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  '.next',
  'dist',
  'build',
  'coverage',
  '.turbo',
  '__pycache__',
  '.venv',
  'venv',
]);

export interface CommitWithFiles {
  hash: string;
  fullHash: string;
  date: string;
  message: string;
  isHead: boolean;
  files: CommitChangedFile[];
}

export function isValidCommitHash(hash: string): boolean {
  return /^[a-f0-9]{7,40}$/i.test(String(hash || '').trim());
}

function assertValidCommitHash(hash: string): string {
  const clean = String(hash || '').trim();
  if (!isValidCommitHash(clean)) {
    throw new Error('شناسه کامیت نامعتبر است.');
  }
  return clean;
}

async function hasGitDir(repoDir: string): Promise<boolean> {
  try {
    const st = await fs.stat(path.join(repoDir, '.git'));
    return st.isDirectory();
  } catch {
    return false;
  }
}

async function runGitText(repoDir: string, args: string[], timeoutMs = 20_000): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd: repoDir,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' },
    shell: false,
    timeout: timeoutMs,
    maxBuffer: 12 * 1024 * 1024,
  });
  return String(stdout ?? '');
}

async function runGitBuffer(
  repoDir: string,
  args: string[],
  timeoutMs = 30_000,
  maxBuffer = 35 * 1024 * 1024
): Promise<Buffer> {
  const { stdout } = await execFileAsync('git', args, {
    cwd: repoDir,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' },
    shell: false,
    encoding: 'buffer',
    timeout: timeoutMs,
    maxBuffer,
  });
  return Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout);
}

async function assertNoSymlinkInPath(repoDir: string, relPath: string): Promise<void> {
  const parts = relPath.split('/').filter(Boolean);
  let current = repoDir;
  for (const part of parts) {
    current = path.join(current, part);
    try {
      const st = await fs.lstat(current);
      if (st.isSymbolicLink()) {
        throw new Error('نوشتن روی لینک‌های سیستمی (symlink) مجاز نیست.');
      }
    } catch (err) {
      if ((err as { code?: string })?.code === 'ENOENT') {
        return;
      }
      throw err;
    }
  }
}

function parseNameStatusLines(raw: string): CommitChangedFile[] {
  const seen = new Map<string, CommitFileChangeStatus>();
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split('\t');
    const code = (parts[0] || '').trim().toUpperCase();
    let status: CommitFileChangeStatus = 'modified';
    let filePath = '';

    if (code.startsWith('R') || code.startsWith('C')) {
      status = 'renamed';
      filePath = (parts[2] || parts[1] || '').trim();
    } else if (code.startsWith('A')) {
      status = 'added';
      filePath = (parts[1] || '').trim();
    } else if (code.startsWith('D')) {
      status = 'deleted';
      filePath = (parts[1] || '').trim();
    } else {
      status = 'modified';
      filePath = (parts[1] || '').trim();
    }

    const normalized = filePath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalized || normalized === '.masirsaz-meta.json' || normalized.startsWith('.git/')) {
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
  return [...seen.entries()]
    .map(([filePath, status]) => ({ path: filePath, status }))
    .sort((a, b) => order[a.status] - order[b.status] || a.path.localeCompare(b.path));
}

async function touchRepoMetaUpdatedAt(repoDir: string): Promise<void> {
  const metaPath = path.join(repoDir, '.masirsaz-meta.json');
  try {
    const raw = await fs.readFile(metaPath, 'utf-8');
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    parsed.lastEditedAt = new Date().toISOString();
    await fs.writeFile(metaPath, JSON.stringify(parsed, null, 2), 'utf-8');
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code !== 'ENOENT') {
      console.warn('[repoEditorService] failed to update metadata timestamp:', err instanceof Error ? err.message : err);
    }
  }
}

export async function saveRepoFile(
  repoId: string,
  relPath: string,
  content: string
): Promise<{ path: string; size: number; savedAt: string }> {
  if (typeof content !== 'string') {
    throw new Error('محتوای فایل نامعتبر است.');
  }
  const { repoDir, filePath, normalizedRel } = resolveSafeFileInRepo(repoId, relPath);
  if (normalizedRel === '.masirsaz-meta.json' || normalizedRel.startsWith('.masirsaz-meta.json/')) {
    throw new Error('ویرایش فایل متادیتای داخلی مجاز نیست.');
  }
  const buf = Buffer.from(content, 'utf-8');
  if (buf.length > MAX_EDIT_BYTES) {
    throw new Error('حجم فایل بیش از حد مجاز (۱ مگابایت) است.');
  }
  if (buf.includes(0)) {
    throw new Error('ذخیره داده باینری در ادیتور متنی مجاز نیست.');
  }

  await fs.access(repoDir);
  await assertNoSymlinkInPath(repoDir, normalizedRel);

  const parentDir = path.dirname(filePath);
  if (parentDir !== repoDir && !parentDir.startsWith(repoDir + path.sep)) {
    throw new Error('مسیر پوشه خارج از محدوده ریپازیتوری است.');
  }
  await fs.mkdir(parentDir, { recursive: true });

  const tmpPath = path.join(
    parentDir,
    `.tmp_edit_${crypto.randomBytes(6).toString('hex')}`
  );
  try {
    await fs.writeFile(tmpPath, buf);
    await fs.rename(tmpPath, filePath);
  } catch (err) {
    await fs.rm(tmpPath, { force: true }).catch((cleanupErr) => {
      console.warn('[repoEditorService] temp file cleanup failed:', cleanupErr);
    });
    throw err;
  }

  await touchRepoMetaUpdatedAt(repoDir);
  invalidateRepoContextCache(repoId);
  return {
    path: normalizedRel,
    size: buf.length,
    savedAt: new Date().toISOString(),
  };
}

const MAX_BINARY_EDIT_BYTES = 8 * 1024 * 1024;
const ALLOWED_BINARY_UPLOAD_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.ico', '.bmp', '.svg',
  '.pdf', '.mp3', '.wav', '.ogg', '.m4a', '.mp4', '.webm',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.json', '.txt', '.md', '.csv', '.xml', '.yaml', '.yml',
  '.html', '.htm', '.css', '.scss', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx',
]);

function isProtectedRepoPath(normalizedRel: string): boolean {
  if (!normalizedRel) return true;
  const parts = normalizedRel.split('/');
  if (parts.some((p) => !p || p === '.' || p === '..' || p.toLowerCase() === '.git')) {
    return true;
  }
  if (normalizedRel === '.masirsaz-meta.json' || normalizedRel.startsWith('.masirsaz-meta.json/')) {
    return true;
  }
  return false;
}

export async function saveRepoBinaryFile(
  repoId: string,
  relPath: string,
  buffer: Buffer
): Promise<{ path: string; size: number; savedAt: string }> {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('داده فایل خالی یا نامعتبر است.');
  }
  if (buffer.length > MAX_BINARY_EDIT_BYTES) {
    throw new Error('حجم فایل بیش از حد مجاز (۸ مگابایت) است.');
  }
  const { repoDir, filePath, normalizedRel } = resolveSafeFileInRepo(repoId, relPath);
  if (isProtectedRepoPath(normalizedRel) || isSensitiveRepoFile(normalizedRel)) {
    throw new Error('نوشتن روی این مسیر مجاز نیست.');
  }
  const ext = path.extname(normalizedRel).toLowerCase();
  if (ext && !ALLOWED_BINARY_UPLOAD_EXTS.has(ext)) {
    throw new Error(`پسوند فایل «${ext}» برای آپلود یا ذخیره باینری مجاز نیست.`);
  }

  await fs.access(repoDir);
  await assertNoSymlinkInPath(repoDir, normalizedRel);

  const parentDir = path.dirname(filePath);
  if (parentDir !== repoDir && !parentDir.startsWith(repoDir + path.sep)) {
    throw new Error('مسیر پوشه خارج از محدوده ریپازیتوری است.');
  }
  await fs.mkdir(parentDir, { recursive: true });

  const tmpPath = path.join(parentDir, `.tmp_bin_${crypto.randomBytes(6).toString('hex')}`);
  try {
    await fs.writeFile(tmpPath, buffer);
    await fs.rename(tmpPath, filePath);
  } catch (err) {
    await fs.rm(tmpPath, { force: true }).catch(() => undefined);
    throw err;
  }

  await touchRepoMetaUpdatedAt(repoDir);
  invalidateRepoContextCache(repoId);
  return {
    path: normalizedRel,
    size: buffer.length,
    savedAt: new Date().toISOString(),
  };
}

export async function createRepoFolder(
  repoId: string,
  relPath: string
): Promise<{ path: string }> {
  const { repoDir, filePath, normalizedRel } = resolveSafeFileInRepo(repoId, relPath);
  if (isProtectedRepoPath(normalizedRel)) {
    throw new Error('نام یا مسیر پوشه غیرمجاز است.');
  }
  await fs.access(repoDir);
  await assertNoSymlinkInPath(repoDir, normalizedRel);
  await fs.mkdir(filePath, { recursive: true });
  await touchRepoMetaUpdatedAt(repoDir);
  invalidateRepoContextCache(repoId);
  return { path: normalizedRel };
}

export async function deleteRepoEntry(
  repoId: string,
  relPath: string
): Promise<{ path: string; type: 'file' | 'dir' }> {
  const { repoDir, filePath, normalizedRel } = resolveSafeFileInRepo(repoId, relPath);
  if (isProtectedRepoPath(normalizedRel) || isSensitiveRepoFile(normalizedRel)) {
    throw new Error('حذف این مسیر مجاز نیست.');
  }
  await fs.access(repoDir);
  const st = await fs.lstat(filePath).catch((err) => {
    if ((err as { code?: string })?.code === 'ENOENT') {
      throw new Error('فایل یا پوشه مورد نظر یافت نشد.');
    }
    throw err;
  });
  if (st.isSymbolicLink()) {
    await fs.unlink(filePath);
    invalidateRepoContextCache(repoId);
    return { path: normalizedRel, type: 'file' };
  }
  const realRepo = await fs.realpath(repoDir);
  const realTarget = await fs.realpath(filePath);
  if (realTarget === realRepo || !realTarget.startsWith(realRepo + path.sep)) {
    throw new Error('حذف مسیر خارج از محدوده ریپازیتوری مجاز نیست.');
  }
  const type: 'file' | 'dir' = st.isDirectory() ? 'dir' : 'file';
  await fs.rm(filePath, { recursive: true, force: false });
  await touchRepoMetaUpdatedAt(repoDir);
  invalidateRepoContextCache(repoId);
  return { path: normalizedRel, type };
}

async function resolveUniqueCopyPath(
  repoDir: string,
  normalizedRel: string,
  isDir = false
): Promise<{ filePath: string; normalizedRel: string }> {
  const candidate = path.resolve(repoDir, normalizedRel);
  const existsInitial = await fs.lstat(candidate).then(() => true).catch(() => false);
  if (!existsInitial) {
    return { filePath: candidate, normalizedRel };
  }
  const dir = path.posix.dirname(normalizedRel);
  const base = path.posix.basename(normalizedRel);
  const dotIdx = isDir ? -1 : base.lastIndexOf('.');
  const stem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
  const ext = dotIdx > 0 ? base.slice(dotIdx) : '';

  for (let i = 1; i <= 50; i += 1) {
    const suffix = i === 1 ? ' copy' : ` copy ${i}`;
    const nextName = `${stem}${suffix}${ext}`;
    const nextRel = dir && dir !== '.' ? `${dir}/${nextName}` : nextName;
    const nextFull = path.resolve(repoDir, nextRel);
    if (!nextFull.startsWith(repoDir + path.sep)) break;
    const taken = await fs.lstat(nextFull).then(() => true).catch(() => false);
    if (!taken) {
      return { filePath: nextFull, normalizedRel: nextRel };
    }
  }
  throw new Error('نام جایگزین یکتا برای کپی پیدا نشد.');
}

export async function renameRepoEntry(
  repoId: string,
  fromRelPath: string,
  toRelPath: string
): Promise<{ fromPath: string; toPath: string; type: 'file' | 'dir' }> {
  const from = resolveSafeFileInRepo(repoId, fromRelPath);
  const to = resolveSafeFileInRepo(repoId, toRelPath);
  if (isProtectedRepoPath(from.normalizedRel) || isProtectedRepoPath(to.normalizedRel)) {
    throw new Error('تغییر نام یا انتقال این مسیر مجاز نیست.');
  }
  if (isSensitiveRepoFile(from.normalizedRel) || isSensitiveRepoFile(to.normalizedRel)) {
    throw new Error('تغییر نام فایل‌های حساس مجاز نیست.');
  }
  if (from.normalizedRel === to.normalizedRel) {
    const st = await fs.lstat(from.filePath);
    return { fromPath: from.normalizedRel, toPath: to.normalizedRel, type: st.isDirectory() ? 'dir' : 'file' };
  }
  // Prevent moving a folder inside itself
  if (to.normalizedRel.startsWith(`${from.normalizedRel}/`)) {
    throw new Error('نمی‌توان یک پوشه را به داخل خودش منتقل کرد.');
  }

  await fs.access(from.repoDir);
  await assertNoSymlinkInPath(from.repoDir, from.normalizedRel);
  await assertNoSymlinkInPath(to.repoDir, to.normalizedRel);

  const srcStat = await fs.lstat(from.filePath).catch(() => {
    throw new Error('فایل یا پوشه مبدأ یافت نشد.');
  });
  const isCaseOnlyRename = from.normalizedRel.toLowerCase() === to.normalizedRel.toLowerCase();
  if (!isCaseOnlyRename) {
    const dstExists = await fs.lstat(to.filePath).then(() => true).catch(() => false);
    if (dstExists) {
      throw new Error(`مسیر «${to.normalizedRel}» از قبل وجود دارد.`);
    }
  }

  const parentDir = path.dirname(to.filePath);
  if (parentDir !== to.repoDir && !parentDir.startsWith(to.repoDir + path.sep)) {
    throw new Error('مسیر مقصد خارج از محدوده ریپازیتوری است.');
  }
  await fs.mkdir(parentDir, { recursive: true });
  await fs.rename(from.filePath, to.filePath);
  await touchRepoMetaUpdatedAt(from.repoDir);
  invalidateRepoContextCache(repoId);
  return {
    fromPath: from.normalizedRel,
    toPath: to.normalizedRel,
    type: srcStat.isDirectory() ? 'dir' : 'file',
  };
}

export async function copyRepoEntry(
  repoId: string,
  fromRelPath: string,
  toRelPath: string,
  opts?: { autoRename?: boolean }
): Promise<{ fromPath: string; toPath: string; type: 'file' | 'dir' }> {
  const from = resolveSafeFileInRepo(repoId, fromRelPath);
  const to = resolveSafeFileInRepo(repoId, toRelPath);
  if (isProtectedRepoPath(from.normalizedRel) || isProtectedRepoPath(to.normalizedRel)) {
    throw new Error('کپی این مسیر مجاز نیست.');
  }
  if (isSensitiveRepoFile(from.normalizedRel) || isSensitiveRepoFile(to.normalizedRel)) {
    throw new Error('کپی فایل‌های حساس مجاز نیست.');
  }
  if (to.normalizedRel.startsWith(`${from.normalizedRel}/`)) {
    throw new Error('نمی‌توان یک پوشه را داخل خودش کپی کرد.');
  }

  await fs.access(from.repoDir);
  await assertNoSymlinkInPath(from.repoDir, from.normalizedRel);
  const srcStat = await fs.lstat(from.filePath).catch(() => {
    throw new Error('فایل یا پوشه مبدأ یافت نشد.');
  });

  const target = opts?.autoRename !== false
    ? await resolveUniqueCopyPath(to.repoDir, to.normalizedRel, srcStat.isDirectory())
    : { filePath: to.filePath, normalizedRel: to.normalizedRel };

  if (opts?.autoRename === false) {
    const dstExists = await fs.lstat(target.filePath).then(() => true).catch(() => false);
    if (dstExists) {
      throw new Error(`مسیر «${target.normalizedRel}» از قبل وجود دارد.`);
    }
  }

  await assertNoSymlinkInPath(to.repoDir, target.normalizedRel);
  const parentDir = path.dirname(target.filePath);
  if (parentDir !== to.repoDir && !parentDir.startsWith(to.repoDir + path.sep)) {
    throw new Error('مسیر مقصد خارج از محدوده ریپازیتوری است.');
  }
  await fs.mkdir(parentDir, { recursive: true });

  await fs.cp(from.filePath, target.filePath, {
    recursive: true,
    errorOnExist: true,
    force: false,
    dereference: false,
    filter: (src) => {
      const base = path.basename(src);
      return base !== '.git' && base !== '.masirsaz-meta.json' && base !== 'node_modules';
    },
  });

  await touchRepoMetaUpdatedAt(from.repoDir);
  invalidateRepoContextCache(repoId);
  return {
    fromPath: from.normalizedRel,
    toPath: target.normalizedRel,
    type: srcStat.isDirectory() ? 'dir' : 'file',
  };
}

export interface RepoSearchMatch {
  path: string;
  line: number;
  column: number;
  preview: string;
}

export async function searchRepoFiles(
  repoId: string,
  query: string,
  opts?: { caseSensitive?: boolean; maxResults?: number }
): Promise<{ matches: RepoSearchMatch[]; truncated: boolean; scannedFiles: number }> {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) {
    return { matches: [], truncated: false, scannedFiles: 0 };
  }
  const repoDir = resolveSafeRepoDir(repoId);
  await fs.access(repoDir);

  const caseSensitive = Boolean(opts?.caseSensitive);
  const needle = caseSensitive ? cleanQuery : cleanQuery.toLowerCase();
  const maxResults = Math.min(Math.max(10, opts?.maxResults ?? 120), 300);
  const matches: RepoSearchMatch[] = [];
  let truncated = false;
  let scannedFiles = 0;

  async function walk(currentDir: string, relDir: string, depth: number): Promise<void> {
    if (truncated || depth > 10 || scannedFiles >= 600) return;
    const entries = await fs.readdir(currentDir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (truncated || scannedFiles >= 600) return;
      if (entry.isSymbolicLink()) continue;
      if (entry.name === '.masirsaz-meta.json') continue;
      const full = path.join(currentDir, entry.name);
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (ZIP_IGNORED_DIRS.has(entry.name)) continue;
        await walk(full, rel, depth + 1);
      } else if (entry.isFile()) {
        if (isSensitiveRepoFile(rel) || shouldSkipZipFile(entry.name)) continue;
        const st = await fs.stat(full).catch(() => null);
        if (!st || st.size > 350_000) continue;
        const buf = await fs.readFile(full).catch(() => null);
        if (!buf || buf.subarray(0, 2048).includes(0)) continue;
        scannedFiles += 1;
        const text = buf.toString('utf-8');
        const lines = text.split('\n');
        for (let i = 0; i < lines.length; i += 1) {
          const lineText = lines[i];
          const haystack = caseSensitive ? lineText : lineText.toLowerCase();
          const idx = haystack.indexOf(needle);
          if (idx !== -1) {
            matches.push({
              path: rel,
              line: i + 1,
              column: idx + 1,
              preview: lineText.trim().slice(0, 180),
            });
            if (matches.length >= maxResults) {
              truncated = true;
              return;
            }
          }
        }
      }
    }
  }

  await walk(repoDir, '', 0);
  return { matches, truncated, scannedFiles };
}

export async function getRepoWorkingTreeChanges(
  repoId: string,
  opts?: { skipHeadHash?: boolean }
): Promise<{
  modifiedFiles: CommitChangedFile[];
  headHash?: string;
  isGitRepo: boolean;
}> {
  const repoDir = resolveSafeRepoDir(repoId);
  const gitPresent = await hasGitDir(repoDir);
  if (!gitPresent) {
    return { modifiedFiles: [], isGitRepo: false };
  }

  const [headHashRaw, raw] = await Promise.all([
    opts?.skipHeadHash
      ? Promise.resolve('')
      : runGitText(repoDir, ['rev-parse', '--short', 'HEAD']).catch(() => ''),
    runGitText(repoDir, [
      '-c',
      'core.quotepath=false',
      'status',
      '--porcelain',
      '-uall',
      '--',
      '.',
      ':(exclude)node_modules',
      ':(exclude).next',
      ':(exclude)dist',
      ':(exclude)out',
      ':(exclude)build',
      ':(exclude).turbo',
    ]).catch(() => ''),
  ]);
  const headHash = headHashRaw.trim() || undefined;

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
    if (statusCode.includes('?') || statusCode.includes('A')) {
      status = 'added';
    } else if (statusCode.includes('D')) {
      status = 'deleted';
    } else if (statusCode.includes('R')) {
      status = 'renamed';
    }
    files.push({ path: normalized, status });
  }

  return { modifiedFiles: files, headHash, isGitRepo: true };
}

export async function getRepoFileDiff(
  repoId: string,
  relPath: string
): Promise<{
  path: string;
  original: string;
  current: string;
  isNew: boolean;
  hasChanges: boolean;
  diff: string;
}> {
  const { repoDir, filePath, normalizedRel } = resolveSafeFileInRepo(repoId, relPath);
  let current = '';
  try {
    const buf = await fs.readFile(filePath);
    if (buf.includes(0)) {
      throw new Error('این فایل باینری است و قابل مقایسه متنی نیست.');
    }
    current = buf.toString('utf-8');
  } catch (err) {
    if ((err as { code?: string })?.code !== 'ENOENT') throw err;
  }

  const gitPresent = await hasGitDir(repoDir);
  if (!gitPresent) {
    return {
      path: normalizedRel,
      original: current,
      current,
      isNew: false,
      hasChanges: false,
      diff: '',
    };
  }

  let original = '';
  let isNew = false;
  try {
    original = await runGitText(repoDir, ['show', `HEAD:${normalizedRel}`]);
  } catch {
    original = '';
    isNew = true;
  }

  const diff = await runGitText(repoDir, [
    '-c',
    'core.quotepath=false',
    'diff',
    'HEAD',
    '--',
    normalizedRel,
  ]).catch(() => '');

  return {
    path: normalizedRel,
    original,
    current,
    isNew,
    hasChanges: original !== current,
    diff,
  };
}

export async function revertRepoFile(
  repoId: string,
  relPath: string
): Promise<{ path: string; content: string; reverted: boolean }> {
  const { repoDir, filePath, normalizedRel } = resolveSafeFileInRepo(repoId, relPath);
  const gitPresent = await hasGitDir(repoDir);
  if (!gitPresent) {
    throw new Error('بازگردانی به آخرین کامیت فقط برای مخازن دارای تاریخچه git در دسترس است.');
  }
  await runGitText(repoDir, ['checkout', '--', normalizedRel]);
  const content = await fs.readFile(filePath, 'utf-8');
  await touchRepoMetaUpdatedAt(repoDir);
  invalidateRepoContextCache(repoId);
  return { path: normalizedRel, content, reverted: true };
}

export async function getRepoRecentCommitsWithFiles(
  repoId: string,
  limit = 3
): Promise<CommitWithFiles[]> {
  const repoDir = resolveSafeRepoDir(repoId);
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 10);
  const gitPresent = await hasGitDir(repoDir);

  if (!gitPresent) {
    try {
      const metaRaw = await fs.readFile(path.join(repoDir, '.masirsaz-meta.json'), 'utf-8');
      const meta = JSON.parse(metaRaw) as {
        commits?: Array<{ hash: string; fullHash?: string; date: string; message: string }>;
        latestCommitFiles?: CommitChangedFile[];
      };
      return (meta.commits || []).slice(0, safeLimit).map((c, idx) => ({
        hash: c.hash,
        fullHash: c.fullHash || c.hash,
        date: c.date,
        message: c.message,
        isHead: idx === 0,
        files: idx === 0 ? meta.latestCommitFiles || [] : [],
      }));
    } catch {
      return [];
    }
  }

  const logRaw = await runGitText(repoDir, [
    'log',
    '-n',
    String(safeLimit),
    '--pretty=format:%H||%h||%cs||%s',
  ]).catch(() => '');

  const rows = logRaw
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const commits: CommitWithFiles[] = [];
  for (let i = 0; i < rows.length; i++) {
    const [fullHash = '', hash = '', date = '', ...msgParts] = rows[i].split('||');
    if (!isValidCommitHash(fullHash)) continue;
    const message = msgParts.join('||').trim();

    const rawChanged = await runGitText(repoDir, [
      '-c',
      'core.quotepath=false',
      'diff-tree',
      '--no-commit-id',
      '--name-status',
      '-r',
      '-m',
      '--first-parent',
      '--root',
      fullHash,
    ]).catch(() => '');

    commits.push({
      hash,
      fullHash,
      date,
      message,
      isHead: i === 0,
      files: parseNameStatusLines(rawChanged).slice(0, 120),
    });
  }

  return commits;
}

export async function getCommitFileContent(
  repoId: string,
  commitHash: string,
  relPath: string
): Promise<{ path: string; hash: string; content: Buffer; isBinary: boolean; size: number }> {
  const safeHash = assertValidCommitHash(commitHash);
  const { repoDir, normalizedRel } = resolveSafeFileInRepo(repoId, relPath);
  if (isSensitiveRepoFile(normalizedRel)) {
    throw new Error('دسترسی به این فایل حساس مجاز نیست.');
  }
  const gitPresent = await hasGitDir(repoDir);
  if (!gitPresent) {
    throw new Error('تاریخچه کامیت برای این ریپازیتوری (حالت بدون git) در دسترس نیست.');
  }

  const content = await runGitBuffer(repoDir, ['show', `${safeHash}:${normalizedRel}`], 20_000, 10 * 1024 * 1024);
  const isBinary = content.subarray(0, 4096).includes(0);
  return {
    path: normalizedRel,
    hash: safeHash,
    content,
    isBinary,
    size: content.length,
  };
}

export async function createCommitZipArchive(
  repoId: string,
  commitHash: string,
  opts?: { githubToken?: string }
): Promise<{ buffer: Buffer; filename: string }> {
  const safeHash = assertValidCommitHash(commitHash);
  const repoDir = resolveSafeRepoDir(repoId);
  const shortHash = safeHash.slice(0, 7);
  const gitPresent = await hasGitDir(repoDir);

  if (gitPresent) {
    const buffer = await runGitBuffer(
      repoDir,
      ['archive', '--format=zip', `--prefix=repo-${shortHash}/`, safeHash],
      45_000,
      MAX_ZIP_TOTAL_BYTES
    );
    return {
      buffer,
      filename: `${path.basename(repoDir)}-${shortHash}.zip`,
    };
  }

  // Fallback for serverless / github_api mode: download the full project ZIP at this exact commit from GitHub.
  type ArchiveMeta = {
    owner?: string;
    repo?: string;
    commits?: Array<{ hash?: string; fullHash?: string }>;
    isLocalScratch?: boolean;
  };
  let meta: ArchiveMeta | undefined;
  try {
    const raw = await fs.readFile(path.join(repoDir, '.masirsaz-meta.json'), 'utf-8');
    meta = JSON.parse(raw) as ArchiveMeta;
  } catch {
    meta = undefined;
  }

  if (!meta || meta.isLocalScratch || !meta.owner || !meta.repo) {
    throw new Error('ساخت آرشیو کامل کامیت فقط برای مخازن متصل به گیت‌هاب امکان‌پذیر است.');
  }

  const matched = (meta.commits || []).find(
    (c) =>
      c.fullHash?.toLowerCase() === safeHash.toLowerCase() ||
      c.hash?.toLowerCase() === shortHash.toLowerCase()
  );
  const resolvedRef = matched?.fullHash || safeHash;
  const { buffer } = await fetchCommitZipballViaGitHubApi(
    meta.owner,
    meta.repo,
    resolvedRef,
    opts?.githubToken
  );
  return {
    buffer,
    filename: `${path.basename(repoDir)}-${shortHash}.zip`,
  };
}

function shouldSkipZipFile(name: string): boolean {
  const lower = name.toLowerCase();
  if (name === '.masirsaz-meta.json' || name === '.DS_Store') return true;
  if (lower.endsWith('.log') || lower.endsWith('.pem') || lower.endsWith('.key')) return true;
  if (lower === '.npmrc' || lower === '.pypirc' || lower.startsWith('id_rsa') || lower.startsWith('id_ed25519')) {
    return true;
  }
  if (lower.startsWith('.env') && lower !== '.env.example' && lower !== '.env.local.example') {
    return true;
  }
  return false;
}

function formatArchiveBaseName(rawDirName: string): string {
  const localMatch = rawDirName.match(/^local_(.+)_[a-f0-9]{6,12}$/i);
  if (localMatch && localMatch[1]) {
    return localMatch[1];
  }
  return rawDirName;
}

export async function createWorkingTreeZipArchive(
  repoId: string,
  opts?: { flat?: boolean }
): Promise<{ buffer: Buffer; filename: string }> {
  const repoDir = resolveSafeRepoDir(repoId);
  await fs.access(repoDir);
  const rawName = path.basename(repoDir);
  const cleanName = formatArchiveBaseName(rawName);
  const flat = Boolean(opts?.flat);
  const entries: ZipEntry[] = [];
  let totalBytes = 0;

  async function walk(currentDir: string, relDir: string) {
    const items = await fs.readdir(currentDir, { withFileTypes: true });
    items.sort((a, b) => a.name.localeCompare(b.name));

    for (const item of items) {
      if (item.isSymbolicLink()) continue;
      const fullPath = path.join(currentDir, item.name);
      const relPath = relDir ? `${relDir}/${item.name}` : item.name;
      if (item.isDirectory()) {
        if (ZIP_IGNORED_DIRS.has(item.name)) continue;
        await walk(fullPath, relPath);
      } else if (item.isFile()) {
        if (shouldSkipZipFile(item.name)) continue;
        const st = await fs.stat(fullPath).catch(() => null);
        if (!st || st.size > MAX_ZIP_FILE_BYTES) continue;
        if (totalBytes + st.size > MAX_ZIP_TOTAL_BYTES) continue;
        const data = await fs.readFile(fullPath);
        totalBytes += data.length;
        entries.push({
          name: flat ? relPath : `${cleanName}/${relPath}`,
          data,
        });
      }
    }
  }

  await walk(repoDir, '');
  const isLocal = /^local_/i.test(rawName);
  return {
    buffer: buildZipBuffer(entries),
    filename: isLocal ? `${cleanName}.zip` : `${cleanName}-edited.zip`,
  };
}

export interface RepoSnapshotMeta {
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
}

export interface RepoSnapshotFile {
  path: string;
  content: string;
}

const MAX_SNAPSHOT_FILE_BYTES = 450 * 1024;
const MAX_SNAPSHOT_TOTAL_BYTES = 15 * 1024 * 1024;
const MAX_SNAPSHOT_FILE_COUNT = 2_000;

export async function exportRepoTextSnapshot(repoId: string): Promise<{
  meta: RepoSnapshotMeta;
  files: RepoSnapshotFile[];
  totalBytes: number;
  truncated: boolean;
}> {
  const repoDir = resolveSafeRepoDir(repoId);
  await fs.access(repoDir);

  let rawMeta: Partial<RepoSnapshotMeta> = {};
  try {
    const raw = await fs.readFile(path.join(repoDir, '.masirsaz-meta.json'), 'utf-8');
    rawMeta = JSON.parse(raw) as Partial<RepoSnapshotMeta>;
  } catch {
    rawMeta = {};
  }

  let commits = Array.isArray(rawMeta.commits) ? rawMeta.commits.slice(0, 10) : [];
  if (commits.length === 0 && (await hasGitDir(repoDir))) {
    const recent = await getRepoRecentCommitsWithFiles(repoId, 5).catch(() => []);
    commits = recent.map((c) => ({
      hash: c.hash,
      fullHash: c.fullHash,
      date: c.date,
      message: c.message,
    }));
  }

  const meta: RepoSnapshotMeta = {
    id: rawMeta.id || repoId,
    url: rawMeta.url || '',
    owner: rawMeta.owner || '',
    repo: rawMeta.repo || path.basename(repoDir),
    mode: rawMeta.isLocalScratch ? 'local_scratch' : rawMeta.mode || 'github_api',
    isLocalScratch: Boolean(rawMeta.isLocalScratch),
    branch: rawMeta.branch,
    headSha: rawMeta.headSha,
    lastSyncedAt: rawMeta.lastSyncedAt,
    lastEditedAt: rawMeta.lastEditedAt,
    commits,
    latestCommitFiles: Array.isArray(rawMeta.latestCommitFiles)
      ? rawMeta.latestCommitFiles.slice(0, 120)
      : undefined,
  };

  const files: RepoSnapshotFile[] = [];
  let totalBytes = 0;
  let truncated = false;

  async function walk(currentDir: string, relDir: string) {
    if (truncated) return;
    const items = await fs.readdir(currentDir, { withFileTypes: true });
    items.sort((a, b) => a.name.localeCompare(b.name));

    for (const item of items) {
      if (truncated) return;
      if (item.isSymbolicLink()) continue;
      const fullPath = path.join(currentDir, item.name);
      const relPath = relDir ? `${relDir}/${item.name}` : item.name;
      if (item.isDirectory()) {
        if (ZIP_IGNORED_DIRS.has(item.name)) continue;
        await walk(fullPath, relPath);
      } else if (item.isFile()) {
        if (shouldSkipZipFile(item.name) || isSensitiveRepoFile(relPath)) continue;
        const st = await fs.stat(fullPath).catch(() => null);
        if (!st || st.size > MAX_SNAPSHOT_FILE_BYTES) continue;
        if (files.length >= MAX_SNAPSHOT_FILE_COUNT || totalBytes + st.size > MAX_SNAPSHOT_TOTAL_BYTES) {
          truncated = true;
          return;
        }
        const buf = await fs.readFile(fullPath).catch(() => null);
        if (!buf || buf.subarray(0, 4096).includes(0)) continue;
        totalBytes += buf.length;
        files.push({
          path: relPath,
          content: buf.toString('utf-8'),
        });
      }
    }
  }

  await walk(repoDir, '');
  return { meta, files, totalBytes, truncated };
}

export async function restoreRepoTextSnapshot(
  repoId: string,
  payload: {
    meta?: Partial<RepoSnapshotMeta>;
    files?: unknown[];
    append?: boolean;
    onlyIfMissing?: boolean;
  }
): Promise<{ restored: boolean; alreadyExists?: boolean; fileCount: number; repoId: string }> {
  const repoDir = resolveSafeRepoDir(repoId);
  const append = payload.append === true;
  const onlyIfMissing = payload.onlyIfMissing !== false;

  if (!append && onlyIfMissing) {
    try {
      const existing = await fs.readdir(repoDir);
      const hasMeta = existing.includes('.masirsaz-meta.json');
      const hasGit = existing.includes('.git');
      if (hasMeta || hasGit) {
        return { restored: false, alreadyExists: true, fileCount: 0, repoId };
      }
    } catch {
      // Directory does not exist yet — safe to restore from browser snapshot.
    }
  }

  await fs.mkdir(repoDir, { recursive: true });

  const incomingFiles = Array.isArray(payload.files) ? payload.files : [];
  let writtenCount = 0;
  let totalBytes = 0;

  for (const item of incomingFiles) {
    if (writtenCount >= MAX_SNAPSHOT_FILE_COUNT || totalBytes >= MAX_SNAPSHOT_TOTAL_BYTES) break;
    if (!item || typeof item !== 'object') continue;
    const rawPath = String((item as { path?: unknown }).path || '')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .trim();
    const content = (item as { content?: unknown }).content;
    if (!rawPath || typeof content !== 'string') continue;
    if (rawPath === '.masirsaz-meta.json' || rawPath.startsWith('.git/') || isSensitiveRepoFile(rawPath)) {
      continue;
    }

    let resolved: ReturnType<typeof resolveSafeFileInRepo>;
    try {
      resolved = resolveSafeFileInRepo(repoId, rawPath);
    } catch {
      continue;
    }

    const buf = Buffer.from(content, 'utf-8');
    if (buf.length > MAX_EDIT_BYTES || buf.includes(0)) continue;
    if (totalBytes + buf.length > MAX_SNAPSHOT_TOTAL_BYTES) break;

    await assertNoSymlinkInPath(repoDir, resolved.normalizedRel);
    const parentDir = path.dirname(resolved.filePath);
    if (parentDir !== repoDir && !parentDir.startsWith(repoDir + path.sep)) {
      continue;
    }
    await fs.mkdir(parentDir, { recursive: true });
    await fs.writeFile(resolved.filePath, buf);
    totalBytes += buf.length;
    writtenCount += 1;
  }

  // Write metadata on the first chunk (or when missing) so commits, owner/repo, and timestamps survive restarts.
  const metaPath = path.join(repoDir, '.masirsaz-meta.json');
  const shouldWriteMeta =
    !append ||
    !(await fs
      .access(metaPath)
      .then(() => true)
      .catch(() => false));
  if (shouldWriteMeta) {
    const incomingMeta = payload.meta || {};
    const safeMeta: RepoSnapshotMeta = {
      id: repoId,
      url: String(incomingMeta.url || '').slice(0, 500),
      owner: String(incomingMeta.owner || '').slice(0, 120),
      repo: String(incomingMeta.repo || path.basename(repoDir)).slice(0, 180),
      mode: incomingMeta.isLocalScratch ? 'local_scratch' : 'github_api',
      isLocalScratch: Boolean(incomingMeta.isLocalScratch),
      branch: incomingMeta.branch ? String(incomingMeta.branch).slice(0, 120) : undefined,
      headSha: incomingMeta.headSha ? String(incomingMeta.headSha).slice(0, 64) : undefined,
      lastSyncedAt: incomingMeta.lastSyncedAt || new Date().toISOString(),
      lastEditedAt: incomingMeta.lastEditedAt,
      commits: Array.isArray(incomingMeta.commits) ? incomingMeta.commits.slice(0, 10) : [],
      latestCommitFiles: Array.isArray(incomingMeta.latestCommitFiles)
        ? incomingMeta.latestCommitFiles.slice(0, 120)
        : undefined,
    };
    await fs.writeFile(metaPath, JSON.stringify(safeMeta, null, 2), 'utf-8');
  }

  invalidateRepoContextCache(repoId);
  return { restored: true, fileCount: writtenCount, repoId };
}
