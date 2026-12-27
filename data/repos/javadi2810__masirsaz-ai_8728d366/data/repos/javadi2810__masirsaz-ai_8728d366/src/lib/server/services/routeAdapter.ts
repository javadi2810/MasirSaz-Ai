import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { NextRequest } from '@/lib/server/nextServerShim';

export type RouteContext<T extends Record<string, string> = Record<string, string>> = {
  params: Promise<T>;
};

export type RouteHandler<T extends Record<string, string> = Record<string, string>> = (
  req: NextRequest,
  ctx: RouteContext<T>
) => Promise<Response> | Response;

/**
 * Adapts a Web Request/Response route handler to an Express request handler,
 * preserving raw request bytes, multi-value headers, and structured error reporting.
 */
export function adaptRoute<T extends Record<string, string> = Record<string, string>>(
  handler: RouteHandler<T>
) {
  return async (req: ExpressRequest, res: ExpressResponse): Promise<void> => {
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

      const response = await handler(nextReq, { params: Promise.resolve(params as T) });
      res.status(response.status);
      response.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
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
