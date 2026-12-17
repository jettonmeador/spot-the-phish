#!/usr/bin/env node
/*
  The module against awkward LMSs, using the harness's quirk modes.

    node tests/quirks.test.cjs

  For each quirk (slow-commit, popup, frameset, suspend255) it starts the
  module, quits halfway through the inbox, relaunches, checks the learner
  is back in the same spot with their answers, then passes and finishes.
  Then it damages the saved bookmark and checks the module falls back to
  lesson_location instead of starting over or breaking.
*/
const assert = require('assert');
const { chromium } = require('playwright');
const { start } = require('../scripts/serve.cjs');
const { EMAILS, QUIZ } = (() => {
  const vm = require('vm'); const ctx = { window: {} };
  vm.runInNewContext(require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'content.js'), 'utf8'), ctx);
  return ctx.window.CONTENT;
})();

let passed = 0;
function ok(cond, msg) { assert.ok(cond, msg); passed++; console.log('  ok   ' + msg); }
function eq(a, b, msg) { assert.deepStrictEqual(a, b, msg + ` (got ${JSON.stringify(a)})`); passed++; console.log('  ok   ' + msg); }

(async () => {
  const server = await start(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const pageErrors = [];

  async function harnessFor(quirk) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const watch = p => { p.on('pageerror', e => pageErrors.push(quirk + ': ' + e.message)); };
    watch(page);
    context.on('page', watch);
    await page.goto(`${base}/harness/index.html?quirk=${quirk}&autolaunch=0`);
    await page.evaluate(() => window.harness.ready);
    eq(await page.evaluate(() => window.harness.quirk), quirk, `Harness is in ${quirk} mode`);
    return { context, page };
  }
  // Where the module is running: the popup, the frameset's content frame, or the harness iframe
  async function launch(h, quirk) {
    const inits = () => h.page.evaluate(() => window.harness.log.filter(e => e.fn === 'LMSInitialize').length);
    const before = await inits();
    let mod;
    if (quirk === 'popup') {
      const [popup] = await Promise.all([h.context.waitForEvent('page'), h.page.click('#btn-launch')]);
      mod = popup;
    } else {
      await h.page.click('#btn-launch');
    }
    // The module has started once it calls LMSInitialize
    await h.page.waitForFunction(n => window.harness.log.filter(e => e.fn === 'LMSInitialize').length > n, before);
    if (quirk === 'frameset') mod = h.page.frames().find(f => f.name() === 'content' && !f.isDetached());
    else if (quirk !== 'popup') mod = h.page.frames().find(f => f.url().includes('/index.html?launch=') && !f.isDetached());
    assert.ok(mod, 'found the module window');
    await mod.waitForFunction(() => window.Tracker && window.Tracker.mode === 'lms');
    return mod;
  }
  async function exitModule(h) {
    const before = await h.page.evaluate(() => window.harness.exited);
    await h.page.click('#btn-exit');
    await h.page.waitForFunction(n => window.harness.exited > n, before);
  }
  const log = h => h.page.evaluate(() => window.harness.log.map(e => ({ fn: e.fn, args: e.args, ret: e.ret, err: e.err, note: e.note })));
  const record = h => h.page.evaluate(() => JSON.parse(JSON.stringify(window.harness.record)));
  async function answerEmail(m, i, choice) {
    if (await m.locator('.mail__back').isVisible().catch(() => false)) await m.locator('.mail__back').click();
    await m.locator(`[data-email="${i}"]`).click();
    await m.locator(`[data-answer="${choice}"]`).click();
    await m.locator('.mail__feedback').waitFor();
  }
  async function answerQuestion(m, opt, last) {
    await m.locator(`.tl-option:nth-of-type(${opt + 1})`).click();
    await m.locator('button[type="submit"]').click();
    await m.locator('#q-feedback').waitFor();
    await m.locator('#q-next').click();
    if (!last) await m.locator('#q-legend').waitFor();
  }

  try {
    for (const quirk of ['slow-commit', 'popup', 'frameset', 'suspend255']) {
      console.log(`Quirk: ${quirk}`);
      const h = await harnessFor(quirk);
      await h.page.evaluate(() => window.harness.reset());

      // Launch 1: halfway through the inbox, then quit
      let m = await launch(h, quirk);
      eq(await m.evaluate(() => window.Tracker.mode), 'lms', `${quirk}: the module finds the LMS API`);
      await m.locator('#intro-start').click();
      for (let i = 0; i < 5; i++) await m.locator('#story-next').click();
      for (let i = 0; i < 5; i++) await m.locator('#tell-next').click();
      await m.locator('#mail-list').waitFor();
      for (let i = 0; i < 4; i++) await answerEmail(m, i, EMAILS[i].phish ? 'r' : 's');
      await exitModule(h);
      let rec = await record(h);
      eq([rec.entry, rec.lesson_status], ['resume', 'incomplete'], `${quirk}: quitting halfway leaves the attempt resumable`);

      // Launch 2: resume, then pass and finish
      m = await launch(h, quirk);
      await m.locator('#resume-note').waitFor();
      eq((await m.locator('#inbox-progress').textContent()).trim(), '4 of 8 answered · 4 correct', `${quirk}: resumes in the inbox with all 4 answers`);
      for (let i = 4; i < EMAILS.length; i++) await answerEmail(m, i, EMAILS[i].phish ? 'r' : 's');
      await m.locator('#inbox-next').click();
      await m.locator('#q-legend').waitFor();
      for (let q = 0; q < QUIZ.length; q++) await answerQuestion(m, QUIZ[q].correct, q === QUIZ.length - 1);
      await m.locator('#finish-btn').click();
      await m.locator('#done-note').waitFor();
      if (quirk === 'popup') { await m.close(); await h.page.waitForFunction(() => window.harness.exited >= 2); }
      else await exitModule(h);

      rec = await record(h);
      const all = await log(h);
      eq([rec.lesson_status, rec.score.raw], ['passed', '100'], `${quirk}: LMS record shows passed, score 100`);
      ok(/^\d{4}:\d{2}:\d{2}\.\d{2}$/.test(rec.total_time) && rec.total_time !== '0000:00:00.00', `${quirk}: total_time recorded (${rec.total_time})`);
      eq(all.filter(c => c.err !== '0'), [], `${quirk}: no SCORM errors`);
      eq(all.filter(c => c.fn === 'LMSFinish').length, 2, `${quirk}: LMSFinish once per session`);
      const sd = all.filter(c => c.fn === 'LMSSetValue' && c.args[0] === 'cmi.suspend_data').map(c => c.args[1]);
      ok(sd.length > 0 && sd.every(v => v.length <= 255), `${quirk}: every suspend_data fits in 255 characters (longest ${Math.max(...sd.map(v => v.length))})`);
      if (quirk === 'suspend255') {
        ok(!all.some(c => c.fn === 'note' && /cut to 255/.test(c.note)), 'suspend255: the LMS never had to cut the bookmark');
      }
      if (quirk === 'slow-commit') {
        const commits = all.filter(c => c.fn === 'LMSCommit').length;
        ok(commits <= 16, `slow-commit: only ${commits} commits across 2 sessions and about 40 clicks, so the learner rarely waits`);
      }
      if (quirk === 'frameset') ok(all.some(c => c.fn === 'LMSInitialize' && c.ret === 'true'), 'frameset: the API is found two windows up');
      await h.context.close();
    }

    /* A damaged bookmark falls back to lesson_location */
    console.log('Damaged bookmark');
    const h = await harnessFor('suspend255');
    await h.page.evaluate(() => window.harness.reset());
    await h.page.evaluate(() => window.harness.setRecord({ entry: 'resume', lesson_status: 'incomplete', lesson_location: 'tells-3', suspend_data: '2~1~1~1~4~2~srrs~2a' }));
    const m = await launch(h, 'suspend255');
    await m.locator('#sec-tells').waitFor();
    ok(await m.locator('#sec-tells').isVisible(), 'A cut-off suspend_data falls back to lesson_location: the module opens on the tells');
    eq(await m.evaluate(() => [...document.querySelectorAll('.stp-tell')].findIndex(t => !t.hidden) + 1), 3, 'It reopens on tell 3, the place in lesson_location');
    eq(await m.evaluate(() => document.querySelectorAll('.stp-tellnav__btn')[2].getAttribute('aria-current')), 'true', 'The tell menu marks tell 3 as current');
    await exitModule(h);
    eq((await log(h)).filter(c => c.err !== '0'), [], 'No SCORM errors after the fallback');
    await h.context.close();

    eq(pageErrors, [], 'No JavaScript errors in any quirk mode');
    console.log(`\nAll ${passed} quirk checks passed.`);
  } catch (e) {
    console.error('\nFAIL ' + e.message);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
