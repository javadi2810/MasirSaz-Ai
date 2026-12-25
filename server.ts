import 'dotenv/config';
import express, { type Request as ExpressRequest, type Response as ExpressResponse } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { NextRequest } from '@/lib/server/nextServerShim';
import { getActivePreviewProxyTarget, resolveStaticPreviewFile } from '@/lib/server/repoPreviewService';

import { POST as aiAnalyzeBackend } from '@/app-api/ai/analyze-backend/route';
import { POST as aiAnalyzeMonetization } from '@/app-api/ai/analyze-monetization/route';
import { POST as aiBrainstormIdea } from '@/app-api/ai/brainstorm-idea/route';
import { POST as aiBrowserTest } from '@/app-api/ai/browser-test/route';
import { POST as aiChat } from '@/app-api/ai/chat/route';
import { POST as aiCodeEditor } from '@/app-api/ai/code-editor/route';
import { POST as aiFinalAudit } from '@/app-api/ai/final-audit/route';
import { POST as aiGenerateImage } from '@/app-api/ai/generate-image/route';
import { POST as aiGenerateRoadmap } from '@/app-api/ai/generate-roadmap/route';
import { POST as aiGoalAdvisor } from '@/app-api/ai/goal-advisor/route';
import { POST as aiIdeasChat } from '@/app-api/ai/ideas-chat/route';
import { POST as aiLinkIdeasRoadmap } from '@/app-api/ai/link-ideas-roadmap/route';
import { POST as aiMonetizationChat } from '@/app-api/ai/monetization-chat/route';
import { POST as aiRefineIdea } from '@/app-api/ai/refine-idea/route';
import { POST as aiRefineIssue } from '@/app-api/ai/refine-issue/route';
import { POST as aiRefineStage } from '@/app-api/ai/refine-stage/route';
import { POST as aiReviewChat } from '@/app-api/ai/review-chat/route';
import { POST as aiReviewComponent } from '@/app-api/ai/review-component/route';
import { POST as aiReviewProject } from '@/app-api/ai/review-project/route';
import { POST as aiSyncAfterPull } from '@/app-api/ai/sync-after-pull/route';
import { POST as aiTest } from '@/app-api/ai/test/route';
import { POST as authLogin } from '@/app-api/auth/login/route';
import { POST as authLogout } from '@/app-api/auth/logout/route';
import { GET as authMe } from '@/app-api/auth/me/route';
import { POST as authRegister } from '@/app-api/auth/register/route';
import { GET as healthGet } from '@/app-api/health/route';
import { GET as reposGet } from '@/app-api/repos/route';
import { POST as reposClone } from '@/app-api/repos/clone/route';
import { POST as reposScratch } from '@/app-api/repos/scratch/route';
import { GET as repoBackendScan } from '@/app-api/repos/[repoId]/backend-scan/route';
import { GET as repoCheckUpdates } from '@/app-api/repos/[repoId]/check-updates/route';
import { GET as repoCommitArchive } from '@/app-api/repos/[repoId]/commit-archive/route';
import { GET as repoCommitFile } from '@/app-api/repos/[repoId]/commit-file/route';
import { GET as repoCommits } from '@/app-api/repos/[repoId]/commits/route';
import { GET as repoDiff } from '@/app-api/repos/[repoId]/diff/route';
import { GET as repoDownload } from '@/app-api/repos/[repoId]/download/route';
import { GET as repoFile, PUT as repoFilePut } from '@/app-api/repos/[repoId]/file/route';
import { GET as repoPreviewGet, POST as repoPreviewPost, DELETE as repoPreviewDelete } from '@/app-api/repos/[repoId]/preview/route';
import { POST as repoPull } from '@/app-api/repos/[repoId]/pull/route';
import { GET as repoRaw } from '@/app-api/repos/[repoId]/raw/route';
import { POST as repoRevert } from '@/app-api/repos/[repoId]/revert/route';
import { GET as repoTree } from '@/app-api/repos/[repoId]/tree/route';
import { GET as userProjectsGet, PUT as userProjectsPut } from '@/app-api/user/projects/route';
import { GET as downloadProjectZip } from '@/app-downloads/masirsaz-nextjs.zip/route';

