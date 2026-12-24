# Vérification : aios-app (fork, branche `feat/cloud-host`)

> Type : web (hôte servi au navigateur) + App de bureau Electron · Source des parcours : section Parcours ci-dessous (pas de `docs/PLAN.md`)

## Lancer l'app

- E2E : `npm run e2e` (configuration : `e2e/playwright.config.js`). Compile, puis lance un **hôte de test isolé** (`e2e/hote-isole.js`) sur `http://127.0.0.1:4810` avec un dossier personnel, un dossier d'hôte et un framework jetables. Jarvis, les routines, aios-brain, la mémoire et le superviseur de sessions sont coupés. L'hôte réel (`:4800`), le coffre et les sessions ouvertes ne sont jamais touchés.
- Données de test : le framework jetable porte trois skills (`plan-it` classé et actif, `build-it` classé et inactif, `zeta` non classé) et un `skills/custom/_themes.fr.json`. L'appairage se fait avec le code imprimé au démarrage de l'hôte de test.
- App de bureau : `npm start` (non couverte par les E2E ; passe exploratoire seulement).

## Contrôles rapides

- Commande : `npm run verifie:controles` — compile (TypeScript), lance tous les tests unitaires, compare les échecs à la section « Échecs connus ». Environ 40 s.

## Échecs connus

<!-- Une ligne par test : - `plateforme` · `nom exact du test` — raison. Lu par scripts/verifie-controles.mjs.
     Tout autre échec rend /verifie rouge. Un échec connu qui repasse est signalé : le retirer d'ici. -->

Liens symboliques sous Windows, ignorés par décision de l'opérateur du 2026-11-25 :

- `win32` · `addDirs: a symlink inside home that points out of home is refused` — lien symbolique Windows
- `win32` · `cwd: a symlink inside home that points out of home is refused` — lien symbolique Windows
- `win32` · `readCommandsDir: only the head of a file is read, a symlinked folder is not followed, and a runaway folder is bounded` — lien symbolique Windows
- `win32` · `the allowed-path check sees through symlinks both ways: ~/aios/vault/… opens when the root is stored as ~/obsidian (0.14.0, operator-reported)` — lien symbolique Windows
- `win32` · `the handler serves a board's own files with its CSP, and refuses everything else` — lien symbolique Windows

## Couverture des parcours

| Critère | Scénario (résumé) | Test |
|---|---|---|
| R-1 | Onglet Skills après Accueil, skills rangés par thème, badge « inactif » | `e2e/r-1-onglet-skills.spec.js` |
| R-2 | Clic sur une carte → son SKILL.md s'ouvre | `e2e/r-1-onglet-skills.spec.js` |
| R-3 | « Nouveau terminal » → onglet terminal, commande tapée, sortie visible | `e2e/r-3-terminal.spec.js` |
| R-4 | `/m` : quatre onglets, message « Jarvis indisponible », actions visibles | `e2e/r-4-mobile.spec.js` |
| R-5 | `/m` : un terminal de l'hôte s'ouvre, reçoit une commande, Ctrl-C demande confirmation | `e2e/r-4-mobile.spec.js` |
| R-6 | Chat avec Claude (Assistant AIOS) | pas de test : exige un vrai Claude connecté |
| R-7 | Wall-E / Jarvis vocal (micro, réponse, outils) | pas de test : exige clés Gradium, micro et nœud ; l'hôte de test coupe Jarvis |
| R-8 | Fermer une session depuis `/m` (« Clôturer une session ») et geste retour | pas de test : exige une session Claude vivante |
| R-9 | Un terminal se suit en direct sur un second écran : lecture seule, « Prendre la main », « Reprendre », retour à la fermeture, et depuis `/m` | `e2e/r-9-spectateurs.spec.js` |
| R-10 | Galaxie du coffre : notes et liens comptés, recherche, ouverture d’une note | `e2e/r-10-galaxie.spec.js` |
| R-11 | Depuis `/m`, je coche une tâche de la note du jour, sans écraser ce qu'une session a écrit | `e2e/r-11-note-du-jour.spec.js` |

Couverture : 8/11 parcours recensés (3 sans test, avec leur raison). Non recensés : explorateur de fichiers, routines, App de bureau (Electron).

## Parcours

- **R-1** : j'ouvre l'App, je vois l'onglet Skills juste après Accueil ; mes skills y sont rangés par thème dans l'ordre de `_themes.<langue>.json`, un skill non classé est dans « Autres skills », un skill sans lien dans `~/.claude/skills` porte le badge « inactif ».
- **R-2** : dans l'onglet Skills, je clique sur une carte, je vois son `SKILL.md` s'ouvrir dans un onglet.
- **R-3** : je clique « Nouveau terminal », un onglet terminal s'ouvre ; je tape une commande, j'en vois la sortie.
- **R-4** : j'ouvre `/m`, je vois Jarvis · Actions · Sessions · Aujourd'hui ; sans Jarvis, la page dit qu'il est indisponible.
- **R-5** : un terminal ouvert sur l'hôte est listé dans Sessions de `/m` ; je l'ouvre, j'envoie une commande, je vois la sortie ; un premier appui sur Ctrl-C affiche « Confirmer Ctrl-C ? ».
- **R-6** : j'écris à l'Assistant AIOS, Claude répond (non testé : Claude réel requis).
- **R-7** : je parle à Wall-E, il répond et agit (non testé : Jarvis, Gradium et micro requis).
- **R-8** : sur `/m`, je clôture une session et le geste retour referme la vue (non testé : session Claude vivante requise).
- **R-9** : un terminal ouvert sur un écran, je le suis en direct sur un autre sans pouvoir y taper ; je prends la main, le premier est prévenu et peut la reprendre ; quand le second ferme, le premier la retrouve.
- **R-10** : j'ouvre la galaxie du coffre, je vois le nombre de notes et de liens ; je cherche une note, Entrée l'ouvre.
- **R-11** : sur `/m`, je touche une tâche de la note du jour, elle se coche dans la note, et ce qu'une session a écrit entre-temps reste.

## Checklist déclenchée par le diff

Aucun item pour l'instant.

## Tests retirés

Aucun.
