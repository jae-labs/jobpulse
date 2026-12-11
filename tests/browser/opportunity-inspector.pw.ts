import { expect, test } from '@playwright/test';

test('Escape closes the compact inspector without clearing filters', async ({ context, page, baseURL }) => {
  const unexpectedRequests: string[] = [];
  await context.route('**/*', (route) => {
    const origin = new URL(route.request().url()).origin;
    if (origin === baseURL) return route.continue();
    unexpectedRequests.push(origin);
    return route.abort();
  });

  const listUrl = '/tests/browser/fixtures/opportunity-inspector/?status=all&match=75';
  await page.goto(listUrl);

  const card = page.getByRole('button', { name: /Example opportunity/ });
  await card.click();
  const inspector = page.getByRole('dialog', { name: 'Opportunity details' });
  await expect(inspector.getByRole('heading', { name: 'Example opportunity', exact: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('job')).toBe('1');

  await page.keyboard.press('Escape');
  await expect(inspector).toHaveCount(0);
  await expect(page).toHaveURL(listUrl);
  await expect(card).toBeVisible();

  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Min Match' })).toHaveValue('75');
  expect(unexpectedRequests).toEqual([]);
});
