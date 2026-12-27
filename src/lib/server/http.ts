import { NextResponse } from '@/lib/server/nextServerShim';

import { sanitizeApiKey } from '@/lib/aiKeyConfig';

export function readGitHubToken(headers: Headers): string | undefined {
  const raw = headers.get('x-github-token');
  const cleaned = raw ? sanitizeApiKey(raw) : '';
  return cleaned || undefined;
}

export function headersToRecord(headers: Headers): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  headers.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

export function jsonError(status: number, err: unknown) {
  const safeStatus =
    typeof status === 'number' && Number.isInteger(status) && status >= 400 && status <= 599
      ? status
      : 400;
  const message =
    err instanceof Error ? err.message : 'خطای غیرمنتظره در پردازش درخواست رخ داد.';
  return NextResponse.json({ error: message }, { status: safeStatus });
}

export function wantsKeepAliveStream(headers: Headers): boolean {
  return (
    headers.get('x-stream-keepalive') === '1' ||
    (headers.get('accept') || '').toLowerCase().includes('application/x-ndjson')
  );
}

/**
 * Wraps a long-running async handler in an NDJSON stream that sends a lightweight
 * heartbeat line every few seconds so proxies and browsers do not drop idle sockets.
 */
export function createKeepAliveNdjsonResponse<T>(
  work: () => Promise<T>,
  intervalMs = 8_000
): Response {
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const safeEnqueue = (payload: Record<string, unknown>) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
        } catch {
          closed = true;
          if (timer) {
            clearInterval(timer);
            timer = undefined;
          }
        }
      };

      const closeStream = () => {
        if (timer) {
          clearInterval(timer);
          timer = undefined;
        }
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // Ignore already-closed stream
        }
      };

      safeEnqueue({ type: 'ping' });
      timer = setInterval(() => {
        safeEnqueue({ type: 'ping' });
      }, intervalMs);

      work()
        .then((data) => {
          safeEnqueue({ type: 'result', data });
        })
        .catch((err) => {
          const message =
            err instanceof Error ? err.message : 'خطای غیرمنتظره در پردازش درخواست رخ داد.';
          safeEnqueue({ type: 'error', status: 400, error: message });
        })
        .finally(() => {
          closeStream();
        });
    },
    cancel() {
      closed = true;
      if (timer) {
        clearInterval(timer);
        timer = undefined;
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}

