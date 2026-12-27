import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { resolveSafeRepoDir } from './gitService';
import { classifyFile, isSensitiveRepoFile } from './fileTypes';

export type PreviewMode = 'static' | 'dev_server' | 'none';
export type PreviewStatus = 'idle' | 'installing' | 'building' | 'starting' | 'running' | 'error' | 'stopped';

export interface PreviewCheckItem {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface PreviewDetection {
  framework: 'static-html' | 'vite' | 'nextjs' | 'react-cra' | 'express-node' | 'unknown';
  frameworkLabel: string;
  recommendedMode: PreviewMode;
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
  status: PreviewStatus;
  mode: PreviewMode;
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

interface ActiveProcessState {
  repoId: string;
  status: PreviewStatus;
  mode: PreviewMode;
  port: number | null;
  child: ChildProcess | null;
  logs: string[];
  error: string | null;
  startedAt: string | null;
  lastTouchAt: number;
  checks: PreviewCheckItem[];
}

const MAX_LOGS = 260;
const IDLE_TTL_MS = 15 * 60 * 1000;

let activePreview: ActiveProcessState | null = null;
let idleTimer: NodeJS.Timeout | null = null;

function appendLog(state: ActiveProcessState, chunk: string) {
  const lines = String(chunk || '')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\x1b\[[0-9;]*m/g, '').trimEnd())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return;
  state.logs.push(...lines);
  if (state.logs.length > MAX_LOGS) {
    state.logs = state.logs.slice(state.logs.length - MAX_LOGS);
  }
  state.lastTouchAt = Date.now();
}

function buildSafeChildEnv(port: number): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH || '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
    HOME: process.env.HOME || '/tmp',
    TMPDIR: process.env.TMPDIR || '/tmp',
    LANG: process.env.LANG || 'C.UTF-8',
    LC_ALL: process.env.LC_ALL || 'C.UTF-8',
    TERM: 'dumb',
    CI: '1',
    NO_COLOR: '1',
    PORT: String(port),
    HOST: '127.0.0.1',
    HOSTNAME: '127.0.0.1',
    NODE_ENV: 'development',
    NEXT_TELEMETRY_DISABLED: '1',
  };
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code && code !== 'ENOENT') {
      console.warn(`[repoPreview] exists check failed for ${filePath}:`, code);
    }
    return false;
  }
}

async function isDirectory(filePath: string): Promise<boolean> {
  try {
    const st = await fs.stat(filePath);
    return st.isDirectory();
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code && code !== 'ENOENT') {
      console.warn(`[repoPreview] stat check failed for ${filePath}:`, code);
    }
    return false;
  }
}

async function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => {
        if (port > 0) resolve(port);
        else reject(new Error('No free port available'));
      });
    });
  });
}

function stopChild(child: ChildProcess | null) {
  if (!child || child.killed) return;
  try {
    if (child.pid) {
      process.kill(-child.pid, 'SIGTERM');
    } else {
      child.kill('SIGTERM');
    }
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code !== 'ESRCH') {
      console.warn('[repoPreview] process-group SIGTERM fallback:', err instanceof Error ? err.message : err);
    }
    try {
      child.kill('SIGTERM');
    } catch (killErr) {
      console.warn('[repoPreview] child SIGTERM failed:', killErr instanceof Error ? killErr.message : killErr);
    }
  }
  const pid = child.pid;
  setTimeout(() => {
    try {
      if (pid) process.kill(-pid, 'SIGKILL');
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'ESRCH') {
        console.warn('[repoPreview] process-group SIGKILL failed:', err instanceof Error ? err.message : err);
      }
    }
  }, 2500).unref();
}

function ensureIdleWatcher() {
  if (idleTimer) return;
  idleTimer = setInterval(() => {
    if (activePreview && activePreview.child && Date.now() - activePreview.lastTouchAt > IDLE_TTL_MS) {
      appendLog(activePreview, '[masirSaz] پیش‌نمایش به دلیل عدم استفاده (۱۵ دقیقه) متوقف شد.');
      stopPreviewProcess();
    }
  }, 60_000);
  idleTimer.unref();
}

export function stopPreviewProcess(repoId?: string) {
  if (!activePreview) return;
  if (repoId && activePreview.repoId !== repoId) return;
  const child = activePreview.child;
  activePreview.child = null;
  activePreview.port = null;
  activePreview.status = 'stopped';
  stopChild(child);
}

