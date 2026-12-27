import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { restoreRepoTextSnapshot } from '@/lib/server/repoEditorService';
import { jsonError } from '@/lib/server/http';

export const runtime = 'nodejs';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  const params = await context.params;
  const body = await req.json().catch(() => ({}));

  try {
    const result = await restoreRepoTextSnapshot(String(params.repoId), {
      meta: body?.meta,
      files: body?.files,
      append: body?.append === true,
      onlyIfMissing: body?.onlyIfMissing !== false,
    });
    return NextResponse.json(result);
  } catch (err) {
    return jsonError(400, err);
  }
}
