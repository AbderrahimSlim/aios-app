/* aios-host MEMORY DISTILLER (plan phase 3): the vault learns from every Claude session, with nothing
   for the operator to approve.

   Every two minutes it looks at Claude Code transcripts (~/.claude/projects/<project>/<session>.jsonl). A session that
   has new content and has been idle for more than `idleMinutes` (default 15) — closed properly, killed,
   or simply left open — is distilled: its new exchanges (from the checkpoint on) are given to a one-shot
   Claude with NO tools and NO saved session, which returns durable facts as JSON.

   It NEVER writes to context/observed/ (decided 2026-11-29). Observed context has a contract — snapshot before
   editing, `updated:` stamp, a class and a route per buffer entry, caps, no duplicates — that needs judgment, and
   five days of direct appends broke every part of it (226 raw lines, 45 entries in a buffer capped at 10, bank
   balances in business.md). So facts land as CANDIDATES, one file per day, in
   vault/00 - notes/logs/memory-candidates/YYYY-MM-DD.md, each as an unchecked line. /close-day routes them through
   the contract (route / fold / drop) and ticks them. Still one commit per session ("memory: …"), so
   "oublie ça" still reverts the last one.

   Three mechanical guards, because a prompt alone let them through:
   - `sensitive()` drops any fact carrying an amount, an IBAN, an invoice number or a token-looking string;
   - `isRitual()` skips /today, /close-day and /close-session sessions, which route their own observations;
   - `isDuplicate()` drops a fact already present in observed/ or in today's candidates.

   Never the past: on first start every existing transcript is checkpointed at its current end.
   Background work: it waits while the 5-hour quota is over the governor's threshold, runs one
   distillation at a time and at most `maxPerHour` per hour. */
import { execFile, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { findClaude } from '../jarvis/conductor';
import { activity, fiveHourPct } from './scheduler';

const PROJECTS = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
const CHECKPOINTS = path.join(os.homedir(), '.aios', 'memory-checkpoints.json');
const FILES = ['session-insights', 'preferences', 'patterns', 'business', 'growth', 'profile', 'ecosystem'] as const;
const CLASSES = ['behavioural', 'method'] as const;
const MAX_READ = 400 * 1024;
const MAX_PROMPT_CHARS = 40_000;

export interface DistillerOptions { framework: string; hostHome: string; idleMinutes: number; maxPerHour: number; maxFiveHourPct: number; }
export interface Fact { file: string; cls: string; text: string; }

/** The operator/assistant text of transcript lines (tool calls and results left out). */
export function exchanges(jsonl: string): string {
  const out: string[] = [];
  for (const line of jsonl.split('\n')) {
    let m: Record<string, any>;
    try { m = JSON.parse(line); } catch { continue; }
    if (m.isSidechain || m.isMeta) continue;
    const c = m.message?.content;
    const text = typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b: any) => b?.type === 'text').map((b: any) => b.text).join('\n') : '';
    if (!text || /^<(command|local-command|system-reminder)/.test(text.trim())) continue;
    if (m.type === 'user') out.push(`OPÉRATEUR : ${text.trim()}`);
    else if (m.type === 'assistant') out.push(`CLAUDE : ${text.trim()}`);
  }
  return out.join('\n\n');
}

/** Parse the distiller's answer: {"facts":[{"file","class","text"}]} (tolerates text around the JSON). */
export function parseFacts(answer: string): Fact[] {
  const m = /\{[\s\S]*\}/.exec(answer);
  if (!m) return [];
  try {
    const facts = JSON.parse(m[0]).facts;
    if (!Array.isArray(facts)) return [];
    return facts
      .filter((f: any) => f && typeof f.text === 'string' && f.text.trim().length > 8)
      .slice(0, 8)
      .map((f: any) => ({
        file: (FILES as readonly string[]).includes(f.file) ? f.file : 'session-insights',
        cls: (CLASSES as readonly string[]).includes(f.class) ? f.class : 'behavioural',
        text: f.text.replace(/\s+/g, ' ').trim().slice(0, 400),
      }));
  } catch { return []; }
}

/* Amounts (12 €, 1 957,81 €, 3k€, 400 EUR, € 50), IBAN / FR76…, invoice numbers (FC1028, INV-0042), HT/TTC,
   and strings shaped like credentials. A false positive costs one candidate; a false negative publishes it. */