process.once('SIGTERM', () => stopPreviewProcess());
process.once('SIGINT', () => stopPreviewProcess());
process.once('exit', () => {
  if (activePreview?.child) stopChild(activePreview.child);
});

export function getActivePreviewProxyTarget(repoId: string): { port: number } | null {
  if (!activePreview) return null;
  if (activePreview.repoId !== repoId) return null;
  if (activePreview.status !== 'running' || !activePreview.port) return null;
  activePreview.lastTouchAt = Date.now();
  return { port: activePreview.port };
}

export async function detectRepoPreviewConfig(repoId: string): Promise<PreviewDetection> {
  const repoDir = resolveSafeRepoDir(repoId);
  await fs.access(repoDir);

  const pkgPath = path.join(repoDir, 'package.json');
  const hasPackageJson = await exists(pkgPath);
  const hasNodeModules = await isDirectory(path.join(repoDir, 'node_modules'));
  const hasEnvExample =
    (await exists(path.join(repoDir, '.env.example'))) ||
    (await exists(path.join(repoDir, '.env.local.example')));

  let scripts: Record<string, string> = {};
  let allDeps: Record<string, string> = {};
  if (hasPackageJson) {
    try {
      const parsed = JSON.parse(await fs.readFile(pkgPath, 'utf-8')) as {
        scripts?: Record<string, string>;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      scripts = parsed.scripts && typeof parsed.scripts === 'object' ? parsed.scripts : {};
      allDeps = {
        ...(parsed.dependencies || {}),
        ...(parsed.devDependencies || {}),
      };
    } catch (err) {
      console.warn(`[repoPreview] failed to parse package.json in ${repoId}:`, err instanceof Error ? err.message : err);
    }
  }

  let staticRoot: string | null = null;
  let staticHtmlRequiresBuild = false;
  for (const candidate of ['dist', 'out', 'build', '.', 'public']) {
    const dir = candidate === '.' ? repoDir : path.join(repoDir, candidate);
    const indexHtmlPath = path.join(dir, 'index.html');
    if (await exists(indexHtmlPath)) {
      staticRoot = candidate;
      if (candidate === '.' || candidate === 'public') {
        const html = await fs.readFile(indexHtmlPath, 'utf-8').catch(() => '');
        if (/<script[^>]+src=["'][^"']*\.(?:tsx?|jsx)["']/i.test(html)) {
          staticHtmlRequiresBuild = true;
        }
      }
      break;
    }
  }

  const isNext = Boolean(allDeps.next || (await exists(path.join(repoDir, 'next.config.ts'))) || (await exists(path.join(repoDir, 'next.config.mjs'))) || (await exists(path.join(repoDir, 'next.config.js'))));
  const isVite = Boolean(allDeps.vite || (await exists(path.join(repoDir, 'vite.config.ts'))) || (await exists(path.join(repoDir, 'vite.config.js'))));
  const isExpress = Boolean(allDeps.express);
  const isCra = Boolean(allDeps['react-scripts']);

  let framework: PreviewDetection['framework'] = 'unknown';
  let frameworkLabel = 'ساختار عمومی / نیازمند بررسی';
  if (isNext) {
    framework = 'nextjs';
    frameworkLabel = 'Next.js';
  } else if (isVite && isExpress) {
    framework = 'vite';
    frameworkLabel = 'Vite + Express';
  } else if (isVite) {
    framework = 'vite';
    frameworkLabel = 'Vite / React';
  } else if (isCra) {
    framework = 'react-cra';
    frameworkLabel = 'Create React App';
  } else if (isExpress) {
    framework = 'express-node';
    frameworkLabel = 'Node.js / Express';
  } else if (staticRoot) {
    framework = 'static-html';
    frameworkLabel = 'HTML / CSS / JS استاتیک';
  }

  const canRunDevServer = Boolean(
    hasPackageJson && (scripts.dev || scripts.start || scripts.preview)
  );
  const canRunBuild = Boolean(hasPackageJson && scripts.build);

  let recommendedMode: PreviewMode = 'none';
  if (staticRoot && !staticHtmlRequiresBuild && (framework === 'static-html' || (staticRoot !== '.' && staticRoot !== 'public'))) {
    recommendedMode = 'static';
  } else if (canRunDevServer) {
    recommendedMode = 'dev_server';
  } else if (staticRoot) {
    recommendedMode = 'static';
  }

  return {
    framework,
    frameworkLabel,
    recommendedMode,
    staticRoot,
    hasPackageJson,
    hasNodeModules,
    hasEnvExample,
    scripts,
    canRunDevServer,
    canRunBuild,
  };
}

function runCommandWithLogs(
  state: ActiveProcessState,
  cwd: string,
  command: string,
  args: string[],
  timeoutMs: number,
  env: NodeJS.ProcessEnv
): Promise<{ ok: boolean; code: number | null }> {
  return new Promise((resolve) => {
    appendLog(state, `$ ${command} ${args.join(' ')}`);
    const child = spawn(command, args, {
      cwd,
      env,
      shell: false,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    state.child = child;
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      appendLog(state, `[timeout] دستور پس از ${Math.round(timeoutMs / 1000)} ثانیه متوقف شد.`);
      stopChild(child);
      if (state.child === child) state.child = null;
      resolve({ ok: false, code: null });
    }, timeoutMs);

    child.stdout?.on('data', (d) => appendLog(state, d.toString('utf-8')));
    child.stderr?.on('data', (d) => appendLog(state, d.toString('utf-8')));
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      appendLog(state, `[error] ${err.message}`);
      if (state.child === child) state.child = null;
      resolve({ ok: false, code: null });
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (state.child === child) state.child = null;
      resolve({ ok: code === 0, code });
    });
  });
}

