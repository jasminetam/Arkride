import assert from 'node:assert/strict';
import { test } from 'node:test';
import { availableIds, versionText } from '../src/renderer/updateRows.ts';
import type { ToolUpdate } from '../src/shared/types.ts';

const server: ToolUpdate = { kind: 'mcp', name: 'garden', id: 'user:garden@2', scope: 'user', status: 'available', current: '1', latest: '2' };

test('Update all keeps opaque targets with the same name and excludes manual, failed and completed rows', () => {
  const rows: ToolUpdate[] = [
    server,
    { ...server, id: 'project:garden@3', scope: 'project', latest: '3' },
    { ...server, id: 'custom', status: 'manual' },
    { ...server, id: 'failed', status: 'error' },
    { ...server, id: 'done', status: 'updated' },
    { ...server, id: 'same', status: 'current' },
  ];
  assert.deepEqual(availableIds(rows), ['user:garden@2', 'project:garden@3']);
  assert.deepEqual(availableIds(rows.slice(2)), []);
});

test('versions distinguish an unknown installation from a current one', () => {
  assert.equal(versionText(server), '1 → 2');
  assert.equal(versionText({ ...server, current: undefined }), 'Latest: 2');
  assert.equal(versionText({ ...server, current: '2' }), '2');
  assert.equal(versionText({ ...server, latest: undefined }), '1');
  assert.equal(versionText({ ...server, latest: undefined, current: undefined }), '');
});
