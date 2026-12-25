import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { getRepoFileDiff, getRepoWorkingTreeChanges } from '@/lib/server/repoEditorService';
import { jsonError } from '@/lib/server/http';

export const runtime = 'nodejs';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  const params = await context.params;

  try {
    const repoId = String(params.repoId);
    const relPath = String(req.nextUrl.searchParams.get('path') || '').trim();
    if (!relPath) {
      const status = await getRepoWorkingTreeChanges(repoId);
      return NextResponse.json(status);
    }
    const diff = await getRepoFileDiff(repoId, relPath);
    return NextResponse.json({ diff });
  } catch (err) {
    return jsonError(400, err);
  }
}
