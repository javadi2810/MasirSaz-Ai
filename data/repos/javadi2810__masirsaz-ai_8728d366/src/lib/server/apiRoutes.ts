import type { Express, Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { NextRequest } from '@/lib/server/nextServerShim';

import { POST as aiAnalyzeBackend } from '@/app-api/ai/analyze-backend/route';
import { POST as aiAnalyzeMonetization } from '@/app-api/ai/analyze-monetization/route';
import { POST as aiBrainstormIdea } from '@/app-api/ai/brainstorm-idea/route';
import { POST as aiBrowserTest } from '@/app-api/ai/browser-test/route';
import { POST as aiChat } from '@/app-api/ai/chat/route';
import { POST as aiCodeEditor } from '@/app-api/ai/code-editor/route';
import { POST as aiFinalAudit } from '@/app-api/ai/final-audit/route';
import { POST as aiGenerateImage } from '@/app-api/ai/generate-image/route';
import { POST as aiGenerateRoadmap } from '@/app-api/ai/generate-roadmap/route';
import { POST as aiGoalAdvisor } from '@/app-api/ai/goal-advisor/route';
import { POST as aiIdeasChat } from '@/app-api/ai/ideas-chat/route';
import { POST as aiLinkIdeasRoadmap } from '@/app-api/ai/link-ideas-roadmap/route';
import { POST as aiMonetizationChat } from '@/app-api/ai/monetization-chat/route';
import { POST as aiRefineIdea } from '@/app-api/ai/refine-idea/route';
import { POST as aiRefineIssue } from '@/app-api/ai/refine-issue/route';
import { POST as aiRefineStage } from '@/app-api/ai/refine-stage/route';
import { POST as aiReviewChat } from '@/app-api/ai/review-chat/route';
import { POST as aiReviewComponent } from '@/app-api/ai/review-component/route';
import { POST as aiReviewProject } from '@/app-api/ai/review-project/route';
import { POST as aiSyncAfterPull } from '@/app-api/ai/sync-after-pull/route';
import { POST as aiTest } from '@/app-api/ai/test/route';
import { POST as authLogin } from '@/app-api/auth/login/route';
import { POST as authLogout } from '@/app-api/auth/logout/route';
import { GET as authMe } from '@/app-api/auth/me/route';
import { POST as authRegister } from '@/app-api/auth/register/route';
import { GET as healthGet } from '@/app-api/health/route';
import { GET as reposGet } from '@/app-api/repos/route';
import { POST as reposClone } from '@/app-api/repos/clone/route';
import { POST as reposScratch } from '@/app-api/repos/scratch/route';
import { GET as repoBackendScan } from '@/app-api/repos/[repoId]/backend-scan/route';
import { GET as repoCheckUpdates } from '@/app-api/repos/[repoId]/check-updates/route';
import { GET as repoCommitArchive } from '@/app-api/repos/[repoId]/commit-archive/route';
import { GET as repoCommitFile } from '@/app-api/repos/[repoId]/commit-file/route';
import { GET as repoCommits } from '@/app-api/repos/[repoId]/commits/route';
import { GET as repoDiff } from '@/app-api/repos/[repoId]/diff/route';
import { GET as repoDownload } from '@/app-api/repos/[repoId]/download/route';
import { GET as repoFile, PUT as repoFilePut } from '@/app-api/repos/[repoId]/file/route';
import {
  DELETE as repoPreviewDelete,
  GET as repoPreviewGet,
  POST as repoPreviewPost,
} from '@/app-api/repos/[repoId]/preview/route';
import { POST as repoPull } from '@/app-api/repos/[repoId]/pull/route';
import { GET as repoRaw } from '@/app-api/repos/[repoId]/raw/route';
import { POST as repoRevert } from '@/app-api/repos/[repoId]/revert/route';
import { GET as repoTree } from '@/app-api/repos/[repoId]/tree/route';
import { GET as userProjectsGet, PUT as userProjectsPut } from '@/app-api/user/projects/route';
import { GET as downloadProjectZip } from '@/app-downloads/masirsaz-nextjs.zip/route';

type RouteContext = { params: Promise<Record<string, string>> };
type RouteHandler = (req: NextRequest, ctx: RouteContext) => Promise<Response> | Response;

export function adaptRoute(handler: RouteHandler) {
  return async (req: ExpressRequest, res: ExpressResponse) => {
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

      const response = await handler(nextReq, { params: Promise.resolve(params) });
      res.status(response.status);
      response.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
      const arrayBuf = await response.arrayBuffer();
      res.send(Buffer.from(arrayBuf));
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'خطای غیرمنتظره در پردازش درخواست رخ داد.';
      console.error(`[apiRoutes] unhandled error on ${req.method} ${req.originalUrl}:`, message);
      if (!res.headersSent) {
        res.status(500).json({ error: message });
      }
    }
  };
}

