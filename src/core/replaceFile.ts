/**
 * Renaming a freshly written file over a note. Windows refuses (EPERM, EACCES, EBUSY) while another program has the
 * note open, usually for a few milliseconds (antivirus, indexer, a reader): the same call then succeeds. Without this,
 * a save made right after another one was lost with "not saved".
 */
import * as fs from 'node:fs';

const BUSY = new Set(['EPERM', 'EACCES', 'EBUSY']);

export function replaceFile(from: string, to: string, rename: (a: string, b: string) => void = fs.renameSync): void {
  for (let attempt = 1; ; attempt++) {
    try { rename(from, to); return; }
    catch (e) {
      if (attempt >= 8 || !BUSY.has((e as NodeJS.ErrnoException).code ?? '')) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 * attempt);
    }
  }
}
