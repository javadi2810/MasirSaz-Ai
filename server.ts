import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { registerApiRoutes } from '@/lib/server/apiRoutes';
import { registerPreviewProxyRoutes } from '@/lib/server/previewProxy';

async function startServer() {
  const app = express();
  app.set('trust proxy', true);

  // Keep raw body bytes on /api so Web Request.json() parses identically to Next.js.
  app.use('/api', express.raw({ type: () => true, limit: '25mb' }));

  registerApiRoutes(app);
  registerPreviewProxyRoutes(app);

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
