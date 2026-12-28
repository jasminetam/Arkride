import assert from 'node:assert/strict';
import test from 'node:test';

let checks = 0;
Object.assign(globalThis, {
  localStorage: { getItem: () => null },
  matchMedia: () => ({ matches: false }),
  window: {
    arkride: {
      call: async (method: string) => {
        if (method === 'models') return { models: [] };
        assert.equal(method, 'setup');
        checks++;
        return 'install';
      },
    },
  },
});
// The store reads the browser globals at import time.
const { checkSetup, enterApp } = await import('../src/renderer/store.ts');

test('focus after Skip cannot restart onboarding before its listener unmounts', async () => {
  await checkSetup(false);
  await checkSetup(true);
  assert.equal(checks, 2, 'focus rechecks while onboarding is open');
  enterApp();
  await checkSetup(true);
  assert.equal(checks, 2, 'late focus must not recheck the missing install');
  await checkSetup(false);
  assert.equal(checks, 3, 'a new workspace still checks its own setup');
});
