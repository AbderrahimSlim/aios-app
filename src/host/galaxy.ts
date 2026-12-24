/** Host mode: the vault as a graph of notes and their [[wikilinks]] (renderer/web/galaxy.js). Read only. */
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface Galaxy { nodes: Array<{ name: string; group: string; path: string }>; links: Array<[number, number]>; truncated: boolean }

/* Machine-written records and archives: copies of notes that would double every one of them. */
const SKIP = new Set(['logs', '04 - backups', 'node_modules']);
export const MAX_NOTES = 2000;
const MAX_BYTES = 256 * 1024;

/** The folder a note is coloured by: its folder under « 00 - notes », else its top folder. */
function groupOf(rel: string): string {
  const parts = rel.split('/').slice(0, -1);
  return (parts[0] === '00 - notes' && parts[1] ? parts[1] : parts[0]) || '(racine)';
}

export function buildGalaxy(root: string): Galaxy {
  const files: string[] = [];
  let truncated = false;
  const walk = (dir: string): void => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name.startsWith('.') || e.isSymbolicLink()) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(p); }
      else if (e.name.toLowerCase().endsWith('.md')) {
        if (files.length >= MAX_NOTES) truncated = true; else files.push(p);
      }
    }
  };
  walk(root);

  const nodes = files.map((p) => {
    const rel = path.relative(root, p).split(path.sep).join('/');
    return { name: path.basename(p).slice(0, -3), group: groupOf(rel), path: p };
  });
  /* A link names a note by its basename, or by the end of its path (Obsidian). */
  const byName = new Map<string, number>(), byPath = new Map<string, number>();
  nodes.forEach((n, i) => {
    const parts = path.relative(root, n.path).split(path.sep).join('/').slice(0, -3).toLowerCase().split('/');
    for (let k = 0; k < parts.length - 1; k++) byPath.set(parts.slice(k).join('/'), i);
    if (!byName.has(n.name.toLowerCase())) byName.set(n.name.toLowerCase(), i);
  });
  const seen = new Set<string>();
  const links: Array<[number, number]> = [];
  nodes.forEach((n, i) => {
    let text = '';
    try {
      const fd = fs.openSync(n.path, 'r');
      try { const b = Buffer.alloc(MAX_BYTES); text = b.toString('utf8', 0, fs.readSync(fd, b, 0, MAX_BYTES, 0)); } finally { fs.closeSync(fd); }
    } catch { return; }
    for (const m of text.matchAll(/\[\[([^\][|#\n]+?)(?=\\?[|#]|\]\])/g)) {
      const target = m[1].trim().replace(/\.md$/i, '').toLowerCase();
      const j = target.includes('/') ? byPath.get(target) : byName.get(target);
      if (j === undefined || j === i) continue;
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (!seen.has(key)) { seen.add(key); links.push([i, j]); }
    }
  });
  return { nodes, links, truncated };
}
