/* The voice assistant's NAME, read from ~/.aios/host/jarvis.json:
     { "name": "Wall-E" }                       → shown "Wall-E", session "wall-e-voix", mobile "wall-e-mobile"
     { "name": "Wall-E", "agentName": "x" }     → the conductor's CLAUDE_AGENT_NAME is "x"
   Without a name, everything stays "Jarvis" / "jarvis" / "jarvis-mobile", as before.

   Only what the operator SEES and the session names change. The code, the IPC channels (`jarvis:*`), the
   files under ~/.aios/host/ (jarvis.json, jarvis/, jarvis-state.json) and `via: jarvis` keep their
   technical name: renaming them would migrate data for no visible gain.

   The session name is deliberately NOT the bare slug: "wall-e" is also the operator's primary CLI session
   (USER.md), and two live sessions under one name would make the command bus deliver to the wrong one. */
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface AssistantIdentity {
  /** Shown everywhere: panel, phone app, manifest, routines, persona. */
  name: string;
  /** CLAUDE_AGENT_NAME of the conductor session. */
  agentName: string;
  /** The Remote Control session kept alive when `mobileSession` is on. */
  mobileSession: string;
}

export const DEFAULT_ASSISTANT = 'Jarvis';

export function slug(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'jarvis';
}

/** Session names the spawn bus accepts: lowercase kebab, at most 40 characters. */
function sessionName(s: unknown): string | null {
  const v = typeof s === 'string' ? slug(s).slice(0, 40).replace(/-+$/, '') : '';
  return v || null;
}

export function identityFrom(cfg: Record<string, unknown>): AssistantIdentity {
  const raw = typeof cfg.name === 'string' ? cfg.name.replace(/[\u0000-\u001f<>"'`&]/g, '').trim().slice(0, 32) : '';
  if (!raw || raw.toLowerCase() === DEFAULT_ASSISTANT.toLowerCase()) {
    return { name: DEFAULT_ASSISTANT, agentName: sessionName(cfg.agentName) || 'jarvis', mobileSession: 'jarvis-mobile' };
  }
  const s = slug(raw);
  return { name: raw, agentName: sessionName(cfg.agentName) || `${s}-voix`, mobileSession: `${s}-mobile` };
}

export function assistantIdentity(hostHome: string): AssistantIdentity {
  let cfg: Record<string, unknown> = {};
  try { cfg = JSON.parse(fs.readFileSync(path.join(hostHome, 'jarvis.json'), 'utf8').replace(/^﻿/, '')); } catch { cfg = {}; }
  return identityFrom(cfg && typeof cfg === 'object' ? cfg : {});
}
