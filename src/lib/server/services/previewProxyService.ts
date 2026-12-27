import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import { getActivePreviewProxyTarget, resolveStaticPreviewFile } from '../repoPreviewService';

// Captures runtime errors and console warnings/errors inside sandboxed previews without empty catch blocks.
export const PREVIEW_MONITOR_SCRIPT = `<script>(function(){function send(level,msg){try{window.parent.postMessage({type:'masirsaz-preview-log',level:level,message:String(msg||'').slice(0,500)},'*');}catch(e){window.console&&window.console.warn&&origWarn.call(window.console,'[preview-monitor] postMessage failed:',e);}}window.addEventListener('error',function(e){send('error',(e.message||'Runtime error')+(e.filename?' ('+e.filename.split('/').pop()+':'+(e.lineno||0)+')':''));});window.addEventListener('unhandledrejection',function(e){send('error','Unhandled rejection: '+(e.reason&&e.reason.message?e.reason.message:String(e.reason)));});var origErr=console.error;console.error=function(){try{send('error',Array.prototype.slice.call(arguments).map(function(a){return typeof a==='object'?JSON.stringify(a):String(a);}).join(' '));}catch(e){origWarn.call(console,'[preview-monitor] error serialize failed:',e);}return origErr.apply(console,arguments);};var origWarn=console.warn;console.warn=function(){try{send('warn',Array.prototype.slice.call(arguments).join(' '));}catch(e){origWarn.call(console,'[preview-monitor] warn serialize failed:',e);}return origWarn.apply(console,arguments);};})();</script>`;

const STRIPPED_REQUEST_HEADERS = new Set([
  'cookie',
  'authorization',
  'x-github-token',
  'transfer-encoding',
  'content-length',
]);

const STRIPPED_RESPONSE_HEADERS = new Set([
  'x-frame-options',
  'content-security-policy',
  'transfer-encoding',
  'content-length',
]);

export function injectPreviewHead(html: string, injection: string): string {
  const headRe = /<head(?:\s[^>]*)?>/i;
  return headRe.test(html) ? html.replace(headRe, (m) => `${m}${injection}`) : `${injection}${html}`;
}

export function buildSafeProxyRequestHeaders(
  incoming: http.IncomingHttpHeaders,
  targetPort: number,
  bodyLength?: number
): Record<string, string | string[]> {
  const safeHeaders: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(incoming)) {
    if (!v) continue;
    const lower = k.toLowerCase();
    if (STRIPPED_REQUEST_HEADERS.has(lower) || lower.startsWith('x-ai-')) {
      continue;
    }
    safeHeaders[k] = v;
  }
  if (typeof bodyLength === 'number' && bodyLength > 0) {
    safeHeaders['content-length'] = String(bodyLength);
  }
  safeHeaders.host = `127.0.0.1:${targetPort}`;
  return safeHeaders;
}

export function buildSafeProxyResponseHeaders(
  incoming: http.IncomingHttpHeaders
): Record<string, string | string[]> {
  const headers: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(incoming)) {
    if (!v) continue;
    if (STRIPPED_RESPONSE_HEADERS.has(k.toLowerCase())) {
      continue;
    }
    headers[k] = v;
  }
  headers['X-Content-Type-Options'] = 'nosniff';
  headers['Cache-Control'] = 'no-store';
  return headers;
}

