import path from 'node:path';

export type PreviewFileKind = 'text' | 'image' | 'svg' | 'pdf' | 'audio' | 'video' | 'binary';

const IMAGE_MIMES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
};

const AUDIO_MIMES: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
};

const VIDEO_MIMES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.ogv': 'video/ogg',
  '.m4v': 'video/mp4',
};

const TEXT_MIMES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.scss': 'text/plain; charset=utf-8',
  '.sass': 'text/plain; charset=utf-8',
  '.less': 'text/plain; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.jsx': 'text/javascript; charset=utf-8',
  '.ts': 'text/plain; charset=utf-8',
  '.tsx': 'text/plain; charset=utf-8',
  '.mts': 'text/plain; charset=utf-8',
  '.cts': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jsonc': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.mdx': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
  '.toml': 'text/plain; charset=utf-8',
  '.sql': 'text/plain; charset=utf-8',
  '.py': 'text/plain; charset=utf-8',
  '.sh': 'text/plain; charset=utf-8',
  '.php': 'text/plain; charset=utf-8',
  '.rs': 'text/plain; charset=utf-8',
  '.go': 'text/plain; charset=utf-8',
  '.java': 'text/plain; charset=utf-8',
  '.kt': 'text/plain; charset=utf-8',
  '.c': 'text/plain; charset=utf-8',
  '.h': 'text/plain; charset=utf-8',
  '.cpp': 'text/plain; charset=utf-8',
  '.hpp': 'text/plain; charset=utf-8',
  '.cs': 'text/plain; charset=utf-8',
  '.rb': 'text/plain; charset=utf-8',
  '.swift': 'text/plain; charset=utf-8',
  '.dart': 'text/plain; charset=utf-8',
  '.vue': 'text/plain; charset=utf-8',
  '.svelte': 'text/plain; charset=utf-8',
  '.astro': 'text/plain; charset=utf-8',
  '.prisma': 'text/plain; charset=utf-8',
  '.graphql': 'text/plain; charset=utf-8',
  '.gql': 'text/plain; charset=utf-8',
  '.rules': 'text/plain; charset=utf-8',
  '.env': 'text/plain; charset=utf-8',
  '.ini': 'text/plain; charset=utf-8',
  '.conf': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
};

const FONT_MIMES: Record<string, string> = {
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
};

export function classifyFile(relPath: string): { kind: PreviewFileKind; mimeType: string; ext: string } {
  const ext = path.extname(relPath).toLowerCase();
  if (ext === '.svg') {
    return { kind: 'svg', mimeType: 'image/svg+xml', ext };
  }
  if (ext === '.pdf') {
    return { kind: 'pdf', mimeType: 'application/pdf', ext };
  }
  if (IMAGE_MIMES[ext]) {
    return { kind: 'image', mimeType: IMAGE_MIMES[ext], ext };
  }
  if (AUDIO_MIMES[ext]) {
    return { kind: 'audio', mimeType: AUDIO_MIMES[ext], ext };
  }
  if (VIDEO_MIMES[ext]) {
    return { kind: 'video', mimeType: VIDEO_MIMES[ext], ext };
  }
  if (FONT_MIMES[ext]) {
    return { kind: 'binary', mimeType: FONT_MIMES[ext], ext };
  }
  if (TEXT_MIMES[ext]) {
    return { kind: 'text', mimeType: TEXT_MIMES[ext], ext };
  }
  if (ext === '.wasm') {
    return { kind: 'binary', mimeType: 'application/wasm', ext };
  }
  if (ext === '.zip') {
    return { kind: 'binary', mimeType: 'application/zip', ext };
  }
  return { kind: 'text', mimeType: 'application/octet-stream', ext };
}

export function buildHexPreview(buffer: Buffer, maxBytes = 2048): string {
  const slice = buffer.subarray(0, maxBytes);
  const lines: string[] = [];
  for (let offset = 0; offset < slice.length; offset += 16) {
    const chunk = slice.subarray(offset, offset + 16);
    const addr = offset.toString(16).padStart(8, '0');
    const hexParts: string[] = [];
    for (let i = 0; i < 16; i += 1) {
      if (i < chunk.length) {
        hexParts.push(chunk[i].toString(16).padStart(2, '0'));
      } else {
        hexParts.push('  ');
      }
    }
    const hex = `${hexParts.slice(0, 8).join(' ')}  ${hexParts.slice(8).join(' ')}`;
    let ascii = '';
    for (let i = 0; i < chunk.length; i += 1) {
      const byte = chunk[i];
      ascii += byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : '.';
    }
    lines.push(`${addr}  ${hex}  |${ascii}|`);
  }
  if (buffer.length > maxBytes) {
    lines.push(`... (${buffer.length.toLocaleString('en-US')} bytes total)`);
  }
  return lines.join('\n');
}

export function isSensitiveRepoFile(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const segments = normalized.split('/');
  if (
    segments.some((s) => {
      const lower = s.toLowerCase();
      return lower === '.git' || lower === '.masirsaz-meta.json' || s === '..';
    })
  ) {
    return true;
  }
  const base = (segments[segments.length - 1] || '').toLowerCase();
  if (base.startsWith('.env') && base !== '.env.example' && base !== '.env.local.example') {
    return true;
  }
  if (
    base.endsWith('.pem') ||
    base.endsWith('.key') ||
    base === '.npmrc' ||
    base === '.pypirc' ||
    base.startsWith('id_rsa') ||
    base.startsWith('id_ed25519')
  ) {
    return true;
  }
  return false;
}
