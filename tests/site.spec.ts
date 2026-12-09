import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Pages come from the same data file the site is built from, so a new project is tested automatically.
const data = JSON.parse(readFileSync(new URL('../src/data/public.json', import.meta.url), 'utf8'));

// Paths are relative (no leading slash) so they resolve against baseURL; a base path change only touches the config.
const pages: string[] = [
  './',
  'projects/',
  'experience/',
  'about/',
  'contact/',
  'resume/',
  ...data.projects.map((p: { slug: string }) => `projects/${p.slug}/`),
];

const menu: [label: string, path: string][] = [
  ['Projects', 'projects/'],
  ['Experience', 'experience/'],
  ['About', 'about/'],
  ['Resume', 'resume/'],
  ['Contact', 'contact/'],
  ['Home', './'],
];

const menuLink = (page: Page, label: string) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: new RegExp(`^${label}$`, 'i') });

const resumeButtons = (page: Page) => page.getByRole('link', { name: /download resume/i });

for (const path of pages) {
  test.describe(path, () => {
    test('a. loads with one h1, no sideways scroll, a visible resume button and no console errors', async ({ page }) => {
      const errors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
      });
      page.on('pageerror', (err) => errors.push(err.message));

      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await page.waitForLoadState('networkidle');

      await expect(page.locator('h1')).toHaveCount(1);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, 'page scrolls sideways').toBeLessThanOrEqual(0);
      await expect(resumeButtons(page).filter({ visible: true }).first()).toBeVisible();
      expect(errors).toEqual([]);
    });

    test('d. resume link serves a PDF and has the download attribute', async ({ page }) => {
      expect((await page.goto(path))?.status()).toBe(200);
      const links = await resumeButtons(page).all();
      expect(links.length).toBeGreaterThan(0);
      for (const link of links) {
        await expect(link).toHaveAttribute('download');
        const href = await link.getAttribute('href');
        const res = await page.request.get(new URL(href!, page.url()).href);
        expect(res.status()).toBe(200);
        expect(res.headers()['content-type']).toContain('application/pdf');
        expect((await res.body()).subarray(0, 5).toString()).toBe('%PDF-');
      }
    });

    test('e. axe finds no serious or critical issues', async ({ page }) => {
      expect((await page.goto(path))?.status()).toBe(200); // a 404 page would pass axe
      const { violations } = await new AxeBuilder({ page }).analyze();
      const blocking = violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => ({ rule: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) }));
      expect(blocking).toEqual([]);
    });
  });
}

test('b. menu links change pages without a full reload', async ({ page, baseURL }) => {
  await page.goto('./');
  // A full reload creates a new window and loses this flag.
  await page.evaluate(() => ((window as any).__sameDocument = true));
  for (const [label, path] of menu) {
    await menuLink(page, label).click();
    await expect(page).toHaveURL(new URL(path, baseURL).href);
    await expect(page.locator('h1')).toHaveCount(1);
    expect(await page.evaluate(() => (window as any).__sameDocument), `${label} did a full reload`).toBe(true);
  }
});

test.describe('c. reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('no animations run and the whoami line is complete', async ({ page, baseURL }) => {
    await page.goto('./');
    // Read once without retrying: a typing effect would still be mid-word at this point.
    expect((await page.getByTestId('whoami').textContent())?.trim()).toBe('whoami');

    // Record the most animations running in any frame, across idle time and one page transition.
    await page.evaluate(() => {
      const w = window as any;
      w.__maxAnimations = 0;
      const sample = () => {
        w.__maxAnimations = Math.max(w.__maxAnimations, document.getAnimations().length);
        requestAnimationFrame(sample);
      };
      sample();
    });
    await page.waitForTimeout(1000); // typing must finish in under 1 s when motion is allowed
    expect((await page.getByTestId('whoami').textContent())?.trim()).toBe('whoami');

    await menuLink(page, 'Projects').click();
    await expect(page).toHaveURL(new URL('projects/', baseURL).href);
    await page.waitForTimeout(1000); // longer than any crossfade
    expect(await page.evaluate(() => (window as any).__maxAnimations)).toBe(0);
  });
});

test('f. contact form has the right fields, a honeypot and the Formspree action', async ({ page }) => {
  // Safety net: this test never submits, and nothing may reach Formspree even by accident.
  await page.route('https://formspree.io/**', (route) => route.abort());
  await page.goto('contact/');

  const form = page.locator('form[action="https://formspree.io/f/mjyrkjol"]');
  await expect(form).toHaveCount(1);
  await expect(form).toHaveAttribute('method', /^post$/i);

  await expect(form.getByLabel('Name')).toHaveAttribute('name', 'name');
  await expect(form.getByLabel('Email')).toHaveAttribute('name', 'email');
  await expect(form.getByLabel('Email')).toHaveAttribute('type', 'email');
  await expect(form.getByLabel('Message')).toHaveAttribute('name', 'message');

  const honeypot = form.locator('input[name="_gotcha"]');
  await expect(honeypot).toHaveCount(1);
  await expect(honeypot).toBeHidden();

  await expect(form.getByRole('button', { name: /send/i })).toBeVisible();
});
