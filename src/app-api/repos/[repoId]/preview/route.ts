import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import {
  getPreviewSnapshot,
  resolveLiveHealthCheckPort,
  runRepoHealthChecks,
  startRepoPreview,
  stopPreviewProcess,
  type PreviewMode,
} from '@/lib/server/repoPreviewService';
import { jsonError } from '@/lib/server/http';

export const runtime = 'nodejs';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  const params = await context.params;
  try {
    const preview = await getPreviewSnapshot(String(params.repoId));
    return NextResponse.json({ preview });
  } catch (err) {
    return jsonError(400, err);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  const params = await context.params;
  const repoId = String(params.repoId);
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || 'start');

  try {
    if (action === 'stop') {
      stopPreviewProcess(repoId);
      const preview = await getPreviewSnapshot(repoId);
      return NextResponse.json({ preview });
    }
    if (action === 'check') {
      const snap = await getPreviewSnapshot(repoId);
      const checks = await runRepoHealthChecks(repoId, resolveLiveHealthCheckPort(snap));
      return NextResponse.json({ preview: { ...snap, checks } });
    }
    const mode: PreviewMode | undefined =
      body?.mode === 'static' || body?.mode === 'dev_server' ? body.mode : undefined;
    const preview = await startRepoPreview(repoId, mode);
    return NextResponse.json({ preview });
  } catch (err) {
    return jsonError(400, err);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  const params = await context.params;
  try {
    stopPreviewProcess(String(params.repoId));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonError(400, err);
  }
}
