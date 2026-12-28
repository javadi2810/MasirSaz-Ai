import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { NextRequest } from '@/lib/server/nextServerShim';

export type RouteContext<T extends Record<string, string> = Record<string, string>> = {
  params: Promise<T>;
};

export type RouteHandler<T extends Record<string, string> = Record<string, string>> = (
  req: NextRequest,
  ctx: RouteContext<T>
) => Promise<Response> | Response;

const SKIPPED_REQUEST_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
  'content-encoding',
  'expect',
  'host',
]);

const SKIPPED_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'content-encoding',
  'content-length',
]);

function resolveSafeProtocol(req: ExpressRequest): 'http' | 'https' {
  const forwarded = req.headers['x-forwarded-proto'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const candidate = String(raw || req.protocol || 'http')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return candidate === 'https' ? 'https' : 'http';
}

function resolveSafeHost(req: ExpressRequest): string {
  const forwarded = req.headers['x-forwarded-host'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const candidate = String(raw || req.get('host') || '127.0.0.1:3000')
    .split(',')[0]
    .trim();
  if (!candidate || /[\s\\/@]/.test(candidate)) {
    return '127.0.0.1:3000';
  }
  return candidate;
}

/**
 * Adapts a Web Request/Response route handler to an Express request handler,
 * preserving raw request bytes, multi-value headers, and structured error reporting.
 */
export function adaptRoute<T extends Record<string, string> = Record<string, string>>(
  handler: RouteHandler<T>
) {
  return async (req: ExpressRequest, res: ExpressResponse): Promise<void> => {
    try {
      const protocol = resolveSafeProtocol(req);
      const host = resolveSafeHost(req);
      const rawPath = req.originalUrl?.startsWith('/') ? req.originalUrl : `/${req.originalUrl || ''}`;
      let url = `${protocol}://${host}${rawPath}`;
      try {
        // Validate URL before passing into Web Request constructor
        url = new URL(url).toString();
      } catch {
        url = new URL(rawPath, 'http://127.0.0.1:3000').toString();
      }

      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        const lower = key.toLowerCase();
        if (!lower || lower.startsWith(':') || SKIPPED_REQUEST_HEADERS.has(lower)) {
          continue;
        }
        try {
          if (typeof value === 'string') {
            headers.set(lower, value);
          } else if (Array.isArray(value)) {
            for (const v of value) headers.append(lower, v);
          }
        } catch {
          // Ignore malformed proxy headers rather than failing the entire API call with 500
        }
      }

      const method = req.method.toUpperCase();
      let body: BodyInit | undefined;
      if (method !== 'GET' && method !== 'HEAD') {
        if (Buffer.isBuffer(req.body) && req.body.length > 0) {
          body = new Uint8Array(req.body);
        } else if (typeof req.body === 'string' && req.body.length > 0) {
          body = req.body;
        } else if (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) {
          body = JSON.stringify(req.body);
        }
      }

      const nextReq = new NextRequest(url, { method, headers, body });
      const params: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.params || {})) {
        if (typeof v === 'string') params[k] = v;
      }

      const response = await handler(nextReq, { params: Promise.resolve(params as T) });
      res.status(response.status);
      const setCookies =
        typeof response.headers.getSetCookie === 'function'
          ? response.headers.getSetCookie()
          : [];
      response.headers.forEach((value, key) => {
        const lower = key.toLowerCase();
        if (lower === 'set-cookie' || SKIPPED_RESPONSE_HEADERS.has(lower)) {
          return;
        }
        res.setHeader(key, value);
      });
      if (setCookies.length > 0) {
        res.setHeader('set-cookie', setCookies);
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      const isStreamResponse =
        Boolean(response.body) &&
        (contentType.includes('application/x-ndjson') ||
          contentType.includes('text/event-stream'));

      if (isStreamResponse && response.body) {
        res.flushHeaders();
        const reader = response.body.getReader();
        const onClientClose = () => {
          if (!res.writableEnded) {
            void reader.cancel().catch(() => {});
          }
        };
        res.on('close', onClientClose);
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done || res.writableEnded || res.destroyed) break;
            if (value && value.byteLength > 0) {
              res.write(Buffer.from(value));
            }
          }
        } finally {
          res.off('close', onClientClose);
          if (!res.writableEnded) {
            res.end();
          }
        }
        return;
      }

      const arrayBuf = await response.arrayBuffer();
      res.send(Buffer.from(arrayBuf));
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'خطای غیرمنتظره در پردازش درخواست رخ داد.';
      console.error(`[routeAdapter] unhandled error on ${req.method} ${req.originalUrl}:`, message);
      if (!res.headersSent) {
        res.status(500).json({ error: message });
      }
    }
  };
}
