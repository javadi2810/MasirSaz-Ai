import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { exportRepoTextSnapshot } from '@/lib/server/repoEditorService';
import { jsonError } from '@/lib/server/http';

export const runtime = 'nodejs';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  const params = await context.params;

  try {
    const snapshot = await exportRepoTextSnapshot(String(params.repoId));
    return NextResponse.json(snapshot, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return jsonError(404, err);
  }
}
