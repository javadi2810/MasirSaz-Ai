import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectReferencedIconSpecs,
  encodePngAsIco,
  generateIconBuffer,
  isIconOrFaviconPath,
  renderPwaIconPng,
} from './pwaIconService';

test('renderPwaIconPng outputs a valid PNG with exact requested dimensions', () => {
  for (const size of [32, 180, 192, 512]) {
    const png = renderPwaIconPng({
      size,
      themeColor: '#6366f1',
      backgroundColor: '#0f172a',
      maskable: size === 512,
    });
    // PNG magic signature
    assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    // IHDR chunk width & height at bytes 16..24
    assert.equal(png.toString('ascii', 12, 16), 'IHDR');
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
    // Ends with IEND chunk type
    assert.equal(png.toString('ascii', png.length - 8, png.length - 4), 'IEND');
  }
});

test('encodePngAsIco creates a valid ICO header wrapping the PNG payload', () => {
  const png = renderPwaIconPng({ size: 32, themeColor: '#10b981' });
  const ico = encodePngAsIco(png, 32);
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 1);
  assert.equal(ico[6], 32);
  assert.equal(ico[7], 32);
  assert.equal(ico.readUInt32LE(14), png.length);
  assert.equal(ico.readUInt32LE(18), 22);
});

test('detectReferencedIconSpecs finds manifest icons, apple-touch-icon, favicon, and maskable purpose', () => {
  const plan = detectReferencedIconSpecs({
    hasPublicDir: true,
    projectName: 'MovieBox',
    files: [
      {
        path: 'public/manifest.json',
        content: JSON.stringify({
          name: 'MovieBox',
          theme_color: '#ef4444',
          background_color: '#111827',
          icons: [
            { src: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/icons/icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        }),
      },
      {
        path: 'index.html',
        content: `<!doctype html><html><head>
          <link rel="icon" href="/favicon.ico" />
          <link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180" />
        </head></html>`,
      },
    ],
  });

  assert.equal(plan.hasManifest, true);
  assert.equal(plan.themeColor, '#ef4444');
  assert.equal(plan.backgroundColor, '#111827');

  const byPath = new Map(plan.specs.map((s) => [s.path, s]));
  assert.equal(byPath.get('public/icons/icon-192x192.png')?.size, 192);
  assert.equal(byPath.get('public/icons/icon-512x512.png')?.size, 512);
  assert.equal(byPath.get('public/icons/maskable-512.png')?.maskable, true);
  assert.equal(byPath.get('public/apple-touch-icon.png')?.size, 180);
  assert.equal(byPath.get('public/favicon.ico')?.format, 'ico');
  assert.equal(isIconOrFaviconPath('public/icons/icon-192x192.png'), true);
  assert.equal(isIconOrFaviconPath('public/images/hero.png'), false);

  const svgBuf = generateIconBuffer(
    { path: 'public/favicon.svg', size: 64, maskable: false, format: 'svg', label: 'MovieBox' },
    { themeColor: plan.themeColor, backgroundColor: plan.backgroundColor }
  );
  assert.equal(svgBuf.mimeType, 'image/svg+xml');
  assert.match(svgBuf.buffer.toString('utf-8'), /#ef4444/);
});
