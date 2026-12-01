/* R-1 : j'ouvre l'App, je vois l'onglet Skills juste après Accueil ; mes skills y sont rangés par thème,
   dans l'ordre du fichier de thèmes, un skill non classé tombe dans « Autres skills », et un skill sans lien
   dans ~/.claude/skills porte le badge « inactif ». */
const { test, expect } = require('@playwright/test');

test('R-1 : l’onglet Skills suit Accueil et range les skills par thème', async ({ page }) => {
  await page.goto('/');
  const onglets = page.locator('.tab');
  await expect(onglets.filter({ hasText: 'Skills' })).toHaveCount(1);
  const titres = (await onglets.allInnerTexts()).map((s) => s.trim());
  const accueil = titres.findIndex((s) => s.includes('Accueil'));
  expect(accueil, `onglets : ${JSON.stringify(titres)}`).toBeGreaterThanOrEqual(0);
  expect(titres[accueil + 1]).toContain('Skills');

  await onglets.filter({ hasText: 'Skills' }).click();
  const vue = page.locator('.tool.skills');
  await expect(vue.locator('.tsub')).toContainText('3 skills');
  await expect(vue.locator('h2.sk-title')).toHaveText(['Dev de test', 'Autres skills']);
  await expect(vue.locator('h3.sk-group')).toHaveText(['1. Planifier', '2. Coder']);

  const plan = vue.locator('.sk-card', { hasText: '/plan-it' });
  await expect(plan.locator('.sk-when')).toHaveText('Planifier un changement');
  await expect(plan.locator('.sk-also')).toHaveText('claude-mastery : /planifie');
  await expect(plan.locator('.sk-off')).toHaveCount(0);
  await expect(vue.locator('.sk-card', { hasText: '/build-it' }).locator('.sk-off')).toHaveText('inactif');
  await expect(vue.locator('section.sk-theme').nth(1).locator('.sk-card', { hasText: '/zeta' }).locator('.sk-when')).toHaveText('Zeta things');
});

test('R-2 : un clic sur une carte ouvre son SKILL.md', async ({ page }) => {
  await page.goto('/');
  await page.locator('.tab', { hasText: 'Skills' }).click();
  await page.locator('.tool.skills .sk-card', { hasText: '/plan-it' }).click();
  await expect(page.locator('.tab', { hasText: 'SKILL.md' })).toHaveCount(1);
});
