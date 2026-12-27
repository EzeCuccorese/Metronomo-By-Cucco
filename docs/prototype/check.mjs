import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';

const TARGET_URL = process.env.PROTOTYPE_URL || 'http://127.0.0.1:4393/docs/prototype/';

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 820, height: 1180 },
  { width: 1180, height: 820 },
  { width: 1440, height: 900 },
];

const CORE_CONTROLS = ['#play', '#faster', '#style', '#drums', '#study', '#stage'];

function parseTempo(text) {
  const match = String(text ?? '').match(/\d+(?:\.\d+)?/);
  assert.ok(match, `Expected numeric tempo in #tempo, got: ${JSON.stringify(text)}`);
  return Number(match[0]);
}

async function assertNoOverflow(page, label) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert.ok(
    overflow.scrollWidth <= overflow.innerWidth + 1,
    `Horizontal overflow in ${label}: scrollWidth=${overflow.scrollWidth} > innerWidth=${overflow.innerWidth}`,
  );
}

async function assertVisibleInViewportAndHitTest(page, selector, label) {
  const locator = page.locator(selector);
  await locator.waitFor({ state: 'visible', timeout: 5000 });

  const result = await locator.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    return {
      rect: {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      },
      vw,
      vh,
      hitOk: Boolean(hit && (el === hit || el.contains(hit))),
      hitTag: hit ? `${hit.tagName}${hit.id ? `#${hit.id}` : ''}` : 'null',
    };
  });

  const { rect, vw, vh } = result;
  assert.ok(
    rect.width >= 44 && rect.height >= 44,
    `${selector} (${label}) below 44px: ${rect.width}x${rect.height}`,
  );
  assert.ok(
    rect.left >= -1 && rect.top >= -1 && rect.right <= vw + 1 && rect.bottom <= vh + 1,
    `${selector} (${label}) is outside viewport ${vw}x${vh}: ` +
      `[${rect.left.toFixed(1)}, ${rect.top.toFixed(1)}, ${rect.right.toFixed(1)}, ${rect.bottom.toFixed(1)}]`,
  );
  assert.ok(
    result.hitOk,
    `${selector} (${label}) failed hit-test at center; top element was ${result.hitTag}`,
  );
}

async function waitForDialog(page, open, label) {
  const dialog = page.locator("dialog[open], [role='dialog']:visible");
  if (open) {
    await dialog.first().waitFor({ state: 'visible', timeout: 5000 });
    return dialog.first();
  }
  await dialog
    .first()
    .waitFor({ state: 'hidden', timeout: 5000 })
    .catch(async () => {
      const count = await dialog.count();
      assert.equal(count, 0, `Expected timer dialog to close in ${label}`);
    });
  return null;
}

async function checkStudy(page, label, outDir) {
  // Open timer dialog, toggle timer, select rest mode, close with Escape
  await assertVisibleInViewportAndHitTest(page, '#study', `${label} play`);
  await page.locator('#study').click();
  await waitForDialog(page, true, `${label} study open`);
  await assertNoOverflow(page, `${label} timer dialog`);

  await assertVisibleInViewportAndHitTest(page, '#timer-toggle', `${label} timer dialog`);
  const timerToggle = page.locator('#timer-toggle');
  assert.notEqual(
    await timerToggle.getAttribute('aria-pressed'),
    null,
    `${label}: #timer-toggle must expose aria-pressed`,
  );
  await timerToggle.click();
  assert.equal(
    await timerToggle.getAttribute('aria-pressed'),
    'true',
    `${label}: #timer-toggle must have aria-pressed="true" when running`,
  );

  await assertVisibleInViewportAndHitTest(page, '#rest', `${label} timer dialog`);
  await page.locator('#rest').click();
  const restActive = await page.locator('#rest').evaluate((el) => {
    const pressed = el.getAttribute('aria-pressed');
    const checked = el.getAttribute('aria-checked');
    const selected = el.getAttribute('aria-selected');
    return pressed === 'true' || checked === 'true' || selected === 'true';
  });
  assert.ok(restActive, `${label}: #rest must activate rest mode`);
  assert.equal(await timerToggle.getAttribute('aria-pressed'), 'false');
  await timerToggle.click();

  if (label === '390x844' || label === '1440x900') {
    await page.screenshot({ path: path.join(outDir, `timer-${label}.png`) });
  }

  await page.keyboard.press('Escape');
  await waitForDialog(page, false, `${label} study escape`);

  // Stop playback while timer stays running
  await assertVisibleInViewportAndHitTest(page, '#play', `${label} stop`);
  await page.locator('#play').click();
  assert.equal(
    await page.locator('#play').getAttribute('aria-pressed'),
    'false',
    `${label}: #play must return to aria-pressed="false" when stopped`,
  );

  await page.locator('#study').click();
  await waitForDialog(page, true, `${label} study reopen`);
  assert.equal(
    await page.locator('#timer-toggle').getAttribute('aria-pressed'),
    'true',
    `${label}: timer must remain running after stopping playback`,
  );
  await page.keyboard.press('Escape');
  await waitForDialog(page, false, `${label} study reopen escape`);
}

