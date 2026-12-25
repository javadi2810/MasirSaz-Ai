import type { Express } from 'express';
import { GET as healthGet } from '@/app-api/health/route';
import { GET as downloadProjectZip } from '@/app-downloads/masirsaz-nextjs.zip/route';
import { adaptRoute } from '@/lib/server/services/routeAdapter';

export function registerHealthRoutes(app: Express): void {
  app.get('/api/health', adaptRoute(() => healthGet()));
  app.get('/downloads/masirsaz-nextjs.zip', adaptRoute(() => downloadProjectZip()));
}
