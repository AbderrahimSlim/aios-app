/** The voice assistant's name (jarvis/identity.ts): what changes with jarvis.json "name", and what never does. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { assistantIdentity, identityFrom, pronounce, slug, spokenName } from '../jarvis/identity';
import { ensureWorkspace } from '../jarvis/workspace';

test('identity: no name keeps every historical name (control)', () => {
  assert.deepEqual(identityFrom({}), { name: 'Jarvis', agentName: 'jarvis', mobileSession: 'jarvis-mobile' });
  assert.deepEqual(identityFrom({ name: '  jarvis ' }), { name: 'Jarvis', agentName: 'jarvis', mobileSession: 'jarvis-mobile' });
  assert.deepEqual(identityFrom({ name: 42 }), { name: 'Jarvis', agentName: 'jarvis', mobileSession: 'jarvis-mobile' });
});

test('identity: a name renames what is shown and the sessions, never to the bare slug', () => {
  const w = identityFrom({ name: 'Wall-E' });
  assert.deepEqual(w, { name: 'Wall-E', agentName: 'wall-e-voix', mobileSession: 'wall-e-mobile' });
  assert.notEqual(w.agentName, 'wall-e', 'the primary CLI session is called wall-e: the voice session must not collide with it');
  assert.equal(identityFrom({ name: 'Wall-E', agentName: 'Voix Maison' }).agentName, 'voix-maison');
});

test('identity: the name cannot carry markup or control characters', () => {
  assert.equal(identityFrom({ name: '<b>Wall-E</b>"\n' }).name, 'bWall-E/b');
  assert.equal(identityFrom({ name: 'x'.repeat(80) }).name.length, 32);
  assert.equal(slug('Éloïse Ü'), 'eloise-u');
});

test('identity: read from jarvis.json, BOM tolerated, broken file → defaults', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-id-'));
  try {
    assert.equal(assistantIdentity(dir).name, 'Jarvis', 'no file');
    fs.writeFileSync(path.join(dir, 'jarvis.json'), '﻿{ "name": "Wall-E", "mobileSession": true }');
    assert.equal(assistantIdentity(dir).agentName, 'wall-e-voix');
    fs.writeFileSync(path.join(dir, 'jarvis.json'), '{ not json');
    assert.equal(assistantIdentity(dir).name, 'Jarvis');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('persona: written under the new name, memory heading uses the session name, technical names kept', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-ws-'));
  try {
    const ws = ensureWorkspace(home, path.join(home, 'fw'), path.join(home, 'guard.js'), process.execPath, {}, identityFrom({ name: 'Wall-E' }));
    assert.equal(ws.dir, path.join(home, 'jarvis'), 'the workspace folder keeps its technical name');
    const p = fs.readFileSync(path.join(ws.dir, 'CLAUDE.md'), 'utf8');
    assert.match(p, /^# Wall-E\n/);
    assert.match(p, /Tu es \*\*Wall-E\*\*/);
    assert.match(p, /session « wall-e-voix »/);
    assert.match(p, /Tu t'appelais Jarvis/);
    assert.match(p, /via: agent\|jarvis/, 'routine notes keep `via: jarvis`');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('persona: an operator-edited persona is never overwritten by a rename', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-ws-'));
  try {
    const fw = path.join(home, 'fw');
    const ws = ensureWorkspace(home, fw, path.join(home, 'guard.js'), process.execPath, {});
    const file = path.join(ws.dir, 'CLAUDE.md');
    assert.match(fs.readFileSync(file, 'utf8'), /^# Jarvis\n/, 'control: no name → Jarvis');
    fs.writeFileSync(file, '# Mon persona à moi\n');
    ensureWorkspace(home, fw, path.join(home, 'guard.js'), process.execPath, {}, identityFrom({ name: 'Wall-E' }));
    assert.equal(fs.readFileSync(file, 'utf8'), '# Mon persona à moi\n');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('pronounce: every spelling of the name is replaced in what is SPOKEN, nothing else', () => {
  const say = (t: string) => pronounce(t, 'Wall-E', 'Wali');
  assert.equal(say('Ici Wall-E. WALL·E, Wall E et WallE aussi.'), 'Ici Wali. Wali, Wali et Wali aussi.');
  assert.equal(say('Mon wallet et le mur wall en béton.'), 'Mon wallet et le mur wall en béton.', 'other words untouched');
  assert.equal(pronounce('Wall-E est là.', 'Wall-E', null), 'Wall-E est là.', 'control: no spokenName → unchanged');
  assert.equal(pronounce('Jarvis (a+b)', 'Jarvis (a+b)', 'X'), 'X', 'regex characters in a name are literal');
});

test('spokenName: read from jarvis.json and re-read when the file changes (no restart)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-sp-'));
  try {
    const f = path.join(dir, 'jarvis.json');
    assert.equal(spokenName(dir), null, 'no file');
    fs.writeFileSync(f, JSON.stringify({ name: 'Wall-E', spokenName: 'Wali' }));
    assert.equal(spokenName(dir), 'Wali');
    fs.writeFileSync(f, JSON.stringify({ name: 'Wall-E', spokenName: 'Wôli' }));
    fs.utimesSync(f, new Date(), new Date(Date.now() + 5000));          // a new mtime, as an edit gives
    assert.equal(spokenName(dir), 'Wôli');
    fs.writeFileSync(f, JSON.stringify({ name: 'Wall-E' }));
    fs.utimesSync(f, new Date(), new Date(Date.now() + 10000));
    assert.equal(spokenName(dir), null, 'removing it goes back to the written name');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
