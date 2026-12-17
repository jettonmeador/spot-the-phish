#!/usr/bin/env node
/*
  End-to-end SCORM 1.2 test, run through the local test harness.

    node tests/scorm.test.cjs

  Launch 1: start fresh on the opening screen, work through the story and
            tells, answer 4 of the
            8 inbox emails, then quit halfway (the harness closes the module).
  Launch 2: resume in the same spot, finish the inbox, fail the check once
            (67%), retake and pass (100%), press Finish.
  Launch 3: open the finished module again and make sure nothing is undone.

  It checks every value the module sends: each LMSSetValue key and value,
  the call order, session_time format, suspend_data, interactions, and
  that the strict harness logged no SCORM errors at all.
*/
const assert = require('assert');
const { chromium } = require('playwright');
const { start } = require('../scripts/serve.cjs');
const { EMAILS, QUIZ } = loadContent();

function loadContent() {
  const vm = require('vm');
  const ctx = { window: {} };
  vm.runInNewContext(require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'content.js'), 'utf8'), ctx);
  return ctx.window.CONTENT;
}

// The compact bookmark (see js/app.js): 2~in~sec~max~st~tl~em~op~cur~q~qi~qr~att~sc~done
function parseBookmark(str) {
  const p = str.split('~');
  assert.strictEqual(p.length, 15, 'bookmark has 15 fields: ' + str);
  return { v: p[0], in: p[1], sec: +p[2], max: +p[3], st: +p[4], tl: +p[5], em: p[6], op: p[7], cur: p[8], q: p[9], qi: +p[10], qr: +p[11], att: p[12], sc: p[13], done: p[14] };
}
const TIMESPAN = /^\d{2,4}:\d{2}:\d{2}(\.\d{1,2})?$/;
const TIME = /^\d{2}:\d{2}:\d{2}$/;
let passed = 0;
function ok(cond, msg) { assert.ok(cond, msg); passed++; console.log('  ok   ' + msg); }
function eq(a, b, msg) { assert.deepStrictEqual(a, b, msg + ` (got ${JSON.stringify(a)})`); passed++; console.log('  ok   ' + msg); }

