import { expect, test } from '@playwright/test';
import { join } from 'node:path';

test('live Groq investigation reaches and resumes the saved human review', async ({ page, request }) => {
  test.skip(process.env.RESCUELOOP_TEST_LIVE !== '1', 'Requires the local FastAPI service and a configured Groq key.');
  test.setTimeout(120_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 940 });
  await page.goto('/');
  await page.getByRole('link', { name: 'Live execution' }).click();
  await expect(page.getByRole('heading', { name: 'Live execution' })).toBeVisible();

  if (process.env.RESCUELOOP_TEST_SALESFORCE === '1') {
    await expect(page.getByText('Salesforce connected', { exact: true })).toBeVisible();
    await page.getByRole('checkbox', { name: /Verify Salesforce first/ }).check();
  }

  const started = page.waitForResponse((response) =>
    response.url().endsWith('/api/live/runs') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Start Live Investigation' }).click();
  const created = await started;
  expect(created.status()).toBe(202);
  const run = await created.json();
  expect(run.submission_key).toMatch(/^NX-LIVE-[0-9A-F]{32}$/);

  const reviewHeading = page.getByRole('heading', { name: 'Review investigation findings' });
  await expect(reviewHeading).toBeVisible({ timeout: 95_000 });
  const technical = page.locator('.live-stages > details').filter({ hasText: 'Technical investigation' });
  const sales = page.locator('.live-stages > details').filter({ hasText: 'Sales operations' });
  const marketing = page.locator('.live-stages > details').filter({ hasText: 'Marketing recovery' });
  for (const stage of [technical, sales, marketing]) {
    await expect(stage.locator('summary').first()).toContainText('Completed');
    await stage.locator('summary').first().click();
    await expect(stage.locator('.live-analysis')).toBeVisible();
    await stage.locator('summary').first().click();
  }
  await expect(page.locator('.live-stages > details').filter({ hasText: 'Human review' }).locator('summary').first()).toContainText('Paused');

  if (process.env.RESCUELOOP_CAPTURE) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(process.env.RESCUELOOP_CAPTURE, 'rescueloop-live-checkpoint.png'), fullPage: true });
  }

  await page.reload();
  await expect(reviewHeading).toBeVisible();
  await page.getByRole('button', { name: 'Open review' }).click();
  await expect(reviewHeading).toBeInViewport();
  await page.getByRole('button', { name: 'Approve findings' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  const completed = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'Investigation complete' }) });
  await expect(completed).toContainText('REVIEW_APPROVED');
  await expect(completed).toContainText('Salesforce writes performedNo');

  const sse = await request.get('/api/live/runs/' + run.id + '/events');
  expect(sse.headers()['content-type']).toContain('text/event-stream');
  const journal = (await sse.text()).split('\n').filter((line) => line.startsWith('data: ')).map((line) => JSON.parse(line.slice(6)));
  expect(journal.filter((event) => event.type === 'node_completed').map((event) => event.data.node)).toEqual(
    ['evidence', 'technical', 'sales_ops', 'marketing', 'compliance', 'human_review'],
  );
  const evidence = journal.find((event) => event.type === 'node_completed' && event.data.node === 'evidence');
  expect(evidence.data.output.source).toBe(process.env.RESCUELOOP_TEST_SALESFORCE === '1' ? 'salesforce_api' : 'not_checked');
  expect(journal.at(-1).data.salesforce_write_performed).toBe(false);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
