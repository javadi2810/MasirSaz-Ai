import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { createWorkingTreeZipArchive } from '@/lib/server/repoEditorService';
import { jsonError } from '@/lib/server/http';

export const runtime = 'nodejs';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  const params = await context.params;

  try {
    const flat = req.nextUrl.searchParams.get('flat') === '1';
    const { buffer, filename } = await createWorkingTreeZipArchive(String(params.repoId), {
      flat,
    });
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${safeName}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return jsonError(400, err);
  }
}
