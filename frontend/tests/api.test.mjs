import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';
const source = stripTypeScriptTypes(readFileSync(new URL('../lib/api.ts', import.meta.url), 'utf8'));
const { api } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

test('merchant login sends habilitation, never the internal ID', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (url, options) => {
      assert.match(url, /auth\/login$/);
      assert.deepEqual(JSON.parse(options.body), { habilitation_number: '0012/2026' });
      return Response.json({ user: { id: 'internal-key' }, access_token: 'test-token' });
    };
    const response = await api.login('0012/2026');
    assert.equal(response.user.id, 'internal-key');
  } finally { globalThis.fetch = original; }
});

test('explicit ID login sends only user_id', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (url, options) => {
      assert.deepEqual(JSON.parse(options.body), { user_id: '123' });
      return Response.json({ user: { id: '123' }, access_token: 'fixture' });
    };
    const response = await api.login('123', 'id');
    assert.equal(response.user.id, '123');
  } finally { globalThis.fetch = original; }
});

test('delete accepts 204, preserves errors and save returns updated data', async () => {
  const original = globalThis.fetch;
  const entry = { week_start: '2026-12-01', occupied_places: 4, occupied_units: 2, occupancy_segment: 'general' };
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(options.method, 'DELETE');
      assert.match(url, /occupancy_segment=general/);
      return new Response(null, { status: 204 });
    };
    assert.equal(await api.deleteEntry('fixture', 'fixture', entry.week_start), undefined);
    globalThis.fetch = async () => new Response('Not found', { status: 404 });
    await assert.rejects(api.deleteEntry('fixture', 'fixture', entry.week_start), /Not found/);
    globalThis.fetch = async (url, options) => {
      assert.equal(options.method, 'POST');
      assert.deepEqual(JSON.parse(options.body), entry);
      return Response.json({ id: 'fixture-entry', ...entry });
    };
    assert.deepEqual(await api.saveEntry('fixture', 'fixture', entry), { id: 'fixture-entry', ...entry });
  } finally { globalThis.fetch = original; }
});
