/* R-3 : je clique « Nouveau terminal » sur l'Accueil, un onglet terminal s'ouvre, je tape une commande,
   j'en vois la sortie. */
const { test, expect } = require('@playwright/test');

test('R-3 : un nouveau terminal s’ouvre et exécute une commande', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Nouveau terminal' }).first().click();
  await expect(page.locator('.tab', { hasText: 'terminal' })).toHaveCount(1);
  const ecran = page.locator('.xterm').first();
  await expect(ecran).toBeVisible();
  await ecran.click();
  await page.keyboard.type('echo bonjour-e2e-r3');
  await page.keyboard.press('Enter');
  /* la ligne tapée et la sortie portent le même texte : deux occurrences prouvent que la commande a tourné */
  await expect.poll(async () => ((await page.locator('.xterm-rows').first().innerText()).match(/bonjour-e2e-r3/g) || []).length).toBeGreaterThanOrEqual(2);
});