export function registerApiRoutes(app: Express): void {
  app.get('/api/health', adaptRoute(() => healthGet()));

  app.post('/api/auth/register', adaptRoute((req) => authRegister(req)));
  app.post('/api/auth/login', adaptRoute((req) => authLogin(req)));
  app.post('/api/auth/logout', adaptRoute((req) => authLogout(req)));
  app.get('/api/auth/me', adaptRoute((req) => authMe(req)));
  app.get('/api/user/projects', adaptRoute((req) => userProjectsGet(req)));
  app.put('/api/user/projects', adaptRoute((req) => userProjectsPut(req)));

  app.get('/api/repos', adaptRoute(() => reposGet()));
  app.post('/api/repos/clone', adaptRoute((req) => reposClone(req)));
  app.post('/api/repos/scratch', adaptRoute((req) => reposScratch(req)));
  app.get('/api/repos/:repoId/backend-scan', adaptRoute((req, ctx) => repoBackendScan(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.get('/api/repos/:repoId/check-updates', adaptRoute((req, ctx) => repoCheckUpdates(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.get('/api/repos/:repoId/commits', adaptRoute((req, ctx) => repoCommits(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.get('/api/repos/:repoId/commit-file', adaptRoute((req, ctx) => repoCommitFile(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.get('/api/repos/:repoId/commit-archive', adaptRoute((req, ctx) => repoCommitArchive(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.get('/api/repos/:repoId/diff', adaptRoute((req, ctx) => repoDiff(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.get('/api/repos/:repoId/download', adaptRoute((req, ctx) => repoDownload(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.get('/api/repos/:repoId/file', adaptRoute((req, ctx) => repoFile(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.put('/api/repos/:repoId/file', adaptRoute((req, ctx) => repoFilePut(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.get('/api/repos/:repoId/raw', adaptRoute((req, ctx) => repoRaw(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.get('/api/repos/:repoId/preview', adaptRoute((req, ctx) => repoPreviewGet(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.post('/api/repos/:repoId/preview', adaptRoute((req, ctx) => repoPreviewPost(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.delete('/api/repos/:repoId/preview', adaptRoute((req, ctx) => repoPreviewDelete(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.post('/api/repos/:repoId/pull', adaptRoute((req, ctx) => repoPull(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.post('/api/repos/:repoId/revert', adaptRoute((req, ctx) => repoRevert(req, ctx as unknown as { params: Promise<{ repoId: string }> })));
  app.get('/api/repos/:repoId/tree', adaptRoute((req, ctx) => repoTree(req, ctx as unknown as { params: Promise<{ repoId: string }> })));

  app.post('/api/ai/analyze-backend', adaptRoute((req) => aiAnalyzeBackend(req)));
  app.post('/api/ai/analyze-monetization', adaptRoute((req) => aiAnalyzeMonetization(req)));
  app.post('/api/ai/brainstorm-idea', adaptRoute((req) => aiBrainstormIdea(req)));
  app.post('/api/ai/browser-test', adaptRoute((req) => aiBrowserTest(req)));
  app.post('/api/ai/chat', adaptRoute((req) => aiChat(req)));
  app.post('/api/ai/code-editor', adaptRoute((req) => aiCodeEditor(req)));
  app.post('/api/ai/final-audit', adaptRoute((req) => aiFinalAudit(req)));
  app.post('/api/ai/generate-image', adaptRoute((req) => aiGenerateImage(req)));
  app.post('/api/ai/generate-roadmap', adaptRoute((req) => aiGenerateRoadmap(req)));
  app.post('/api/ai/goal-advisor', adaptRoute((req) => aiGoalAdvisor(req)));
  app.post('/api/ai/ideas-chat', adaptRoute((req) => aiIdeasChat(req)));
  app.post('/api/ai/link-ideas-roadmap', adaptRoute((req) => aiLinkIdeasRoadmap(req)));
  app.post('/api/ai/monetization-chat', adaptRoute((req) => aiMonetizationChat(req)));
  app.post('/api/ai/refine-idea', adaptRoute((req) => aiRefineIdea(req)));
  app.post('/api/ai/refine-issue', adaptRoute((req) => aiRefineIssue(req)));
  app.post('/api/ai/refine-stage', adaptRoute((req) => aiRefineStage(req)));
  app.post('/api/ai/review-chat', adaptRoute((req) => aiReviewChat(req)));
  app.post('/api/ai/review-component', adaptRoute((req) => aiReviewComponent(req)));
  app.post('/api/ai/review-project', adaptRoute((req) => aiReviewProject(req)));
  app.post('/api/ai/sync-after-pull', adaptRoute((req) => aiSyncAfterPull(req)));
  app.post('/api/ai/test', adaptRoute((req) => aiTest(req)));

  app.get('/downloads/masirsaz-nextjs.zip', adaptRoute(() => downloadProjectZip()));
}