const SENSITIVE: RegExp[] = [
  /\d[\d\s  .,']*\s?(€|k€|keur\b|eur\b|euros?\b)/i,
  /€\s?\d/,
  /\bIBAN\b|\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,}/,
  /\b(?:FC|INV|FA|FACT)[-_]?\d{3,}\b/i,
  /\b(?:HT|TTC)\b/,
  /\b(?:sk-[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{8,}|xox[bpa]-[A-Za-z0-9-]{8,}|AKIA[0-9A-Z]{12,})/,
  /\b(?:mot de passe|password|token|jeton)\s*[:=]\s*\S+/i,
];
export function sensitive(text: string): boolean { return SENSITIVE.some((r) => r.test(text)); }

/** Ritual sessions route their own observations through the contract: distilling them only duplicates. */
const RITUAL_NAMES = /^(today|close-day|close-session)$/i;
const RITUAL_COMMANDS = /<command-name>\/(?:aios:)?(?:today|close-day|close-session)<\/command-name>/;
export function isRitual(label: string | null, raw: string): boolean {
  return (!!label && RITUAL_NAMES.test(label.trim())) || RITUAL_COMMANDS.test(raw);
}

function words(s: string): Set<string> {
  return new Set(s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/^- \d{4}-\d{2}-\d{2} — /, '').replace(/_\(session [^)]*\)_/g, '')
    .split(/[^a-z0-9]+/).filter((w) => w.length > 3));
}
/** Same fact said twice: ≥ 75 % of the shorter one's significant words are in the other. */
export function isDuplicate(text: string, existing: string[]): boolean {
  const a = words(text);
  if (a.size < 3) return false;
  for (const line of existing) {
    const b = words(line);
    if (b.size < 3) continue;
    let common = 0;
    for (const w of a) if (b.has(w)) common++;
    if (common / Math.min(a.size, b.size) >= 0.75) return true;
  }
  return false;
}

export function candidateHeader(day: string): string {
  return `---
tags:
  - logs
  - memory-candidates
type: memory-candidates
date: '${day}'
---
# Candidats mémoire — ${day}

> Écrit par le distillateur de l'hôte (aios-app). **Rien ici n'est du contexte observé.** \`/close-day\` reprend
> chaque ligne non cochée selon le contrat de CLAUDE.md § III (route, fold ou drop), puis la coche avec sa décision.

`;
}

export function candidateBlock(time: string, label: string, facts: Fact[]): string {
  return `## ${time} — session « ${label} »\n${facts.map((f) => `- [ ] \`${f.file}\` · ${f.cls} — ${f.text}`).join('\n')}\n\n`;
}

function prompt(session: string, text: string, known: string): string {
  return `Tu tiens la mémoire d'un AIOS personnel. Voici les nouveaux échanges d'une session Claude (« ${session} »).

Extrais au plus 8 FAITS DURABLES qui resteront vrais dans plusieurs semaines : décisions prises et leur raison,
préférences de travail, habitudes observées, personnes et leur rôle, apprentissages.

INTERDIT, sans exception :
- les ÉTATS qui vont changer : « au 27/11, il reste à faire X », « X est poussé sur la branche Y », un ticket ouvert,
  une tâche en cours. Ils vivent dans la note du jour et les notes projet, pas en mémoire ;
- tout MONTANT, solde, prix, salaire, facture, numéro de facture, donnée bancaire ou fiscale chiffrée ;
- secrets, clés, mots de passe, jetons ; détails confidentiels d'un client au-delà du nom du projet ;
- le déroulé de la session, un détail technique passager, un doublon de ce qui est déjà connu (ci-dessous).
Une phrase en français par fait, autonome (compréhensible sans la session).

