import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { searchRepoFiles } from '@/lib/server/repoEditorService';
import { jsonError } from '@/lib/server/http';

export const runtime = 'nodejs';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  const params = await context.params;
  const repoId = String(params.repoId);
  try {
    const q = String(req.nextUrl.searchParams.get('q') || '').trim();
    const caseSensitive = req.nextUrl.searchParams.get('cs') === '1';
    if (q.length < 2) {
      return NextResponse.json({ matches: [], truncated: false, scannedFiles: 0 });
    }
    const result = await searchRepoFiles(repoId, q, { caseSensitive });
    return NextResponse.json(result);
  } catch (err) {
    return jsonError(400, err);
  }
}
