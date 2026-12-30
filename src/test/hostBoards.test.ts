/** Host mode: a browser loads the sidebar cards over HTTP (there is no `aios-board:` protocol there). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { boardId } from '../core/boards';
import { Gateway } from '../host/gateway';
import type { PtyBridge } from '../host/ptyBridge';

test('a board and its pictures are served under the key, and nothing without it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-boards-'));
  fs.mkdirSync(path.join(dir, 'face'));
  fs.writeFileSync(path.join(dir, 'face', 'index.html'), '<img src="a.png">');
  fs.writeFileSync(path.join(dir, 'face', 'a.png'), 'png');
  const before = process.env.AIOS_BOARDS_DIR;
  process.env.AIOS_BOARDS_DIR = dir;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-host-'));
  const gw = new Gateway({ port: 0, bind: '127.0.0.1', home, platform: process.platform, version: '0' }, { orphans: [] } as unknown as PtyBridge) as any;
  await gw.start();
  try {
    const origin = `http://127.0.0.1:${gw.server.address().port}`;
    const [row] = gw.webBoards([{ url: `aios-board://${boardId('face')}/index.html?v=1` }]);
    assert.match(row.url, /^\/board\/[0-9a-f]{32}\//);
    const page = await fetch(origin + row.url);
    assert.equal(page.status, 200);
    const csp = page.headers.get('content-security-policy') || '';
    assert.match(csp, new RegExp(`img-src 127\\.0\\.0\\.1:\\d+/board/[0-9a-f]{32}/${boardId('face')}/ data:`));
    assert.match(csp, /sandbox$/);
    assert.equal((await fetch(new URL('a.png', origin + row.url))).status, 200);
    const wrong = row.url.replace(/[0-9a-f]{32}/, '0'.repeat(32));
    assert.equal((await fetch(origin + wrong)).status, 404);
  } finally {
    gw.server.closeAllConnections(); gw.server.close();
    if (before === undefined) delete process.env.AIOS_BOARDS_DIR; else process.env.AIOS_BOARDS_DIR = before;
  }
});
