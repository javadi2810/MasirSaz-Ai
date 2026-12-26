import 'dotenv/config';
import express from 'express';
import { registerAllRoutes } from '@/lib/server/routes';
import { registerFrontendServing } from '@/lib/server/services/frontendServing';
import {
  registerApiNotFoundHandler,
  registerCoreMiddlewares,
  registerErrorHandler,
} from '@/lib/server/services/middleware';

async function startServer(): Promise<void> {
  const app = express();

  registerCoreMiddlewares(app);
  registerAllRoutes(app);
  registerApiNotFoundHandler(app);
  await registerFrontendServing(app);
  registerErrorHandler(app);

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`masirSaz server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start masirSaz server:', err);
  process.exit(1);
});
