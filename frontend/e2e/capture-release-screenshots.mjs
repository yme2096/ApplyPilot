import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const origin = process.env.APPLYPILOT_E2E_WEB ?? 'http://localhost:15174';
const outputDir = fileURLToPath(new URL('../../QA_ARTIFACTS/screenshots/', import.meta.url));
await mkdir(outputDir, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  const email = `qa-visual-${randomUUID()}@example.test`;
  const password = randomBytes(32).toString('base64url');
  await page.goto(origin);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(password);
  const registration = page.waitForResponse(r => r.url().includes('/api/auth/register'));
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  const response = await registration;
  if (response.status() !== 201) throw new Error(`Synthetic screenshot account registration returned HTTP ${response.status()}`);
  await page.getByRole('heading', { name: 'Chat', level: 1 }).waitFor();
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.mouse.move(0, 0);
  const chatPath = join(outputDir, 'chat-desktop.png');
  await page.screenshot({ path: chatPath, fullPage: true, animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Applications', exact: true }).click();
  await page.getByRole('heading', { name: 'Applications', level: 1 }).waitFor();
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.mouse.move(0, 0);
  const applicationsPath = join(outputDir, 'applications-mobile.png');
  await page.screenshot({ path: applicationsPath, fullPage: true, animations: 'disabled' });
  console.log(JSON.stringify({ status: 'PASS', environment: 'isolated E2E Compose', screenshots: [chatPath, applicationsPath] }));
} finally {
  await browser.close();
}