(async () => {
  const server = await start(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') pageErrors.push(m.text()); });

  const log = () => page.evaluate(() => window.harness.log.map(e => ({ fn: e.fn, args: e.args, ret: e.ret, err: e.err, note: e.note })));
  const record = () => page.evaluate(() => JSON.parse(JSON.stringify(window.harness.record)));
  const frame = () => page.frameLocator('#module-frame');
  const sessionCalls = (all, launchNo) => {
    // Calls from the Nth LMSInitialize up to (and including) the next LMSFinish
    let n = 0, out = null;
    for (const c of all) {
      if (c.fn === 'LMSInitialize') { n++; if (n === launchNo) out = []; }
      if (out && n === launchNo) out.push(c);
      if (out && c.fn === 'LMSFinish') break;
    }
    return out || [];
  };
  const sets = calls => calls.filter(c => c.fn === 'LMSSetValue').map(c => [c.args[0], c.args[1]]);
  const lastSet = (calls, key) => { const s = sets(calls).filter(s => s[0] === key); return s.length ? s[s.length - 1][1] : undefined; };
  const exitModule = async () => {
    const before = await page.evaluate(() => window.harness.exited);
    await page.click('#btn-exit');
    await page.waitForFunction(n => window.harness.exited > n, before);
  };
  const answerEmail = async (i, choice) => {
    const f = frame();
    // In a narrow frame the inbox works like a phone app: go back to the list first
    if (await f.locator('.mail__back').isVisible().catch(() => false)) await f.locator('.mail__back').click();
    await f.locator(`[data-email="${i}"]`).click();
    await f.locator(`[data-answer="${choice}"]`).click();
    await f.locator('.mail__feedback').waitFor();
  };
  const answerQuestion = async (q, optionIndex, last) => {
    const f = frame();
    await f.locator(`.tl-option:nth-of-type(${optionIndex + 1})`).click();
    await f.locator('button[type="submit"]').click();
    await f.locator('#q-feedback').waitFor();
    await f.locator('#q-next').click();
    if (!last) await f.locator('#q-legend').waitFor();
  };

  try {
    /* ================= Launch 1: start, then quit halfway ================= */
    console.log('Launch 1: fresh start, quit halfway through the inbox');
    await page.goto(`${base}/harness/index.html`);
    await page.evaluate(() => window.harness.ready);
    await frame().locator('#intro-start').waitFor();
    ok(await frame().locator('#sec-intro').isVisible(), 'First launch opens on the opening screen');
    await frame().locator('#intro-start').click();
    await frame().locator('#story-next').waitFor();

    let all = await log();
    let s1 = sessionCalls(all, 1);
    eq(s1[0].fn + ' ' + s1[0].ret, 'LMSInitialize true', 'LMSInitialize("") is the first call and succeeds');
    ok(all.some(c => c.fn === 'note' && /masteryscore is 80/.test(c.note)), 'Harness read adlcp:masteryscore 80 from imsmanifest.xml');
    eq(s1.find(c => c.args[0] === 'cmi.core.entry').ret, 'ab-initio', 'cmi.core.entry is ab-initio on first launch');
    eq(lastSet(s1, 'cmi.core.lesson_status'), 'incomplete', 'lesson_status set to incomplete on first launch');
    eq(lastSet(s1, 'cmi.core.score.min'), '0', 'score.min set to 0');
    eq(lastSet(s1, 'cmi.core.score.max'), '100', 'score.max set to 100');
    eq(lastSet(s1, 'cmi.core.exit'), 'suspend', 'exit set to suspend so a learner who leaves can come back');
    ok(await frame().locator('#preview-bar').isHidden(), 'Preview bar is hidden inside an LMS');
    ok(!(await frame().locator('#footer-text').textContent()).includes('managers'), 'The guide for managers is not linked inside an LMS');
    eq(await frame().locator('#preview-credit').count(), 0, 'No preview credit line inside an LMS');

    for (let i = 0; i < 5; i++) await frame().locator('#story-next').click();
    eq((await log()).filter(c => c.args && c.args[0] === 'cmi.core.lesson_location').pop().args[1], 'tells-1', 'lesson_location tracks the tells (tells-1)');
    for (let i = 0; i < 5; i++) await frame().locator('#tell-next').click();
    await frame().locator('#mail-list').waitFor();
    const half = EMAILS.slice(0, 4);
    for (let i = 0; i < half.length; i++) await answerEmail(i, half[i].phish ? 'r' : 's');
    eq((await frame().locator('#inbox-progress').textContent()).trim(), '4 of 8 answered · 4 correct', 'Inbox shows 4 of 8 answered');

    await exitModule();
    all = await log();
    s1 = sessionCalls(all, 1);
    const tail = s1.slice(-3).map(c => c.fn + (c.args[0] ? ' ' + c.args[0] : ''));
    eq(tail, ['LMSSetValue cmi.core.session_time', 'LMSCommit', 'LMSFinish'],
      'On quitting: session_time, one commit, then LMSFinish (the bookmark was already sent)');
    const commits1 = s1.filter(c => c.fn === 'LMSCommit').length;
    const clicks1 = 1 + 5 + 5 + 4 * 2;
    ok(commits1 <= 8, `Commits are batched: ${commits1} LMSCommit calls for about ${clicks1} clicks`);
    const sdSets = sets(s1).filter(x => x[0] === 'cmi.suspend_data').map(x => x[1]);
    eq(new Set(sdSets).size, sdSets.length, 'suspend_data is only sent when it changes');
    ok(TIMESPAN.test(lastSet(s1, 'cmi.core.session_time')), `session_time is a CMITimespan (${lastSet(s1, 'cmi.core.session_time')})`);
    eq(lastSet(s1, 'cmi.core.lesson_location'), 'inbox-' + EMAILS[3].id, 'lesson_location is the open email');
    const sd1 = parseBookmark(lastSet(s1, 'cmi.suspend_data'));
    eq(sd1.v, '2', 'suspend_data: compact bookmark, version 2');
    eq(sd1.sec, 2, 'suspend_data: on part 3 (inbox)');
    eq(sd1.em, 'srrs----', 'suspend_data: 4 inbox answers saved (s = safe, r = reported)');
    ok(lastSet(s1, 'cmi.suspend_data').length <= 64, `suspend_data is compact enough for an LMS that keeps only 255 characters (${lastSet(s1, 'cmi.suspend_data').length} characters)`);
    ok(sdSets.every(x => x.length <= 255), 'Every suspend_data sent was 255 characters or fewer');
    let rec = await record();
    eq(rec.entry, 'resume', 'LMS will relaunch with entry = resume');
    eq(rec.lesson_status, 'incomplete', 'lesson_status still incomplete after quitting');
    eq(rec.score.raw, '', 'No score yet');
    ok(rec.total_time !== '0000:00:00.00', `total_time accumulated (${rec.total_time})`);

    /* ================= Launch 2: resume, fail, retake, pass ================= */
    console.log('Launch 2: resume, fail the check once, retake and pass');
    await page.click('#btn-launch');
    await frame().locator('#resume-note').waitFor();
    all = await log();
    let s2 = sessionCalls(all, 2);
    eq(s2.find(c => c.args[0] === 'cmi.core.entry').ret, 'resume', 'cmi.core.entry is resume on relaunch');
    eq(s2.find(c => c.args[0] === 'cmi.suspend_data' && c.fn === 'LMSGetValue').ret, lastSet(s1, 'cmi.suspend_data'), 'suspend_data comes back exactly as sent');
    ok(!sets(s2).some(s => s[0] === 'cmi.core.lesson_status'), 'Resuming does not reset lesson_status');
    ok(await frame().locator('#sec-inbox').isVisible(), 'Module reopens on the practice inbox');
    ok(/Welcome back, Sam/.test(await frame().locator('#resume-text').textContent()), 'Resume note greets the learner by first name');
    eq((await frame().locator('#inbox-progress').textContent()).trim(), '4 of 8 answered · 4 correct', 'Earlier inbox answers are restored');
    eq(await frame().locator('#msg-subject').textContent(), EMAILS[3].subject, 'The email that was open is open again');
    ok(await frame().locator('#inbox-next').isDisabled(), 'Check stays locked until all 8 emails are answered');

    for (let i = 4; i < EMAILS.length; i++) await answerEmail(i, EMAILS[i].phish ? 'r' : 's');
    await frame().locator('#inbox-next').click();
    await frame().locator('#q-legend').waitFor();

    // Attempt 1: wrong on questions 1 and 4 -> 4 of 6 = 67% -> failed
    const wrongOn = new Set([0, 3]);
    for (let q = 0; q < QUIZ.length; q++) await answerQuestion(q, wrongOn.has(q) ? (QUIZ[q].correct + 1) % 4 : QUIZ[q].correct, q === QUIZ.length - 1);
    await frame().locator('#result-title').waitFor();
    all = await log();
    s2 = sessionCalls(all, 2);
    eq(lastSet(s2, 'cmi.core.score.raw'), '67', 'Attempt 1: score.raw 67');
    eq(lastSet(s2, 'cmi.core.lesson_status'), 'failed', 'Attempt 1: lesson_status failed (below 80)');
    ok(s2[s2.length - 1].fn === 'LMSCommit', 'Result is committed straight away');
    ok(/Not quite there yet/.test(await frame().locator('#result-title').textContent()), 'Result screen says Not quite there yet');

    await frame().locator('#retake-btn').click();
    for (let q = 0; q < QUIZ.length; q++) await answerQuestion(q, QUIZ[q].correct, q === QUIZ.length - 1);
    await frame().locator('#result-title').waitFor();
    all = await log();
    s2 = sessionCalls(all, 2);
    eq(lastSet(s2, 'cmi.core.score.raw'), '100', 'Attempt 2: score.raw 100');
    eq(lastSet(s2, 'cmi.core.lesson_status'), 'passed', 'Attempt 2: lesson_status passed');

    // Interactions: 12 (6 per attempt), indexed in order, every field valid
    const iSets = sets(s2).filter(s => s[0].startsWith('cmi.interactions.'));
    const byIndex = {};
    for (const [k, v] of iSets) { const m = /^cmi\.interactions\.(\d+)\.(.+)$/.exec(k); (byIndex[m[1]] = byIndex[m[1]] || {})[m[2]] = v; }
    eq(Object.keys(byIndex).map(Number), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], '12 interactions recorded, indexes 0-11 in order');
    for (const [n, it] of Object.entries(byIndex)) {
      const q = QUIZ[n % 6];
      const firstTry = n < 6;
      const right = !(firstTry && wrongOn.has(n % 6));
      assert.strictEqual(it.id, q.id); assert.strictEqual(it.type, 'choice');
      assert.strictEqual(it['correct_responses.0.pattern'], 'abcd'[q.correct]);
      assert.strictEqual(it.result, right ? 'correct' : 'wrong');
      assert.strictEqual(it.student_response, right ? 'abcd'[q.correct] : 'abcd'[(q.correct + 1) % 4]);
      assert.strictEqual(it.weighting, '1');
      assert.ok(TIMESPAN.test(it.latency), 'latency ' + it.latency);
      assert.ok(TIME.test(it.time), 'time ' + it.time);
    }
    ok(true, 'Every interaction has a valid id, type, response, correct pattern, result, weighting, latency and time');

    await frame().locator('#finish-btn').click();
    await frame().locator('#done-note').waitFor();
    all = await log();
    s2 = sessionCalls(all, 2);
    const finishTail = s2.slice(-5).map(c => c.fn + (c.args[0] ? ' ' + c.args[0] + '=' + c.args[1] : ''));
    ok(finishTail[finishTail.length - 1] === 'LMSFinish', 'Finish ends with LMSFinish');
    eq(lastSet(s2, 'cmi.core.exit'), '', 'Finish sets exit to "" (a normal exit, not suspend)');
    ok(TIMESPAN.test(lastSet(s2, 'cmi.core.session_time')), `session_time sent (${lastSet(s2, 'cmi.core.session_time')})`);
    eq(s2.filter(c => c.fn === 'LMSFinish').length, 1, 'LMSFinish called exactly once');
    await exitModule();
    const afterFinish = (await log()).slice(all.length).filter(c => c.fn !== 'note');
    eq(afterFinish.length, 0, 'Closing after Finish sends nothing more (no calls after LMSFinish)');

    rec = await record();
    eq(rec.lesson_status, 'passed', 'LMS record: lesson_status passed');
    eq(rec.score.raw, '100', 'LMS record: score.raw 100');
    eq([rec.score.min, rec.score.max], ['0', '100'], 'LMS record: score.min 0, score.max 100');
    eq(rec.entry, '', 'LMS record: next entry is "" (attempt complete)');
    eq(rec.interactions.length, 12, 'LMS record: 12 interactions kept');
    const secs = t => { const p = t.split(':'); return +p[0] * 3600 + +p[1] * 60 + parseFloat(p[2]); };
    const sessionTimes = all.filter(c => c.fn === 'LMSSetValue' && c.args[0] === 'cmi.core.session_time').map(c => secs(c.args[1]));
    ok(Math.abs(secs(rec.total_time) - sessionTimes.reduce((a, b) => a + b, 0)) < 0.05, `total_time is the sum of both sessions (${rec.total_time})`);

    /* ================= Launch 3: reopen after finishing ================= */
    console.log('Launch 3: reopen after finishing');
    await page.click('#btn-launch');
    await frame().locator('#result-title').waitFor();
    all = await log();
    const s3 = sessionCalls(all, 3);
    ok(!sets(s3).some(s => s[0] === 'cmi.core.lesson_status'), 'Reopening a passed module never downgrades lesson_status');
    ok(/finished Spot the Phish/.test(await frame().locator('#result-title').textContent()), 'Reopening shows the finished screen');
    ok(/Passed/.test(await frame().locator('.stp-score').textContent()), 'The finished screen shows the result: Passed');
    ok(/100%/.test(await frame().locator('.stp-score').textContent()), 'The finished screen shows the score: 100%');
    ok(await frame().locator('.stp-card-print').isVisible(), 'The printable summary card is on the finished screen');
    await exitModule();
    eq((await record()).lesson_status, 'passed', 'Still passed after a third session');

    /* ================= Whole run ================= */
    all = await log();
    const errors = all.filter(c => c.err !== '0');
    eq(errors, [], 'The strict harness logged no SCORM errors in any of the 3 sessions');
    ok(all.filter(c => c.fn === 'LMSSetValue').every(c => c.ret === 'true'), `All ${all.filter(c => c.fn === 'LMSSetValue').length} LMSSetValue calls returned true`);
    eq(all.filter(c => c.fn === 'LMSInitialize').length, 3, '3 sessions, 3 LMSInitialize calls');
    eq(all.filter(c => c.fn === 'LMSFinish').length, 3, '3 sessions, 3 LMSFinish calls');
    eq(pageErrors, [], 'No JavaScript errors in the harness or the module');

    /* ================= Preview mode (no LMS) ================= */
    console.log('Preview mode: no LMS, bookmark kept in the browser');
    const pv = await context.newPage();
    pv.on('pageerror', e => pageErrors.push(e.message));
    await pv.goto(`${base}/index.html`);
    ok(await pv.locator('#preview-bar').isVisible(), 'Opened on its own, the module shows the Preview mode bar');
    eq(await pv.evaluate(() => window.Tracker.mode), 'preview', 'Tracker is in preview mode');
    ok(await pv.locator('#footer-text a[href="manager.html"]').isVisible(), 'The preview footer links the guide for managers');
    ok(/Tideline Learning Studio/.test(await pv.locator('#preview-credit').textContent()), 'The preview footer credits Tideline Learning Studio');
    eq(await pv.locator('meta[name="robots"]').getAttribute('content'), 'noindex, nofollow', 'The preview page asks search engines not to index it');
    eq(await pv.locator('meta[property="og:image"]').getAttribute('content'), 'https://jettonmeador.github.io/spot-the-phish/assets/share.png', 'The preview page has an Open Graph share image');
    ok(await pv.locator('meta[property="og:title"]').count() === 1 && await pv.locator('meta[property="og:description"]').count() === 1, 'The preview page has an Open Graph title and description');
    await pv.click('#intro-start');
    for (let i = 0; i < 3; i++) await pv.click('#story-next');
    await pv.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await pv.reload();
    eq((await pv.locator('#story-count').textContent()).trim(), 'Scene 4 of 5', 'Preview remembers the place after a reload');
    ok(await pv.locator('#resume-note').isVisible(), 'Preview shows the welcome-back note');
    eq(await pv.evaluate(() => window.scrollY), 0, 'Coming back opens at the top, where the welcome-back note is, not where the page was scrolled');
    await pv.click('#story-next');
    ok(await pv.locator('#resume-note').isHidden(), 'The welcome-back note goes once the learner moves on, so it never goes stale');
    await Promise.all([pv.waitForEvent('load'), pv.click('#preview-reset')]);
    ok(await pv.locator('#sec-intro').isVisible(), 'Start over clears the preview bookmark and shows the opening screen');
    eq(pageErrors, [], 'No JavaScript errors in preview mode');

    console.log(`\nAll ${passed} SCORM checks passed.`);
  } catch (e) {
    console.error('\nFAIL ' + e.message);
    try {
      const errs = await page.evaluate(() => window.harness.errors());
      if (errs.length) console.error('Harness errors:', JSON.stringify(errs, null, 2));
    } catch (_) { /* ignore */ }
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
