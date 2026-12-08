/** Host phase 3: cron, routine notes, and the distiller's parsing. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cronMatches, nextRun, parseCron } from '../host/cron';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseRoutine, Scheduler } from '../host/scheduler';
import { candidateBlock, exchanges, isDuplicate, isRitual, parseFacts, sensitive } from '../host/distiller';

test('a routine is "ok" only once its session has really started', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-sched-'));
  const dir = path.join(root, 'vault', '00 - notes', 'routines');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'essai-demarrage.md'), '---\nschedule: "0 18 * * 0"\n---\nFais le travail.\n');
  let started = false;
  const row = { name: 'routine-essai-demarrage', aliases: [], status: 'busy' as const, folder: '', updatedAt: 0, kind: '', entrypoint: '', sessionId: '' };
  const s = new Scheduler({ framework: root, hostHome: root, terminals: () => [], sessions: () => (started ? [row] : []), closeTerminals: () => undefined });
  const state = () => JSON.parse(fs.readFileSync(path.join(os.homedir(), '.aios', 'health', 'routine-essai-demarrage.json'), 'utf8')).state;
  const at = (min: number) => new Date(2026, 11, 6, 18, min);   // a Sunday
  s.tick(at(0));
  assert.equal(state(), 'pending', 'launched is not started');
  s.tick(at(4));
  assert.equal(state(), 'pending');
  s.tick(at(5));
  assert.equal(state(), 'fail', 'five minutes without a session');
  started = true;
  s.tick(at(6));
  assert.equal(state(), 'ok', 'the question was answered: the session started');
  fs.rmSync(root, { recursive: true, force: true });
});

test('cron: fields, lists, ranges, steps, both day fields', () => {
  const c = parseCron('0 8 * * 1-5');
  assert.equal(cronMatches(c, new Date(2026, 10, 24, 8, 0)), true);    // a Tuesday
  assert.equal(cronMatches(c, new Date(2026, 10, 29, 8, 0)), false);   // a Sunday
  assert.equal(cronMatches(parseCron('*/15 * * * *'), new Date(2026, 0, 1, 3, 45)), true);
  assert.equal(cronMatches(parseCron('0 0 1 * 0'), new Date(2026, 10, 29, 0, 0)), true, 'dom OR dow when both are set');
  assert.equal(cronMatches(parseCron('30 7 * * 7'), new Date(2026, 10, 29, 7, 30)), true, '7 is Sunday');
  assert.deepEqual(nextRun(c, new Date(2026, 10, 28, 12, 0)), new Date(2026, 10, 30, 8, 0));
  assert.throws(() => parseCron('61 * * * *'));
  assert.throws(() => parseCron('* * *'));
});

test('routine notes: frontmatter, defaults, errors', () => {
  const r = parseRoutine('/v/Briefing Matin.md', '---\nschedule: "0 8 * * 1-5"\nvia: jarvis\n---\nFais-moi le point du jour.\n');
  assert.ok(!('error' in r));
  if ('error' in r) return;
  assert.equal(r.slug, 'briefing-matin');
  assert.equal(r.via, 'jarvis');
  assert.equal(r.enabled, true);
  const off = parseRoutine('/v/x.md', '---\nschedule: 0 9 * * *\nenabled: false # pas encore\nagent: accountant\n---\nTVA');
  assert.ok(!('error' in off) && off.enabled === false && off.agent === 'accountant' && off.via === 'agent');
  assert.ok('error' in parseRoutine('/v/y.md', '---\nschedule: tous les jours\n---\nx'));
  assert.ok('error' in parseRoutine('/v/z.md', 'pas de frontmatter'));
});

test('distiller: only the conversation text, and a strict answer format', () => {
  const lines = [
    { type: 'user', message: { content: 'Je préfère les réponses courtes.' } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Noté.' }, { type: 'tool_use', name: 'Read' }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', content: 'secret file body' }] } },
    { type: 'user', isSidechain: true, message: { content: 'sub-agent chatter' } },
  ].map((l) => JSON.stringify(l)).join('\n');
  const t = exchanges(lines);
  assert.match(t, /OPÉRATEUR : Je préfère/);
  assert.match(t, /CLAUDE : Noté\./);
  assert.doesNotMatch(t, /secret file body|sub-agent/);
  assert.deepEqual(parseFacts('Voici : {"facts":[{"file":"preferences","class":"behavioural","text":"Préfère des réponses courtes et directes."},{"file":"bogus","class":"nope","text":"Travaille sur un AIOS web hébergé."}]}'),
    [{ file: 'preferences', cls: 'behavioural', text: 'Préfère des réponses courtes et directes.' }, { file: 'session-insights', cls: 'behavioural', text: 'Travaille sur un AIOS web hébergé.' }]);
  assert.deepEqual(parseFacts('rien'), []);
  assert.deepEqual(parseFacts('{"facts":[{"file":"preferences","text":"court"}]}'), [], 'too short to be a fact');
});

test('distiller: amounts, bank data and secrets never become candidates', () => {
  /* The lines that reached business.md before 2026-11-29, reduced to their shape. */
  for (const bad of [
    'Les soldes déclarés sont de 1 957,81 € sur le compte courant.',
    'Un dividende de 67 054 € a été versé en 2026.',
    'Le budget est de 3k€ par mois.',
    'Il reste 400 EUR à payer.',
    'Trois factures restent à encaisser : FC1028 et FC1029.',
    'Le montant HT de la mission augmente.',
    'Le compte FR76 3000 6000 0112 3456 7890 189 reçoit les paiements.',
    'La clé est sk-ant-api03-abcdefghijkl.',
    'mot de passe: hunter2',
  ]) assert.equal(sensitive(bad), true, bad);
  for (const ok of [
    "L'opérateur préfère une maquette avant de coder une interface.",
    'Le sprint 8.1 se termine le 01/12 et dure deux semaines.',
    'Il pilote ses sessions depuis son iPhone.',
  ]) assert.equal(sensitive(ok), false, ok);
});

test('distiller: ritual sessions are skipped, duplicates are caught', () => {
  assert.equal(isRitual('today', ''), true);
  assert.equal(isRitual('Close-Day', ''), true);
  assert.equal(isRitual(null, '{"message":{"content":"<command-name>/aios:close-session</command-name>"}}'), true);
  assert.equal(isRitual('Wall-E', '{"message":{"content":"bonjour"}}'), false);
  const known = ["- 2026-11-24 — Pour tout nouvel écran ou interface, l'opérateur apprécie qu'on lui propose d'abord une maquette Claude Design avant de coder. _(session Version mobile)_"];
  assert.equal(isDuplicate("L'opérateur apprécie qu'on lui propose une maquette Claude Design avant de coder un nouvel écran.", known), true);
  assert.equal(isDuplicate("L'opérateur pilote ses sessions depuis son iPhone.", known), false);
  assert.equal(candidateBlock('14:05', 'Wall-E', [{ file: 'preferences', cls: 'behavioural', text: 'Préfère X.' }]),
    '## 14:05 — session « Wall-E »\n- [ ] `preferences` · behavioural — Préfère X.\n\n');
});
