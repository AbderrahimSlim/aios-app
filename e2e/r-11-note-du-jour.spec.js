/* R-11 : sur /m, onglet Aujourd'hui, je coche et décoche une tâche de la note du jour ; la note de l'hôte
   suit, le reste du fichier ne bouge pas, et ce qu'une session a écrit entre-temps est gardé. */
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

test('R-11 : cocher depuis le téléphone écrit la note du jour sans écraser le reste', async ({ page }) => {
  const d = new Date();
  const mois = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const note = path.join(process.env.AIOS_E2E_FRAMEWORK, 'vault', '01 - calendar', mois, `${mois}-${String(d.getDate()).padStart(2, '0')}.md`);
  const avant = ['---', 'type: daily', '---', '## À faire', '', '- [ ] Appeler le comptable', '- [x] Envoyer le devis', ''].join('\r\n');
  fs.mkdirSync(path.dirname(note), { recursive: true });
  fs.writeFileSync(note, avant);

  await page.goto('/m');
  await page.getByRole('button', { name: 'Aujourd’hui', exact: true }).click();
  const tache = page.getByRole('checkbox', { name: 'Appeler le comptable' });
  await expect(tache).not.toBeChecked();

  fs.appendFileSync(note, '- [ ] Ajoutée par une session\r\n');   // écrite après l'affichage, avant le toucher
  await tache.click();
  await expect.poll(() => fs.readFileSync(note, 'utf8')).toBe(avant.replace('- [ ] Appeler', '- [x] Appeler') + '- [ ] Ajoutée par une session\r\n');
  await expect(tache).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Ajoutée par une session' })).toBeVisible();

  await page.getByRole('checkbox', { name: 'Envoyer le devis' }).click();
  await expect.poll(() => fs.readFileSync(note, 'utf8')).toContain('- [ ] Envoyer le devis');
  await page.reload();
  await page.getByRole('button', { name: 'Aujourd’hui', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Appeler le comptable' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Envoyer le devis' })).not.toBeChecked();
});
