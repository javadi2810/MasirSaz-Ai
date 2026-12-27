import express from 'express';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { registerAllRoutes } from '@/lib/server/routes';
import {
  registerApiNotFoundHandler,
  registerCoreMiddlewares,
  registerErrorHandler,
} from '@/lib/server/services/middleware';

export const config = {
  api: {
    bodyParser: false,
  },
};

const app = express();
registerCoreMiddlewares(app);
registerAllRoutes(app);
registerApiNotFoundHandler(app);
registerErrorHandler(app);

/**
 * Restores the original /api/* or /downloads/* URL when Vercel rewrites requests
 * to /api/index?__masirsaz_path=... while preserving all original query parameters.
 */
function restoreRewrittenUrl(rawUrl: string | undefined): string {
  const fallback = rawUrl && rawUrl.startsWith('/') ? rawUrl : '/';
  try {
    const parsed = new URL(fallback, 'http://127.0.0.1');
    const targetPath = parsed.searchParams.get('__masirsaz_path');
    if (!targetPath) {
      return fallback;
    }
    parsed.searchParams.delete('__masirsaz_path');
    if (!targetPath.startsWith('/') || targetPath.startsWith('//')) {
      return fallback;
    }
    const safePath = targetPath.replace(/[^\x21-\x7E]/g, (ch) => encodeURIComponent(ch));
    const qs = parsed.searchParams.toString();
    return qs ? `${safePath}?${qs}` : safePath;
  } catch {
    return fallback;
  }
}

export default function handler(
  req: IncomingMessage & { originalUrl?: string },
  res: ServerResponse
): void {
  const restored = restoreRewrittenUrl(req.originalUrl || req.url);
  req.url = restored;
  req.originalUrl = restored;
  app(req as unknown as express.Request, res as unknown as express.Response);
}
