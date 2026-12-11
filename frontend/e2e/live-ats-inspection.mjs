import { chromium } from '@playwright/test';

const url = process.env.APPLYPILOT_LIVE_ATS_URL ?? 'https://boards.greenhouse.io/gitlab/jobs/8638232002';
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  let inspectedUrl = url;
  let response = await page.goto(inspectedUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.waitForTimeout(1_000);
  let pageState = await page.evaluate(() => {
    const body = document.body?.innerText ?? '';
    const forms = Array.from(document.forms).map(form => ({
      id: form.id || null,
      actionHost: (() => { try { return new URL(form.action).hostname; } catch { return null; } })(),
      fieldTypes: Array.from(form.querySelectorAll('input,textarea,select')).map(field => ({ type: field.getAttribute('type') || field.tagName.toLowerCase(), name: field.getAttribute('name') || null })).slice(0, 30)
    }));
    return {
      title: document.title,
      heading: document.querySelector('h1')?.textContent?.trim() ?? null,
      forms,
      captchaOrAccessBlock: /captcha|verify you are human|access denied|robot check|unusual traffic/i.test(body),
      bodyPrefix: body.slice(0, 220)
    };
  });
  let expiredPostingFallback = false;
  if (response?.status() === 200 && !pageState.forms.length && /greenhouse\.io\/(gitlab|[^/]+)(?:\?.*)?$/.test(page.url())) {
    const links = await page.evaluate(() => Array.from(document.querySelectorAll('a[href]')).map(a => a.href)
      .filter(href => /^https:\/\/(?:boards|job-boards)\.greenhouse\.io\/[a-z0-9_-]+\/jobs\/\d+(?:\?.*)?$/i.test(href)));
    if (links.length) {
      inspectedUrl = links[0];
      response = await page.goto(inspectedUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page.waitForTimeout(1_000);
      expiredPostingFallback = true;
      pageState = await page.evaluate(() => {
        const body = document.body?.innerText ?? '';
        const forms = Array.from(document.forms).map(form => ({
          id: form.id || null,
          actionHost: (() => { try { return new URL(form.action).hostname; } catch { return null; } })(),
          fieldTypes: Array.from(form.querySelectorAll('input,textarea,select')).map(field => ({ type: field.getAttribute('type') || field.tagName.toLowerCase(), name: field.getAttribute('name') || null })).slice(0, 30)
        }));
        return { title: document.title, heading: document.querySelector('h1')?.textContent?.trim() ?? null, forms, captchaOrAccessBlock: /captcha|verify you are human|access denied|robot check|unusual traffic/i.test(body), bodyPrefix: body.slice(0, 220) };
      });
    }
  }
  const code = response?.status() ?? null;
  const status = code === 200 && !pageState.captchaOrAccessBlock && pageState.forms.length > 0 ? 'PASS' : code === 200 && pageState.captchaOrAccessBlock ? 'BLOCKED' : 'BLOCKED';
  console.log(JSON.stringify({ status, method: 'read-only public GET; no form values entered, no buttons clicked', http: code, requestedUrl: url, inspectedUrl, expiredPostingFallback, finalUrl: page.url(), ...pageState }));
} catch (error) {
  console.log(JSON.stringify({ status: 'BLOCKED', method: 'read-only public GET; no form values entered, no buttons clicked', requestedUrl: url, error: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 1;
} finally {
  await browser.close();
}
