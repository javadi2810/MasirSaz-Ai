import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import {
  copyRepoEntry,
  createRepoFolder,
  deleteRepoEntry,
  renameRepoEntry,
  saveRepoBinaryFile,
} from '@/lib/server/repoEditorService';
import { jsonError } from '@/lib/server/http';

export const runtime = 'nodejs';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  const params = await context.params;
  const repoId = String(params.repoId);
  const body = await req.json().catch(() => ({}));

  try {
    const action = String(body?.action || '').trim();

    if (action === 'mkdir') {
      const relPath = String(body?.path || '').trim();
      if (!relPath) {
        return NextResponse.json({ error: 'مسیر پوشه مشخص نشده است.' }, { status: 400 });
      }
      const created = await createRepoFolder(repoId, relPath);
      return NextResponse.json({ ok: true, entry: created }, { status: 201 });
    }

    if (action === 'delete') {
      const relPath = String(body?.path || '').trim();
      if (!relPath) {
        return NextResponse.json({ error: 'مسیر فایل یا پوشه مشخص نشده است.' }, { status: 400 });
      }
      const deleted = await deleteRepoEntry(repoId, relPath);
      return NextResponse.json({ ok: true, deleted });
    }

    if (action === 'rename' || action === 'move') {
      const fromPath = String(body?.fromPath || '').trim();
      const toPath = String(body?.toPath || '').trim();
      if (!fromPath || !toPath) {
        return NextResponse.json({ error: 'مسیر مبدأ و مقصد مشخص نشده است.' }, { status: 400 });
      }
      const moved = await renameRepoEntry(repoId, fromPath, toPath);
      return NextResponse.json({ ok: true, moved });
    }

    if (action === 'copy') {
      const fromPath = String(body?.fromPath || '').trim();
      const toPath = String(body?.toPath || '').trim();
      if (!fromPath || !toPath) {
        return NextResponse.json({ error: 'مسیر مبدأ و مقصد کپی مشخص نشده است.' }, { status: 400 });
      }
      const copied = await copyRepoEntry(repoId, fromPath, toPath, {
        autoRename: body?.autoRename !== false,
      });
      return NextResponse.json({ ok: true, copied });
    }

    if (action === 'upload') {
      const relPath = String(body?.path || '').trim();
      const base64 = String(body?.base64 || '').trim();
      if (!relPath || !base64) {
        return NextResponse.json({ error: 'مسیر یا محتوای فایل آپلودی مشخص نشده است.' }, { status: 400 });
      }
      const cleaned = base64.replace(/^data:[^;]+;base64,/i, '');
      const buf = Buffer.from(cleaned, 'base64');
      const saved = await saveRepoBinaryFile(repoId, relPath, buf);
      return NextResponse.json({ ok: true, saved }, { status: 201 });
    }

    return NextResponse.json({ error: 'عملیات فایل نامعتبر است.' }, { status: 400 });
  } catch (err) {
    return jsonError(400, err);
  }
}
