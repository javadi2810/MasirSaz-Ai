import zlib from 'node:zlib';

export type IconFormat = 'png' | 'ico' | 'svg';

export interface ReferencedIconSpec {
  path: string;
  size: number;
  maskable: boolean;
  format: IconFormat;
  label: string;
}

export interface DetectedIconPlan {
  specs: ReferencedIconSpec[];
  themeColor: string;
  backgroundColor: string;
  hasManifest: boolean;
}

const DEFAULT_THEME_COLOR = '#10b981';
const DEFAULT_BG_COLOR = '#09090b';

// Precomputed CRC32 lookup table for valid PNG chunks
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function parseColorHex(raw: string | undefined, fallback: string): [number, number, number] {
  const candidate = String(raw || '').trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(candidate);
  if (!hex) {
    return candidate === fallback ? [16, 185, 129] : parseColorHex(fallback, '#10b981');
  }
  const h = hex[1];
  if (h.length === 3) {
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16),
    ];
  }
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  const k = Math.max(0, Math.min(1, t));
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

function roundedRectSdf(px: number, py: number, halfW: number, halfH: number, radius: number): number {
  const qx = Math.abs(px) - (halfW - radius);
  const qy = Math.abs(py) - (halfH - radius);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - radius;
}

function alphaBlend(
  dst: [number, number, number, number],
  sr: number,
  sg: number,
  sb: number,
  sa: number
): [number, number, number, number] {
  if (sa <= 0) return dst;
  const srcA = Math.max(0, Math.min(1, sa));
  const dstA = dst[3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return [0, 0, 0, 0];
  const r = (sr * srcA + dst[0] * dstA * (1 - srcA)) / outA;
  const g = (sg * srcA + dst[1] * dstA * (1 - srcA)) / outA;
  const b = (sb * srcA + dst[2] * dstA * (1 - srcA)) / outA;
  return [clampByte(r), clampByte(g), clampByte(b), clampByte(outA * 255)];
}

/**
 * Generates a crisp, anti-aliased, exact-dimension RGBA PNG app icon / favicon
 * with zero external dependencies using Node's built-in zlib encoder.
 * Maskable icons stay full-bleed with a safe inner margin so Android circle/squircle masks never clip the mark.
 */
export function renderPwaIconPng(params: {
  size: number;
  themeColor?: string;
  backgroundColor?: string;
  maskable?: boolean;
}): Buffer {
  const size = Math.max(16, Math.min(1024, Math.round(params.size || 192)));
  const maskable = Boolean(params.maskable);
  const themeRgb = parseColorHex(params.themeColor, DEFAULT_THEME_COLOR);
  const darkBase = mixRgb(parseColorHex(params.backgroundColor, DEFAULT_BG_COLOR), themeRgb, 0.14);
  const brightAccent = mixRgb(themeRgb, [255, 255, 255], 0.28);
  const deepAccent = mixRgb(themeRgb, [0, 0, 0], 0.26);

  const raw = Buffer.alloc(size * (1 + size * 4));
  const half = size / 2;
  const aa = Math.max(0.85, size * 0.008);
  const outerHalf = maskable ? half + 2 : half * 0.94;
  const outerRadius = maskable ? 0 : size * 0.22;

  // Emblem geometry inside safe zone (smaller for maskable so Android masks never clip)
  const emblemScale = maskable ? 0.56 : 0.68;
  const cardHalf = half * 0.44 * emblemScale * 1.15;
  const cardRadius = cardHalf * 0.34;
  const diamondHalf = half * 0.28 * emblemScale * 1.15;
  const dotRadius = Math.max(1.2, size * 0.045 * emblemScale);

  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // filter type None
    const py = y + 0.5 - half;

    for (let x = 0; x < size; x += 1) {
      const px = x + 0.5 - half;
      const idx = rowStart + 1 + x * 4;

      const outerDist = maskable ? -10 : roundedRectSdf(px, py, outerHalf, outerHalf, outerRadius);
      if (outerDist > aa) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      const outerCov = maskable ? 1 : Math.max(0, Math.min(1, 0.5 - outerDist / (aa * 2)));

      // Smooth diagonal brand gradient background
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const diag = u * 0.55 + v * 0.45;
      const bgMix = mixRgb(mixRgb(deepAccent, themeRgb, diag), darkBase, 0.34);

      // Subtle top-left radial glow
      const glowDist = Math.hypot(u - 0.28, v - 0.24);
      const glow = Math.max(0, 1 - glowDist / 0.72);
      const baseRgb = mixRgb(bgMix, brightAccent, glow * glow * 0.32);

      let pixel: [number, number, number, number] = [
        clampByte(baseRgb[0]),
        clampByte(baseRgb[1]),
        clampByte(baseRgb[2]),
        clampByte(outerCov * 255),
      ];

      // Subtle inner rim highlight for crispness on light & dark home screens
      if (!maskable && outerDist > -aa * 3.2 && size >= 48) {
        const rimAlpha = Math.max(0, 1 - Math.abs(outerDist + aa * 1.4) / (aa * 1.8)) * 0.24;
        pixel = alphaBlend(pixel, 255, 255, 255, rimAlpha * outerCov);
      }

      // Soft translucent inner squircle badge
      const badgeDist = roundedRectSdf(px, py, cardHalf, cardHalf, cardRadius);
      if (badgeDist < aa) {
        const badgeCov = Math.max(0, Math.min(1, 0.5 - badgeDist / (aa * 2)));
        pixel = alphaBlend(pixel, 255, 255, 255, badgeCov * 0.16 * outerCov);
      }

      // Clean centered rotated diamond emblem (crisp at 16px up to 512px)
      const rx = (px * Math.SQRT1_2 + py * Math.SQRT1_2);
      const ry = (-px * Math.SQRT1_2 + py * Math.SQRT1_2);
      const diamondDist = roundedRectSdf(rx, ry, diamondHalf, diamondHalf, diamondHalf * 0.24);
      if (diamondDist < aa) {
        const dCov = Math.max(0, Math.min(1, 0.5 - diamondDist / (aa * 2)));
        const dGrad = mixRgb([255, 255, 255], brightAccent, Math.max(0, Math.min(1, v)));
        pixel = alphaBlend(pixel, dGrad[0], dGrad[1], dGrad[2], dCov * 0.96 * outerCov);
      }

      // Centered cutout accent dot inside the diamond for a distinctive app-mark silhouette
      const dotDist = Math.hypot(px, py) - dotRadius;
      if (dotDist < aa) {
        const dotCov = Math.max(0, Math.min(1, 0.5 - dotDist / (aa * 2)));
        pixel = alphaBlend(pixel, themeRgb[0], themeRgb[1], themeRgb[2], dotCov * 0.95 * outerCov);
      }

      raw[idx] = pixel[0];
      raw[idx + 1] = pixel[1];
      raw[idx + 2] = pixel[2];
      raw[idx + 3] = pixel[3];
    }
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const idat = zlib.deflateSync(raw, { level: 6 });

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Wraps a PNG buffer inside a valid standard `.ico` file container (supported by all modern browsers).
 */
export function encodePngAsIco(pngBuffer: Buffer, size = 32): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = icon
  header.writeUInt16LE(1, 4); // count = 1

  const entry = Buffer.alloc(16);
  entry[0] = size >= 256 ? 0 : Math.max(1, Math.min(255, size));
  entry[1] = size >= 256 ? 0 : Math.max(1, Math.min(255, size));
  entry[2] = 0; // color palette
  entry[3] = 0; // reserved
  entry.writeUInt16LE(1, 4); // planes
  entry.writeUInt16LE(32, 6); // bpp
  entry.writeUInt32LE(pngBuffer.length, 8);
  entry.writeUInt32LE(22, 12); // data offset = 6 + 16

  return Buffer.concat([header, entry, pngBuffer]);
}

/**
 * Generates a crisp scalable SVG icon matching the same geometric emblem & brand color.
 */
export function renderPwaIconSvg(params: {
  themeColor?: string;
  backgroundColor?: string;
  label?: string;
}): string {
  const theme = /^#[0-9a-f]{3,8}$/i.test(params.themeColor || '')
    ? String(params.themeColor)
    : DEFAULT_THEME_COLOR;
  const bg = /^#[0-9a-f]{3,8}$/i.test(params.backgroundColor || '')
    ? String(params.backgroundColor)
    : DEFAULT_BG_COLOR;
  const safeTitle = String(params.label || 'App Icon').replace(/[<>&"']/g, '').slice(0, 60);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="${safeTitle}">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${theme}" />
      <stop offset="100%" stop-color="${bg}" />
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#bgGrad)" />
  <rect x="96" y="96" width="320" height="320" rx="76" fill="#ffffff" fill-opacity="0.16" />
  <g transform="translate(256 256) rotate(45)">
    <rect x="-88" y="-88" width="176" height="176" rx="38" fill="#ffffff" fill-opacity="0.96" />
  </g>
  <circle cx="256" cy="256" r="24" fill="${theme}" />
</svg>
`;
}

function normalizeIconPath(rawSrc: string, hasPublicDir: boolean): string | null {
  const cleanRaw = String(rawSrc || '').split('?')[0].split('#')[0].trim();
  if (!cleanRaw || /^(?:https?:|data:|blob:|\/\/)/i.test(cleanRaw)) return null;
  const normalized = cleanRaw
    .replace(/\\/g, '/')
    .replace(/^(?:\.\/)+/, '')
    .replace(/^\/+/, '')
    .trim();
  if (!normalized || normalized.includes('..') || normalized.includes('\0')) return null;
  if (!/\.(png|ico|svg)$/i.test(normalized)) return null;
  if (cleanRaw.startsWith('/') && hasPublicDir && !normalized.startsWith('public/')) {
    return `public/${normalized}`;
  }
  return normalized;
}

function inferIconSize(rawSizes: string | undefined, filePath: string, rel: string): number {
  const sizeMatch = /(\d{2,4})\s*x\s*(\d{2,4})/i.exec(rawSizes || '');
  if (sizeMatch) {
    const n = Number(sizeMatch[1]);
    if (Number.isFinite(n) && n >= 16 && n <= 1024) return n;
  }
  const pathMatch = /(?:^|[-_/.])(16|24|32|48|64|72|96|128|144|152|167|180|192|256|384|512)(?:x\1)?(?:[-_/.]|$)/i.exec(filePath);
  if (pathMatch) return Number(pathMatch[1]);
  if (/apple-touch-icon/i.test(rel) || /apple-touch-icon/i.test(filePath)) return 180;
  if (/favicon\.ico$/i.test(filePath)) return 32;
  if (/favicon/i.test(filePath)) return 48;
  return 192;
}

function formatForPath(filePath: string): IconFormat {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.ico')) return 'ico';
  if (lower.endsWith('.svg')) return 'svg';
  return 'png';
}

export function isIconOrFaviconPath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return (
    /(?:^|\/)(?:favicon|apple-touch-icon|icon-\d+|maskable-icon|pwa-\d+|android-chrome-|mstile-)/i.test(lower) ||
    /(?:^|\/)icons\/.*\.(png|ico|svg)$/i.test(lower)
  );
}

/**
 * Scans project code/manifest files for every referenced PWA icon, apple-touch-icon, and favicon
 * and returns a deduplicated plan with exact pixel sizes, maskable flags, and brand theme colors.
 */
export function detectReferencedIconSpecs(params: {
  files: Array<{ path: string; content: string }>;
  hasPublicDir: boolean;
  projectName?: string;
}): DetectedIconPlan {
  const map = new Map<string, ReferencedIconSpec>();
  let themeColor = DEFAULT_THEME_COLOR;
  let backgroundColor = DEFAULT_BG_COLOR;
  let hasManifest = false;

  const upsert = (spec: ReferencedIconSpec) => {
    const key = spec.path.toLowerCase();
    const existing = map.get(key);
    if (!existing || spec.size > existing.size || (spec.maskable && !existing.maskable)) {
      map.set(key, spec);
    }
  };

  const addRawRef = (rawSrc: string, rawSizes?: string, rawPurpose?: string, rel = '') => {
    const diskPath = normalizeIconPath(rawSrc, params.hasPublicDir);
    if (!diskPath) return;
    const format = formatForPath(diskPath);
    const size = inferIconSize(rawSizes, diskPath, rel);
    const maskable = /maskable/i.test(rawPurpose || '') || /maskable/i.test(diskPath);
    upsert({
      path: diskPath,
      size,
      maskable,
      format,
      label: params.projectName || 'App Icon',
    });
  };

  for (const file of params.files) {
    const lowerPath = file.path.toLowerCase();
    const content = file.content || '';
    if (!content.trim()) continue;

    // 1) Web App Manifest JSON (.json / .webmanifest)
    if (/(?:^|\/)manifest\.(?:json|webmanifest)$/i.test(lowerPath)) {
      hasManifest = true;
      try {
        const parsed = JSON.parse(content) as {
          theme_color?: string;
          background_color?: string;
          name?: string;
          short_name?: string;
          icons?: Array<{ src?: string; sizes?: string; purpose?: string }>;
          shortcuts?: Array<{ icons?: Array<{ src?: string; sizes?: string; purpose?: string }> }>;
        };
        if (parsed.theme_color && /^#[0-9a-f]{3,8}$/i.test(parsed.theme_color)) {
          themeColor = parsed.theme_color;
        }
        if (parsed.background_color && /^#[0-9a-f]{3,8}$/i.test(parsed.background_color)) {
          backgroundColor = parsed.background_color;
        }
        const iconList = Array.isArray(parsed.icons) ? parsed.icons : [];
        for (const ic of iconList) {
          if (ic?.src) addRawRef(ic.src, ic.sizes, ic.purpose, 'manifest-icon');
        }
        if (Array.isArray(parsed.shortcuts)) {
          for (const sc of parsed.shortcuts) {
            if (!Array.isArray(sc?.icons)) continue;
            for (const ic of sc.icons) {
              if (ic?.src) addRawRef(ic.src, ic.sizes, ic.purpose, 'shortcut-icon');
            }
          }
        }
      } catch {
        // Fallback regex if manifest JSON has comments or trailing commas
        const themeM = /"theme_color"\s*:\s*"(#[0-9a-f]{3,8})"/i.exec(content);
        if (themeM) themeColor = themeM[1];
        for (const m of content.matchAll(/"src"\s*:\s*"([^"]+\.(?:png|ico|svg))"/gi)) {
          addRawRef(m[1], undefined, undefined, 'manifest-icon');
        }
      }
      continue;
    }

    // 2) Next.js app/manifest.ts or vite-plugin-pwa config
    if (/manifest\.(?:ts|js|mjs)$/i.test(lowerPath) || /vite\.config\.(?:ts|js|mjs)$/i.test(lowerPath)) {
      if (/manifest|VitePWA|includeAssets/i.test(content)) {
        hasManifest = true;
      }
      const themeM = /theme_color['"]?\s*[:=]\s*['"](#[0-9a-f]{3,8})['"]/i.exec(content);
      if (themeM) themeColor = themeM[1];
      const bgM = /background_color['"]?\s*[:=]\s*['"](#[0-9a-f]{3,8})['"]/i.exec(content);
      if (bgM) backgroundColor = bgM[1];

      for (const block of content.matchAll(/\{[^{}]*src\s*:\s*['"]([^'"]+\.(?:png|ico|svg))['"][^{}]*\}/gi)) {
        const chunk = block[0];
        const src = block[1];
        const sizesM = /sizes\s*:\s*['"]([^'"]+)['"]/i.exec(chunk);
        const purposeM = /purpose\s*:\s*['"]([^'"]+)['"]/i.exec(chunk);
        addRawRef(src, sizesM?.[1], purposeM?.[1], 'manifest-icon');
      }
    }

    // 3) HTML / JSX / TSX <link rel="...icon..." href="..."> and <meta name="theme-color">
    if (/\.(?:html?|tsx|jsx|ts|js|mjs)$/i.test(lowerPath)) {
      const metaThemeM = /<meta[^>]+name=["']theme-color["'][^>]+content=["'](#[0-9a-f]{3,8})["']/i.exec(content);
      if (metaThemeM && themeColor === DEFAULT_THEME_COLOR) {
        themeColor = metaThemeM[1];
      }
      if (/<link[^>]+rel=["'][^"']*manifest[^"']*["']/i.test(content)) {
        hasManifest = true;
      }
      for (const tagM of content.matchAll(/<link\b[^>]*>/gi)) {
        const tag = tagM[0];
        const relM = /\brel=["']([^"']+)["']/i.exec(tag);
        if (!relM) continue;
        const rel = relM[1].toLowerCase();
        if (!/(?:^|\s)(?:icon|shortcut icon|apple-touch-icon|apple-touch-icon-precomposed|mask-icon)(?:\s|$)/.test(rel)) {
          continue;
        }
        const hrefM = /\bhref=["']([^"']+)["']/i.exec(tag);
        if (!hrefM) continue;
        const sizesM = /\bsizes=["']([^"']+)["']/i.exec(tag);
        addRawRef(hrefM[1], sizesM?.[1], undefined, rel);
      }

      // Next.js Metadata API `icons: { icon: ..., apple: ..., shortcut: ... }`
      for (const m of content.matchAll(/\b(?:icon|apple|shortcut)\s*:\s*['"]([^'"]+\.(?:png|ico|svg))['"]/gi)) {
        const kind = m[0].split(':')[0].trim().toLowerCase();
        addRawRef(m[1], undefined, undefined, kind === 'apple' ? 'apple-touch-icon' : 'icon');
      }
    }
  }

  // If the project clearly has a manifest/PWA setup with no icons listed yet, ensure standard PWA sizes exist.
  if (hasManifest && map.size === 0) {
    const prefix = params.hasPublicDir ? 'public/' : '';
    upsert({ path: `${prefix}icons/icon-192x192.png`, size: 192, maskable: false, format: 'png', label: params.projectName || 'App Icon' });
    upsert({ path: `${prefix}icons/icon-512x512.png`, size: 512, maskable: false, format: 'png', label: params.projectName || 'App Icon' });
    upsert({ path: `${prefix}icons/icon-maskable-512x512.png`, size: 512, maskable: true, format: 'png', label: params.projectName || 'App Icon' });
    upsert({ path: `${prefix}apple-touch-icon.png`, size: 180, maskable: false, format: 'png', label: params.projectName || 'App Icon' });
  }

  return {
    specs: [...map.values()],
    themeColor,
    backgroundColor,
    hasManifest,
  };
}

export function generateIconBuffer(
  spec: ReferencedIconSpec,
  colors: { themeColor: string; backgroundColor: string }
): { buffer: Buffer; mimeType: string } {
  if (spec.format === 'svg') {
    const svg = renderPwaIconSvg({
      themeColor: colors.themeColor,
      backgroundColor: colors.backgroundColor,
      label: spec.label,
    });
    return { buffer: Buffer.from(svg, 'utf-8'), mimeType: 'image/svg+xml' };
  }
  const png = renderPwaIconPng({
    size: spec.size,
    themeColor: colors.themeColor,
    backgroundColor: colors.backgroundColor,
    maskable: spec.maskable,
  });
  if (spec.format === 'ico') {
    return { buffer: encodePngAsIco(png, spec.size), mimeType: 'image/x-icon' };
  }
  return { buffer: png, mimeType: 'image/png' };
}
