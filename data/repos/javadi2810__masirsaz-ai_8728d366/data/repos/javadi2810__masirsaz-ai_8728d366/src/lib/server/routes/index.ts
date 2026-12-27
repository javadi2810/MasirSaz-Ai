import type { Express } from 'express';
import { registerAiRoutes } from './aiRoutes';
import { registerAuthRoutes } from './authRoutes';
import { registerHealthRoutes } from './healthRoutes';
import { registerPreviewRoutes } from './previewRoutes';
import { registerRepoRoutes } from './repoRoutes';

export function registerAllRoutes(app: Express): void {
  registerHealthRoutes(app);
  registerAuthRoutes(app);
  registerRepoRoutes(app);
  registerPreviewRoutes(app);
  registerAiRoutes(app);
}