type RouteContext = { params: Promise<Record<string, string>> };
type RouteHandler = (req: NextRequest, ctx: RouteContext) => Promise<Response> | Response;

function adapt(handler: RouteHandler) {
  return async (req: ExpressRequest, res: ExpressResponse) => {
    try {
      const protocol = req.protocol || 'http';
      const host = req.get('host') || '127.0.0.1:3000';
      const url = `${protocol}://${host}${req.originalUrl}`;

      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (typeof value === 'string') {
          headers.set(key, value);
        } else if (Array.isArray(value)) {
          for (const v of value) headers.append(key, v);
        }
      }

      const method = req.method.toUpperCase();
      let body: BodyInit | undefined;
      if (method !== 'GET' && method !== 'HEAD') {
        if (Buffer.isBuffer(req.body) && req.body.length > 0) {
          body = new Uint8Array(req.body);
        } else if (typeof req.body === 'string' && req.body.length > 0) {
          body = req.body;
        }
      }

      const nextReq = new NextRequest(url, { method, headers, body });
      const params: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.params || {})) {
        if (typeof v === 'string') params[k] = v;
      }

      const response = await handler(nextReq, { params: Promise.resolve(params) });
      res.status(response.status);
      response.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
      const arrayBuf = await response.arrayBuffer();
      res.send(Buffer.from(arrayBuf));
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'خطای غیرمنتظره در پردازش درخواست رخ داد.';
      if (!res.headersSent) {
        res.status(500).json({ error: message });
      }
    }
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);

  // Keep raw body bytes on /api so Web Request.json() parses identically to Next.js.
  app.use('/api', express.raw({ type: () => true, limit: '25mb' }));

  app.get('/api/health', adapt(() => healthGet()));

  app.post('/api/auth/register', adapt((req) => authRegister(req)));
  app.post('/api/auth/login', adapt((req) => authLogin(req)));
  app.post('/api/auth/logout', adapt((req) => authLogout(req)));
  app.get('/api/auth/me', adapt((req) => authMe(req)));
  app.get('/api/user/projects', adapt((req) => userProjectsGet(req)));
  app.put('/api/user/projects', adapt((req) => userProjectsPut(req)));

  app.get('/api/repos', adapt(() => reposGet()));
  app.post('/api/repos/clone', adapt((req) => reposClone(req)));
  app.post('/api/repos/scratch', adapt((req) => reposScratch(req)));
  app.get('/api/repos/:repoId/backend-scan', adapt((req, ctx) => repoBackendScan(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.get('/api/repos/:repoId/check-updates', adapt((req, ctx) => repoCheckUpdates(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.get('/api/repos/:repoId/commits', adapt((req, ctx) => repoCommits(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.get('/api/repos/:repoId/commit-file', adapt((req, ctx) => repoCommitFile(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.get('/api/repos/:repoId/commit-archive', adapt((req, ctx) => repoCommitArchive(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.get('/api/repos/:repoId/diff', adapt((req, ctx) => repoDiff(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.get('/api/repos/:repoId/download', adapt((req, ctx) => repoDownload(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.get('/api/repos/:repoId/file', adapt((req, ctx) => repoFile(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.put('/api/repos/:repoId/file', adapt((req, ctx) => repoFilePut(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.get('/api/repos/:repoId/raw', adapt((req, ctx) => repoRaw(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.get('/api/repos/:repoId/preview', adapt((req, ctx) => repoPreviewGet(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.post('/api/repos/:repoId/preview', adapt((req, ctx) => repoPreviewPost(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.delete('/api/repos/:repoId/preview', adapt((req, ctx) => repoPreviewDelete(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.post('/api/repos/:repoId/pull', adapt((req, ctx) => repoPull(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.post('/api/repos/:repoId/revert', adapt((req, ctx) => repoRevert(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.get('/api/repos/:repoId/tree', adapt((req, ctx) => repoTree(req, ctx as unknown as { params: Promise<{ repoId: string }> })));

  // Static preview server (sandboxed, symlink-confined, captures console/runtime errors)
  const PREVIEW_MONITOR_SCRIPT = `<script>(function(){function send(level,msg){try{window.parent.postMessage({type:'masirsaz-preview-log',level:level,message:String(msg||'').slice(0,500)},'*');}catch(e){}}window.addEventListener('error',function(e){send('error',(e.message||'Runtime error')+(e.filename?' ('+e.filename.split('/').pop()+':'+(e.lineno||0)+')':''));});window.addEventListener('unhandledrejection',function(e){send('error','Unhandled rejection: '+(e.reason&&e.reason.message?e.reason.message:String(e.reason)));});var origErr=console.error;console.error=function(){try{send('error',Array.prototype.slice.call(arguments).map(function(a){return typeof a==='object'?JSON.stringify(a):String(a);}).join(' '));}catch(e){}return origErr.apply(console,arguments);};var origWarn=console.warn;console.warn=function(){try{send('warn',Array.prototype.slice.call(arguments).join(' '));}catch(e){}return origWarn.apply(console,arguments);};})();</script>`;

  app.get('/api/repos/:repoId/preview-static/*', async (req, res) => {
    try {
      const repoId = String(req.params.repoId || '');
      const subPath = String((req.params as Record<string, string>)[0] || '');
      const resolved = await resolveStaticPreviewFile(repoId, subPath);
      if (!resolved) {
        res.status(404).send('فایل پیش‌نمایش یافت نشد.');
        return;
      }
      res.setHeader('Content-Type', resolved.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      if (resolved.isHtml) {
        const html = await fs.promises.readFile(resolved.filePath, 'utf-8');
        const baseTag = `<base href="/api/repos/${encodeURIComponent(repoId)}/preview-static/">`;
        const headRe = /<head(?:\s[^>]*)?>/i;
        const injected = headRe.test(html)
          ? html.replace(headRe, (m) => `${m}${baseTag}${PREVIEW_MONITOR_SCRIPT}`)
          : `${baseTag}${PREVIEW_MONITOR_SCRIPT}${html}`;
        res.send(injected);
        return;
      }
      res.sendFile(resolved.filePath);
    } catch {
      res.status(500).send('خطا در بارگذاری پیش‌نمایش.');
    }
  });

  app.get('/api/repos/:repoId/preview-static', (req, res) => {
    res.redirect(302, `/api/repos/${encodeURIComponent(String(req.params.repoId || ''))}/preview-static/`);
  });

  // Safe loopback reverse proxy for active dev server preview (no SSRF: port comes from server registry)
  app.use('/api/preview-proxy/:repoId', (req, res) => {
    const repoId = String(req.params.repoId || '');
    const target = getActivePreviewProxyTarget(repoId);
    if (!target) {
      res.status(503).send('سرور پیش‌نمایش برای این پروژه فعال نیست.');
      return;
    }
    const forwardPath = req.url || '/';
    const safeReqHeaders: Record<string, string | string[]> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (!v) continue;
      const lower = k.toLowerCase();
      if (
        lower === 'cookie' ||
        lower === 'authorization' ||
        lower === 'x-github-token' ||
        lower === 'transfer-encoding' ||
        lower === 'content-length' ||
        lower.startsWith('x-ai-')
      ) {
        continue;
      }
      safeReqHeaders[k] = v;
    }
    const forwardBody =
      req.method !== 'GET' && req.method !== 'HEAD' && Buffer.isBuffer(req.body) && req.body.length > 0
        ? req.body
        : null;
    if (forwardBody) {
      safeReqHeaders['content-length'] = String(forwardBody.length);
    }
    safeReqHeaders.host = `127.0.0.1:${target.port}`;
    const proxyReq = http.request(
      {
        hostname: '127.0.0.1',
        port: target.port,
        path: forwardPath,
        method: req.method,
        headers: safeReqHeaders,
        timeout: 25_000,
      },
      (proxyRes) => {
        const contentType = String(proxyRes.headers['content-type'] || '');
        const headers: Record<string, string | string[]> = {};
        for (const [k, v] of Object.entries(proxyRes.headers)) {
          if (!v) continue;
          const lower = k.toLowerCase();
          if (lower === 'x-frame-options' || lower === 'content-security-policy' || lower === 'transfer-encoding' || lower === 'content-length') {
            continue;
          }
          headers[k] = v;
        }
        headers['X-Content-Type-Options'] = 'nosniff';
        headers['Cache-Control'] = 'no-store';
        res.writeHead(proxyRes.statusCode || 200, headers);
        if (contentType.includes('text/html') && req.method === 'GET') {
          const chunks: Buffer[] = [];
          proxyRes.on('data', (c: Buffer) => chunks.push(c));
          proxyRes.on('end', () => {
            const rawHtml = Buffer.concat(chunks).toString('utf-8');
            const headRe = /<head(?:\s[^>]*)?>/i;
            const injected = headRe.test(rawHtml)
              ? rawHtml.replace(headRe, (m) => `${m}${PREVIEW_MONITOR_SCRIPT}`)
              : `${PREVIEW_MONITOR_SCRIPT}${rawHtml}`;
            res.end(injected);
          });
        } else {
          proxyRes.pipe(res);
        }
      }
    );
    proxyReq.on('error', () => {
      if (!res.headersSent) res.status(502).send('پاسخی از سرور پیش‌نمایش دریافت نشد.');
    });
    proxyReq.on('timeout', () => {
      proxyReq.destroy();
      if (!res.headersSent) res.status(504).send('زمان پاسخ‌دهی سرور پیش‌نمایش به پایان رسید.');
    });
    if (forwardBody) {
      proxyReq.write(forwardBody);
    }
    proxyReq.end();
  });

  app.post('/api/ai/analyze-backend', adapt((req) => aiAnalyzeBackend(req)));
  app.post('/api/ai/analyze-monetization', adapt((req) => aiAnalyzeMonetization(req)));
  app.post('/api/ai/brainstorm-idea', adapt((req) => aiBrainstormIdea(req)));
  app.post('/api/ai/browser-test', adapt((req) => aiBrowserTest(req)));
  app.post('/api/ai/chat', adapt((req) => aiChat(req)));
  app.post('/api/ai/code-editor', adapt((req) => aiCodeEditor(req)));
  app.post('/api/ai/final-audit', adapt((req) => aiFinalAudit(req)));
  app.post('/api/ai/generate-image', adapt((req) => aiGenerateImage(req)));
  app.post('/api/ai/generate-roadmap', adapt((req) => aiGenerateRoadmap(req)));
  app.post('/api/ai/goal-advisor', adapt((req) => aiGoalAdvisor(req)));
  app.post('/api/ai/ideas-chat', adapt((req) => aiIdeasChat(req)));
  app.post('/api/ai/link-ideas-roadmap', adapt((req) => aiLinkIdeasRoadmap(req)));
  app.post('/api/ai/monetization-chat', adapt((req) => aiMonetizationChat(req)));
  app.post('/api/ai/refine-idea', adapt((req) => aiRefineIdea(req)));
  app.post('/api/ai/refine-issue', adapt((req) => aiRefineIssue(req)));
  app.post('/api/ai/refine-stage', adapt((req) => aiRefineStage(req)));
  app.post('/api/ai/review-chat', adapt((req) => aiReviewChat(req)));
  app.post('/api/ai/review-component', adapt((req) => aiReviewComponent(req)));
  app.post('/api/ai/review-project', adapt((req) => aiReviewProject(req)));
  app.post('/api/ai/sync-after-pull', adapt((req) => aiSyncAfterPull(req)));
  app.post('/api/ai/test', adapt((req) => aiTest(req)));

  app.get('/downloads/masirsaz-nextjs.zip', adapt(() => downloadProjectZip()));

  // PWA headers matching the original Next.js config
  app.use('/sw.js', (_req, res, next) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Service-Worker-Allowed', '/');
    next();
  });

  app.use('/manifest.webmanifest', (_req, res, next) => {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    next();
  });

  // Return JSON 404 for unknown /api routes instead of falling through to SPA index.html
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'مسیر API درخواستی یافت نشد.' });
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (isProd && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`masirSaz server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start masirSaz server:', err);
  process.exit(1);
});
