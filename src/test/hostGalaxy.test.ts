/** Host mode: the vault graph (notes and wikilinks). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildGalaxy } from '../host/galaxy';

test('galaxy: notes are nodes, wikilinks are links, records and hidden folders are left out', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-galaxy-'));
  const note = (rel: string, body = '') => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  };
  note('00 - notes/projects/alpha.md', '[[Beta]] [[beta|encore]] [[ventures/acme/about#titre]] [[alpha]] [[absent]]');
  note('00 - notes/context/beta.md', '[[alpha]]');
  note('00 - notes/context/ventures/acme/about.md', '| [[alpha\\|dans un tableau]] |');
  note('01 - calendar/2026-12/day.md');
  note('racine.md');
  note('00 - notes/logs/snapshots/alpha.md', '[[beta]]');
  note('.obsidian/cache.md');
  const g = buildGalaxy(root);
  const name = (i: number) => g.nodes[i].name;
  assert.deepEqual(g.nodes.map((n) => `${n.group}/${n.name}`).sort(),
    ['(racine)/racine', '01 - calendar/day', 'context/about', 'context/beta', 'projects/alpha']);
  assert.deepEqual(g.links.map(([a, b]) => [name(a), name(b)].sort().join('-')).sort(), ['about-alpha', 'alpha-beta']);
  assert.equal(g.truncated, false);
});
