/* R-9 : un terminal ouvert sur un écran se suit en direct sur un autre, qui ne peut rien y taper tant qu'il
   n'a pas pris la main ; le premier est prévenu, peut la reprendre, et la retrouve quand l'autre ferme. */
const { test, expect } = require('@playwright/test');

const lignes = (p, zone) => p.locator(zone).locator('.xterm-rows').first().innerText();
const voit = (p, zone, texte) => expect.poll(() => lignes(p, zone)).toContain(texte);
/* La sortie d'un `echo`, seule sur sa ligne : la frappe seule (« echo x » après l'invite) ne suffit pas. */
const sortie = (p, zone, texte) => expect.poll(async () => (await lignes(p, zone)).split('\n').map((l) => l.replace(/\s+$/, '')).includes(texte)).toBe(true);
async function taper(p, zone, commande) {
  await p.locator(zone).locator('.xterm').first().click();
  await p.keyboard.type(commande);
  await p.keyboard.press('Enter');
}

test('R-9 : suivre un terminal d’un autre écran, prendre la main, la rendre', async ({ browser, page: a }) => {
  const b = await (await browser.newContext()).newPage();
  const pane = 'body';
  await a.goto('/');
  await a.getByRole('button', { name: 'Nouveau terminal' }).first().click();
  await expect(a.locator('.xterm').first()).toBeVisible();
  await taper(a, pane, 'echo depuis-a');
  await sortie(a, pane, 'depuis-a');

  await b.goto('/');
  await b.locator('#aios-watch-open').click();
  await b.locator('#aios-watch-list button').last().click();
  const vue = '#aios-watch';
  await expect(b.locator('#aios-watch-state')).toHaveText(/Lecture seule/);
  await voit(b, vue, 'depuis-a');
  await taper(b, vue, 'echo interdit-b');
  await taper(a, pane, 'echo en-direct');
  await sortie(b, vue, 'en-direct');
  expect(await lignes(a, pane)).not.toContain('interdit-b');

  await b.locator('#aios-watch-take').click();
  await expect(b.locator('#aios-watch-state')).toHaveText('Tu as la main');
  await expect(a.locator('.aios-watch-banner')).toContainText('un autre écran a la main');
  await taper(b, vue, 'echo depuis-b');
  await sortie(b, vue, 'depuis-b');
  await voit(a, pane, 'depuis-b');
  await taper(a, pane, 'echo refuse-a');

  await a.locator('.aios-watch-banner button', { hasText: 'Voir' }).click();
  await voit(a, vue, 'depuis-b');
  await expect(a.locator('#aios-watch-state')).toHaveText(/Lecture seule/);
  await a.locator('#aios-watch-close').click();
  await taper(b, vue, 'echo encore-b');
  await sortie(b, vue, 'encore-b');
  /* La bannière « Voir » a été fermée : l'autre écran rend puis reprend la main, elle revient. */
  await b.locator('#aios-watch-close').click();
  await b.locator('#aios-watch-open').click();
  await b.locator('#aios-watch-list button').last().click();
  await b.locator('#aios-watch-take').click();
  await a.locator('.aios-watch-banner button', { hasText: 'Reprendre' }).click();
  await expect(a.locator('.aios-watch-banner')).toHaveCount(0);
  await expect(b.locator('#aios-watch-state')).toHaveText(/Lecture seule/);
  await taper(a, pane, 'echo repris-a');
  await voit(b, vue, 'repris-a');
  expect(await lignes(b, vue)).not.toContain('refuse-a');

  await b.locator('#aios-watch-take').click();
  await expect(a.locator('.aios-watch-banner')).toHaveCount(1);
  await b.locator('#aios-watch-close').click();
  await expect(a.locator('.aios-watch-banner')).toHaveCount(0);
  await taper(a, pane, 'echo rendu-a');
  await voit(a, pane, 'rendu-a');

  /* Sur le téléphone : la ligne de la session ouvre la même vue. */
  await b.goto('/m');
  await b.getByRole('button', { name: 'Sessions', exact: true }).click();
  await b.getByText('Ailleurs · suivre').first().click();
  await expect(b.locator('#aios-watch-state')).toHaveText(/Lecture seule/);
  await b.context().close();
});
