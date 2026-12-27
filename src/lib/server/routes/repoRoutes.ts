import type { Express } from 'express';
import { GET as reposGet } from '@/app-api/repos/route';
import { POST as reposClone } from '@/app-api/repos/clone/route';
import { POST as reposScratch } from '@/app-api/repos/scratch/route';
import { DELETE as repoDelete } from '@/app-api/repos/[repoId]/route';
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
import { POST as repoRestoreSnapshot } from '@/app-api/repos/[repoId]/restore-snapshot/route';
import { POST as repoRevert } from '@/app-api/repos/[repoId]/revert/route';
import { GET as repoSnapshot } from '@/app-api/repos/[repoId]/snapshot/route';
import { GET as repoTree } from '@/app-api/repos/[repoId]/tree/route';
import { POST as repoFsPost } from '@/app-api/repos/[repoId]/fs/route';
import { GET as repoSearchGet } from '@/app-api/repos/[repoId]/search/route';
import { adaptRoute } from '@/lib/server/services/routeAdapter';

type RepoParams = { repoId: string };

export function registerRepoRoutes(app: Express): void {
  app.get('/api/repos', adaptRoute(() => reposGet()));
  app.post('/api/repos/clone', adaptRoute((req) => reposClone(req)));
  app.post('/api/repos/scratch', adaptRoute((req) => reposScratch(req)));

  app.delete('/api/repos/:repoId', adaptRoute<RepoParams>((req, ctx) => repoDelete(req, ctx)));
  app.get('/api/repos/:repoId/backend-scan', adaptRoute<RepoParams>((req, ctx) => repoBackendScan(req, ctx)));
  app.get('/api/repos/:repoId/check-updates', adaptRoute<RepoParams>((req, ctx) => repoCheckUpdates(req, ctx)));
  app.get('/api/repos/:repoId/commits', adaptRoute<RepoParams>((req, ctx) => repoCommits(req, ctx)));
  app.get('/api/repos/:repoId/commit-file', adaptRoute<RepoParams>((req, ctx) => repoCommitFile(req, ctx)));
  app.get('/api/repos/:repoId/commit-archive', adaptRoute<RepoParams>((req, ctx) => repoCommitArchive(req, ctx)));
  app.get('/api/repos/:repoId/diff', adaptRoute<RepoParams>((req, ctx) => repoDiff(req, ctx)));
  app.get('/api/repos/:repoId/download', adaptRoute<RepoParams>((req, ctx) => repoDownload(req, ctx)));
  app.get('/api/repos/:repoId/file', adaptRoute<RepoParams>((req, ctx) => repoFile(req, ctx)));
  app.put('/api/repos/:repoId/file', adaptRoute<RepoParams>((req, ctx) => repoFilePut(req, ctx)));
  app.post('/api/repos/:repoId/fs', adaptRoute<RepoParams>((req, ctx) => repoFsPost(req, ctx)));
  app.get('/api/repos/:repoId/search', adaptRoute<RepoParams>((req, ctx) => repoSearchGet(req, ctx)));
  app.get('/api/repos/:repoId/raw', adaptRoute<RepoParams>((req, ctx) => repoRaw(req, ctx)));
  app.get('/api/repos/:repoId/preview', adaptRoute<RepoParams>((req, ctx) => repoPreviewGet(req, ctx)));
  app.post('/api/repos/:repoId/preview', adaptRoute<RepoParams>((req, ctx) => repoPreviewPost(req, ctx)));
  app.delete('/api/repos/:repoId/preview', adaptRoute<RepoParams>((req, ctx) => repoPreviewDelete(req, ctx)));
  app.post('/api/repos/:repoId/pull', adaptRoute<RepoParams>((req, ctx) => repoPull(req, ctx)));
  app.post('/api/repos/:repoId/restore-snapshot', adaptRoute<RepoParams>((req, ctx) => repoRestoreSnapshot(req, ctx)));
  app.post('/api/repos/:repoId/revert', adaptRoute<RepoParams>((req, ctx) => repoRevert(req, ctx)));
  app.get('/api/repos/:repoId/snapshot', adaptRoute<RepoParams>((req, ctx) => repoSnapshot(req, ctx)));
  app.get('/api/repos/:repoId/tree', adaptRoute<RepoParams>((req, ctx) => repoTree(req, ctx)));
}
