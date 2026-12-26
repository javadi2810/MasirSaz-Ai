import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { getRepoRecentCommitsWithFiles } from '@/lib/server/repoEditorService';
import { jsonError } from '@/lib/server/http';

export const runtime = 'nodejs';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  const params = await context.params;

  try {
    const rawLimit = Number(req.nextUrl.searchParams.get('limit') || '3');
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.floor(rawLimit)), 10) : 3;
    const commits = await getRepoRecentCommitsWithFiles(String(params.repoId), limit);
    return NextResponse.json({ commits });
  } catch (err) {
    return jsonError(400, err);
  }
}
