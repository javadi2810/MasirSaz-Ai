import express, { type Express } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';

/**
 * Serves built frontend assets in production or mounts Vite dev middleware in development.
 * Kept in a separate module so serverless entry points (e.g. Vercel) never bundle Vite.
 */
export async function registerFrontendServing(app: Express): Promise<void> {
  const distDir = path.resolve(process.cwd(), 'dist');
  const entryArg = process.argv[1] || '';
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.NODE_ENV !== 'development' &&
      !entryArg.endsWith('.ts') &&
      fs.existsSync(path.join(distDir, 'index.html')));

  if (isProd && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
    return;
  }

  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa',
  });
  app.use(vite.middlewares);
}