async function checkViewport(browser, viewport, outDir) {
  const label = `${viewport.width}x${viewport.height}`;
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const errors = [];

  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  try {
    await page.goto(TARGET_URL, { waitUntil: 'domcontentloaded' });
    await page.locator('#play').waitFor({ state: 'visible', timeout: 10000 });
    await assertNoOverflow(page, `${label} initial`);

    for (const selector of CORE_CONTROLS) {
      await assertVisibleInViewportAndHitTest(page, selector, `${label} initial`);
    }

    await page.screenshot({ path: path.join(outDir, `home-${label}.png`) });

    // Play
    await page.locator('#play').click();
    assert.equal(
      await page.locator('#play').getAttribute('aria-pressed'),
      'true',
      `${label}: #play must have aria-pressed="true" while playing`,
    );

    // Change tempo
    const tempoBefore = parseTempo(await page.locator('#tempo').textContent());
    await assertVisibleInViewportAndHitTest(page, '#faster', `${label} play`);
    await page.locator('#faster').click();
    const tempoAfter = parseTempo(await page.locator('#tempo').textContent());
    assert.ok(
      tempoAfter > tempoBefore,
      `${label}: #faster must increase #tempo (${tempoBefore} -> ${tempoAfter})`,
    );

    // Style native select with zamba
    const styleInfo = await page.locator('#style').evaluate((el) => ({
      tagName: el.tagName,
      hasZamba:
        el instanceof HTMLSelectElement && Array.from(el.options).some((opt) => opt.value === 'zamba'),
    }));
    assert.equal(styleInfo.tagName, 'SELECT', `${label}: #style must be a native <select>`);
    assert.ok(styleInfo.hasZamba, `${label}: #style must include option value="zamba"`);
    await page.locator('#style').selectOption('zamba');
    assert.equal(
      await page.locator('#style').inputValue(),
      'zamba',
      `${label}: #style value must be "zamba"`,
    );

    // Mute drums
    await assertVisibleInViewportAndHitTest(page, '#drums', `${label} play`);
    await page.locator('#drums').click();
    assert.equal(
      await page.locator('#drums').getAttribute('aria-pressed'),
      'true',
      `${label}: #drums must have aria-pressed="true" when muted`,
    );

    await checkStudy(page, label, outDir);
    // Stage / atril mode and return
    await assertVisibleInViewportAndHitTest(page, '#stage', `${label} before stage`);
    await page.locator('#stage').click();
    await assertVisibleInViewportAndHitTest(page, '#exit-stage', `${label} stage`);
    await assertNoOverflow(page, `${label} stage`);
    for (const id of ['stage-edit', 'play', 'drums', 'faster']) {
      await assertVisibleInViewportAndHitTest(page, '#' + id, label + ' atril');
    }
    await page.locator('#stage-edit').click();
    await page.locator('#fields select').first().selectOption('C');
    await page.locator('#editor .primary').click();
    assert.equal(await page.locator('#now').textContent(), 'C');

    if (label === '390x844' || label === '1440x900') {
      await page.screenshot({ path: path.join(outDir, `stage-${label}.png`) });
    }

    if (label === '390x844') {
      // Exercise the wrap at the fifth bar, while rotating a running session.
      await page.locator('#faster').evaluate((button) => {
        for (let i = 0; i < 155; i++) button.click();
      });
      await page.locator('#play').click();
      await page.waitForFunction(() => document.querySelector('#now').textContent === 'E7', null, {
        timeout: 5000,
      });
      await page.setViewportSize({ width: 844, height: 390 });
      await page.locator('#chords span:first-child.current').waitFor({ state: 'attached', timeout: 5000 });
      assert.equal(await page.locator('#now').textContent(), 'C');
      await page.keyboard.press('Space');
      assert.equal(await page.locator('#play').getAttribute('aria-pressed'), 'false');
      await page.setViewportSize(viewport);
    }

    await page.locator('#exit-stage').click();
    await page.locator('#exit-stage').waitFor({ state: 'hidden', timeout: 5000 });
    await assertVisibleInViewportAndHitTest(page, '#stage', `${label} after exit-stage`);
    await assertNoOverflow(page, `${label} after exit-stage`);

    assert.equal(errors.length, 0, `${label}: console/page errors:\n${errors.join('\n')}`);
    console.log(`PASS ${label}`);
  } finally {
    await context.close();
  }
}

async function main() {
  const outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'metronomo-prototype-'));
  const browser = await chromium.launch({
    headless: true,
    args: ['--mute-audio'],
  });

  try {
    for (const viewport of VIEWPORTS) {
      await checkViewport(browser, viewport, outDir);
    }
    console.log(`Screenshots saved to ${outDir}`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
