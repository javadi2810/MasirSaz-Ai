import type { Express } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import { getActivePreviewProxyTarget, resolveStaticPreviewFile } from './repoPreviewService';

// Captures runtime errors and console warnings/errors inside sandboxed previews without empty catch blocks.
const PREVIEW_MONITOR_SCRIPT = `<script>(function(){function send(level,msg){try{window.parent.postMessage({type:'masirsaz-preview-log',level:level,message:String(msg||'').slice(0,500)},'*');}catch(e){window.console&&window.console.warn&&origWarn.call(window.console,'[preview-monitor] postMessage failed:',e);}}window.addEventListener('error',function(e){send('error',(e.message||'Runtime error')+(e.filename?' ('+e.filename.split('/').pop()+':'+(e.lineno||0)+')':''));});window.addEventListener('unhandledrejection',function(e){send('error','Unhandled rejection: '+(e.reason&&e.reason.message?e.reason.message:String(e.reason)));});var origErr=console.error;console.error=function(){try{send('error',Array.prototype.slice.call(arguments).map(function(a){return typeof a==='object'?JSON.stringify(a):String(a);}).join(' '));}catch(e){origWarn.call(console,'[preview-monitor] error serialize failed:',e);}return origErr.apply(console,arguments);};var origWarn=console.warn;console.warn=function(){try{send('warn',Array.prototype.slice.call(arguments).join(' '));}catch(e){origWarn.call(console,'[preview-monitor] warn serialize failed:',e);}return origWarn.apply(console,arguments);};})();</script>`;

function injectPreviewHead(html: string, injection: string): string {
  const headRe = /<head(?:\s[^>]*)?>/i;
  return headRe.test(html) ? html.replace(headRe, (m) => `${m}${injection}`) : `${injection}${html}`;
}

export function registerPreviewProxyRoutes(app: Express): void {
  // Static preview server (sandboxed, symlink-confined, captures console/runtime errors)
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
        res.send(injectPreviewHead(html, `${baseTag}${PREVIEW_MONITOR_SCRIPT}`));
        return;
      }
      res.sendFile(resolved.filePath);
    } catch (err) {
      console.error('[previewProxy] static preview failed:', err instanceof Error ? err.message : err);
      res.status(500).send('خطا در بارگذاری پیش‌نمایش.');
    }
  });

  app.get('/api/repos/:repoId/preview-static', (req, res) => {
    res.redirect(
      302,
      `/api/repos/${encodeURIComponent(String(req.params.repoId || ''))}/preview-static/`
    );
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
          if (
            lower === 'x-frame-options' ||
            lower === 'content-security-policy' ||
            lower === 'transfer-encoding' ||
            lower === 'content-length'
          ) {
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
            res.end(injectPreviewHead(rawHtml, PREVIEW_MONITOR_SCRIPT));
          });
        } else {
          proxyRes.pipe(res);
        }
      }
    );
    proxyReq.on('error', (err) => {
      console.warn(`[previewProxy] upstream error for ${repoId}:`, err.message);
      if (!res.headersSent) res.status(502).send('پاسخی از سرور پیش‌نمایش دریافت نشد.');
    });
    proxyReq.on('timeout', () => {
      proxyReq.destroy();
      console.warn(`[previewProxy] upstream timeout for ${repoId}`);
      if (!res.headersSent) res.status(504).send('زمان پاسخ‌دهی سرور پیش‌نمایش به پایان رسید.');
    });
    if (forwardBody) {
      proxyReq.write(forwardBody);
    }
    proxyReq.end();
  });
}
