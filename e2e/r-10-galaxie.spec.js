/* R-10 : la galaxie montre les notes du coffre et leurs liens ; chercher une note et valider l'ouvre. */
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

test('R-10 : galaxie du coffre : compter, chercher, ouvrir une note', async ({ page }) => {
  const vault = path.join(process.env.AIOS_E2E_FRAMEWORK, 'vault', '00 - notes', 'projects');
  fs.mkdirSync(vault, { recursive: true });
  fs.writeFileSync(path.join(vault, 'fusee.md'), '# Fusée\n\nVoir [[orbite]].\n');
  fs.writeFileSync(path.join(vault, 'orbite.md'), '# Orbite\n\nContenu de la note orbite.\n');
  await page.goto('/');
  await page.getByRole('button', { name: 'Galaxie du coffre' }).click();
  await expect(page.locator('#aios-galaxy-count')).toHaveText('2 notes · 1 liens');
  await expect(page.locator('#aios-galaxy-legend')).toContainText('projects');
  await page.getByLabel('Chercher une note').fill('orbi');
  await page.getByLabel('Chercher une note').press('Enter');
  await expect(page.locator('#aios-galaxy')).toHaveCount(0);
  await expect(page.getByText('Contenu de la note orbite.')).toBeVisible();
  fs.rmSync(path.join(process.env.AIOS_E2E_FRAMEWORK, 'vault'), { recursive: true, force: true });
});
