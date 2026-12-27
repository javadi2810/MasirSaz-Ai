import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { checkRepoRemoteUpdates } from '@/lib/server/gitService';
import { getRepoWorkingTreeChanges } from '@/lib/server/repoEditorService';
import { jsonError, readGitHubToken } from '@/lib/server/http';

export const runtime = 'nodejs';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  const params = await context.params;
  const repoId = String(params.repoId);
  try {
    const githubToken = readGitHubToken(req.headers);
    const forceRefresh = req.nextUrl.searchParams.get('force') === '1';
    const [status, workingTree] = await Promise.all([
      checkRepoRemoteUpdates(repoId, githubToken, { forceRefresh }),
      getRepoWorkingTreeChanges(repoId, { skipHeadHash: true }).catch(() => ({
        modifiedFiles: [],
        isGitRepo: false,
      })),
    ]);
    return NextResponse.json({
      ...status,
      localModifiedCount: workingTree.modifiedFiles.length,
      localModifiedFiles: workingTree.modifiedFiles,
    });
  } catch (err) {
    return jsonError(400, err);
  }
}