"file" = fichier cible proposé : "preferences" (comment il aime travailler avec Claude), "patterns" (habitudes
observées), "profile" (trait de personnalité), "business" (stratégie de ses activités, sans chiffre), "ecosystem"
(liens entre ses projets), "growth" (où il grandit ou évite), sinon "session-insights".
"class" = "behavioural" (un fait sur l'opérateur) ou "method" (un fait sur le système : une commande, un outil, un agent).

Réponds UNIQUEMENT avec ce JSON : {"facts":[{"file":"…","class":"…","text":"…"}]} — {"facts":[]} s'il n'y a rien de durable.

<deja_connu>
${known}
</deja_connu>

<echanges>
${text}
</echanges>`;
}

export class Distiller {
  private cp: Record<string, number> = {};
  private running = false;
  private readonly failures = new Map<string, number>();
  private runs: number[] = [];
  private readonly observed: string;
  private readonly candidates: string;
  private readonly cwd: string;

  constructor(private readonly o: DistillerOptions) {
    this.observed = path.join(o.framework, 'vault', '00 - notes', 'context', 'observed');
    this.candidates = path.join(o.framework, 'vault', '00 - notes', 'logs', 'memory-candidates');
    this.cwd = path.join(o.hostHome, 'distiller');
    try { this.cp = JSON.parse(fs.readFileSync(CHECKPOINTS, 'utf8')); } catch { this.cp = {}; }
  }

  private transcripts(): Array<{ file: string; size: number; mtime: number }> {
    const out: Array<{ file: string; size: number; mtime: number }> = [];
    let dirs: string[] = [];
    try { dirs = fs.readdirSync(PROJECTS); } catch { return out; }
    for (const d of dirs) {
      if (/aios-host-(distiller|jarvis)$/i.test(d)) continue;          // its own one-shots; Jarvis is covered by its own notes
      let files: string[] = [];
      try { files = fs.readdirSync(path.join(PROJECTS, d)).filter((f) => f.endsWith('.jsonl')); } catch { continue; }
      for (const f of files) {
        try { const st = fs.statSync(path.join(PROJECTS, d, f)); out.push({ file: path.join(PROJECTS, d, f), size: st.size, mtime: st.mtimeMs }); } catch { /* gone */ }
      }
    }
    return out;
  }

  private save(): void {
    try { fs.mkdirSync(path.dirname(CHECKPOINTS), { recursive: true }); fs.writeFileSync(CHECKPOINTS, JSON.stringify(this.cp, null, 1)); } catch { /* best effort */ }
  }

  start(): void {
    fs.mkdirSync(this.cwd, { recursive: true });
    if (!fs.existsSync(CHECKPOINTS)) {
      for (const t of this.transcripts()) this.cp[t.file] = t.size;      // never distill the past
      this.save();
    }
    setInterval(() => { void this.tick(); }, 120_000).unref();
  }

  async tick(): Promise<void> {
    if (this.running) return;
    const now = Date.now();
    this.runs = this.runs.filter((t) => now - t < 3600_000);
    if (this.runs.length >= this.o.maxPerHour) return;
    const pct = fiveHourPct();
    if (pct !== null && pct >= this.o.maxFiveHourPct) return;
    const due = this.transcripts()
      .filter((t) => t.size > (this.cp[t.file] ?? 0) && now - t.mtime > this.o.idleMinutes * 60_000)
      .sort((a, b) => a.mtime - b.mtime)[0];
    if (!due) return;
    this.running = true;
    try { await this.distill(due.file, due.size); this.failures.delete(due.file); }
    catch (e) {
      /* One transcript that keeps failing must not starve all the others: after 3 failures it is skipped
         (its checkpoint moves to its end) and the operator is told. */
      const n = (this.failures.get(due.file) || 0) + 1;
      this.failures.set(due.file, n);
      if (n >= 3) {
        this.cp[due.file] = due.size; this.save(); this.failures.delete(due.file);
        activity(this.o.hostHome, 'memory', `session ${path.basename(due.file, '.jsonl').slice(0, 8)} ignorée après 3 échecs : ${String(e).slice(0, 160)}`);
      } else activity(this.o.hostHome, 'memory', `distillation échouée (${n}/3) : ${String(e).slice(0, 200)}`);
    }
    finally { this.running = false; }
  }

  /** Everything a new fact must not repeat: the observed files' lines, and the candidates already waiting. */
  private knownLines(): string[] {
    const lines: string[] = [];
    for (const f of FILES) {
      try { lines.push(...fs.readFileSync(path.join(this.observed, `${f}.md`), 'utf8').split('\n').filter((l) => l.trim().length > 20)); } catch { /* none */ }
    }
    try {
      for (const f of fs.readdirSync(this.candidates).filter((n) => n.endsWith('.md')).sort().slice(-14)) {
        lines.push(...fs.readFileSync(path.join(this.candidates, f), 'utf8').split('\n').filter((l) => l.startsWith('- [')));
      }
    } catch { /* none yet */ }
    return lines;
  }

  async distill(file: string, size: number): Promise<number> {
    const from = Math.max(this.cp[file] ?? 0, size - MAX_READ);
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(size - from);
    fs.readSync(fd, buf, 0, buf.length, from);
    fs.closeSync(fd);
    let raw = buf.toString('utf8');
    if (from > 0) raw = raw.slice(raw.indexOf('\n') + 1);            // start on a whole line
    const done = () => { this.cp[file] = size; this.save(); };
    const label = this.sessionName(raw) || path.basename(file, '.jsonl').slice(0, 8);
    if (isRitual(this.sessionName(raw), raw)) { done(); activity(this.o.hostHome, 'memory', `session « ${label} » : rituel, rien à distiller`); return 0; }
    const text = exchanges(raw).slice(-MAX_PROMPT_CHARS);
    if (text.length < 300) { done(); return 0; }
    const known = this.knownLines();
    this.runs.push(Date.now());
    const answer = await this.ask(prompt(label, text, known.slice(-120).join('\n').slice(-12_000)));
    const all = parseFacts(answer);
    const kept: Fact[] = [];
    let blocked = 0, dup = 0;
    for (const f of all) {
      if (sensitive(f.text)) { blocked++; continue; }
      if (isDuplicate(f.text, [...known, ...kept.map((k) => k.text)])) { dup++; continue; }
      kept.push(f);
    }
    const note = `${blocked ? `, ${blocked} écarté(s) pour donnée sensible` : ''}${dup ? `, ${dup} doublon(s)` : ''}`;
    if (!kept.length) { done(); activity(this.o.hostHome, 'memory', `session « ${label} » : rien de nouveau${note}`); return 0; }
    const now = new Date();
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    fs.mkdirSync(this.candidates, { recursive: true });
    const target = path.join(this.candidates, `${day}.md`);
    if (!fs.existsSync(target)) fs.writeFileSync(target, candidateHeader(day));
    fs.appendFileSync(target, candidateBlock(time, label, kept));
    await this.commit([target], `memory: ${label} (${kept.length} candidat${kept.length > 1 ? 's' : ''})`);
    done();
    activity(this.o.hostHome, 'memory', `${kept.length} candidat(s) de la session « ${label} »${note}`);
    return kept.length;
  }

  private sessionName(raw: string): string | null {
    const m = /"(?:customTitle|agentName)":"([^"]{1,60})"/.exec(raw);   // not "name": MCP servers and tools have one too
    return m ? m[1] : null;
  }

  private ask(p: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const args = ['-p', '--model', 'sonnet', '--effort', 'low', '--tools', '', '--no-session-persistence', '--setting-sources', 'project', '--strict-mcp-config', '--output-format', 'text'];
      const env = { ...process.env };
      delete env.CLAUDE_CODE_CHILD_SESSION;
      /* A missing cwd makes spawn fail with a misleading ENOENT naming the executable. */
      fs.mkdirSync(this.cwd, { recursive: true });
      const c = spawn(findClaude(), args, { cwd: this.cwd, env, windowsHide: true });
      c.on('error', (e) => reject(e));           // never an unhandled 'error' that would take the host down
      let out = '', err = '';
      c.stdout.setEncoding('utf8').on('data', (d) => { out += d; });
      c.stderr.setEncoding('utf8').on('data', (d) => { err += d; });
      const timer = setTimeout(() => { c.kill(); reject(new Error('timeout')); }, 180_000);
      c.on('exit', (code) => { clearTimeout(timer); if (code === 0) resolve(out); else reject(new Error(`claude exited ${code}: ${err.slice(-300)}`)); });
      c.stdin.on('error', () => undefined);       // a child that died early: EPIPE must not reach the host
      c.stdin.end(p);
    });
  }

  /** One commit with ONLY these files (`git commit -- <paths>`), whatever else is staged or dirty. */
  private commit(files: string[], message: string): Promise<void> {
    return new Promise((resolve) => {
      const rel = files.map((f) => path.relative(this.o.framework, f));
      const git = (args: string[], cb: (e: Error | null) => void) => execFile('git', ['-c', 'user.name=AIOS memory', '-c', 'user.email=memory@aios.local', '-C', this.o.framework, ...args], { windowsHide: true }, (e) => cb(e));
      git(['add', '--', ...rel], () => git(['commit', '-q', '-m', message, '--', ...rel], (e) => {
        if (e) activity(this.o.hostHome, 'memory', `commit mémoire impossible : ${String(e.message).slice(0, 160)}`);
        resolve();
      }));
    });
  }
}
