import type { Express } from 'express';
import {
  handlePreviewProxyRequest,
  handleStaticPreviewRequest,
} from '@/lib/server/services/previewProxyService';

export function registerPreviewRoutes(app: Express): void {
  app.get('/api/repos/:repoId/preview-static/*', handleStaticPreviewRequest);
  app.get('/api/repos/:repoId/preview-static', (req, res) => {
    res.redirect(
      302,
      `/api/repos/${encodeURIComponent(String(req.params.repoId || ''))}/preview-static/`
    );
  });
  app.use('/api/preview-proxy/:repoId', handlePreviewProxyRequest);
}
