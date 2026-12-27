import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { deleteClonedRepo } from '@/lib/server/gitService';
import { jsonError } from '@/lib/server/http';

export const runtime = 'nodejs';

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  const params = await context.params;
  const repoId = String(params.repoId || '').trim();

  try {
    if (!repoId) {
      return NextResponse.json({ error: 'شناسه ریپازیتوری نامعتبر است.' }, { status: 400 });
    }
    const { deleted } = await deleteClonedRepo(repoId);
    return NextResponse.json({ ok: true, deleted });
  } catch (err) {
    return jsonError(400, err);
  }
}
