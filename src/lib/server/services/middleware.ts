import express, {
  type Express,
  type NextFunction,
  type Request as ExpressRequest,
  type Response as ExpressResponse,
} from 'express';

/**
 * Registers shared request parsing and PWA response header middlewares.
 */
export function registerCoreMiddlewares(app: Express): void {
  app.set('trust proxy', true);

  // Keep raw body bytes on /api so Web Request.json() parses identically to Next.js.
  // Skip parsing if a serverless runtime (e.g. Vercel) already populated req.body.
  const rawBodyParser = express.raw({ type: () => true, limit: '25mb' });
  app.use('/api', (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') {
      next();
      return;
    }
    if (
      req.body !== undefined &&
      req.body !== null &&
      (Buffer.isBuffer(req.body) || typeof req.body === 'string' || typeof req.body === 'object')
    ) {
      next();
      return;
    }
    rawBodyParser(req, res, next);
  });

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
}

/**
 * Returns JSON 404 for unknown /api routes instead of falling through to SPA index.html.
 */
export function registerApiNotFoundHandler(app: Express): void {
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'مسیر API درخواستی یافت نشد.' });
  });
}

/**
 * Global Express error-handling middleware ensuring clean JSON responses.
 */
export function registerErrorHandler(app: Express): void {
  app.use(
    (err: unknown, req: ExpressRequest, res: ExpressResponse, _next: NextFunction): void => {
      const message =
        err instanceof Error ? err.message : 'خطای غیرمنتظره در سرور رخ داد.';
      const status =
        typeof (err as { status?: number })?.status === 'number'
          ? (err as { status: number }).status
          : 500;
      console.error(`[server] error on ${req.method} ${req.originalUrl}:`, message);
      if (res.headersSent) return;
      res.status(status).json({ error: message });
    }
  );
}