function waitForHttpReady(port: number, timeoutMs = 40_000): Promise<boolean> {
  const start = Date.now();
  return new Promise((resolve) => {
    const attempt = () => {
      if (Date.now() - start > timeoutMs) {
        resolve(false);
        return;
      }
      const req = http.get(
        { host: '127.0.0.1', port, path: '/', timeout: 2000 },
        (res) => {
          res.resume();
          resolve((res.statusCode ?? 500) < 500);
        }
      );
      req.on('error', () => setTimeout(attempt, 600));
      req.on('timeout', () => {
        req.destroy();
        setTimeout(attempt, 600);
      });
    };
    attempt();
  });
}

function fetchLocalUrl(port: number, reqPath: string, timeoutMs = 5000): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.get(
      { host: '127.0.0.1', port, path: reqPath, timeout: timeoutMs },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (chunk: Buffer) => {
          if (total < 400_000) {
            chunks.push(chunk);
            total += chunk.length;
          }
        });
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf-8'),
          });
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error('timeout'));
    });
  });
}

export async function runRepoHealthChecks(
  repoId: string,
  livePort?: number | null
): Promise<PreviewCheckItem[]> {
  const repoDir = resolveSafeRepoDir(repoId);
  const detection = await detectRepoPreviewConfig(repoId);
  const checks: PreviewCheckItem[] = [];

  if (detection.hasPackageJson) {
    try {
      const parsed = JSON.parse(await fs.readFile(path.join(repoDir, 'package.json'), 'utf-8'));
      checks.push({
        id: 'pkg-json',
        label: 'ساختار package.json',
        status: 'pass',
        detail: `معتبر است (${parsed.name || 'unnamed'}) · ${Object.keys(detection.scripts).length} اسکریپت تعریف شده`,
      });
    } catch (err) {
      checks.push({
        id: 'pkg-json',
        label: 'ساختار package.json',
        status: 'fail',
        detail: `خطای نحوی JSON: ${err instanceof Error ? err.message : 'نامعتبر'}`,
      });
    }
  } else if (detection.staticRoot) {
    checks.push({
      id: 'static-entry',
      label: 'فایل ورود استاتیک',
      status: 'pass',
      detail: `فایل ${detection.staticRoot === '.' ? 'index.html' : `${detection.staticRoot}/index.html`} یافت شد و آماده نمایش است.`,
    });
  } else {
    checks.push({
      id: 'entry',
      label: 'فایل ورود پروژه',
      status: 'warn',
      detail: 'نه package.json و نه index.html در ریشه پروژه یافت نشد.',
    });
  }

  // Check local HTML references if static root exists
  if (detection.staticRoot) {
    const htmlRoot = detection.staticRoot === '.' ? repoDir : path.join(repoDir, detection.staticRoot);
    try {
      const html = await fs.readFile(path.join(htmlRoot, 'index.html'), 'utf-8');
      const assetMatches = [...html.matchAll(/(?:src|href)=["']([^"'#?]+)["']/gi)]
        .map((m) => m[1].trim())
        .filter(
          (ref) =>
            ref &&
            !ref.startsWith('http://') &&
            !ref.startsWith('https://') &&
            !ref.startsWith('//') &&
            !ref.startsWith('data:') &&
            !ref.startsWith('mailto:') &&
            !ref.startsWith('tel:') &&
            !ref.startsWith('javascript:')
        );
      const missing: string[] = [];
      for (const ref of assetMatches.slice(0, 30)) {
        const cleaned = ref.replace(/^\/+/, '');
        const resolved = path.resolve(htmlRoot, cleaned);
        if (!resolved.startsWith(htmlRoot + path.sep) && resolved !== htmlRoot) continue;
        if (!(await exists(resolved))) {
          missing.push(ref);
        }
      }
      if (missing.length === 0) {
        checks.push({
          id: 'html-assets',
          label: 'سلامت لینک فایل‌های index.html',
          status: 'pass',
          detail: `${assetMatches.length} ارجاع محلی بررسی شد و همه موجودند.`,
        });
      } else {
        checks.push({
          id: 'html-assets',
          label: 'سلامت لینک فایل‌های index.html',
          status: detection.framework === 'static-html' ? 'fail' : 'warn',
          detail: `فایل‌های گمشده یا نیازمند بیلد: ${missing.slice(0, 5).join(', ')}`,
        });
      }
    } catch (err) {
      console.warn(`[repoPreview] html asset check skipped for ${repoId}:`, err instanceof Error ? err.message : err);
    }
  }

  if (detection.hasEnvExample) {
    const hasEnvLocal = (await exists(path.join(repoDir, '.env'))) || (await exists(path.join(repoDir, '.env.local')));
    checks.push({
      id: 'env-check',
      label: 'متغیرهای محیطی (.env.example)',
      status: hasEnvLocal ? 'pass' : 'warn',
      detail: hasEnvLocal
        ? 'فایل محیطی موجود است.'
        : 'این پروژه فایل .env.example دارد؛ اگر به دیتابیس یا کلید API نیاز داشته باشد باید مقادیر آن تنظیم شوند.',
    });
  }

  // Check TypeScript / Vite config presence
  if (await exists(path.join(repoDir, 'tsconfig.json'))) {
    try {
      const raw = await fs.readFile(path.join(repoDir, 'tsconfig.json'), 'utf-8');
      const hasJson = raw.trim().startsWith('{');
      checks.push({
        id: 'tsconfig',
        label: 'تنظیمات TypeScript',
        status: hasJson ? 'pass' : 'warn',
        detail: hasJson ? 'فایل tsconfig.json شناسایی شد.' : 'محتوای tsconfig.json غیرمعمول است.',
      });
    } catch (err) {
      console.warn(`[repoPreview] tsconfig check skipped for ${repoId}:`, err instanceof Error ? err.message : err);
    }
  }

  // Live HTTP probe if dev server is running
  if (livePort) {
    try {
      const res = await fetchLocalUrl(livePort, '/');
      if (res.status >= 200 && res.status < 400) {
        const hasTitle = /<title[^>]*>[^<]+<\/title>/i.test(res.body);
        const hasNextError = /__next_error__|NEXT_HTTP_ERROR_FALLBACK/i.test(res.body);
        checks.push({
          id: 'live-http',
          label: 'پاسخ زنده صفحه اصلی (HTTP)',
          status: hasNextError ? 'fail' : 'pass',
          detail: hasNextError
            ? `صفحه با خطای سرور رندر شد (HTTP ${res.status}). لاگ‌ها را بررسی کنید.`
            : `سرور با موفقیت پاسخ داد (HTTP ${res.status})${hasTitle ? ' و تگ title معتبر است.' : '.'}`,
        });
      } else {
        checks.push({
          id: 'live-http',
          label: 'پاسخ زنده صفحه اصلی (HTTP)',
          status: 'fail',
          detail: `صفحه اصلی کد خطای HTTP ${res.status} برگرداند.`,
        });
      }
    } catch (err) {
      checks.push({
        id: 'live-http',
        label: 'پاسخ زنده صفحه اصلی (HTTP)',
        status: 'fail',
        detail: `اتصال به سرور پیش‌نمایش برقرار نشد: ${err instanceof Error ? err.message : 'خطای شبکه'}`,
      });
    }
  }

  return checks;
}

