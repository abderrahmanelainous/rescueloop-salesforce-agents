import { expect, test } from '@playwright/test';
import { join } from 'node:path';

test('navigates the recorded recovery, provenance, and approval decisions', async ({ page, context }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Auto insurance application recovery' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  if (process.env.RESCUELOOP_CAPTURE) await page.screenshot({ path: join(process.env.RESCUELOOP_CAPTURE, 'rescueloop-overview.png'), fullPage: true });
  await page.getByRole('button', { name: 'Copy incident ID' }).click();
  await expect(page.getByRole('status')).toContainText('incident ID copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('NX-INC-001');
  await page.getByRole('button', { name: 'Copy submission key' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('NX-OUTAGE-0001');
  await page.getByRole('button', { name: 'Verification record' }).click();
  await expect(page.getByRole('dialog')).toContainText('RECOVERED_AND_VERIFIED');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Verification record' })).toBeFocused();
  await page.getByRole('button', { name: 'NX-INC-001', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Filter incidents' }).fill('Amina');
  await page.getByRole('searchbox', { name: 'Filter incidents' }).press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Application interruption reported', exact: false }).click();
  await expect(page.getByRole('heading', { name: 'Incident investigation' })).toBeVisible();
  await page.getByText('Possible failure paths').click();
  await expect(page.getByText('A Salesforce workflow or trigger may have failed.')).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('searchbox')).toBeFocused();
  await page.getByRole('searchbox').fill('Agent workbench');
  await page.getByRole('searchbox').press('Enter');
  await page.getByRole('button', { name: /Marketing recovery/ }).click();
  await page.getByText('Recorded analysis', { exact: true }).click();
  await expect(page.getByText('Checks for campaign eligibility')).toBeVisible();
  await page.getByRole('button', { name: /Compliance Deterministic/ }).click();
  await expect(page.getByText('HUMAN_REVIEW_REQUIRED')).toBeVisible();
  await page.getByRole('link', { name: 'Human approval' }).click();
  await page.getByRole('button', { name: /Demo review approved/ }).click();
  await expect(page.getByText('APPROVED_FOR_DEMO_REVIEW', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Controlled repair authorized/ }).click();
  await expect(page.getByText('User-confirmed demo result', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Recovery overview' }).click();
  await page.getByRole('button', { name: 'Campaign Found', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Campaign', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Before repair' }).click();
  await expect(page.getByText('0 memberships')).toBeVisible();
  await page.getByRole('button', { name: 'After repair' }).click();
  await page.getByRole('button', { name: /^CampaignMember/ }).click();
  await expect(page.getByText('Lookup to Lead.Id')).toBeVisible();
  if (process.env.RESCUELOOP_CAPTURE) {
    await expect(page.locator('.toast')).toBeHidden();
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.screenshot({ path: join(process.env.RESCUELOOP_CAPTURE, 'rescueloop-salesforce.png') });
  }
  await page.getByRole('link', { name: 'Audit & evidence' }).click();
  await page.getByRole('button', { name: 'Recovery', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search audit events' }).fill('dry run');
  await page.getByText('Salesforce dry run completed', { exact: true }).click();
  await expect(page.getByText('DRY_RUN_READY', { exact: false })).toBeVisible();
  expect(errors).toEqual([]);
});

test('supports mobile navigation and a replay that performs no requests', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Auto insurance application recovery' })).toBeVisible();
  const hasOverflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(await hasOverflow()).toBe(false);
  await page.evaluate(() => document.fonts.ready);
  if (process.env.RESCUELOOP_CAPTURE) await page.screenshot({ path: join(process.env.RESCUELOOP_CAPTURE, 'rescueloop-mobile.png'), fullPage: true });
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Salesforce recovery' }).click();
  await expect(page.getByRole('heading', { name: 'Salesforce recovery', exact: true })).toBeVisible();
  expect(await hasOverflow()).toBe(false);
  await page.getByRole('button', { name: 'Open navigation' }).click();
  const requests = [];
  page.on('request', (request) => { if (request.url().includes('/api/')) requests.push(request.method()); });
  await page.getByRole('button', { name: 'Demonstration mode' }).click();
  await expect(page.getByText('Recorded demo replay')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('heading', { name: 'Salesforce revealed the missing relationship' })).toBeVisible();
  await page.getByRole('button', { name: 'Previous' }).click();
  await expect(page.getByRole('heading', { name: 'An application journey was interrupted' })).toBeVisible();
  await page.getByRole('button', { name: '6. Salesforce verification' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'The campaign relationship was restored' })).toBeVisible();
  expect(await hasOverflow()).toBe(false);
  await page.getByRole('button', { name: 'Restart' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Salesforce recovery', exact: true })).toBeVisible();
  expect(requests).toEqual([]);
});

test('fits all workbench views from mobile to presentation widths', async ({ page }) => {
  const views = {
    overview: 'Auto insurance application recovery',
    investigation: 'Incident investigation',
    agents: 'Agent workbench',
    approval: 'Human approval',
    salesforce: 'Salesforce recovery',
    audit: 'Audit & evidence',
  };
  for (const viewport of [{ width: 320, height: 700 }, { width: 768, height: 1024 }, { width: 1280, height: 800 }, { width: 1920, height: 1080 }]) {
    await page.setViewportSize(viewport);
    for (const [view, title] of Object.entries(views)) {
      await page.goto('/#' + view);
      await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
      const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
      expect(fits, view + ' at ' + viewport.width + 'px').toBe(true);
    }
  }
  await page.goto('/#overview');
  await page.getByRole('button', { name: 'Replay demonstration' }).click();
  await page.getByRole('button', { name: '6. Salesforce verification' }).click();
  await expect(page.locator('main h1')).toBeVisible();
  if (process.env.RESCUELOOP_CAPTURE) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(process.env.RESCUELOOP_CAPTURE, 'rescueloop-replay.png'), animations: 'disabled' });
  }
  await page.getByRole('button', { name: 'Exit replay' }).click();
  await expect(page.getByRole('button', { name: 'Replay demonstration' })).toBeFocused();
});
