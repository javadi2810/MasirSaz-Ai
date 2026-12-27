import { NextRequest, NextResponse } from '@/lib/server/nextServerShim';
import { extractAIConfigFromRequest } from '@/lib/server/aiService';
import {
  createKeepAliveNdjsonResponse,
  headersToRecord,
  jsonError,
  wantsKeepAliveStream,
} from '@/lib/server/http';
import {
  extensionForImageMime,
  generateImageBuffer,
} from '@/lib/server/imageGenService';
import { saveRepoBinaryFile } from '@/lib/server/repoEditorService';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const reqHeaders = headersToRecord(req.headers);
  const useKeepAlive = wantsKeepAliveStream(req.headers);

  const runWork = async () => {
    const prompt = String(body?.prompt || '').trim().slice(0, 4000);
    if (!prompt) {
      throw new Error('لطفاً توضیح تصویر را وارد کنید.');
    }
    const config = extractAIConfigFromRequest(reqHeaders, body?.aiConfig);
    const result = await generateImageBuffer({
      prompt,
      aspectRatio: body?.aspectRatio,
      referenceImages: body?.referenceImages,
      config,
      timeoutMs: 90_000,
    });

    const repoId = typeof body?.repoId === 'string' ? body.repoId.trim() : '';
    const requestedSavePath = typeof body?.savePath === 'string' ? body.savePath.trim() : '';
    let savedFile: { path: string; size: number; rawUrl: string } | undefined;

    if (repoId && requestedSavePath) {
      let cleanPath = requestedSavePath.replace(/\\/g, '/').replace(/^\/+/, '');
      if (!/\.(png|jpe?g|webp)$/i.test(cleanPath)) {
        cleanPath = `${cleanPath.replace(/\.[a-z0-9]+$/i, '')}${extensionForImageMime(result.mimeType)}`;
      }
      const saved = await saveRepoBinaryFile(repoId, cleanPath, result.buffer);
      savedFile = {
        path: saved.path,
        size: saved.size,
        rawUrl: `/api/repos/${encodeURIComponent(repoId)}/raw?path=${encodeURIComponent(saved.path)}&t=${Date.now()}`,
      };
    }

    return {
      dataUrl: `data:${result.mimeType};base64,${result.base64}`,
      mimeType: result.mimeType,
      aspectRatio: result.aspectRatio,
      prompt: result.prompt,
      providerUsed: result.providerUsed,
      modelUsed: result.modelUsed,
      savedFile,
    };
  };

  if (useKeepAlive) {
    return createKeepAliveNdjsonResponse(runWork);
  }

  try {
    const payload = await runWork();
    return NextResponse.json(payload);
  } catch (err) {
    return jsonError(400, err);
  }
}