export function rewriteRootRelativeCssUrls(css: string, basePrefix: string): string {
  const normalizedBase = basePrefix.endsWith('/') ? basePrefix : `${basePrefix}/`;
  return css.replace(
    /url\(\s*(['"]?)\/(?!\/|api\/)([^'")]+)\1\s*\)/gi,
    (_m, quote: string, rest: string) => `url(${quote}${normalizedBase}${rest}${quote})`
  );
}

export function rewriteRootRelativeHtmlUrls(html: string, basePrefix: string): string {
  const normalizedBase = basePrefix.endsWith('/') ? basePrefix : `${basePrefix}/`;
  let out = html.replace(
    /\b(href|src|poster|action)=(["'])\/(?!\/|api\/|#)([^"']*)\2/gi,
    (match, attr: string, quote: string, rest: string) => {
      // Preserve pure root anchor href="/" -> base directory
      if (!rest && attr.toLowerCase() === 'href') {
        return `${attr}=${quote}${normalizedBase}${quote}`;
      }
      if (!rest) return match;
      return `${attr}=${quote}${normalizedBase}${rest}${quote}`;
    }
  );
  // Rewrite inline CSS url('/...')
  out = out.replace(
    /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi,
    (_m, open: string, body: string, close: string) =>
      `${open}${rewriteRootRelativeCssUrls(body, normalizedBase)}${close}`
  );
  // Rewrite srcset entries starting with /
  out = out.replace(
    /\bsrcset=(["'])([^"']+)\1/gi,
    (_m, quote: string, list: string) => {
      const rewritten = list
        .split(',')
        .map((part) =>
          part.replace(/^\s*\/(?!\/|api\/)(\S+)/, (_pm, urlPart: string) => ` ${normalizedBase}${urlPart}`)
        )
        .join(',');
      return `srcset=${quote}${rewritten.trim()}${quote}`;
    }
  );
  return out;
}

/**
 * Serves a sandboxed, symlink-confined static preview file for a cloned repository.
 */
export async function handleStaticPreviewRequest(
  req: ExpressRequest,
  res: ExpressResponse
): Promise<void> {
  try {
    const repoId = String(req.params.repoId || '');
    const subPath = String((req.params as Record<string, string>)[0] || '');
    const resolved = await resolveStaticPreviewFile(repoId, subPath);
    if (!resolved) {
      res.status(404).send('فایل پیش‌نمایش یافت نشد.');
      return;
    }
    const baseHref = `/api/repos/${encodeURIComponent(repoId)}/preview-static/`;
    res.setHeader('Content-Type', resolved.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    if (resolved.isHtml) {
      const rawHtml = await fs.promises.readFile(resolved.filePath, 'utf-8');
      const rewritten = rewriteRootRelativeHtmlUrls(rawHtml, baseHref);
      const baseTag = `<base href="${baseHref}">`;
      res.send(injectPreviewHead(rewritten, `${baseTag}${PREVIEW_MONITOR_SCRIPT}`));
      return;
    }
    if (resolved.filePath.toLowerCase().endsWith('.css')) {
      const rawCss = await fs.promises.readFile(resolved.filePath, 'utf-8');
      res.send(rewriteRootRelativeCssUrls(rawCss, baseHref));
      return;
    }
    res.sendFile(resolved.filePath);
  } catch (err) {
    console.error('[previewProxyService] static preview failed:', err instanceof Error ? err.message : err);
    res.status(500).send('خطا در بارگذاری پیش‌نمایش.');
  }
}

/**
 * Safe loopback reverse proxy for active dev server previews.
 * Port is resolved strictly from the server-side preview registry (no SSRF).
 */
export function handlePreviewProxyRequest(req: ExpressRequest, res: ExpressResponse): void {
  const repoId = String(req.params.repoId || '');
  const target = getActivePreviewProxyTarget(repoId);
  if (!target) {
    res.status(503).send('سرور پیش‌نمایش برای این پروژه فعال نیست.');
    return;
  }

  const forwardPath = req.url || '/';
  const forwardBody =
    req.method !== 'GET' && req.method !== 'HEAD' && Buffer.isBuffer(req.body) && req.body.length > 0
      ? req.body
      : null;

  const safeReqHeaders = buildSafeProxyRequestHeaders(
    req.headers,
    target.port,
    forwardBody?.length
  );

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
      const headers = buildSafeProxyResponseHeaders(proxyRes.headers);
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
    console.warn(`[previewProxyService] upstream error for ${repoId}:`, err.message);
    if (!res.headersSent) res.status(502).send('پاسخی از سرور پیش‌نمایش دریافت نشد.');
  });
  proxyReq.on('timeout', () => {
    proxyReq.destroy();
    console.warn(`[previewProxyService] upstream timeout for ${repoId}`);
    if (!res.headersSent) res.status(504).send('زمان پاسخ‌دهی سرور پیش‌نمایش به پایان رسید.');
  });

  if (forwardBody) {
    proxyReq.write(forwardBody);
  }
  proxyReq.end();
}