export async function getPreviewSnapshot(repoId: string): Promise<PreviewSnapshot> {
  const detection = await detectRepoPreviewConfig(repoId);
  const current = activePreview?.repoId === repoId ? activePreview : null;

  let previewUrl: string | null = null;
  if (current?.status === 'running' && current.mode === 'dev_server' && current.port) {
    previewUrl = `/api/preview-proxy/${encodeURIComponent(repoId)}/`;
  } else if (current?.status === 'running' && current.mode === 'static' && detection.staticRoot) {
    previewUrl = `/api/repos/${encodeURIComponent(repoId)}/preview-static/`;
  } else if (detection.recommendedMode === 'static' && detection.staticRoot && (!current || current.status === 'idle')) {
    previewUrl = `/api/repos/${encodeURIComponent(repoId)}/preview-static/`;
  }

  const checks = current?.checks?.length ? current.checks : await runRepoHealthChecks(repoId, current?.port);

  return {
    repoId,
    status: current?.status || (detection.recommendedMode === 'static' ? 'running' : 'idle'),
    mode: current?.mode || detection.recommendedMode,
    framework: detection.framework,
    frameworkLabel: detection.frameworkLabel,
    previewUrl,
    port: current?.port || null,
    logs: current?.logs || [],
    error: current?.error || null,
    startedAt: current?.startedAt || null,
    detection,
    checks,
  };
}

