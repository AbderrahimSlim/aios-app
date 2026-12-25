#!/usr/bin/env node
/* Contrôles rapides de /verifie (docs/VERIFICATION.md) : `npm test` (compilation TypeScript + tous les tests),
   puis comparaison des échecs avec la section « Échecs connus » de docs/VERIFICATION.md.
   Vert seulement si chaque échec y est listé par son nom exact. Un échec connu qui passe à nouveau est signalé,
   pour qu'on le retire de la liste. Rien n'est sauté : les échecs connus tournent et apparaissent dans la sortie. */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
const doc = readFileSync(join(racine, 'docs', 'VERIFICATION.md'), 'utf8');
const section = /## Échecs connus\n([\s\S]*?)(?=\n## |$)/.exec(doc)?.[1] ?? '';
const plateforme = process.platform;
/* Une ligne : - `win32` · `nom exact du test` — raison */
const connus = [...section.matchAll(/^- `([a-z0-9]+)` · `([^`]+)`/gm)]
  .filter((m) => m[1] === plateforme).map((m) => m[2]);

const debut = Date.now();
const r = spawnSync('npm test', { cwd: process.env.AIOS_APP_ROOT || racine, encoding: 'utf8', shell: true, maxBuffer: 64 * 1024 * 1024 });
const sortie = `${r.stdout ?? ''}${r.stderr ?? ''}`;
const duree = Math.round((Date.now() - debut) / 1000);

/* `npm test` joue deux suites (le paquet partagé, puis l'app) : on additionne les deux bilans, et un bilan
   manquant veut dire qu'une suite n'a pas tourné. */
const compte = (cle) => {
  const n = [...sortie.matchAll(new RegExp(`^ℹ ${cle} (\\d+)`, 'gm'))].map((m) => Number(m[1]));
  return n.length === 2 ? n[0] + n[1] : NaN;
};
const total = compte('tests');
const echecs = [...new Set([...sortie.matchAll(/^\s*✖ (.+?) \([\d.]+m?s\)\s*$/gm)].map((m) => m[1]))];

if (Number.isNaN(total)) {
  process.stdout.write(sortie.slice(-4000));
  console.error('\n✗ contrôles rapides : la suite n’a pas tourné jusqu’au bout (compilation ou lancement en échec).');
  process.exit(1);
}
const inattendus = echecs.filter((e) => !connus.includes(e));
const gueris = connus.filter((c) => !echecs.includes(c));

console.log(`tests : ${total} · réussis : ${compte('pass')} · échecs : ${echecs.length} (${duree} s)`);
for (const e of echecs) console.log(`  ${connus.includes(e) ? '≈ connu    ' : '✗ INATTENDU'} ${e}`);
for (const g of gueris) console.log(`  ✓ guéri — à retirer des échecs connus : ${g}`);
if (inattendus.length) {
  console.error(`✗ contrôles rapides : ${inattendus.length} échec(s) hors de la liste des échecs connus.`);
  process.exit(1);
}
console.log(`✓ contrôles rapides : compilation, ${compte('pass')} tests verts, ${echecs.length} échec(s) connu(s) (${plateforme}).`);
