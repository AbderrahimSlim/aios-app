/* E2E de l'interface web, contre un hôte de test isolé (hote-isole.js). Voir docs/VERIFICATION.md.
   Rangé dans e2e/ : aucun .js n'a sa place à la racine du dépôt (release0110.test.ts). */
const path = require('node:path');
const { defineConfig } = require('@playwright/test');

const APP = process.env.AIOS_APP_ROOT || path.resolve(__dirname, '..');

module.exports = defineConfig({
  testDir: __dirname,
  testMatch: /.*\.spec\.js$/,
  outputDir: path.join(APP, 'test-results'),
  globalSetup: path.join(__dirname, 'hote-isole.js'),
  workers: 1,
  timeout: 30_000,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4810',
    storageState: path.join(APP, '.e2e', 'etat.json'),
    trace: 'retain-on-failure',
  },
});
