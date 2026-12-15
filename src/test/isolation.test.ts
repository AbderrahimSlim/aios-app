/* Fails loudly when the suite runs without `npm test`: a bare `node --test` skips isolateHome and the tests
   then read and write the operator's real ~/.aios (antifragile n°10). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as os from 'node:os';

test('the suite runs with an isolated home (use `npm test`, never a bare `node --test`)', () => {
  assert.ok(process.env.AIOS_TEST_HOME, 'AIOS_TEST_HOME is unset: run `npm test`, which loads out/test/isolateHome.js');
  assert.equal(os.homedir(), process.env.AIOS_TEST_HOME, 'the home is not the throwaway folder');
});
