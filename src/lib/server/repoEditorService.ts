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
    runGitText(repoDir, ['-c', 'core.quotepath=false', 'status', '--porcelain', '-uall']).catch(
      () => ''
    ),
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
    if (!normalized || normalized === '.masirsaz-meta.json' || normalized.startsWith('.git/')) {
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
        commits?: Array<{ hash: string; date: string; message: string }>;
        latestCommitFiles?: CommitChangedFile[];
      };
      return (meta.commits || []).slice(0, safeLimit).map((c, idx) => ({
        hash: c.hash,
        fullHash: c.hash,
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
  commitHash: string
): Promise<{ buffer: Buffer; filename: string }> {
  const safeHash = assertValidCommitHash(commitHash);
  const repoDir = resolveSafeRepoDir(repoId);
  const gitPresent = await hasGitDir(repoDir);
  if (!gitPresent) {
    throw new Error('ساخت آرشیو کامیت فقط برای مخازن دارای تاریخچه git امکان‌پذیر است.');
  }
  const shortHash = safeHash.slice(0, 7);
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
