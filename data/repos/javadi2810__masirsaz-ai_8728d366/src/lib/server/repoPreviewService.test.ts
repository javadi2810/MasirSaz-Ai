import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractMissingPackageVersions,
  isValidNpmPackageName,
  resolveLiveHealthCheckPort,
} from './repoPreviewService';

test('extractMissingPackageVersions detects unscoped and scoped ETARGET packages', () => {
  const logs = [
    'npm error code ETARGET',
    'npm error notarget No matching version found for lucide-react@^4.38.0.',
    'npm error notarget No matching version found for @radix-ui/react-dialog@^9.9.9.',
    'npm error notarget No matching version found for lucide-react@^4.38.0.',
  ];
  assert.deepEqual(extractMissingPackageVersions(logs), [
    'lucide-react',
    '@radix-ui/react-dialog',
  ]);
});

test('isValidNpmPackageName rejects unsafe shell characters', () => {
  assert.equal(isValidNpmPackageName('lucide-react'), true);
  assert.equal(isValidNpmPackageName('@types/react'), true);
  assert.equal(isValidNpmPackageName('bad; rm -rf /'), false);
  assert.equal(isValidNpmPackageName(''), false);
  assert.equal(isValidNpmPackageName('../evil'), false);
});

test('resolveLiveHealthCheckPort only returns port for running dev_server', () => {
  assert.equal(resolveLiveHealthCheckPort(null), null);
  assert.equal(resolveLiveHealthCheckPort({ status: 'idle', mode: 'dev_server', port: 17634 }), null);
  assert.equal(resolveLiveHealthCheckPort({ status: 'installing', mode: 'dev_server', port: 17634 }), null);
  assert.equal(resolveLiveHealthCheckPort({ status: 'building', mode: 'dev_server', port: 17634 }), null);
  assert.equal(resolveLiveHealthCheckPort({ status: 'starting', mode: 'dev_server', port: 17634 }), null);
  assert.equal(resolveLiveHealthCheckPort({ status: 'error', mode: 'dev_server', port: 17634 }), null);
  assert.equal(resolveLiveHealthCheckPort({ status: 'stopped', mode: 'dev_server', port: 17634 }), null);
  assert.equal(resolveLiveHealthCheckPort({ status: 'running', mode: 'static', port: 17634 }), null);
  assert.equal(resolveLiveHealthCheckPort({ status: 'running', mode: 'dev_server', port: null }), null);
  assert.equal(resolveLiveHealthCheckPort({ status: 'running', mode: 'dev_server', port: 17634 }), 17634);
});
