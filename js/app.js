/* =====================================================================
   Spot the Phish · Module behaviour
   ---------------------------------------------------------------------
   An opening screen, then four parts, unlocked in order. Everything the
   learner has done lives in one small state object, saved as a short
   string in cmi.suspend_data (LMS) or localStorage (preview), so leaving
   and coming back lands in the same place.
   ===================================================================== */
(function () {
  'use strict';

  var C = window.CONTENT;
  var T = window.Tracker;
  var SECTIONS = ['story', 'tells', 'inbox', 'check'];
  var SCENES = 5, TELL_COUNT = 5, EMAIL_COUNT = C.EMAILS.length, Q_COUNT = C.QUIZ.length;
  var LETTERS = 'ABCD';

  function $(id) { return document.getElementById(id); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function repeat(ch, n) { return new Array(n + 1).join(ch); }

  /* ---------- State ---------- */
  function freshState() {
    return {
      v: 2,
      in: 0,                          // 1 once the learner has left the opening screen
      sec: 0,                         // Current part (0-3)
      max: 0,                         // Furthest part unlocked
      st: 0,                          // Story scene
      tl: 0,                          // Tell
      em: repeat('.', EMAIL_COUNT),   // Per email: . unanswered, r reported, s marked safe
      op: repeat('0', EMAIL_COUNT),   // Per email: 1 once opened (read)
      cur: -1,                        // Open email
      q: repeat('.', Q_COUNT),        // Per question: chosen option index, or .
      qi: 0,                          // Current question
      qr: 0,                          // 1 when the result screen is showing
      att: 1,                         // Check attempt number
      sc: -1,                         // Last score (0-100), -1 if none
      done: 0                         // 1 once the learner pressed Finish
    };
  }

  /* ---------- Bookmark: the state as a short string ----------
     Format "2" then fields joined by "~", about 50 characters at most:
       2~in~sec~max~st~tl~em~op~cur~q~qi~qr~att~sc~done
     em uses r/s/-, op is a 2-digit hex bitmask, q uses 0-3/-, cur and sc
     use x for "none". Short enough for an LMS that keeps only 255
     characters of cmi.suspend_data. */
  function encode(s) {
    var op = 0;
    for (var i = 0; i < EMAIL_COUNT; i++) if (s.op.charAt(i) === '1') op |= (1 << i);
    return ['2', s.in, s.sec, s.max, s.st, s.tl, s.em.replace(/\./g, '-'), ('0' + op.toString(16)).slice(-2),
      s.cur < 0 ? 'x' : s.cur, s.q.replace(/\./g, '-'), s.qi, s.qr, s.att.toString(36), s.sc < 0 ? 'x' : s.sc, s.done].join('~');
  }
  var BOOKMARK = new RegExp('^2~([01])~([0-3])~([0-3])~([0-4])~([0-4])~([rs-]{' + EMAIL_COUNT + '})~([0-9a-f]{2})~(x|[0-' + (EMAIL_COUNT - 1) + '])~([0-3-]{' + Q_COUNT + '})~([0-' + (Q_COUNT - 1) + '])~([01])~([0-9a-z]{1,4})~(x|100|[1-9]?[0-9])~([01])$');
  function decode(str) {
    if (!str) return null;
    var m = BOOKMARK.exec(str);
    if (m) {
      var op = parseInt(m[7], 16), ops = '';
      for (var i = 0; i < EMAIL_COUNT; i++) ops += (op & (1 << i)) ? '1' : '0';
      var s = {
        v: 2, in: +m[1], sec: +m[2], max: +m[3], st: +m[4], tl: +m[5], em: m[6].replace(/-/g, '.'), op: ops,
        cur: m[8] === 'x' ? -1 : +m[8], q: m[9].replace(/-/g, '.'), qi: +m[10], qr: +m[11], att: Math.max(1, parseInt(m[12], 36)),
        sc: m[13] === 'x' ? -1 : +m[13], done: +m[14]
      };
      return s.sec <= s.max ? s : null;
    }
    // Milestone 1 saved JSON: carry those learners over
    try {
      var j = JSON.parse(str);
      if (j && j.v === 1 && typeof j.em === 'string' && j.em.length === EMAIL_COUNT && typeof j.q === 'string' && j.q.length === Q_COUNT) {
        var f = freshState();
        Object.keys(f).forEach(function (k) { if (k !== 'v' && typeof j[k] === typeof f[k]) f[k] = j[k]; });
        f.in = 1;
        return f;
      }
    } catch (e) { /* Not JSON: fall through */ }
    return null;
  }
  /* If the bookmark is lost or damaged (an LMS that mangles suspend_data),
     lesson_location still says which part the learner reached. */
  function fromLocation(loc) {
    var m = /^(story|tells|inbox|check)/.exec(loc || '');
    if (!m) return null;
    var f = freshState();
    f.in = 1;
    f.sec = f.max = ['story', 'tells', 'inbox', 'check'].indexOf(m[1]);
    // Inbox answers and check answers can't be rebuilt from a location, so start those parts afresh
    if (f.sec === 3) { f.sec = f.max = 2; }
    var n = /-(\d)$/.exec(loc);
    if (n && f.sec === 0) f.st = Math.min(SCENES, +n[1]) - 1;
    if (n && f.sec === 1) f.tl = Math.min(TELL_COUNT, +n[1]) - 1;
    return f;
  }

  var state = freshState();
  var boot = T.init();
  var resumed = false;
  var restored = decode(boot.state) || fromLocation(boot.location);
  // Reopen at the top, where the welcome-back note is, not wherever the browser last scrolled to
  try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch (e) { /* ignore */ }
  if (restored) { state = restored; resumed = true; }

  function bookmark() {
    if (!state.in) return 'start';
    if (state.sec === 0) return 'story-' + (state.st + 1);
    if (state.sec === 1) return 'tells-' + (state.tl + 1);
    if (state.sec === 2) return 'inbox' + (state.cur >= 0 ? '-' + C.EMAILS[state.cur].id : '');
    return state.qr ? 'check-result' : 'check-' + (state.qi + 1);
  }
  /* Routine saves are batched; pass true at milestones to commit straight away */
  var booted = false;
  function save(urgent) {
    T.save(encode(state), bookmark(), { urgent: !!urgent });
    renderProgressBar();
    if (booted) hideResume(); // The welcome-back note goes once the learner moves on, so it never goes stale
  }
  window.STP = { encode: encode, decode: decode, fromLocation: fromLocation }; // For tests

  /* ---------- Navigation between parts ---------- */
  var stepButtons = $$('.stp-step');
  var sections = $$('.stp-section');
  var CHECK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var LOCK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5.5" y="10.5" width="13" height="9.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8.5 10.5V8a3.5 3.5 0 017 0v2.5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';

  function partDone(i) {
    if (i < 3) return state.max > i;
    return state.sc >= T.passMark;
  }
  function renderSteps() {
    stepButtons.forEach(function (b, i) {
      var locked = i > state.max;
      var done = partDone(i);
      b.disabled = locked;
      if (state.in && i === state.sec) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      b.classList.toggle('is-done', done && !locked);
      b.classList.toggle('is-locked', locked);
      var num = b.querySelector('.stp-step__num');
      num.innerHTML = locked ? LOCK_ICON : done ? CHECK_ICON : String(i + 1);
      b.querySelector('.stp-step__state').textContent = locked ? ', locked' : done ? ', done' : '';
    });
  }

  function showSection(i, opts) {
    state.in = 1;
    $('sec-intro').hidden = true;
    state.sec = i;
    if (i > state.max) state.max = i;
    sections.forEach(function (s, n) { s.hidden = n !== i; });
    renderSteps();
    if (i === 0) showScene(state.st, { focus: false });
    if (i === 1) showTell(state.tl, { focus: false });
    if (i === 2) renderInbox();
    if (i === 3) renderCheck();
    save(true);
    if (!opts || opts.focus !== false) {
      window.scrollTo(0, 0);
      var h = sections[i].querySelector('.stp-focus-target');
      if (h && !h.offsetParent) h = $('result-title'); // On the result screen the part heading is hidden
      if (h) h.focus({ preventScroll: true });
    }
  }
  stepButtons.forEach(function (b, i) {
    b.addEventListener('click', function () { if (i <= state.max) { hideResume(); showSection(i); } });
  });

  /* ---------- Progress across the 4 parts ---------- */
  var PART_MINUTES = [2, 2, 4, 2];
  function partFraction(i) {
    if (i < 3 && state.max > i) return 1;
    if (i > state.max) return 0;
    if (i === 0) return state.in ? state.st / SCENES : 0;
    if (i === 1) return state.tl / TELL_COUNT;
    if (i === 2) return answeredCount() / EMAIL_COUNT;
    if (state.sc >= T.passMark) return 1;
    return state.q.replace(/\./g, '').length / (Q_COUNT + 1);
  }
  function renderProgressBar() {
    var total = 0, left = 0;
    $$('.stp-meter__fill').forEach(function (f, i) {
      var frac = partFraction(i);
      f.style.width = Math.round(frac * 100) + '%';
      total += frac / 4;
      left += (1 - frac) * PART_MINUTES[i];
    });
    var pct = Math.round(total * 100);
    var mins = Math.round(left);
    var text = pct + '% complete' + (pct >= 100 ? '' : ' · about ' + Math.max(1, mins) + (mins > 1 ? ' minutes' : ' minute') + ' left');
    // After a check that didn't pass, say what's left instead of an odd "96%"
    if (state.qr && state.sc >= 0 && state.sc < T.passMark) text = 'All parts done · retake the check to pass';
    var bar = $('meter-bar');
    bar.setAttribute('aria-valuenow', String(pct));
    bar.setAttribute('aria-valuetext', text);
    $('meter-text').textContent = text;
  }

  /* ---------- Opening screen ---------- */
  function showIntro() {
    sections.forEach(function (s) { s.hidden = true; });
    $('sec-intro').hidden = false;
    renderSteps();
    renderProgressBar();
  }
  $('intro-start').addEventListener('click', function () { showSection(0); });

  /* Move focus without letting the browser scroll the heading to the top:
     bring the top of the whole block (illustration included) into view instead. */
  function focusKeepingInView(block, target) {
    target.focus({ preventScroll: true });
    var top = block.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight * 0.6) window.scrollBy(0, top - 16);
  }

  /* ---------- Part 1: story ---------- */
  var scenes = $$('.stp-scene');
  function showScene(i, opts) {
    state.st = Math.max(0, Math.min(SCENES - 1, i));
    scenes.forEach(function (s, n) {
      var on = n === state.st;
      if (on && s.hidden) { s.classList.remove('is-entering'); void s.offsetWidth; s.classList.add('is-entering'); }
      s.hidden = !on;
    });
    $('story-count').textContent = 'Scene ' + (state.st + 1) + ' of ' + SCENES;
    $('story-back').disabled = state.st === 0;
    $('story-next').textContent = state.st === SCENES - 1 ? 'Continue to the 5 tells' : 'Next scene';
    if (opts && opts.focus) focusKeepingInView(scenes[state.st], scenes[state.st].querySelector('.stp-scene__title'));
  }
  // Scene titles take focus so screen readers start reading the new scene
  scenes.forEach(function (s) { s.querySelector('.stp-scene__title').setAttribute('tabindex', '-1'); });
  $('story-back').addEventListener('click', function () { showScene(state.st - 1, { focus: true }); save(); });
  $('story-next').addEventListener('click', function () {
    if (state.st < SCENES - 1) { showScene(state.st + 1, { focus: true }); save(); }
    else showSection(1);
  });

  /* ---------- Part 2: the 5 tells ---------- */
  var tells = $$('.stp-tell');
  var tellButtons = $$('.stp-tellnav__btn');
  function showTell(i, opts) {
    state.tl = Math.max(0, Math.min(TELL_COUNT - 1, i));
    tells.forEach(function (t, n) { t.hidden = n !== state.tl; });
    tellButtons.forEach(function (b, n) {
      if (n === state.tl) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
    $('tell-back').textContent = state.tl === 0 ? 'Back to the story' : 'Back';
    $('tell-next').textContent = state.tl === TELL_COUNT - 1 ? 'Continue to the practice inbox' : 'Next tell';
    if (opts && opts.focus) focusKeepingInView(tells[state.tl], tells[state.tl].querySelector('.stp-tell__title'));
  }
  tellButtons.forEach(function (b, n) { b.addEventListener('click', function () { showTell(n, { focus: true }); save(); }); });
  $('tell-back').addEventListener('click', function () {
    if (state.tl > 0) { showTell(state.tl - 1, { focus: true }); save(); }
    else showSection(0);
  });
  $('tell-next').addEventListener('click', function () {
    if (state.tl < TELL_COUNT - 1) { showTell(state.tl + 1, { focus: true }); save(); }
    else showSection(2);
  });

  /* ---------- Part 3: practice inbox ---------- */
  var mail = $('mail');
  var list = $('mail-list');
  var msg = $('mail-message');
  var statusBar = $('mail-status');
  var pop = $('mail-pop');
  var popReturn = null;

  function initials(name) {
    return name.split(/\s+/).map(function (w) { return w.charAt(0); }).join('').slice(0, 2).toUpperCase();
  }
  function avatarTone(i) { return ['teal', 'gold', 'ink', 'tint'][i % 4]; }
  function answeredCount() { return state.em.replace(/\./g, '').length; }
  function isCorrect(i) {
    var a = state.em.charAt(i);
    return a !== '.' && ((a === 'r') === C.EMAILS[i].phish);
  }
  function correctCount() {
    var n = 0;
    for (var i = 0; i < EMAIL_COUNT; i++) if (isCorrect(i)) n++;
    return n;
  }
  function verdictText(i) {
    var a = state.em.charAt(i);
    if (a === '.') return '';
    return (a === 'r' ? 'Reported' : 'Marked safe') + ' · ' + (isCorrect(i) ? 'Correct' : 'Not quite');
  }

  function renderList() {
    list.innerHTML = '';
    C.EMAILS.forEach(function (e, i) {
      var li = document.createElement('li');
      var unread = state.op.charAt(i) === '0';
      var a = state.em.charAt(i);
      li.innerHTML =
        '<button type="button" class="mail__item' + (unread ? ' is-unread' : '') + (a !== '.' ? ' is-answered' : '') + '" data-email="' + i + '"' +
        (i === state.cur ? ' aria-current="true"' : '') + '>' +
          '<span class="mail__avatar mail__avatar--' + avatarTone(i) + '" aria-hidden="true">' + initials(e.fromName) + '</span>' +
          '<span class="mail__item-main">' +
            '<span class="mail__item-top"><span class="mail__item-from">' + (unread ? '<span class="stp-vh">Unread. </span>' : '') + e.fromName + '</span>' +
            '<span class="mail__item-time">' + e.time + '</span></span>' +
            '<span class="mail__item-subject">' + e.subject + '</span>' +
            '<span class="mail__item-preview">' + e.preview + '</span>' +
            (a !== '.' ? '<span class="mail__item-verdict' + (isCorrect(i) ? ' is-correct' : ' is-incorrect') + '">' + verdictText(i) + '</span>' : '') +
          '</span>' +
        '</button>';
      list.appendChild(li);
    });
  }
  list.addEventListener('click', function (ev) {
    var b = ev.target.closest('.mail__item');
    if (b) openEmail(parseInt(b.getAttribute('data-email'), 10), { focus: true });
  });

  function renderProgress() {
    var n = answeredCount();
    $('inbox-progress').textContent = n + ' of ' + EMAIL_COUNT + ' answered' + (n ? ' · ' + correctCount() + ' correct' : '');
    $('inbox-bar').style.width = Math.round(n / EMAIL_COUNT * 100) + '%';
    var ready = n === EMAIL_COUNT;
    $('inbox-next').disabled = !ready;
    $('inbox-next-hint').textContent = ready ? 'You’ve answered all 8. Nice, careful work.' : 'Answer all 8 emails to continue.';
  }

  function linkHTML(e, n, i) {
    var l = e.links[n];
    var id = 'lnk-' + e.id + '-' + n;
    return '<a class="mail__link' + (l.button ? ' mail__link--button' : '') + '" href="' + l.href + '" data-href="' + l.href + '" aria-describedby="' + id + '">' + l.text + '</a>' +
      '<span class="stp-vh" id="' + id + '">Real address: ' + l.href + '</span>' +
      '<span class="mail__reveal-url" data-tell-link="' + (hasTell(e, 'link') ? '1' : '0') + '">Real address: <span class="stp-mono">' + l.href + '</span></span>';
  }
  function hasTell(e, key) { return e.tells.some(function (t) { return t.key === key; }); }
  function bodyHTML(e) {
    return e.body.map(function (p) {
      p = p.replace(/\{\{link:(\d+)\}\}/g, function (_, n) { return linkHTML(e, parseInt(n, 10)); });
      p = p.replace(/\{\{tell:(\w+)\|([^}]+)\}\}/g, function (_, k, t) { return '<span class="mail__tell" data-tell="' + k + '">' + t + '</span>'; });
      return '<p>' + p + '</p>';
    }).join('');
  }
  var FILE_ICON = '<svg class="stp-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H6v18h12V7z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M14 3v4h4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  var BACK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var FLAG_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21V4M6 4h11l-2 4 2 4H6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var OK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 12.5l3 3 5-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function feedbackHTML(i) {
    var e = C.EMAILS[i];
    var a = state.em.charAt(i);
    var ok = isCorrect(i);
    var what = e.phish ? 'This was a phishing email.' : 'This email was safe.';
    var yours = a === 'r' ? 'You reported it.' : 'You marked it as safe.';
    var html = '<div class="mail__feedback ' + (ok ? 'is-correct' : 'is-incorrect') + '">' +
      '<p class="mail__verdict" id="fb-' + e.id + '" tabindex="-1"><strong>' + (ok ? 'Correct.' : 'Not quite.') + '</strong> ' + yours + ' ' + what + '</p>';
    if (e.phish) {
      html += '<h3 class="mail__fb-title">The tells in this email</h3><ul class="mail__fb-list">' +
        e.tells.map(function (t) { return '<li><b>' + C.TELLS[t.key] + ':</b> ' + t.note + '</li>'; }).join('') + '</ul>';
    } else {
      html += '<h3 class="mail__fb-title">Why it’s safe</h3><ul class="mail__fb-list">' +
        e.safeReasons.map(function (r) { return '<li>' + r + '</li>'; }).join('') + '</ul>';
    }
    html += '<p class="mail__takeaway"><b>Remember:</b> ' + e.takeaway + '</p>';
    var next = nextUnanswered(i);
    html += '<div class="mail__fb-actions">' + (next >= 0
      ? '<button type="button" class="tl-btn tl-btn--primary" data-open="' + next + '">Open the next email</button>'
      : '<button type="button" class="tl-btn tl-btn--primary" data-continue="1">Continue to the check</button>') +
      '<button type="button" class="tl-btn tl-btn--quiet mail__back-inline" data-back="1">Back to inbox</button></div>';
    return html + '</div>';
  }
  function nextUnanswered(from) {
    for (var k = 1; k <= EMAIL_COUNT; k++) {
      var j = (from + k) % EMAIL_COUNT;
      if (state.em.charAt(j) === '.') return j;
    }
    return -1;
  }

  function openEmail(i, opts) {
    hidePop();
    state.cur = i;
    state.op = state.op.substring(0, i) + '1' + state.op.substring(i + 1);
    var e = C.EMAILS[i];
    var a = state.em.charAt(i);
    var senderTell = hasTell(e, 'sender') ? ' data-tell="sender"' : '';
    msg.innerHTML =
      '<div class="mail__msg-bar">' +
        '<button type="button" class="mail__back" data-back="1">' + BACK_ICON + '<span>Inbox</span></button>' +
        '<span class="mail__msg-pos">Email ' + (i + 1) + ' of ' + EMAIL_COUNT + '</span>' +
      '</div>' +
      '<h2 class="mail__subject" id="msg-subject" tabindex="-1">' + e.subject + '</h2>' +
      '<div class="mail__from">' +
        '<span class="mail__avatar mail__avatar--' + avatarTone(i) + '" aria-hidden="true">' + initials(e.fromName) + '</span>' +
        '<div class="mail__from-text">' +
          '<p class="mail__from-name">' + e.fromName + ' <span class="mail__from-addr mail__tell"' + senderTell + '><span class="stp-vh">Address: </span>&lt;' + e.fromAddr + '&gt;</span></p>' +
          '<p class="mail__from-meta">To: you · ' + e.time + '</p>' +
        '</div>' +
      '</div>' +
      '<div class="mail__actions" id="msg-actions">' +
        (a === '.'
          ? '<p class="mail__ask" id="ask-' + e.id + '">Is this email safe, or phishing?</p>' +
            '<div class="mail__answer-btns" role="group" aria-labelledby="ask-' + e.id + '">' +
            '<button type="button" class="tl-btn tl-btn--secondary" data-answer="s">' + OK_ICON + 'Mark as safe</button>' +
            '<button type="button" class="tl-btn tl-btn--secondary" data-answer="r">' + FLAG_ICON + 'Report phishing</button></div>'
          : feedbackHTML(i)) +
      '</div>' +
      '<div class="mail__content">' + bodyHTML(e) +
        (e.attachments.length ? '<div class="mail__attachments"><p class="stp-vh">Attachments</p>' + e.attachments.map(function (f, n) {
          return '<button type="button" class="mail__attach' + (f.tell ? ' mail__tell' : '') + '"' + (f.tell ? ' data-tell="attachment"' : '') + ' data-attach="' + n + '">' + FILE_ICON +
            '<span class="mail__attach-name">' + f.name + '</span><span class="mail__attach-size">' + f.size + '</span></button>';
        }).join('') + '</div>' : '') +
      '</div>';
    msg.hidden = false;
    msg.classList.toggle('is-revealed', a !== '.');
    $('mail-empty').hidden = true;
    mail.setAttribute('data-view', 'message');
    renderList();
    save();
    if (opts && opts.focus) {
      // On a phone the reader replaces the list, so bring its top into view
      var phone = window.matchMedia('(max-width: 759px)').matches;
      var top = mail.getBoundingClientRect().top + window.pageYOffset - 8;
      if (phone && window.pageYOffset > top) window.scrollTo(0, top);
      $('msg-subject').focus({ preventScroll: !phone });
      // On a laptop, opening an email low in the list can leave the reader's top (sender, subject) above the screen
      if (!phone) {
        var head = $('mail-message').getBoundingClientRect().top;
        if (head < 0) window.scrollBy(0, head - 16);
      }
    }
  }

  function backToList() {
    var i = state.cur;
    hidePop();
    mail.setAttribute('data-view', 'list');
    state.cur = -1;
    msg.hidden = true;
    $('mail-empty').hidden = false;
    renderList();
    save();
    var b = list.querySelector('[data-email="' + i + '"]');
    if (b) b.focus();
  }

  function answer(choice) {
    var i = state.cur;
    if (i < 0 || state.em.charAt(i) !== '.') return;
    state.em = state.em.substring(0, i) + choice + state.em.substring(i + 1);
    $('msg-actions').innerHTML = feedbackHTML(i);
    msg.classList.add('is-revealed');
    renderList();
    renderProgress();
    save();
    $('fb-' + C.EMAILS[i].id).focus();
  }

  msg.addEventListener('click', function (ev) {
    var t = ev.target;
    var link = t.closest('.mail__link');
    if (link) { ev.preventDefault(); if (!suppressClick) showPop(link, 'link'); suppressClick = false; return; }
    var att = t.closest('.mail__attach');
    if (att) { showPop(att, 'attach'); return; }
    var ans = t.closest('[data-answer]');
    if (ans) { answer(ans.getAttribute('data-answer')); return; }
    var op = t.closest('[data-open]');
    if (op) { openEmail(parseInt(op.getAttribute('data-open'), 10), { focus: true }); return; }
    if (t.closest('[data-back]')) { backToList(); return; }
    if (t.closest('[data-continue]')) { showSection(3); }
  });
  // Middle-click and "open in new tab" would leave the practice inbox
  msg.addEventListener('auxclick', function (ev) { if (ev.target.closest('.mail__link')) ev.preventDefault(); });
  msg.addEventListener('contextmenu', function (ev) { if (ev.target.closest('.mail__link')) ev.preventDefault(); });

  /* Hover and focus: show the real address in a status bar, like a browser */
  function showStatus(link) {
    statusBar.textContent = link.getAttribute('data-href');
    statusBar.hidden = false;
  }
  function hideStatus() { statusBar.hidden = true; }
  msg.addEventListener('mouseover', function (ev) { var l = ev.target.closest('.mail__link'); if (l) showStatus(l); });
  msg.addEventListener('mouseout', function (ev) { var l = ev.target.closest('.mail__link'); if (l && !l.contains(ev.relatedTarget)) hideStatus(); });
  msg.addEventListener('focusin', function (ev) { var l = ev.target.closest('.mail__link'); if (l) showStatus(l); });
  msg.addEventListener('focusout', function (ev) { if (ev.target.closest('.mail__link')) hideStatus(); });

  /* Press and hold on touch screens */
  var holdTimer = null, suppressClick = false;
  msg.addEventListener('touchstart', function (ev) {
    var l = ev.target.closest('.mail__link');
    if (!l) return;
    suppressClick = false;
    holdTimer = setTimeout(function () { suppressClick = true; showPop(l, 'link'); }, 450);
  }, { passive: true });
  ['touchend', 'touchmove', 'touchcancel'].forEach(function (type) {
    msg.addEventListener(type, function () { clearTimeout(holdTimer); }, { passive: true });
  });

  function showPop(anchor, kind) {
    var e = C.EMAILS[state.cur];
    if (kind === 'link') {
      $('mail-pop-title').textContent = 'Where this link really goes';
      $('mail-pop-url').textContent = anchor.getAttribute('data-href');
      $('mail-pop-note').textContent = 'We’ve shown you the address instead of opening it. In your real inbox, this is the moment to check.';
    } else {
      var f = e.attachments[parseInt(anchor.getAttribute('data-attach'), 10)];
      $('mail-pop-title').textContent = 'Attachment';
      $('mail-pop-url').textContent = f.name;
      $('mail-pop-note').textContent = 'Attachments don’t open in this practice inbox. Read the full file name and ask: was I expecting this?';
    }
    pop.hidden = false;
    var mr = mail.getBoundingClientRect(), ar = anchor.getBoundingClientRect();
    var w = pop.offsetWidth;
    var left = Math.max(8, Math.min(ar.left - mr.left, mr.width - w - 8));
    pop.style.left = left + 'px';
    pop.style.top = (ar.bottom - mr.top + 8) + 'px';
    popReturn = anchor;
    $('mail-pop-close').focus({ preventScroll: true });
    var pr = pop.getBoundingClientRect();
    if (pr.bottom > window.innerHeight) window.scrollBy(0, pr.bottom - window.innerHeight + 16);
  }
  function hidePop() {
    if (pop.hidden) return;
    pop.hidden = true;
    if (popReturn && document.body.contains(popReturn)) popReturn.focus({ preventScroll: true });
    popReturn = null;
  }
  $('mail-pop-close').addEventListener('click', hidePop);
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') hidePop(); });
  document.addEventListener('click', function (ev) {
    if (!pop.hidden && !pop.contains(ev.target) && !ev.target.closest('.mail__link, .mail__attach')) hidePop();
  });

  function renderInbox() {
    renderList();
    renderProgress();
    if (state.cur >= 0) openEmail(state.cur, { focus: false });
    else { mail.setAttribute('data-view', 'list'); msg.hidden = true; $('mail-empty').hidden = false; }
  }
  $('inbox-next').addEventListener('click', function () { if (answeredCount() === EMAIL_COUNT) showSection(3); });

  /* ---------- Part 4: the check ---------- */
  var quiz = $('quiz');
  var result = $('result');
  var shownAt = Date.now();

  function scoreOf(answers) {
    var right = 0;
    for (var i = 0; i < Q_COUNT; i++) if (answers.charAt(i) === String(C.QUIZ[i].correct)) right++;
    return { right: right, pct: Math.round(right / Q_COUNT * 100) };
  }

  function renderCheck() {
    if (state.qr) { quiz.hidden = true; renderResult(); }
    else { result.hidden = true; quiz.hidden = false; $('check-head').hidden = false; renderQuestion(); }
  }

  function renderQuestion() {
    var i = state.qi, q = C.QUIZ[i];
    var chosen = state.q.charAt(i);
    var answered = chosen !== '.';
    var html = '<form class="tl-quiz" id="quiz-form" novalidate' + (answered ? ' data-answered' : '') + '>' +
      '<p class="stp-quiz__count">Question ' + (i + 1) + ' of ' + Q_COUNT + (state.att > 1 ? ' · attempt ' + state.att : '') + '</p>' +
      '<fieldset class="tl-quiz__fieldset"' + (answered ? ' disabled' : '') + '>' +
      '<legend class="tl-quiz__question" id="q-legend" tabindex="-1">' + q.question + '</legend>';
    q.options.forEach(function (o, n) {
      var cls = '';
      var status = '';
      if (answered) {
        if (n === q.correct) { cls = ' is-correct'; status = 'Correct'; }
        else if (String(n) === chosen) { cls = ' is-incorrect'; status = 'Not quite'; }
      }
      html += '<label class="tl-option' + cls + '"><input class="tl-option__input" type="radio" name="answer" value="' + n + '"' +
        (String(n) === chosen ? ' checked' : '') + '><span class="tl-option__letter" aria-hidden="true">' + LETTERS[n] + '</span>' +
        '<span class="tl-option__text">' + o + '</span><span class="tl-option__status">' + status + '</span></label>';
    });
    html += '</fieldset>';
    html += '<p class="tl-error-message" id="q-error" hidden>Choose an answer, then check it.</p>';
    if (answered) {
      var ok = chosen === String(q.correct);
      html += '<p class="tl-quiz__feedback" id="q-feedback" tabindex="-1"><strong>' + (ok ? 'Correct.' : 'Not quite.') + '</strong> ' + (ok ? q.right : q.wrong) + '</p>';
    }
    html += '<div class="tl-quiz__actions">' + (answered
      ? '<button type="button" class="tl-btn tl-btn--primary" id="q-next">' + (i === Q_COUNT - 1 ? 'See your result' : 'Next question') + '</button>'
      : '<button type="submit" class="tl-btn tl-btn--primary">Check answer</button>') + '</div></form>';
    quiz.innerHTML = html;
    shownAt = Date.now();
    var form = $('quiz-form');
    form.addEventListener('submit', function (ev) { ev.preventDefault(); checkAnswer(); });
    var next = $('q-next');
    if (next) next.addEventListener('click', nextQuestion);
    form.addEventListener('change', function () { $('q-error').hidden = true; });
  }

  function checkAnswer() {
    var i = state.qi, q = C.QUIZ[i];
    var picked = quiz.querySelector('input[name="answer"]:checked');
    if (!picked) {
      $('q-error').hidden = false;
      quiz.querySelector('input[name="answer"]').focus();
      return;
    }
    var n = parseInt(picked.value, 10);
    state.q = state.q.substring(0, i) + n + state.q.substring(i + 1);
    T.recordInteraction({
      id: q.id,
      correct: LETTERS[q.correct].toLowerCase(),
      response: LETTERS[n].toLowerCase(),
      isCorrect: n === q.correct,
      latencyMs: Date.now() - shownAt
    });
    save();
    renderQuestion();
    $('q-feedback').focus();
  }

  function nextQuestion() {
    if (state.qi < Q_COUNT - 1) {
      state.qi++;
      save();
      renderQuestion();
      $('q-legend').focus();
      return;
    }
    var s = scoreOf(state.q);
    state.sc = s.pct;
    state.qr = 1;
    T.reportScore(s.pct);
    save(true);
    renderSteps();
    quiz.hidden = true;
    renderResult();
    window.scrollTo(0, 0);
    $('result-title').focus({ preventScroll: true });
  }

  var PRINT_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V3.5h10V9M7 17H4.5V9h15v8H17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M7 14h10v6.5H7z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';

  /* The summary card: on screen and on its own when printed */
  function cardHTML() {
    return '<section class="stp-card-print" aria-labelledby="card-title">' +
      '<div class="stp-card-print__head"><span class="tl-label">Keep this handy</span>' +
      '<h3 class="stp-card-print__title" id="card-title">What to do when you spot one</h3></div>' +
      '<div class="stp-card-print__cols">' +
        '<div><h4 class="stp-card-print__h">Check the 5 tells</h4><ol class="stp-card-print__list">' +
          '<li><b>Sender:</b> read the address, not the name.</li>' +
          '<li><b>Urgency:</b> pressure means slow down.</li>' +
          '<li><b>Links:</b> hover, or press and hold, and read the domain from the right.</li>' +
          '<li><b>Attachments:</b> were you expecting it?</li>' +
          '<li><b>Requests:</b> logins, codes, payments and bank changes get checked by phone.</li>' +
        '</ol></div>' +
        '<div><h4 class="stp-card-print__h">If something looks wrong</h4><ol class="stp-card-print__list">' +
          '<li>Don’t click links, open attachments or reply.</li>' +
          '<li>Press <b>Report</b> in your mail app, or forward the email to your security team.</li>' +
          '<li>Checking a request? Call back on a number you already know, not one in the email.</li>' +
          '<li>Already clicked or typed your password? Report it straight away and change your password with IT. Nobody will blame you for reporting.</li>' +
        '</ol></div>' +
      '</div>' +
      '<p class="stp-card-print__foot">Spot the Phish · Tideline Learning Studio</p>' +
      '<button type="button" class="tl-btn tl-btn--secondary stp-card-print__btn" id="print-btn">' + PRINT_ICON + 'Print this card</button>' +
      '</section>';
  }

  function renderResult() {
    var s = scoreOf(state.q);
    var passed = s.pct >= T.passMark;
    var lms = T.mode === 'lms';
    var html = '<div class="stp-finish">' +
      '<div class="stp-finish__head">' +
        '<span class="tl-label">' + (passed ? 'Module complete' : 'Not passed yet') + '</span>' +
        '<h2 class="tl-h2 stp-result__title" id="result-title" tabindex="-1">' + (passed ? 'You’ve finished Spot the Phish' : 'Not quite there yet') + '</h2>' +
      '</div>' +
      '<div class="stp-score">' +
        '<p class="stp-score__pct"><span class="stp-vh">Your score: </span>' + s.pct + '%</p>' +
        '<dl class="stp-score__facts">' +
          '<div><dt>Result</dt><dd><span class="stp-result__mark ' + (passed ? 'is-correct' : 'is-incorrect') + '">' + (passed ? 'Passed' : 'Not passed') + '</span></dd></div>' +
          '<div><dt>Correct answers</dt><dd>' + s.right + ' of ' + Q_COUNT + '</dd></div>' +
          '<div><dt>Pass mark</dt><dd>' + T.passMark + '%</dd></div>' +
        '</dl>' +
        '<p class="stp-score__note">' + (passed
          ? (s.right === Q_COUNT ? 'Every answer right. ' : '') + 'You know where to look and what to do when something feels off. ' +
            (lms ? 'Your result has been sent to your learning system.' : 'This is a preview, so your result hasn’t been recorded anywhere.')
          : 'Look back at the 5 tells, then try the check again. Your new answers will replace this score.' + (lms ? ' Your learning system has this result for now.' : '')) + '</p>' +
        '<div class="tl-btn-group stp-result__actions">';
    if (passed) {
      if (state.done) html += '<p class="stp-result__done" id="done-note">You’ve finished the module. You can close this window.</p>';
      else if (lms) html += '<button type="button" class="tl-btn tl-btn--primary" id="finish-btn">Finish the module</button>';
      if (!lms) html += '<button type="button" class="tl-btn tl-btn--secondary" id="restart-btn">Start the preview again</button>';
    } else {
      html += '<button type="button" class="tl-btn tl-btn--primary" id="retake-btn">Retake the check</button>' +
        '<button type="button" class="tl-btn tl-btn--secondary" id="review-btn">Review the 5 tells</button>';
    }
    html += '</div></div>';
    var answers = '<details class="stp-answers"' + (passed ? '' : ' open') + '><summary class="stp-answers__summary">Review your answers</summary><ol class="stp-result__list">' + C.QUIZ.map(function (q, i) {
      var ok = state.q.charAt(i) === String(q.correct);
      return '<li><span class="stp-result__mark ' + (ok ? 'is-correct' : 'is-incorrect') + '">' + (ok ? 'Correct' : 'Not quite') + '</span> ' + q.question + '</li>';
    }).join('') + '</ol></details>';
    // Not passed: show which answers missed first (open), then the card. Passed: the card first.
    html += passed ? cardHTML() + answers : answers + cardHTML();
    html += '</div>';
    result.innerHTML = html;
    result.hidden = false;
    $('check-lead').hidden = true;
    $('check-head').hidden = true;
    var b;
    if ((b = $('finish-btn'))) b.addEventListener('click', finishModule);
    if ((b = $('restart-btn'))) b.addEventListener('click', restartPreview);
    if ((b = $('retake-btn'))) b.addEventListener('click', retake);
    if ((b = $('review-btn'))) b.addEventListener('click', function () { state.tl = 0; showSection(1); });
    $('print-btn').addEventListener('click', function () { window.print(); });
  }

  function retake() {
    state.att++;
    state.q = repeat('.', Q_COUNT);
    state.qi = 0;
    state.qr = 0;
    $('check-lead').hidden = false;
    $('check-head').hidden = false;
    result.hidden = true;
    quiz.hidden = false;
    save();
    renderQuestion();
    $('q-legend').focus();
  }

  function finishModule() {
    state.done = 1;
    save(true);
    T.markComplete();
    T.finish();
    renderResult();
    $('done-note').setAttribute('tabindex', '-1');
    $('done-note').focus();
  }

  var restarting = false;
  function restartPreview() {
    restarting = true; // Stops the unload handler from saving the old place straight back
    T.resetPreview();
    window.location.reload();
  }

  /* ---------- Preview mode, resume note, unload ---------- */
  if (T.mode === 'preview') {
    $('preview-bar').hidden = false;
    if (T.apiFound) {
      // An LMS is there but refused LMSInitialize: say so plainly instead of calling it a preview
      $('preview-bar').classList.add('stp-preview--caution');
      $('preview-bar').querySelector('.stp-preview__text').innerHTML = '<span class="stp-preview__label">Not connected</span> ' +
        'We couldn’t connect to your learning system, so your progress and score won’t be recorded. Close the module and open it again from your learning system.';
      $('preview-reset').hidden = true;
    }
    $('preview-reset').addEventListener('click', restartPreview);
    // The managers' guide is for the public preview only. It isn't in the LMS package,
    // so only link it when it's really there (not in an unzipped package opened on its own).
    if (!T.apiFound) {
      var credit = document.createElement('p');
      credit.className = 'tl-small stp-footer__link';
      credit.id = 'preview-credit';
      credit.textContent = 'Public preview · © 2026 Tideline Learning Studio';
      $('footer-text').appendChild(credit);
    }
    if (!T.apiFound && /^https?:$/.test(location.protocol) && window.fetch) {
      fetch('manager.html', { method: 'HEAD' }).then(function (r) {
        if (!r.ok) return;
        var p = document.createElement('p');
        p.className = 'tl-small stp-footer__link';
        p.innerHTML = 'Rolling this out to a team? Read the <a href="manager.html">guide for managers</a>.';
        $('footer-text').appendChild(p);
      }).catch(function () { /* No guide: no link */ });
    }
  }

  function hideResume() { $('resume-note').hidden = true; }
  function placeName() {
    if (state.sec === 0) return 'the story, scene ' + (state.st + 1) + ' of ' + SCENES;
    if (state.sec === 1) return 'tell ' + (state.tl + 1) + ' of ' + TELL_COUNT;
    if (state.sec === 2) return 'the practice inbox. You’ve answered ' + answeredCount() + ' of ' + EMAIL_COUNT + ' emails';
    if (state.qr) return 'your check result';
    return 'question ' + (state.qi + 1) + ' of the check';
  }
  if (resumed && state.in && !(state.sec === 0 && state.st === 0 && state.max === 0)) {
    var first = (T.learnerName.split(',')[1] || '').trim().split(/\s+/)[0];
    $('resume-text').textContent = 'Welcome back' + (first ? ', ' + first : '') + '. We’ve brought you back to ' + placeName() + '.';
    $('resume-note').hidden = false;
  }

  function leave() {
    if (T.finished || restarting) return;
    T.save(encode(state), bookmark(), { commit: false });
    T.finish();
  }
  window.addEventListener('pagehide', leave);
  window.addEventListener('beforeunload', leave);
  // Phones can discard a hidden tab without any unload event: commit whatever is waiting
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden' && !T.finished && !restarting) {
      T.save(encode(state), bookmark(), { commit: false });
      T.flush();
    }
  });

  if (state.in) showSection(Math.min(state.sec, state.max), { focus: false });
  else showIntro();
  booted = true;
})();
