import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSafeProxyRequestHeaders,
  buildSafeProxyResponseHeaders,
  injectPreviewHead,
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
