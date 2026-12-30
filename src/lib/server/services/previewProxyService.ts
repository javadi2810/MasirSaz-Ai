import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import { getActivePreviewProxyTarget, resolveStaticPreviewFile } from '../repoPreviewService';

// Captures runtime errors and console warnings/errors inside sandboxed previews without empty catch blocks.
export const PREVIEW_MONITOR_SCRIPT = `<script>(function(){var origErr=console.error;var origWarn=console.warn;function send(level,msg){try{window.parent.postMessage({type:'masirsaz-preview-log',level:level,message:String(msg||'').slice(0,500)},'*');}catch(e){window.console&&typeof origWarn==='function'&&origWarn.call(window.console,'[preview-monitor] postMessage failed:',e);}}window.addEventListener('error',function(e){send('error',(e.message||'Runtime error')+(e.filename?' ('+e.filename.split('/').pop()+':'+(e.lineno||0)+')':''));});window.addEventListener('unhandledrejection',function(e){send('error','Unhandled rejection: '+(e.reason&&e.reason.message?e.reason.message:String(e.reason)));});console.error=function(){try{send('error',Array.prototype.slice.call(arguments).map(function(a){return typeof a==='object'?JSON.stringify(a):String(a);}).join(' '));}catch(e){if(typeof origWarn==='function')origWarn.call(console,'[preview-monitor] error serialize failed:',e);}return origErr.apply(console,arguments);};console.warn=function(){try{send('warn',Array.prototype.slice.call(arguments).join(' '));}catch(e){if(typeof origWarn==='function')origWarn.call(console,'[preview-monitor] warn serialize failed:',e);}return origWarn.apply(console,arguments);};})();</script>`;

const STRIPPED_REQUEST_HEADERS = new Set([
  'cookie',
  'authorization',
  'x-github-token',
  'transfer-encoding',
  'content-length',
  'accept-encoding',
]);

