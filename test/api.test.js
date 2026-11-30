import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { relevantMasterProperties, emptyMasterBusiness, createApiClient } from '../src/api.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('relevantMasterProperties isolates kind-specific fields', () => {
  const business = emptyMasterBusiness({
    contact: 'Alice',
    phone: '12345',
    address: 'Main St',
    minStock: 10,
    maxStock: 50,
    unit: 'box',
    remark: 'note',
  });
  const warehouseProps = relevantMasterProperties('warehouse', { custom: true }, business);
  assert.deepEqual(warehouseProps, { custom: true, remark: 'note' });

  const supplierProps = relevantMasterProperties('supplier', {}, business);
  assert.equal(supplierProps.contact, 'Alice');
  assert.equal(supplierProps.minStock, undefined);

  const productProps = relevantMasterProperties('product', {}, business);
  assert.equal(productProps.minStock, 10);
  assert.equal(productProps.unit, 'box');
  assert.equal(productProps.contact, undefined);
});

test('createApiClient handles non-JSON 502 responses and clears session on 401', async () => {
  const originalFetch = globalThis.fetch;
  let token = 'tok-1';
  let cleared = 0;
  try {
    globalThis.fetch = async () =>
      new Response('<html>Bad Gateway</html>', { status: 502, headers: { 'Content-Type': 'text/html' } });
    const api = createApiClient({
      getToken: () => token,
      onUnauthorized: () => {
        token = '';
        cleared++;
      },
    });
    await assert.rejects(() => api.request('/api/test'), /请求失败 502/);
    assert.equal(cleared, 0);

    globalThis.fetch = async () =>
      new Response('{"message":"unauthorized"}', { status: 401, headers: { 'Content-Type': 'application/json' } });
    await assert.rejects(() => api.request('/api/test'), /unauthorized/);
    assert.equal(cleared, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('nginx.conf enforces matrix-parameter-safe login rate limit, non-root port and index no-cache', () => {
  const conf = fs.readFileSync(path.join(root, 'nginx.conf'), 'utf8');
  assert.match(conf, /listen\s+8080;/);
  assert.match(conf, /^\s+\/\s+no-cache;/m);
  assert.match(conf, /^\s+\/index\.html\s+no-cache;/m);
  assert.doesNotMatch(conf, /^\s+=\s+\//m);
  const loginRegexMatch = conf.match(/location\s+~\s+"([^"]*login[^"]*)"/);
  assert.ok(loginRegexMatch, 'login regex location missing');
  const loginRe = new RegExp(loginRegexMatch[1]);
  assert.ok(loginRe.test('/api/auth/login'));
  assert.ok(loginRe.test('/api/auth;x/login'));
  assert.ok(loginRe.test('/api;x/auth;y/login;z'));

  const internalRegexMatch = conf.match(/location\s+~\s+"([^"]*internal[^"]*)"/);
  assert.ok(internalRegexMatch, 'internal regex location missing');
  const internalRe = new RegExp(internalRegexMatch[1]);
  assert.ok(internalRe.test('/api/internal/shutdown'));
  assert.ok(internalRe.test('/api;x/internal/shutdown'));
  assert.ok(internalRe.test('/agent;x/internal'));
});
