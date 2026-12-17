/* =====================================================================
   Spot the Phish · SCORM 1.2 test harness
   ---------------------------------------------------------------------
   Acts like an LMS: exposes window.API (the SCORM 1.2 run-time API),
   launches the module in a frame, keeps a learner record across
   launches (in localStorage, like an LMS database), and logs every call.

   It is deliberately strict. It applies the SCORM 1.2 data model rules
   (read-only and write-only elements, vocabularies, data types, string
   limits, call order) and logs anything that breaks them as an error.
   The automated test reads window.harness.log and fails on any error.

   Quirk modes (?quirk=... or the menu) imitate real LMS behaviour:
     slow-commit  LMSCommit blocks for 750 ms, like an LMS that saves
                  with a synchronous request
     popup        the module opens in a popup window; the API is found
                  through window.opener
     frameset     the module sits inside an old-style frameset, two
                  windows below the API
     suspend255   cmi.suspend_data is silently cut to 255 characters
   ===================================================================== */
(function () {
  'use strict';

  var RECORD_KEY = 'spot-the-phish:harness-record:v1';
  var MODULE_URL = '../index.html';
  var QUIRKS = {
    '': 'None: a well-behaved LMS',
    'slow-commit': 'Slow to commit: each LMSCommit blocks for 750 ms',
    'popup': 'Popup: the module opens in a new window',
    'frameset': 'Frameset: the module sits inside an old-style frameset',
    'suspend255': 'Short suspend_data: cut to 255 characters'
  };
  var quirk = new URLSearchParams(location.search).get('quirk') || '';
  if (!(quirk in QUIRKS)) quirk = '';
  var SLOW_COMMIT_MS = 750;
  var popupWin = null;

  var ERRORS = {
    '0': 'No error', '101': 'General exception', '201': 'Invalid argument error', '202': 'Element cannot have children',
    '203': 'Element not an array. Cannot have count', '301': 'Not initialized', '401': 'Not implemented error',
    '402': 'Invalid set value, element is a keyword', '403': 'Element is read only', '404': 'Element is write only',
    '405': 'Incorrect data type'
  };

  /* ---------- Data types (SCORM 1.2 RTE, section 3.4.2) ---------- */
  var TYPES = {
    string255: function (v) { return v.length <= 255; },
    string4096: function (v) { return v.length <= 4096; },
    decimal0to100: function (v) { return v === '' || (/^-?\d+(\.\d+)?$/.test(v) && +v >= 0 && +v <= 100); },
    decimal: function (v) { return /^-?\d+(\.\d+)?$/.test(v); },
    timespan: function (v) { return /^\d{2,4}:\d{2}:\d{2}(\.\d{1,2})?$/.test(v) && +v.split(':')[1] < 60 && +v.split(':')[2] < 60; },
    time: function (v) { return /^\d{2}:\d{2}:\d{2}(\.\d{1,2})?$/.test(v) && +v.split(':')[0] < 24 && +v.split(':')[1] < 60 && +v.split(':')[2] < 60; },
    identifier: function (v) { return /^[^\s]{1,255}$/.test(v); },
    status: function (v) { return ['passed', 'completed', 'failed', 'incomplete', 'browsed'].indexOf(v) >= 0; },
    exit: function (v) { return ['time-out', 'suspend', 'logout', ''].indexOf(v) >= 0; },
    itype: function (v) { return ['true-false', 'choice', 'fill-in', 'matching', 'performance', 'likert', 'sequence', 'numeric'].indexOf(v) >= 0; },
    iresult: function (v) { return ['correct', 'wrong', 'unanticipated', 'neutral'].indexOf(v) >= 0 || /^-?\d+(\.\d+)?$/.test(v); },
    feedback: function (v) { return v.length <= 255; }
  };

  /* Element rules: access r, w or rw, and a type for writes */
  var ELEMENTS = {
    'cmi.core._children': { a: 'r', kw: true },
    'cmi.core.student_id': { a: 'r' },
    'cmi.core.student_name': { a: 'r' },
    'cmi.core.lesson_location': { a: 'rw', t: 'string255' },
    'cmi.core.credit': { a: 'r' },
    'cmi.core.lesson_status': { a: 'rw', t: 'status' },
    'cmi.core.entry': { a: 'r' },
    'cmi.core.score._children': { a: 'r', kw: true },
    'cmi.core.score.raw': { a: 'rw', t: 'decimal0to100' },
    'cmi.core.score.min': { a: 'rw', t: 'decimal0to100' },
    'cmi.core.score.max': { a: 'rw', t: 'decimal0to100' },
    'cmi.core.total_time': { a: 'r' },
    'cmi.core.lesson_mode': { a: 'r' },
    'cmi.core.exit': { a: 'w', t: 'exit' },
    'cmi.core.session_time': { a: 'w', t: 'timespan' },
    'cmi.suspend_data': { a: 'rw', t: 'string4096' },
    'cmi.launch_data': { a: 'r' },
    'cmi.comments': { a: 'rw', t: 'string4096' },
    'cmi.comments_from_lms': { a: 'r' },
    'cmi.student_data._children': { a: 'r', kw: true },
    'cmi.student_data.mastery_score': { a: 'r' },
    'cmi.student_data.max_time_allowed': { a: 'r' },
    'cmi.student_data.time_limit_action': { a: 'r' },
    'cmi.interactions._children': { a: 'r', kw: true },
    'cmi.interactions._count': { a: 'r', kw: true }
  };
  var INTERACTION_FIELDS = {
    'id': 'identifier', 'time': 'time', 'type': 'itype', 'weighting': 'decimal', 'student_response': 'feedback',
    'result': 'iresult', 'latency': 'timespan'
  };

  /* ---------- Learner record: what the LMS keeps between launches ---------- */
  function blankRecord() {
    return {
      student_id: 'learner-0042', student_name: 'Rivera, Sam',
      lesson_location: '', lesson_status: 'not attempted', entry: 'ab-initio',
      score: { raw: '', min: '', max: '' }, total_time: '0000:00:00.00',
      suspend_data: '', comments: '', interactions: [], launches: 0,
      last: { exit: '', session_time: '' }
    };
  }
  function loadRecord() {
    try { return JSON.parse(localStorage.getItem(RECORD_KEY)) || blankRecord(); } catch (e) { return blankRecord(); }
  }
  function saveRecord() { try { localStorage.setItem(RECORD_KEY, JSON.stringify(record)); } catch (e) { /* ignore */ } }

  function addTime(a, b) {
    function cs(t) { var p = t.split(':'); return Math.round(((+p[0]) * 3600 + (+p[1]) * 60 + parseFloat(p[2])) * 100); }
    var total = cs(a) + cs(b);
    var h = Math.floor(total / 360000), m = Math.floor(total / 6000) % 60, s = Math.floor(total / 100) % 60, c = total % 100;
    function pad(n, w) { n = String(n); while (n.length < (w || 2)) n = '0' + n; return n; }
    return pad(h, 4) + ':' + pad(m) + ':' + pad(s) + '.' + pad(c);
  }

  var record = loadRecord();
  var masteryScore = '80';
  var session = null; // Per launch
  var log = [];
  var frame = document.getElementById('module-frame');

  function newSession() {
    return { initialized: false, finished: false, lastError: '0', exit: null, session_time: null, interactions: [], calls: 0 };
  }

  /* ---------- Logging ---------- */
  var logList = document.getElementById('log');
  var logCount = document.getElementById('log-count');
  var errCount = document.getElementById('err-count');
  function q(s) { return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'; }
  function addLog(fn, args, ret, err, note) {
    var entry = { n: log.length + 1, t: Date.now(), fn: fn, args: args, ret: ret, err: err || '0', note: note || '' };
    log.push(entry);
    var li = document.createElement('li');
    li.className = 'hx-log__row' + (entry.err !== '0' ? ' is-error' : '') + (fn === 'note' ? ' is-note' : '');
    if (fn === 'note') {
      li.innerHTML = '<span class="hx-log__n">' + entry.n + '</span><span class="hx-log__call">' + escapeHTML(note) + '</span>';
    } else {
      li.innerHTML = '<span class="hx-log__n">' + entry.n + '</span><span class="hx-log__call">' + fn + '(' + args.map(function (a) { return escapeHTML(q(a)); }).join(', ') + ')' +
        ' <span class="hx-log__ret">→ ' + escapeHTML(q(ret)) + '</span></span>' +
        (entry.err !== '0' ? '<span class="hx-log__err">Error ' + entry.err + ': ' + ERRORS[entry.err] + (note ? '. ' + escapeHTML(note) : '') + '</span>' : '');
    }
    logList.appendChild(li);
    logList.parentNode.scrollTop = logList.parentNode.scrollHeight;
    var errors = log.filter(function (e) { return e.err !== '0'; }).length;
    logCount.textContent = log.length + (log.length === 1 ? ' entry' : ' entries');
    errCount.textContent = errors ? errors + (errors === 1 ? ' error' : ' errors') : 'No errors';
    errCount.classList.toggle('is-error', errors > 0);
    scheduleRender();
  }
  function note(text, isError) { addLog('note', [], '', isError ? '101' : '0', text); }
  function escapeHTML(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  /* ---------- The API ---------- */
  function fail(code) { session.lastError = code; return code; }

  function checkStarted(fn, args) {
    if (!session || !session.initialized || session.finished) {
      var why = session && session.finished ? 'Called after LMSFinish' : 'Called before LMSInitialize';
      if (session) session.lastError = '301';
      addLog(fn, args, fn === 'LMSGetValue' ? '' : 'false', '301', why);
      return false;
    }
    return true;
  }

  function getValue(key) {
    var r = record;
    var m = /^cmi\.interactions\.(\d+)\.(.+)$/.exec(key);
    if (m) {
      var f = m[2];
      if (f === 'objectives._count' || f === 'correct_responses._count') {
        var it = session.interactions[+m[1]] || {};
        return f === 'objectives._count' ? String((it.objectives || []).length) : String((it.correct_responses || []).length);
      }
      return fail(INTERACTION_FIELDS[f] || /^correct_responses\.\d+\.pattern$/.test(f) || /^objectives\.\d+\.id$/.test(f) ? '404' : '401');
    }
    var rule = ELEMENTS[key];
    if (!rule) return fail(/^cmi\./.test(key) ? '401' : '201');
    if (rule.a === 'w') return fail('404');
    switch (key) {
      case 'cmi.core._children': return 'student_id,student_name,lesson_location,credit,lesson_status,entry,score,total_time,lesson_mode,exit,session_time';
      case 'cmi.core.student_id': return r.student_id;
      case 'cmi.core.student_name': return r.student_name;
      case 'cmi.core.lesson_location': return r.lesson_location;
      case 'cmi.core.credit': return 'credit';
      case 'cmi.core.lesson_status': return r.lesson_status;
      case 'cmi.core.entry': return r.entry;
      case 'cmi.core.score._children': return 'raw,min,max';
      case 'cmi.core.score.raw': return r.score.raw;
      case 'cmi.core.score.min': return r.score.min;
      case 'cmi.core.score.max': return r.score.max;
      case 'cmi.core.total_time': return r.total_time;
      case 'cmi.core.lesson_mode': return 'normal';
      case 'cmi.suspend_data': return r.suspend_data;
      case 'cmi.launch_data': return '';
      case 'cmi.comments': return r.comments;
      case 'cmi.comments_from_lms': return '';
      case 'cmi.student_data._children': return 'mastery_score,max_time_allowed,time_limit_action';
      case 'cmi.student_data.mastery_score': return masteryScore;
      case 'cmi.student_data.max_time_allowed': return '';
      case 'cmi.student_data.time_limit_action': return '';
      case 'cmi.interactions._children': return 'id,objectives,time,type,correct_responses,weighting,student_response,result,latency';
      case 'cmi.interactions._count': return String(r.interactions.length + session.interactions.length);
    }
    return fail('101');
  }

  function setValue(key, value) {
    var m = /^cmi\.interactions\.(\d+)\.(.+)$/.exec(key);
    if (m) {
      var n = +m[1], f = m[2];
      var base = record.interactions.length;
      var local = n - base;
      if (n < base) return { code: '403', note: 'Interaction ' + n + ' belongs to an earlier session and is closed' };
      if (local > session.interactions.length) return { code: '201', note: 'Interaction index skips ahead: next is ' + (base + session.interactions.length) };
      var cr = /^correct_responses\.(\d+)\.pattern$/.exec(f);
      var ob = /^objectives\.(\d+)\.id$/.exec(f);
      var type = INTERACTION_FIELDS[f] || (cr ? 'feedback' : ob ? 'identifier' : null);
      if (!type) return { code: /_children|_count/.test(f) ? '402' : '401' };
      if (!TYPES[type](value)) return { code: '405', note: 'Not a valid ' + type };
      var it = session.interactions[local];
      if (!it) {
        if (f !== 'id') return { code: '201', note: 'An interaction must start with its id' };
        it = session.interactions[local] = { objectives: [], correct_responses: [] };
      }
      if (cr) it.correct_responses[+cr[1]] = value;
      else if (ob) it.objectives[+ob[1]] = value;
      else it[f] = value;
      return { code: '0' };
    }
    var rule = ELEMENTS[key];
    if (!rule) return { code: /^cmi\./.test(key) ? '401' : '201' };
    if (rule.kw) return { code: '402' };
    if (rule.a === 'r') return { code: '403' };
    if (rule.t && !TYPES[rule.t](value)) return { code: '405', note: 'Not a valid ' + rule.t };
    switch (key) {
      case 'cmi.core.lesson_location': record.lesson_location = value; break;
      case 'cmi.core.lesson_status': record.lesson_status = value; break;
      case 'cmi.core.score.raw': record.score.raw = value; break;
      case 'cmi.core.score.min': record.score.min = value; break;
      case 'cmi.core.score.max': record.score.max = value; break;
      case 'cmi.core.exit': session.exit = value; break;
      case 'cmi.core.session_time': session.session_time = value; break;
      case 'cmi.suspend_data':
        // Quirk: some LMSs store suspend_data in a 255-character column and drop the rest without an error
        if (quirk === 'suspend255' && value.length > 255) { record.suspend_data = value.slice(0, 255); return { code: '0', truncated: true }; }
        record.suspend_data = value; break;
      case 'cmi.comments': record.comments = value; break;
    }
    return { code: '0' };
  }

  function persistInteractions() {
    // Interactions are kept once committed; the in-session copies stay writable until LMSFinish
    return record.interactions.concat(session.interactions);
  }

  window.API = {
    LMSInitialize: function (arg) {
      if (arg !== '') { session.lastError = '201'; addLog('LMSInitialize', [arg], 'false', '201', 'The argument must be an empty string'); return 'false'; }
      if (session.initialized) { session.lastError = '101'; addLog('LMSInitialize', [arg], 'false', '101', 'Already initialized'); return 'false'; }
      session.initialized = true;
      session.lastError = '0';
      record.launches++;
      saveRecord();
      addLog('LMSInitialize', [arg], 'true');
      return 'true';
    },
    LMSFinish: function (arg) {
      if (arg !== '') { session.lastError = '201'; addLog('LMSFinish', [arg], 'false', '201', 'The argument must be an empty string'); return 'false'; }
      if (!checkStarted('LMSFinish', [arg])) return 'false';
      session.finished = true;
      session.lastError = '0';
      // What an LMS does when a session ends
      record.interactions = persistInteractions();
      record.last = { exit: session.exit === null ? '(not set)' : session.exit, session_time: session.session_time || '(not set)' };
      if (session.session_time) record.total_time = addTime(record.total_time, session.session_time);
      record.entry = session.exit === 'suspend' ? 'resume' : '';
      if (record.lesson_status === 'not attempted') record.lesson_status = 'incomplete';
      saveRecord();
      addLog('LMSFinish', [arg], 'true');
      if (!session.session_time) note('Error: the module finished without setting cmi.core.session_time', true);
      setState('Module finished the session. The learner record is saved.');
      return 'true';
    },
    LMSGetValue: function (key) {
      if (!checkStarted('LMSGetValue', [key])) return '';
      session.lastError = '0';
      var v = getValue(String(key));
      var err = session.lastError;
      if (err !== '0') v = '';
      addLog('LMSGetValue', [key], v, err);
      return v;
    },
    LMSSetValue: function (key, value) {
      if (!checkStarted('LMSSetValue', [key, value])) return 'false';
      if (typeof value !== 'string') note('Note: LMSSetValue was passed a ' + typeof value + ', not a string', false);
      var r = setValue(String(key), String(value));
      session.lastError = r.code;
      addLog('LMSSetValue', [key, value], r.code === '0' ? 'true' : 'false', r.code, r.note);
      if (r.truncated) note('Quirk: suspend_data was ' + value.length + ' characters and was cut to 255');
      return r.code === '0' ? 'true' : 'false';
    },
    LMSCommit: function (arg) {
      if (arg !== '') { session.lastError = '201'; addLog('LMSCommit', [arg], 'false', '201', 'The argument must be an empty string'); return 'false'; }
      if (!checkStarted('LMSCommit', [arg])) return 'false';
      session.lastError = '0';
      if (quirk === 'slow-commit') {
        // Quirk: a synchronous save. The module's page is frozen until this returns.
        var until = Date.now() + SLOW_COMMIT_MS;
        while (Date.now() < until) { /* busy wait */ }
        session.blockedMs = (session.blockedMs || 0) + SLOW_COMMIT_MS;
      }
      saveRecord();
      addLog('LMSCommit', [arg], 'true', '0', quirk === 'slow-commit' ? 'took ' + SLOW_COMMIT_MS + ' ms' : '');
      return 'true';
    },
    LMSGetLastError: function () { return session ? session.lastError : '301'; },
    LMSGetErrorString: function (code) { return ERRORS[String(code)] || ''; },
    LMSGetDiagnostic: function (code) { return ERRORS[String(code || (session && session.lastError))] || ''; }
  };

  /* ---------- Launch, exit, reset ---------- */
  var stateText = document.getElementById('state');
  function setState(t) { stateText.textContent = t; }

  var stage = document.getElementById('stage-note');
  function launch() {
    if (session && session.initialized && !session.finished) return;
    session = newSession();
    note('Launch ' + (record.launches + 1) + ': cmi.core.entry is "' + record.entry + '"' + (quirk ? ' (quirk: ' + quirk + ')' : ''));
    var url = MODULE_URL + '?launch=' + Date.now();
    if (quirk === 'popup') {
      frame.src = 'about:blank';
      frame.hidden = true;
      stage.hidden = false;
      popupWin = window.open(url, 'stp-module', 'width=1100,height=820');
      if (!popupWin) { note('Error: the browser blocked the popup. Allow popups for this page and launch again.', true); return; }
      watchPopup();
    } else {
      frame.hidden = false;
      stage.hidden = true;
      frame.src = quirk === 'frameset' ? 'frameset.html?launch=' + Date.now() : url;
    }
    setState('Module running.');
    btnLaunch.disabled = true;
    btnExit.disabled = false;
  }
  function afterClose(wasRunning) {
    if (wasRunning && !session.finished) {
      note('Error: the module was closed without calling LMSFinish', true);
      setState('Module closed without LMSFinish. Data since the last LMSCommit would be lost in a real LMS.');
    } else setState('Module closed.');
    btnLaunch.disabled = false;
    btnExit.disabled = true;
    window.harness.exited++;
  }
  // A learner can close the popup themselves: notice when they do
  function watchPopup() {
    var w = popupWin;
    var timer = setInterval(function () {
      if (!w.closed) return;
      clearInterval(timer);
      if (popupWin === w) { popupWin = null; afterClose(true); }
    }, 100);
  }
  function exit() {
    var wasRunning = session && session.initialized && !session.finished;
    if (quirk === 'popup') {
      if (popupWin && !popupWin.closed) popupWin.close(); // watchPopup reports the close
      else afterClose(wasRunning);
      return;
    }
    frame.src = 'about:blank';
    // The module's pagehide handler runs before about:blank finishes loading, so check once it has
    frame.addEventListener('load', function check() {
      frame.removeEventListener('load', check);
      afterClose(wasRunning);
    });
  }
  function reset() {
    if (session && session.initialized && !session.finished) exit();
    record = blankRecord();
    saveRecord();
    log.length = 0;
    logList.innerHTML = '';
    logCount.textContent = '0 entries';
    errCount.textContent = 'No errors';
    errCount.classList.remove('is-error');
    note('Learner record cleared. The next launch is a first attempt.');
    setState('Learner record cleared. Press Launch to start.');
    scheduleRender();
  }

  var btnLaunch = document.getElementById('btn-launch');
  var btnExit = document.getElementById('btn-exit');
  btnLaunch.addEventListener('click', launch);
  btnExit.addEventListener('click', exit);
  document.getElementById('btn-reset').addEventListener('click', reset);
  document.getElementById('btn-clear-log').addEventListener('click', function () {
    log.length = 0; logList.innerHTML = ''; logCount.textContent = '0 entries'; errCount.textContent = 'No errors'; errCount.classList.remove('is-error');
  });

  /* ---------- Data model view ---------- */
  var rendering = false;
  function scheduleRender() {
    if (rendering) return;
    rendering = true;
    requestAnimationFrame(function () { rendering = false; renderModel(); });
  }
  function renderModel() {
    var rows = [
      ['cmi.core.lesson_status', record.lesson_status],
      ['cmi.core.score.raw', record.score.raw],
      ['cmi.core.score.min / max', record.score.min + ' / ' + record.score.max],
      ['cmi.core.lesson_location', record.lesson_location],
      ['cmi.core.entry (next launch)', record.entry === '' ? '(empty)' : record.entry],
      ['cmi.core.exit (last set)', session && session.exit !== null ? (session.exit === '' ? '(empty)' : session.exit) : record.last.exit || ''],
      ['cmi.core.session_time (last)', session && session.session_time ? session.session_time : record.last.session_time || ''],
      ['cmi.core.total_time', record.total_time],
      ['cmi.student_data.mastery_score', masteryScore],
      ['cmi.interactions._count', String(record.interactions.length + (session ? session.interactions.length : 0))],
      ['cmi.suspend_data (' + record.suspend_data.length + ' of ' + (quirk === 'suspend255' ? '255' : '4096') + ')', record.suspend_data],
      ['Launches', String(record.launches)]
    ];
    document.getElementById('model').innerHTML = rows.map(function (r) {
      return '<tr><th scope="row">' + escapeHTML(r[0]) + '</th><td>' + escapeHTML(r[1] === '' ? '(empty)' : r[1]) + '</td></tr>';
    }).join('');
  }

  /* ---------- Mastery score comes from the manifest, as in a real LMS import ---------- */
  function readManifest() {
    return fetch('../imsmanifest.xml', { cache: 'no-store' }).then(function (r) { return r.text(); }).then(function (xml) {
      var m = /<adlcp:masteryscore>\s*([\d.]+)\s*<\/adlcp:masteryscore>/.exec(xml);
      if (m) { masteryScore = m[1]; note('Read imsmanifest.xml: adlcp:masteryscore is ' + masteryScore); }
      else note('Error: imsmanifest.xml has no adlcp:masteryscore', true);
    }).catch(function () { note('Could not read imsmanifest.xml (open the harness over http). Using a mastery score of 80.'); });
  }

  window.harness = {
    log: log,
    get record() { return record; },
    get session() { return session; },
    launch: launch, exit: exit, reset: reset,
    errors: function () { return log.filter(function (e) { return e.err !== '0'; }); },
    quirk: quirk,
    get popup() { return popupWin; },
    /* Tests only: replace the stored learner record before a launch */
    setRecord: function (patch) { Object.keys(patch).forEach(function (k) { record[k] = patch[k]; }); saveRecord(); scheduleRender(); },
    ready: null,
    exited: 0
  };

  /* Quirk menu */
  var sel = document.getElementById('quirk');
  Object.keys(QUIRKS).forEach(function (k) {
    var o = document.createElement('option');
    o.value = k; o.textContent = QUIRKS[k]; if (k === quirk) o.selected = true;
    sel.appendChild(o);
  });
  sel.addEventListener('change', function () {
    var params = new URLSearchParams(location.search);
    if (sel.value) params.set('quirk', sel.value); else params.delete('quirk');
    params.set('autolaunch', '0');
    location.search = params.toString(); // The learner record is kept, so a quirk can be tried mid-way
  });
  if (quirk) note('Quirk mode: ' + QUIRKS[quirk]);

  renderModel();
  window.harness.ready = readManifest().then(function () {
    setState(record.launches ? 'Saved learner record found. Press Launch to resume.' : 'Press Launch to start the module.');
    var params = new URLSearchParams(location.search);
    if (params.get('autolaunch') !== '0') launch();
  });
})();
