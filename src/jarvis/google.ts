/* GMAIL, DRIVE, AGENDA for the voice: the operator's OWN google-workspace MCP server, opted in per account.

     ~/.aios/host/jarvis.json   { "google": ["perso@gmail.com", "pro@gmail.com"] }

   The server is not configured twice: its definition is taken from the operator's Claude Code config
   (~/.claude.json, user scope first, then the framework folder's project scope), the same OAuth grant the
   CLI sessions use. Nothing secret is copied: the definition holds a command and paths; the tokens stay in
   the server's own folder, which the guard refuses to read.

   Sending is never the voice's: guard.ts OUTWARD refuses send / invite / share / filter / auto-reply and
   settings.json denies the same tools. Reading a mail opens the guard's 5-minute window (EXTERNAL). */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export const GOOGLE_SERVER = 'google-workspace';
const EMAIL = /^[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}$/i;

/** Accounts the operator opted in, from jarvis.json "google" (valid addresses only, at most 10). */
export function googleAccounts(hostHome: string): string[] {
  let v: unknown;
  try { v = JSON.parse(fs.readFileSync(path.join(hostHome, 'jarvis.json'), 'utf8').replace(/^﻿/, '')).google; } catch { return []; }
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((x): x is string => typeof x === 'string').map((x) => x.trim().toLowerCase()).filter((x) => EMAIL.test(x)))].slice(0, 10);
}

const norm = (p: string) => path.resolve(p).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

/** The google-workspace server as Claude Code knows it, or null. */
export function googleServerDef(framework: string, claudeJson = path.join(os.homedir(), '.claude.json')): Record<string, unknown> | null {
  let c: { mcpServers?: Record<string, unknown>; projects?: Record<string, { mcpServers?: Record<string, unknown> }> };
  try { c = JSON.parse(fs.readFileSync(claudeJson, 'utf8')); } catch { return null; }
  const pick = (s: unknown) => (s && typeof s === 'object' && !Array.isArray(s) ? (s as Record<string, unknown>) : null);
  const user = pick(c.mcpServers?.[GOOGLE_SERVER]);
  if (user) return user;
  const want = new Set([norm(framework)]);
  try { want.add(norm(fs.realpathSync(framework))); } catch { /* not there: the plain path only */ }
  for (const [dir, p] of Object.entries(c.projects || {})) {
    if (want.has(norm(dir))) { const s = pick(p?.mcpServers?.[GOOGLE_SERVER]); if (s) return s; }
  }
  return null;
}

/** What main.ts hands the conductor: the server plus the accounts, or nothing when either is missing. */
export function googleForJarvis(hostHome: string, framework: string, claudeJson?: string): { servers: Record<string, unknown>; accounts: string[] } {
  const accounts = googleAccounts(hostHome);
  if (!accounts.length) return { servers: {}, accounts: [] };
  const def = googleServerDef(framework, claudeJson);
  if (!def) { console.warn(`[jarvis] jarvis.json names Google accounts but no "${GOOGLE_SERVER}" MCP server is configured in Claude Code: mail stays off`); return { servers: {}, accounts: [] }; }
  return { servers: { [GOOGLE_SERVER]: def }, accounts };
}
