#!/usr/bin/env node
/*
  Accessibility test for every state of the module, at laptop and phone sizes.

    node tests/a11y.test.cjs

  scripts/check.cjs (the Tideline brand check) only sees a page's first
  screen. This test walks the module through all of its states and, in
  each one, runs:
    - axe-core with the WCAG 2.0, 2.1 and 2.2 A and AA rules
    - the brand check's own rules: AA text contrast, 3:1 control borders,
      and no sideways scrolling (same logic as scripts/check.cjs)
  Then it checks keyboard use, focus management, press-and-hold on a
  touch screen, and reduced motion.
*/
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { start } = require('../scripts/serve.cjs');

const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ok   ' + msg); }
  else { failed++; console.log('  FAIL ' + msg + (detail ? '\n       ' + detail : '')); }
}

/* Same rules as scripts/check.cjs, run inside the page */
function brandRules() {
  const parse = c => { const m = c.match(/[\d.]+/g); return m ? m.map(Number) : null; };
  const lum = ([r, g, b]) => [r, g, b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); })
    .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bgOf = el => {
    for (let e = el; e; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c && (c.length < 4 || c[3] > 0.5)) return c;
    }
    return [255, 255, 255];
  };
  const visible = el => {
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    return !el.closest('details:not([open]) > :not(summary)');
  };
  const problems = [];
  let checked = 0;
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const t = walker.currentNode;
    if (!t.textContent.trim()) continue;
    const el = t.parentElement;
    if (!el || seen.has(el) || el.closest('svg, script, style, noscript, title')) continue;
    seen.add(el);
    if (!visible(el)) continue;
    const cs = getComputedStyle(el);
    const size = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight, 10) >= 700;
    const need = (size >= 24 || (bold && size >= 18.66)) ? 3 : 4.5;
    const r = ratio(parse(cs.color), bgOf(el));
    checked++;
    if (r < need) problems.push(`contrast ${r.toFixed(2)}:1 "${t.textContent.trim().slice(0, 40)}"`);
  }
  document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea').forEach(el => {
    if (!visible(el)) return;
    const cs = getComputedStyle(el);
    if (parseFloat(cs.borderTopWidth) === 0) return;
    const r = ratio(parse(cs.borderTopColor), bgOf(el.parentElement));
    if (r < 3) problems.push(`control border ${r.toFixed(2)}:1`);
  });
  const overflow = document.documentElement.scrollWidth - window.innerWidth;
  if (overflow > 1) problems.push(`scrolls sideways by ${overflow}px`);
  return { checked, problems };
}

async function audit(page, label) {
  await page.waitForTimeout(450); // Let fades finish so contrast is read at full opacity
  const brand = await page.evaluate(brandRules);
  ok(!brand.problems.length, `${label}: brand rules (${brand.checked} text elements)`, brand.problems.join('; '));
  if (!(await page.evaluate(() => !!window.axe))) await page.addScriptTag({ content: AXE });
  const res = await page.evaluate(() => window.axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    resultTypes: ['violations']
  }));
  ok(!res.violations.length, `${label}: axe WCAG 2.2 AA`, res.violations.map(v => `${v.id}: ${v.help} (${v.nodes.map(n => n.target.join(' ')).slice(0, 3).join(', ')})`).join('; '));
}

