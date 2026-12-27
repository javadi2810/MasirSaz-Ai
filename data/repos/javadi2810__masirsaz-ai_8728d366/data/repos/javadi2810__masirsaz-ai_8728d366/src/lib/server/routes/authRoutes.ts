import type { Express } from 'express';
import { POST as authLogin } from '@/app-api/auth/login/route';
import { POST as authLogout } from '@/app-api/auth/logout/route';
import { GET as authMe } from '@/app-api/auth/me/route';
import { POST as authRegister } from '@/app-api/auth/register/route';
import { GET as userProjectsGet, PUT as userProjectsPut } from '@/app-api/user/projects/route';
import { adaptRoute } from '@/lib/server/services/routeAdapter';

export function registerAuthRoutes(app: Express): void {
  app.post('/api/auth/register', adaptRoute((req) => authRegister(req)));
  app.post('/api/auth/login', adaptRoute((req) => authLogin(req)));
  app.post('/api/auth/logout', adaptRoute((req) => authLogout(req)));
  app.get('/api/auth/me', adaptRoute((req) => authMe(req)));
  app.get('/api/user/projects', adaptRoute((req) => userProjectsGet(req)));
  app.put('/api/user/projects', adaptRoute((req) => userProjectsPut(req)));
}
