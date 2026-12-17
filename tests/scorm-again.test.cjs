#!/usr/bin/env node
/*
  Second, independent SCORM 1.2 check: the module run against scorm-again
  (vendor/scorm-again, MIT), an open-source runtime many LMSs build on.

    node tests/scorm-again.test.cjs

  Launch 1 quits halfway, launch 2 resumes, fails once, retakes, passes and
  finishes, launch 3 reopens. Checks scorm-again's error code after every
  call and the data scorm-again would send to an LMS server.
*/
const assert = require('assert');
const { chromium } = require('playwright');
const { start } = require('../scripts/serve.cjs');
const { EMAILS, QUIZ } = (() => {
  const vm = require('vm'); const ctx = { window: {} };
  vm.runInNewContext(require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'content.js'), 'utf8'), ctx);
  return ctx.window.CONTENT;
})();

const TIMESPAN = /^\d{2,4}:\d{2}:\d{2}(\.\d{1,2})?$/;
let passed = 0;
function ok(cond, msg) { assert.ok(cond, msg); passed++; console.log('  ok   ' + msg); }
function eq(a, b, msg) { assert.deepStrictEqual(a, b, msg + ` (got ${JSON.stringify(a)})`); passed++; console.log('  ok   ' + msg); }

(async () => {
  const server = await start(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(e.message));

  const f = () => page.frameLocator('#module-frame');
  const log = () => page.evaluate(() => window.harness.log.map(e => ({ fn: e.fn, args: e.args, ret: e.ret, err: e.err, note: e.note })));
  const record = () => page.evaluate(() => JSON.parse(JSON.stringify(window.harness.record)));
  const inits = async () => (await log()).filter(c => c.fn === 'LMSInitialize').length;
  async function launch() {
    const n = await inits();
    await page.click('#btn-launch');
    await page.waitForFunction(n => window.harness.log.filter(e => e.fn === 'LMSInitialize').length > n, n);
  }
  async function exitModule() {
    const n = await page.evaluate(() => window.harness.exited);
    await page.click('#btn-exit');
    await page.waitForFunction(n => window.harness.exited > n, n);
  }
  async function answerEmail(i, choice) {
    if (await f().locator('.mail__back').isVisible().catch(() => false)) await f().locator('.mail__back').click();
    await f().locator(`[data-email="${i}"]`).click();
    await f().locator(`[data-answer="${choice}"]`).click();
    await f().locator('.mail__feedback').waitFor();
  }
  async function answerQuestion(opt, last) {
    await f().locator(`.tl-option:nth-of-type(${opt + 1})`).click();
    await f().locator('button[type="submit"]').click();
    await f().locator('#q-feedback').waitFor();
    await f().locator('#q-next').click();
    if (!last) await f().locator('#q-legend').waitFor();
  }

  try {
    await page.goto(`${base}/harness/scorm-again.html?autolaunch=0`);
    await page.evaluate(() => window.harness.ready);
    await page.evaluate(() => window.harness.reset());
    ok(await page.evaluate(() => typeof window.Scorm12API === 'function'), 'scorm-again loaded from vendor/');

    console.log('Launch 1: start, quit halfway');
    await launch();
    await f().locator('#intro-start').click();
    for (let i = 0; i < 5; i++) await f().locator('#story-next').click();
    for (let i = 0; i < 5; i++) await f().locator('#tell-next').click();
    await f().locator('#mail-list').waitFor();
    for (let i = 0; i < 4; i++) await answerEmail(i, EMAILS[i].phish ? 'r' : 's');
    await exitModule();
    let rec = await record();
    eq(rec.lesson_status, 'incomplete', 'scorm-again: lesson_status incomplete after quitting');
    eq(rec.exit, 'suspend', 'scorm-again: exit suspend');
    eq(rec.entry, 'resume', 'Next launch is a resume');
    ok(TIMESPAN.test(rec.session_time), `scorm-again accepted session_time (${rec.session_time})`);
    ok(rec.suspend_data.startsWith('2~1~2~') && rec.suspend_data.length <= 255, `suspend_data saved, on the inbox (${rec.suspend_data})`);
    eq(rec.lesson_location, 'inbox-' + EMAILS[3].id, 'lesson_location saved');

    console.log('Launch 2: resume, fail, retake, pass, finish');
    await launch();
    await f().locator('#resume-note').waitFor();
    eq((await f().locator('#inbox-progress').textContent()).trim(), '4 of 8 answered · 4 correct', 'Resumes with the 4 answers from launch 1');
    for (let i = 4; i < EMAILS.length; i++) await answerEmail(i, EMAILS[i].phish ? 'r' : 's');
    await f().locator('#inbox-next').click();
    await f().locator('#q-legend').waitFor();
    for (let q = 0; q < QUIZ.length; q++) await answerQuestion(q === 0 || q === 3 ? (QUIZ[q].correct + 1) % 4 : QUIZ[q].correct, q === QUIZ.length - 1);
    await f().locator('#retake-btn').waitFor();
    eq(await page.evaluate(() => window.harness.api.LMSGetValue('cmi.core.lesson_status')), 'failed', 'scorm-again holds lesson_status failed after 67%');
    await f().locator('#retake-btn').click();
    for (let q = 0; q < QUIZ.length; q++) await answerQuestion(QUIZ[q].correct, q === QUIZ.length - 1);
    await f().locator('#finish-btn').click();
    await f().locator('#done-note').waitFor();
    rec = await record();
    eq(rec.lesson_status, 'passed', 'scorm-again record: passed');
    eq([rec.score.raw, rec.score.min, rec.score.max], ['100', '0', '100'], 'scorm-again record: score 100 of 0-100');
    eq(rec.exit, '', 'scorm-again record: normal exit');
    eq(rec.entry, '', 'Next launch starts a fresh entry ("")');
    eq(rec.interactions.length, 12, 'scorm-again record: 12 interactions');
    ok(rec.interactions.every(it => it.id && it.type === 'choice' && /^(correct|wrong)$/.test(it.result) && TIMESPAN.test(it.latency)),
      'Every interaction scorm-again kept has an id, type, result and latency');
    eq(rec.interactions.filter(it => it.result === 'wrong').map(it => it.id), ['q1-sender', 'q4-attachment'], 'The 2 wrong answers on attempt 1 are recorded as wrong');
    ok(TIMESPAN.test(rec.total_time) && rec.total_time !== '0000:00:00.00', `scorm-again added both sessions to total_time (${rec.total_time})`);
    await exitModule();

    console.log('Launch 3: reopen');
    await launch();
    await f().locator('#result-title').waitFor();
    ok(/finished Spot the Phish/.test(await f().locator('#result-title').textContent()), 'Reopening shows the finished screen');
    await exitModule();
    eq((await record()).lesson_status, 'passed', 'Still passed after reopening');

    const all = await log();
    eq(all.filter(c => c.err !== '0'), [], 'scorm-again reported no errors on any call in 3 sessions');
    ok(all.filter(c => c.fn === 'LMSSetValue').every(c => c.ret === 'true'), `All ${all.filter(c => c.fn === 'LMSSetValue').length} LMSSetValue calls returned true`);
    eq(all.filter(c => c.fn === 'LMSFinish').length, 3, 'LMSFinish once per session');
    eq(pageErrors, [], 'No JavaScript errors');
    console.log(`\nAll ${passed} scorm-again checks passed.`);
  } catch (e) {
    console.error('\nFAIL ' + e.message);
    try { console.error(JSON.stringify(await page.evaluate(() => window.harness.errors()), null, 1)); } catch (_) {}
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