export async function startRepoPreview(
  repoId: string,
  requestedMode?: PreviewMode
): Promise<PreviewSnapshot> {
  ensureIdleWatcher();
  const repoDir = resolveSafeRepoDir(repoId);
  const detection = await detectRepoPreviewConfig(repoId);

  const mode: PreviewMode =
    requestedMode && requestedMode !== 'none' ? requestedMode : detection.recommendedMode;

  if (activePreview && activePreview.repoId !== repoId) {
    stopPreviewProcess();
  }

  if (mode === 'static' && detection.staticRoot) {
    stopPreviewProcess(repoId);
    const checks = await runRepoHealthChecks(repoId, null);
    activePreview = {
      repoId,
      status: 'running',
      mode: 'static',
      port: null,
      child: null,
      logs: [`[masirSaz] پیش‌نمایش استاتیک از پوشه «${detection.staticRoot}» فعال شد.`],
      error: null,
      startedAt: new Date().toISOString(),
      lastTouchAt: Date.now(),
      checks,
    };
    return getPreviewSnapshot(repoId);
  }

  if (!detection.hasPackageJson || !detection.canRunDevServer) {
    const checks = await runRepoHealthChecks(repoId, null);
    activePreview = {
      repoId,
      status: 'error',
      mode: 'none',
      port: null,
      child: null,
      logs: ['[masirSaz] این ریپازیتوری فایل index.html یا اسکریپت dev/start قابل اجرا در package.json ندارد.'],
      error: 'فایل ورود وب یا اسکریپت اجرای سرور در پروژه یافت نشد.',
      startedAt: null,
      lastTouchAt: Date.now(),
      checks,
    };
    return getPreviewSnapshot(repoId);
  }

  stopPreviewProcess(repoId);
  const port = await findFreePort();
  const state: ActiveProcessState = {
    repoId,
    status: detection.hasNodeModules ? 'starting' : 'installing',
    mode: 'dev_server',
    port,
    child: null,
    logs: [`[masirSaz] راه‌اندازی پیش‌نمایش زنده (${detection.frameworkLabel}) روی پورت داخلی ${port}...`],
    error: null,
    startedAt: new Date().toISOString(),
    lastTouchAt: Date.now(),
    checks: [],
  };
  activePreview = state;

  // Run install/start asynchronously so the API responds immediately and the UI streams logs live.
  void (async () => {
    const safeEnv = buildSafeChildEnv(port);
    try {
      if (!detection.hasNodeModules) {
        state.status = 'installing';
        appendLog(state, '[masirSaz] نصب وابستگی‌ها (ممکن است کمی زمان ببرد)...');
        const installRes = await runCommandWithLogs(
          state,
          repoDir,
          'npm',
          ['install', '--no-audit', '--no-fund', '--prefer-offline'],
          120_000,
          safeEnv
        );
        if (activePreview !== state) return;
        if (!installRes.ok) {
          state.status = 'error';
          state.error = 'نصب وابستگی‌های پروژه (npm install) با خطا متوقف شد. لاگ‌ها را ببینید.';
          state.checks = await runRepoHealthChecks(repoId, null);
          return;
        }
      }

      if (activePreview !== state) return;
      state.status = 'starting';

      let cmd = 'npm';
      let args: string[];
      if (detection.framework === 'vite' && !detection.scripts.dev?.includes('server.ts')) {
        args = ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'];
      } else if (detection.framework === 'nextjs') {
        cmd = path.join(repoDir, 'node_modules', '.bin', 'next');
        if (!(await exists(cmd))) {
          cmd = 'npm';
          args = ['run', 'dev', '--', '-H', '127.0.0.1', '-p', String(port)];
        } else {
          args = ['dev', '-H', '127.0.0.1', '-p', String(port)];
        }
      } else if (detection.scripts.dev) {
        args = ['run', 'dev'];
      } else if (detection.scripts.preview) {
        args = ['run', 'preview', '--', '--host', '127.0.0.1', '--port', String(port)];
      } else {
        args = ['run', 'start'];
      }

      appendLog(state, `$ ${cmd} ${args.join(' ')}`);
      const child = spawn(cmd, args, {
        cwd: repoDir,
        env: safeEnv,
        shell: false,
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      state.child = child;
      child.stdout?.on('data', (d) => appendLog(state, d.toString('utf-8')));
      child.stderr?.on('data', (d) => appendLog(state, d.toString('utf-8')));
      child.on('exit', (code) => {
        if (activePreview !== state) return;
        if (state.status !== 'stopped') {
          state.status = 'error';
          state.port = null;
          state.error = `فرایند پیش‌نمایش با کد ${code ?? 'نامشخص'} بسته شد. لاگ را بررسی کنید.`;
          appendLog(state, `[masirSaz] سرور با کد ${code ?? 'null'} متوقف شد.`);
        }
      });

      const ready = await waitForHttpReady(port, 45_000);
      if (activePreview !== state) {
        stopChild(child);
        return;
      }
      if (!ready) {
        stopChild(child);
        state.child = null;
        state.port = null;
        state.status = 'error';
        state.error = 'سرور پروژه در زمان مجاز روی پورت پاسخ نداد. ممکن است به فایل .env یا دیتابیس نیاز داشته باشد.';
        state.checks = await runRepoHealthChecks(repoId, null);
        return;
      }

      state.status = 'running';
      appendLog(state, '[masirSaz] سرور پیش‌نمایش با موفقیت بالا آمد و آماده تست است!');
      state.checks = await runRepoHealthChecks(repoId, port);
    } catch (err) {
      if (activePreview !== state) return;
      state.status = 'error';
      state.error = err instanceof Error ? err.message : 'خطا در اجرای پیش‌نمایش پروژه.';
      state.checks = await runRepoHealthChecks(repoId, null);
    }
  })();

  return getPreviewSnapshot(repoId);
}

export async function resolveStaticPreviewFile(
  repoId: string,
  subPath: string
): Promise<{ filePath: string; mimeType: string; isHtml: boolean } | null> {
  const repoDir = resolveSafeRepoDir(repoId);
  const detection = await detectRepoPreviewConfig(repoId);
  if (!detection.staticRoot) return null;
  const staticDir =
    detection.staticRoot === '.' ? repoDir : path.resolve(repoDir, detection.staticRoot);

  let decoded = '';
  try {
    decoded = decodeURIComponent(String(subPath || ''));
  } catch (err) {
    console.warn(`[repoPreview] invalid encoded subPath "${subPath}":`, err instanceof Error ? err.message : err);
    return null;
  }
  const cleaned = decoded
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
  const rel = cleaned || 'index.html';
  if (rel.includes('\0') || isSensitiveRepoFile(rel)) return null;

  let candidate = path.resolve(staticDir, rel);
  if (candidate !== staticDir && !candidate.startsWith(staticDir + path.sep)) {
    return null;
  }

  // Serve directory index or SPA fallback
  let st = await fs.stat(candidate).catch(() => null);
  if (st?.isDirectory()) {
    candidate = path.resolve(candidate, 'index.html');
    st = await fs.stat(candidate).catch(() => null);
  }
  if (!st || !st.isFile()) {
    if (!path.extname(rel)) {
      candidate = path.resolve(staticDir, 'index.html');
      st = await fs.stat(candidate).catch(() => null);
    }
  }
  if (!st || !st.isFile()) return null;

  // Guard against symlink escape outside staticDir
  const realStatic = await fs.realpath(staticDir);
  const realCandidate = await fs.realpath(candidate);
  if (realCandidate !== realStatic && !realCandidate.startsWith(realStatic + path.sep)) {
    return null;
  }
  const realRel = path.relative(realStatic, realCandidate).replace(/\\/g, '/');
  if (isSensitiveRepoFile(realRel)) {
    return null;
  }

  const info = classifyFile(realCandidate);
  const ext = path.extname(realCandidate).toLowerCase();
  return {
    filePath: realCandidate,
    mimeType: info.mimeType,
    isHtml: ext === '.html' || ext === '.htm',
  };
}
