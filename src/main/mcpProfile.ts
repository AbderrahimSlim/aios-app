/* An MCP profile for one launched session: a file `~/.aios/mcp-profiles/<name>.json` handed to Claude Code with
   `--strict-mcp-config --mcp-config <file>`, so the session loads ONLY the servers that file lists.

   Not part of the spawn-inbox contract: the field is `mcpProfile` in the request, written by the host's own
   keep-alive for the mobile session (jarvis.json `mobileProfile`) and read only here. It lives outside `core/`
   on purpose: that folder is synced from the canonical framework and a field added there would be lost or
   would conflict at the next merge.

   A name that is malformed or has no file is an ERROR, never a launch without the profile: a session meant to
   be light that quietly starts with every server is the failure this exists to prevent. */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const NAME = /^[A-Za-z0-9._-]{1,40}$/;

export const profilesDir = (home: string = os.homedir()): string => path.join(home, '.aios', 'mcp-profiles');

export function resolveMcpProfile(
  name: unknown, home?: string,
): { args: string[] } | { error: string } {
  if (name === undefined || name === null || name === '') return { args: [] };
  if (typeof name !== 'string' || !NAME.test(name) || name.startsWith('.')) return { error: `mcpProfile '${String(name)}' is not a profile name (letters, digits, . _ -)` };
  const file = path.join(profilesDir(home), `${name}.json`);
  if (!fs.existsSync(file)) return { error: `mcpProfile '${name}' has no file at ${file} — not launched without it` };
  /* `--mcp-config=<file>`, never `--mcp-config <file>`: the option is variadic, so in the separate form the
     task typed after it is read as a second config file and claude exits before it starts (seen 15/12). */
  return { args: ['--strict-mcp-config', `--mcp-config=${file}`] };
}

/** The `mcpProfile` the request file carries, if any. The held file is the request as written. */
export function requestedMcpProfile(heldPath: string): unknown {
  try { return JSON.parse(fs.readFileSync(heldPath, 'utf8').replace(/^﻿/, '')).mcpProfile; } catch { return undefined; }
}
