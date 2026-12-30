import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSafeProxyRequestHeaders,
  buildSafeProxyResponseHeaders,
  injectPreviewHead,
  rewriteDevServerHtmlUrls,
  rewriteDevServerJsUrls,
  rewriteProxyLocationHeader,
} from './previewProxyService';

test('buildSafeProxyRequestHeaders strips sensitive headers and pins loopback host', () => {
  const headers = buildSafeProxyRequestHeaders(
    {
      cookie: 'sid=secret',
      authorization: 'Bearer secret',
      'x-github-token': 'ghp_secret',
      'x-ai-key': 'sk-secret',
      'transfer-encoding': 'chunked',
      accept: 'text/html',
    },
    4123,
    42
  );

  assert.equal(headers.cookie, undefined);
  assert.equal(headers.authorization, undefined);
  assert.equal(headers['x-github-token'], undefined);
  assert.equal(headers['x-ai-key'], undefined);
  assert.equal(headers['transfer-encoding'], undefined);
  assert.equal(headers.accept, 'text/html');
  assert.equal(headers['accept-encoding'], 'identity');
  assert.equal(headers.host, '127.0.0.1:4123');
  assert.equal(headers['content-length'], '42');
});

test('buildSafeProxyResponseHeaders strips frame-blocking headers and enforces nosniff', () => {
  const headers = buildSafeProxyResponseHeaders({
    'x-frame-options': 'DENY',
    'content-security-policy': "frame-ancestors 'none'",
    'content-type': 'text/html',
  });

  assert.equal(headers['x-frame-options'], undefined);
  assert.equal(headers['content-security-policy'], undefined);
  assert.equal(headers['content-type'], 'text/html');
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['Cache-Control'], 'no-store');
});

test('injectPreviewHead inserts right after head tag or prepends when absent', () => {
  assert.equal(
    injectPreviewHead('<html><head><title>x</title></head></html>', '<script/>'),
    '<html><head><script/><title>x</title></head></html>'
  );
  assert.equal(injectPreviewHead('<div>hi</div>', '<script/>'), '<script/><div>hi</div>');
});

test('rewriteDevServerHtmlUrls routes Next.js and Vite assets through preview proxy without double-prefixing', () => {
  const base = '/api/preview-proxy/demo/';
  const input =
    '<link rel="stylesheet" href="/_next/static/css/app.css">' +
    '<script src="/_next/static/chunks/main.js"></script>' +
    '<script type="module" src="/@vite/client"></script>' +
    '<script>const p = "/_next/static/a.js"; const q = "\\/_next\\/static\\/b.js";</script>' +
    '<a href="/api/preview-proxy/demo/about">about</a>';

  const out = rewriteDevServerHtmlUrls(input, base);
  assert.ok(out.includes('href="/api/preview-proxy/demo/_next/static/css/app.css"'));
  assert.ok(out.includes('src="/api/preview-proxy/demo/_next/static/chunks/main.js"'));
  assert.ok(out.includes('src="/api/preview-proxy/demo/@vite/client"'));
  assert.ok(out.includes('"/api/preview-proxy/demo/_next/static/a.js"'));
  assert.ok(out.includes('\\/api\\/preview-proxy\\/demo\\/_next\\/static\\/b.js'));
  assert.ok(!out.includes('/api/preview-proxy/demo/api/preview-proxy/demo/'));
});

test('rewriteDevServerJsUrls rewrites Vite root-relative ESM imports cleanly', () => {
  const base = '/api/preview-proxy/demo/';
  const input =
    'import "/@vite/client";\n' +
    'import App from "/src/App.tsx";\n' +
    'const lazy = () => import("/src/Page.tsx");\n' +
    'import already from "/api/preview-proxy/demo/src/Ok.tsx";\n' +
    'import ext from "https://cdn.example.com/lib.js";';

  const out = rewriteDevServerJsUrls(input, base);
  assert.ok(out.includes('import "/api/preview-proxy/demo/@vite/client"'));
  assert.ok(out.includes('from "/api/preview-proxy/demo/src/App.tsx"'));
  assert.ok(out.includes('import("/api/preview-proxy/demo/src/Page.tsx")'));
  assert.ok(out.includes('from "/api/preview-proxy/demo/src/Ok.tsx"'));
  assert.ok(out.includes('from "https://cdn.example.com/lib.js"'));
});

test('rewriteProxyLocationHeader keeps root-relative redirects inside preview proxy without double-prefixing', () => {
  const base = '/api/preview-proxy/demo/';
  assert.equal(rewriteProxyLocationHeader('/dashboard?ok=1', base), '/api/preview-proxy/demo/dashboard?ok=1');
  assert.equal(rewriteProxyLocationHeader('/api/preview-proxy/demo/login', base), '/api/preview-proxy/demo/login');
  assert.equal(rewriteProxyLocationHeader('https://example.com/auth', base), 'https://example.com/auth');
  assert.equal(rewriteProxyLocationHeader('//cdn.example.com/x', base), '//cdn.example.com/x');

  const headers = buildSafeProxyResponseHeaders({ location: '/onboarding' }, base);
  assert.equal(headers.location, '/api/preview-proxy/demo/onboarding');
});