(async () => {
  const server = await start(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const EMAIL_PHISH = [false, true, true, false, true, true, true, false];
  const CORRECT = [1, 2, 3, 0, 1, 2];

  for (const vp of [{ name: 'laptop', width: 1280, height: 800 }, { name: 'phone', width: 390, height: 844, isMobile: true, hasTouch: true }]) {
    console.log(`\nEvery state at ${vp.name} size (${vp.width}px)`);
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`${base}/index.html`);
    const narrow = vp.width < 760;

    await audit(page, 'Opening screen');
    eq(await page.locator('#meter-bar').getAttribute('aria-valuenow'), '0', 'Progress meter starts at 0');
    await page.click('#intro-start');
    await audit(page, 'Story, scene 1');
    for (let i = 1; i < 5; i++) {
      await page.click('#story-next');
      if (i === 4) await audit(page, 'Story, scene 5');
    }
    await page.click('#story-next');
    for (let i = 0; i < 5; i++) {
      await audit(page, `Tell ${i + 1}`);
      await page.click('#tell-next');
    }
    await audit(page, 'Inbox, list');
    await page.click('[data-email="4"]');
    await audit(page, 'Inbox, email open');
    await page.click('.mail__link');
    ok(await page.locator('#mail-pop').isVisible(), 'Tapping a link shows its real address instead of opening it');
    ok(page.url().endsWith('/index.html'), 'Tapping a link does not navigate away');
    await audit(page, 'Inbox, link popover');
    await page.keyboard.press('Escape');
    ok(await page.locator('#mail-pop').isHidden(), 'Escape closes the popover');
    await page.click('[data-answer="s"]');
    await audit(page, 'Inbox, answered (Not quite)');
    for (let i = 0; i < 8; i++) {
      if (i === 4) continue;
      if (narrow) await page.click('.mail__back');
      await page.click(`[data-email="${i}"]`);
      await page.click(`[data-answer="${EMAIL_PHISH[i] ? 'r' : 's'}"]`);
      if (i === 5) await audit(page, 'Inbox, answered with attachment (Correct)');
    }
    if (narrow) await page.click('.mail__back');
    await audit(page, 'Inbox, all answered');
    await page.click('#inbox-next');
    await audit(page, 'Check, question 1');
    await page.click('button[type="submit"]');
    ok(await page.locator('#q-error').isVisible(), 'Checking with no answer shows an error message');
    ok((await page.locator('#q-error').evaluate(el => getComputedStyle(el, '::before').content)).includes('Error:'), 'The error starts with “Error:”');
    await audit(page, 'Check, error state');
    for (let q = 0; q < 6; q++) {
      await page.click(`.tl-option:nth-of-type(${((q === 0 || q === 3) ? CORRECT[q] + 1 : CORRECT[q]) % 4 + 1})`); // 4 of 6: not passed
      await page.click('button[type="submit"]');
      if (q === 0) await audit(page, 'Check, answered (Not quite)');
      if (q === 1) await audit(page, 'Check, answered (Correct)');
      await page.click('#q-next');
    }
    await audit(page, 'Result, not passed');
    ok(await page.evaluate(() => {
      const a = document.querySelector('.stp-answers'), c = document.querySelector('.stp-card-print');
      return a.open && !!(a.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING);
    }), 'Not passed: “Review your answers” is open and comes before the summary card');
    eq(await page.locator('#meter-text').textContent(), 'All parts done · retake the check to pass', 'Not passed: the meter says what’s left instead of a percentage');
    await page.click('#retake-btn');
    for (let q = 0; q < 6; q++) {
      await page.click(`.tl-option:nth-of-type(${CORRECT[q] + 1})`);
      await page.click('button[type="submit"]');
      await page.click('#q-next');
    }
    await audit(page, 'Result, passed');
    eq(await page.locator('#meter-bar').getAttribute('aria-valuenow'), '100', 'Progress meter reaches 100 when the module is done');
    ok(await page.locator('.stp-card-print').isVisible(), 'The finished screen has the “what to do” summary card');
    await page.click('.stp-answers summary');
    await audit(page, 'Result, answers open');
    await page.emulateMedia({ media: 'print' });
    const printed = await page.evaluate(() => {
      const vis = el => el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility !== 'hidden';
      return { card: vis(document.querySelector('.stp-card-print')), header: vis(document.querySelector('.stp-header')), quiz: [...document.querySelectorAll('.stp-score, .stp-answers')].some(vis) };
    });
    ok(printed.card && !printed.header && !printed.quiz, 'Printing the finished screen prints only the summary card');
    await page.emulateMedia({ media: 'screen' });
    ok(!errors.length, 'No JavaScript errors', errors.join('; '));
    await ctx.close();
  }

  /* ---------- Keyboard and focus ---------- */
  console.log('\nKeyboard and focus');
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await page.goto(`${base}/index.html`);
    await page.keyboard.press('Tab');
    ok(await page.evaluate(() => document.activeElement.classList.contains('stp-skip')), 'First Tab reaches the Skip to content link');
    ok(await page.locator('.stp-skip').isVisible(), 'Skip link is visible when focused');
    await page.focus('#intro-start');
    await page.keyboard.press('Enter');
    ok(await page.evaluate(() => document.activeElement.id === 'h-story'), 'Start the module moves focus to the first part’s heading');
    await page.focus('#story-next');
    await page.keyboard.press('Enter');
    ok(await page.evaluate(() => document.activeElement.classList.contains('stp-scene__title')), 'Next scene moves focus to the new scene’s title');
    ok(await page.evaluate(() => {
      const el = document.activeElement;
      return getComputedStyle(el).outlineStyle !== 'none' || el.matches(':focus-visible') === false;
    }), 'Focused elements keep a visible focus ring');
    // Jump to the inbox through state (the story and tells are covered above)
    for (let i = 0; i < 4; i++) await page.click('#story-next');
    for (let i = 0; i < 5; i++) await page.click('#tell-next');
    await page.focus('[data-email="1"]');
    await page.keyboard.press('Enter');
    ok(await page.evaluate(() => document.activeElement.id === 'msg-subject'), 'Opening an email moves focus to its subject');
    await page.focus('.mail__link');
    ok(await page.locator('#mail-status').isVisible(), 'Focusing a link shows its real address in the status bar');
    eq(await page.locator('#mail-status').textContent(), 'https://harborview.example.account-verify.test/verify', 'Status bar shows the real address');
    ok((await page.locator('.mail__link').getAttribute('aria-describedby')) && /Real address/.test(await page.locator('#' + await page.locator('.mail__link').getAttribute('aria-describedby')).textContent()),
      'Screen readers hear the real address as the link’s description');
    await page.keyboard.press('Enter');
    ok(await page.evaluate(() => document.activeElement.id === 'mail-pop-close'), 'Enter on a link opens the popover with focus on Close');
    await page.keyboard.press('Escape');
    ok(await page.evaluate(() => document.activeElement.classList.contains('mail__link')), 'Escape returns focus to the link');
    await page.focus('[data-answer="r"]');
    await page.keyboard.press('Space');
    ok(await page.evaluate(() => document.activeElement.classList.contains('mail__verdict')), 'Answering moves focus to the feedback');
    for (let i = 0; i < 8; i++) {
      if (i === 1) continue;
      await page.click(`[data-email="${i}"]`);
      await page.click(`[data-answer="${EMAIL_PHISH[i] ? 'r' : 's'}"]`);
    }
    await page.click('#inbox-next');
    ok(await page.evaluate(() => document.activeElement.id === 'h-check'), 'Changing part moves focus to the part’s heading');
    await page.focus('.tl-option__input');
    await page.keyboard.press('ArrowDown');
    ok(await page.evaluate(() => document.querySelector('.tl-option__input:checked').value === '1'), 'Arrow keys choose an answer (real radio buttons)');
    await page.keyboard.press('Enter');
    ok(await page.evaluate(() => document.activeElement.id === 'q-feedback'), 'Enter checks the answer and moves focus to the feedback');
    ok(/^Correct\./.test(await page.locator('#q-feedback').textContent()), 'Feedback starts with the word Correct, not just a color');
    await ctx.close();
  }

  /* ---------- Touch: press and hold ---------- */
  console.log('\nTouch screen');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await page.goto(`${base}/index.html`);
    await page.tap('#intro-start');
    for (let i = 0; i < 5; i++) await page.click('#story-next');
    for (let i = 0; i < 5; i++) await page.click('#tell-next');
    await page.tap('[data-email="4"]');
    ok(await page.locator('#mail-list').isHidden(), 'On a phone, opening an email replaces the list, like a phone mail app');
    await page.locator('.mail__link').dispatchEvent('touchstart');
    await page.waitForTimeout(600);
    ok(await page.locator('#mail-pop').isVisible(), 'Press and hold on a link shows its real address');
    eq(await page.locator('#mail-pop-url').textContent(), 'https://harborview-mailbox.test/signin?user=staff', 'The popover shows the real address');
    const tooSmall = await page.evaluate(() => [...document.querySelectorAll('button, a, input')].filter(el => {
      const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      return r.width > 0 && cs.visibility !== 'hidden' && !el.classList.contains('stp-skip') && !el.closest('.stp-vh') && r.height < 36;
    }).map(el => el.textContent.trim().slice(0, 30) || el.className));
    ok(!tooSmall.length, 'Every visible control is at least 36px tall (most are 44px or more)', tooSmall.join(', '));
    await ctx.close();
  }

  /* ---------- Reduced motion ---------- */
  console.log('\nReduced motion');
  for (const motion of ['no-preference', 'reduce']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: motion });
    const page = await ctx.newPage();
    await page.goto(`${base}/index.html`);
    await page.click('#intro-start');
    await page.click('#story-next');
    const m = await page.evaluate(() => {
      const scene = document.querySelector('.stp-scene:not([hidden])');
      return {
        wave: getComputedStyle(document.querySelector('.stp-scene:not([hidden]) .stp-wave')).animationName,
        settle: getComputedStyle(scene.querySelector('.stp-scene__art svg')).animationDuration,
        fade: getComputedStyle(scene).animationDuration
      };
    });
    if (motion === 'reduce') {
      ok(m.wave === 'none', 'Reduced motion: the drifting wave stays still');
      ok(m.settle === '0s', 'Reduced motion: illustrations do not move on scene change');
      ok(m.fade === '0.4s', 'Reduced motion: scenes change with a short fade instead');
    } else {
      ok(m.wave !== 'none', 'Motion allowed: the wave drifts gently');
      ok(m.settle === '1.3s', 'Motion allowed: scenes settle in over --tl-duration-scene');
    }
    await ctx.close();
  }

  /* ---------- Guide for managers ---------- */
  /* ---------- Small screens and short laptops ---------- */
  console.log('\nSmall phone and short laptop');
  {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await page.goto(`${base}/index.html`);
    const barH = await page.locator('#preview-bar').evaluate(el => el.getBoundingClientRect().height);
    ok(barH <= 80, `On a 360 × 640 phone the preview bar stays short (${Math.round(barH)}px)`);
    const startTop = await page.locator('#h-intro').evaluate(el => el.getBoundingClientRect().top);
    ok(startTop < 640, `On a 360 × 640 phone the module title is on the first screen (${Math.round(startTop)}px from the top)`);
    await audit(page, 'Opening screen at 360px');
    await ctx.close();
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await ctx.newPage();
    await page.goto(`${base}/index.html`);
    await page.click('#intro-start');
    for (let i = 0; i < 5; i++) await page.click('#story-next');
    for (let i = 0; i < 5; i++) await page.click('#tell-next');
    await page.click('[data-email="6"]');
    const top = await page.locator('#mail-message').evaluate(el => el.getBoundingClientRect().top);
    ok(top >= 0 && top < 768, `On a 1366 × 768 laptop, opening an email low in the list shows its sender and subject (${Math.round(top)}px from the top)`);
    await ctx.close();
  }

  /* ---------- Every page: not for search engines ---------- */
  console.log('\nSearch engines');
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    for (const f of ['index.html', 'manager.html', 'harness/index.html', 'harness/scorm-again.html', 'harness/frameset.html', 'harness/lms-bar.html']) {
      await page.goto(`${base}/${f}?autolaunch=0`);
      eq(await page.evaluate(() => (document.querySelector('meta[name="robots"]') || {}).content), 'noindex, nofollow', `${f} has noindex, nofollow`);
    }
    await ctx.close();
  }

  console.log('\nGuide for managers');
  for (const vp of [{ width: 1280, height: 800 }, { width: 390, height: 844, isMobile: true, hasTouch: true }]) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch });
    const page = await ctx.newPage();
    await page.goto(`${base}/manager.html`);
    await audit(page, `manager.html at ${vp.width}px`);
    if (vp.width > 1000) {
      await page.keyboard.press('Tab');
      ok(await page.evaluate(() => document.activeElement.classList.contains('mg-skip')), 'Guide: first Tab reaches the Skip to content link');
      eq(await page.locator('h1').count(), 1, 'Guide: one h1');
      eq(await page.locator('h2').count(), 4, 'Guide: 4 sections (assign, records, results, huddle)');
    }
    await ctx.close();
  }

  await browser.close();
  server.close();
  console.log(failed ? `\n${failed} accessibility check(s) failed, ${passed} passed.` : `\nAll ${passed} accessibility checks passed.`);
  process.exit(failed ? 1 : 0);

  function eq(a, b, msg) { ok(a === b, msg, `expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); }
})().catch(e => { console.error(e); process.exit(1); });