const STRIPPED_RESPONSE_HEADERS = new Set([
  'x-frame-options',
  'content-security-policy',
  'content-encoding',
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
  safeHeaders['accept-encoding'] = 'identity';
  return safeHeaders;
}

export function rewriteProxyLocationHeader(location: string, basePrefix: string): string {
  const cleanLoc = String(location || '').trim();
  if (!cleanLoc) return cleanLoc;
  const normalizedBase = basePrefix.endsWith('/') ? basePrefix : `${basePrefix}/`;
  if (cleanLoc.startsWith(normalizedBase)) return cleanLoc;
  if (cleanLoc.startsWith('/') && !cleanLoc.startsWith('//')) {
    return `${normalizedBase}${cleanLoc.slice(1)}`;
  }
  return cleanLoc;
}

export function buildSafeProxyResponseHeaders(
  incoming: http.IncomingHttpHeaders,
  basePrefix?: string
): Record<string, string | string[]> {
  const headers: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(incoming)) {
    if (!v) continue;
    const lower = k.toLowerCase();
    if (STRIPPED_RESPONSE_HEADERS.has(lower)) {
      continue;
    }
    if (lower === 'location' && basePrefix && typeof v === 'string') {
      headers[k] = rewriteProxyLocationHeader(v, basePrefix);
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
 * Rewrites root-relative Next.js/Vite dev server URLs inside HTML & inline RSC/script payloads
 * so requests stay routed through `/api/preview-proxy/:repoId/` instead of hitting the host app.
 */
export function rewriteDevServerHtmlUrls(html: string, basePrefix: string): string {
  const normalizedBase = basePrefix.endsWith('/') ? basePrefix : `${basePrefix}/`;
  let out = rewriteRootRelativeHtmlUrls(html, normalizedBase);
  // Rewrite plain "/_next/..." and escaped "\/_next\/..." inside Next.js script/RSC payloads
  out = out.replace(/"\/_next\//g, `"${normalizedBase}_next/`);
  out = out.replace(/'\/_next\//g, `'${normalizedBase}_next/`);
  out = out.replace(/\\\/_next\\\//g, `${normalizedBase.replace(/\//g, '\\/')}_next\\/`);
  // Rewrite Vite client / dev module URLs in inline scripts
  out = out.replace(/((?:from|import)\s*\(\s*["'])\/(@|src\/|node_modules\/)/g, `$1${normalizedBase}$2`);
  out = out.replace(/((?:from|import)\s+["'])\/(@|src\/|node_modules\/)/g, `$1${normalizedBase}$2`);
  return out;
}

/**
 * Rewrites root-relative ESM imports emitted by Vite/Next dev servers (e.g. `/@vite/client`, `/src/...`).
 */
export function rewriteDevServerJsUrls(js: string, basePrefix: string): string {
  const normalizedBase = basePrefix.endsWith('/') ? basePrefix : `${basePrefix}/`;
  let out = js.replace(
    /(\b(?:from|import)\s*\(\s*["'])\/(?!\/|api\/preview-proxy\/)(@|src\/|node_modules\/|_next\/|assets\/|images\/)/g,
    `$1${normalizedBase}$2`
  );
  out = out.replace(
    /(\b(?:from|import)\s+["'])\/(?!\/|api\/preview-proxy\/)(@|src\/|node_modules\/|_next\/|assets\/|images\/)/g,
    `$1${normalizedBase}$2`
  );
  out = out.replace(
    /(\bexport\s+(?:\*|\{[^}]*\})\s+from\s+["'])\/(?!\/|api\/preview-proxy\/)(@|src\/|node_modules\/|_next\/|assets\/|images\/)/g,
    `$1${normalizedBase}$2`
  );
  out = out.replace(/"\/_next\//g, `"${normalizedBase}_next/`);
  return out;
}

export function buildPreviewProxyShim(basePrefix: string): string {
  const normalizedBase = basePrefix.endsWith('/') ? basePrefix : `${basePrefix}/`;
  const safeBase = JSON.stringify(normalizedBase);
  return `<script>(function(){var B=${safeBase};var origFetch=window.fetch;if(origFetch){window.fetch=function(input,init){try{if(typeof input==='string'&&input.charAt(0)==='/'&&input.charAt(1)!=='/'&&input.indexOf('/api/preview-proxy/')!==0){input=B+input.slice(1);}else if(input&&typeof input==='object'&&typeof input.url==='string'){var u=new URL(input.url,window.location.origin);if(u.origin===window.location.origin&&u.pathname.charAt(0)==='/'&&u.pathname.indexOf('/api/preview-proxy/')!==0){input=new Request(B+u.pathname.slice(1)+u.search,input);}}}catch(e){}return origFetch.call(this,input,init);};}})();</script>`;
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
      const contentType = String(proxyRes.headers['content-type'] || '').toLowerCase();
      const basePrefix = `/api/preview-proxy/${encodeURIComponent(repoId)}/`;
      const headers = buildSafeProxyResponseHeaders(proxyRes.headers, basePrefix);
      const isHtml = contentType.includes('text/html') && req.method === 'GET';
      const isCss = contentType.includes('text/css') && req.method === 'GET';
      const isJs =
        (contentType.includes('javascript') || contentType.includes('ecmascript')) &&
        req.method === 'GET';

      proxyRes.on('error', (err) => {
        console.warn(`[previewProxyService] upstream response error for ${repoId}:`, err.message);
        if (!res.headersSent) {
          res.status(502).send('خطا در دریافت پاسخ از سرور پیش‌نمایش.');
        } else if (!res.writableEnded) {
          res.end();
        }
      });

      if (isHtml || isCss || isJs) {
        const chunks: Buffer[] = [];
        proxyRes.on('data', (c: Buffer) => chunks.push(c));
        proxyRes.on('end', () => {
          if (res.writableEnded) return;
          const rawBody = Buffer.concat(chunks).toString('utf-8');
          res.writeHead(proxyRes.statusCode || 200, headers);
          if (isHtml) {
            const rewritten = rewriteDevServerHtmlUrls(rawBody, basePrefix);
            const injection = `${buildPreviewProxyShim(basePrefix)}${PREVIEW_MONITOR_SCRIPT}`;
            res.end(injectPreviewHead(rewritten, injection));
          } else if (isCss) {
            res.end(rewriteRootRelativeCssUrls(rawBody, basePrefix));
          } else {
            res.end(rewriteDevServerJsUrls(rawBody, basePrefix));
          }
        });
      } else {
        res.writeHead(proxyRes.statusCode || 200, headers);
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
