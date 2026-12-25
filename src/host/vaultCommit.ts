/* Commits the host writes into the vault. The vault's pre-commit hook refuses a raw `git commit`
   (concurrently-written repo), so they go through its `hooks/vault/aios-commit`; a repo without it
   keeps plain git. */
import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveBash } from '../main/resolveBash';

export interface Author { name: string; email: string; }

/** Commits ONLY these files, never pushes. Resolves to null on success, else the reason. */
export function vaultCommit(repo: string, files: string[], message: string, author: Author): Promise<string | null> {
  const rel = files.map((f) => path.relative(repo, f).split(path.sep).join('/'));
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email,
    GIT_COMMITTER_NAME: author.name, GIT_COMMITTER_EMAIL: author.email,
  };
  const run = (cmd: string, args: string[]) => new Promise<string | null>((resolve) => {
    execFile(cmd, args, { cwd: repo, env, windowsHide: true, timeout: 120_000 }, (e, _out, stderr) =>
      resolve(e ? String(stderr).trim().slice(-300) || e.message.slice(-300) : null));
  });
  const script = path.join(repo, 'hooks', 'vault', 'aios-commit');
  if (!fs.existsSync(script)) {
    return run('git', ['add', '--', ...rel]).then((e) => e ?? run('git', ['commit', '-q', '-m', message, '--', ...rel]));
  }
  const bash = resolveBash();
  if (!bash) return Promise.resolve('bash introuvable : aios-commit ne peut pas tourner');
  /* Relative to cwd: aios-commit takes only a `/…` $0 as absolute, so `C:/…` got the cwd prefixed to it
     and the secret scanner was looked for under a path that does not exist. */
  return run(bash, ['hooks/vault/aios-commit', '-m', message, '--no-push', '--', ...rel]);
}
