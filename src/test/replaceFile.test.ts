import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { replaceFile } from '../core/replaceFile';

const refuse = (code: string) => Object.assign(new Error(code), { code });

test('a rename refused because the note is open is tried again until it passes', () => {
  let calls = 0;
  replaceFile('a', 'b', () => { if (++calls < 3) throw refuse('EPERM'); });
  assert.equal(calls, 3);
});

test('a note that stays held gives up, and any other error is not retried', () => {
  let calls = 0;
  assert.throws(() => replaceFile('a', 'b', () => { calls++; throw refuse('EBUSY'); }), /EBUSY/);
  assert.equal(calls, 8);
  calls = 0;
  assert.throws(() => replaceFile('a', 'b', () => { calls++; throw refuse('ENOENT'); }), /ENOENT/);
  assert.equal(calls, 1);
});
