/* R-4 : sur /m, je vois les quatre onglets Jarvis · Actions · Sessions · Aujourd'hui ; sans Jarvis, la page le dit.
   R-5 : un terminal ouvert sur l'hôte apparaît dans Sessions ; je l'ouvre, je tape une commande, j'en vois la sortie,
   et Ctrl-C demande une confirmation avant de partir. */
const { test, expect } = require('@playwright/test');

test('R-4 : /m montre ses quatre onglets et dit que Jarvis est indisponible', async ({ page }) => {
  await page.goto('/m');
  for (const nom of ['Jarvis', 'Actions', 'Sessions', 'Aujourd’hui']) await expect(page.getByRole('button', { name: nom, exact: true })).toBeVisible();
  await expect(page.locator('body')).toContainText('Jarvis n’est pas disponible sur cet hôte');
  await page.getByRole('button', { name: 'Actions', exact: true }).click();
  await expect(page.getByRole('button', { name: /Planifier ma journée/ })).toBeVisible();
});

test('R-5 : un terminal de l’hôte s’ouvre sur /m, reçoit une commande, et Ctrl-C se confirme', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Nouveau terminal' }).first().click();
  await expect(page.locator('.xterm').first()).toBeVisible();

  await page.goto('/m');
  await page.getByRole('button', { name: 'Sessions', exact: true }).click();
  await expect(page.locator('body')).toContainText('1 ouvrable ici');
  await page.getByText('pas de session Claude').click();
  const ctrlc = page.getByRole('button', { name: 'Ctrl-C' });

  await page.locator('#m-send-text').fill('echo bonjour-e2e-r5');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  await expect.poll(async () => ((await page.locator('body').innerText()).match(/bonjour-e2e-r5/g) || []).length).toBeGreaterThanOrEqual(1);

  await expect(ctrlc).toBeVisible();
  await ctrlc.click();
  await expect(page.getByRole('button', { name: 'Confirmer Ctrl-C ?' })).toBeVisible();
});
