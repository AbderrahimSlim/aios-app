/* Hôte de test isolé pour les E2E (docs/VERIFICATION.md).
   Lance out/host/main.js sur le port 4810 avec un dossier personnel, un dossier d'hôte et un framework
   jetables : l'hôte réel (4800), le coffre et les sessions de l'opérateur ne sont jamais touchés.
   Jarvis, les routines, aios-brain, la mémoire et le superviseur de sessions sont coupés.
   Appaire un navigateur avec le code imprimé au démarrage et laisse le cookie dans .e2e/etat.json (hors de out/, qui part dans le paquet). */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const APP = process.env.AIOS_APP_ROOT || path.resolve(__dirname, '..');
const PORT = 4810;
const ETAT = path.join(APP, '.e2e', 'etat.json');

function ecrire(racine, rel, contenu) {
  const p = path.join(racine, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, contenu);
}

/* Le framework jetable : deux skills classés par le fichier de thèmes, un non classé, un seul actif. */
function framework(racine, home) {
  const fw = path.join(racine, 'framework');
  ecrire(fw, 'CLAUDE.md', '# Framework de test\n');
  ecrire(fw, 'skills/aios/plan-it/SKILL.md', '---\nname: plan-it\ndescription: Plans things\n---\n# plan-it\n');
  ecrire(fw, 'skills/aios/build-it/SKILL.md', '---\nname: build-it\ndescription: Builds things\n---\n# build-it\n');
  ecrire(fw, 'skills/aios/zeta/SKILL.md', '---\nname: zeta\ndescription: Zeta things\n---\n# zeta\n');
  ecrire(fw, 'skills/custom/_themes.fr.json', JSON.stringify({ themes: [
    { id: 'dev', title: 'Dev de test', intro: 'Dans l’ordre d’un projet', groups: [
      { title: '1. Planifier', skills: [{ name: 'plan-it', when: 'Planifier un changement', also: 'claude-mastery : /planifie' }] },
      { title: '2. Coder', skills: [{ name: 'build-it', when: 'Construire' }] },
    ] },
  ] }));
  ecrire(home, '.claude/skills/plan-it/SKILL.md', '---\nname: plan-it\n---\n');   // plan-it actif, build-it non
  return fw;
}

function attendreCode(enfant, journal) {
  return new Promise((ok, ko) => {
    let tampon = '';
    const t = setTimeout(() => ko(new Error(`l'hôte de test n'a pas imprimé de code d'appairage en 60 s :\n${tampon.slice(-2000)}`)), 60_000);
    const lire = (d) => {
      const s = d.toString(); tampon += s; journal.write(s);
      const m = /Pairing code \(10 min\): (\S+)/.exec(tampon);
      if (m) { clearTimeout(t); ok(m[1]); }
    };
    enfant.stdout.on('data', lire);
    enfant.stderr.on('data', lire);
    enfant.on('exit', (c) => { clearTimeout(t); ko(new Error(`l'hôte de test s'est arrêté (code ${c}) :\n${tampon.slice(-2000)}`)); });
  });
}

module.exports = async function hoteIsole() {
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'aios-e2e-'));
  const home = path.join(racine, 'home');
  fs.mkdirSync(home, { recursive: true });
  const fw = framework(racine, home);
  const env = {
    ...process.env,
    HOME: home, USERPROFILE: home, LANG: 'fr_FR',
    AIOS_HOST_HOME: path.join(racine, 'host'), AIOS_HOST_PORT: String(PORT), GLASS_FRAMEWORK_PATH: fw,
    AIOS_HOST_NO_SUPERVISOR: '1', AIOS_JARVIS: '0', AIOS_AGENT_CHAT: '0', AIOS_SCHEDULER: '0', AIOS_BRAIN: '0', AIOS_MEMORY: '0',
  };
  delete env.CLAUDE_CONFIG_DIR;
  delete env.ELECTRON_RUN_AS_NODE;
  fs.mkdirSync(path.dirname(ETAT), { recursive: true });
  const journal = fs.createWriteStream(path.join(APP, '.e2e', 'hote.log'));
  const enfant = spawn(process.execPath, [path.join(APP, 'out', 'host', 'main.js')], { cwd: APP, env, windowsHide: true });
  const arreter = () => {
    try { enfant.kill(); } catch { /* déjà arrêté */ }
    try { fs.rmSync(racine, { recursive: true, force: true }); } catch { /* best effort */ }
  };
  try {
    const code = await attendreCode(enfant, journal);
    const base = `http://127.0.0.1:${PORT}`;
    const r = await fetch(`${base}/pair`, {
      method: 'POST', redirect: 'manual',
      headers: { Origin: base, 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'verifie-e2e' },
      body: new URLSearchParams({ code, next: '/' }).toString(),
    });
    const m = /aios_host=([^;]+)/.exec(r.headers.get('set-cookie') || '');
    if (r.status !== 303 || !m) throw new Error(`appairage refusé (HTTP ${r.status})`);
    fs.writeFileSync(ETAT, JSON.stringify({ cookies: [{ name: 'aios_host', value: decodeURIComponent(m[1]), domain: '127.0.0.1', path: '/', expires: -1, httpOnly: true, secure: false, sameSite: 'Lax' }], origins: [] }));
    process.env.AIOS_E2E_FRAMEWORK = fw;
  } catch (e) { arreter(); throw e; }
  return arreter;
};
