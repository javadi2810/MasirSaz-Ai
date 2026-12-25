import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import {
  ensureRepoAvailableOrReclone,
  getLatestCommitChanges,
  getRepoTree,
  RepoNotFoundOnDiskError,
  type CommitChangedFile,
  type CommitFileChangeStatus,
} from '@/lib/server/gitService';
import { jsonError } from '@/lib/server/http';

export const runtime = 'nodejs';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  const params = await context.params;

  try {
    const repoId = String(params.repoId);
    const repoUrl = req.nextUrl.searchParams.get('repoUrl')?.trim() || undefined;
    const githubToken = req.headers.get('x-github-token')?.trim() || undefined;

    if (repoUrl) {
      const recovered = await ensureRepoAvailableOrReclone(repoId, repoUrl, githubToken);
      if (!recovered.exists) {
        return NextResponse.json(
          { error: recovered.error || 'ریپازیتوری روی دیسک موقت سرور یافت نشد.', code: 'REPO_MISSING_ON_DISK', needsReclone: true },
          { status: 404 }
        );
      }
    }

    const [tree, latest] = await Promise.all([
      getRepoTree(repoId, 5000),
      getLatestCommitChanges(repoId).catch(
        (err): { commitHash?: string; files: CommitChangedFile[] } => {
          console.warn(`[tree route] getLatestCommitChanges skipped for ${repoId}:`, err instanceof Error ? err.message : err);
          return {
            commitHash: undefined,
            files: [],
          };
        }
      ),
    ]);

    const statusMap = new Map<string, CommitFileChangeStatus>(
      latest.files.map((f) => [f.path, f.status])
    );
    const annotatedTree = tree.map((entry) => {
      if (entry.type !== 'file') return entry;
      const changeStatus = statusMap.get(entry.path);
      return changeStatus ? { ...entry, changeStatus } : entry;
    });

    return NextResponse.json({
      tree: annotatedTree,
      latestCommitChanges: latest.files,
      latestCommitHash: latest.commitHash,
    });
  } catch (err) {
    if (err instanceof RepoNotFoundOnDiskError) {
      return NextResponse.json(
        { error: err.message, code: err.code, needsReclone: true },
        { status: 404 }
      );
    }
    return jsonError(400, err);
  }
}
