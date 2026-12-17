/* =====================================================================
   Spot the Phish · scorm-again check
   ---------------------------------------------------------------------
   A second, independent SCORM 1.2 runtime: scorm-again (MIT,
   vendor/scorm-again). This page keeps a learner record between launches
   the way an LMS would, loads it into a fresh Scorm12API on each launch,
   logs every call with scorm-again's own error code, and saves what
   scorm-again would send to an LMS server (renderCommitCMI) on commit
   and finish.

   scorm-again is more lenient than harness.js in one way: it accepts
   LMSSetValue after LMSFinish. The strict harness covers that rule.
   Testing only: vendor/ is never put in the upload zip.
   ===================================================================== */
(function () {
  'use strict';

  var RECORD_KEY = 'spot-the-phish:scorm-again-record:v1';
  var MODULE_URL = '../index.html';
  var frame = document.getElementById('module-frame');
  var logList = document.getElementById('log');
  var logCount = document.getElementById('log-count');
  var errCount = document.getElementById('err-count');
  var stateEl = document.getElementById('state');
  var modelBody = document.getElementById('model');
  var masteryScore = '';

  function blankRecord() {
    return {
      launches: 0, entry: 'ab-initio', lesson_status: 'not attempted', lesson_location: '',
      score: { raw: '', min: '', max: '' }, total_time: '0000:00:00.00', suspend_data: '',
      exit: '', session_time: '', interactions: []
    };
  }
  var record;
  try { record = JSON.parse(localStorage.getItem(RECORD_KEY)) || blankRecord(); } catch (e) { record = blankRecord(); }
  function saveRecord() { localStorage.setItem(RECORD_KEY, JSON.stringify(record)); renderModel(); }

  var log = [];
  var api = null;
  var session = null;
  function q(v) { return typeof v === 'string' ? JSON.stringify(v) : String(v); }
  function escapeHTML(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function addLog(fn, args, ret, err, note) {
    var entry = { n: log.length + 1, t: Date.now(), fn: fn, args: args, ret: ret, err: err || '0', note: note || '' };
    log.push(entry);
    var li = document.createElement('li');
    li.className = 'hx-log__row' + (entry.err !== '0' ? ' is-error' : '') + (fn === 'note' ? ' is-note' : '');
    li.innerHTML = '<span class="hx-log__n">' + entry.n + '</span><span class="hx-log__call">' +
      (fn === 'note' ? escapeHTML(note) : fn + '(' + args.map(function (a) { return escapeHTML(q(a)); }).join(', ') + ') <span class="hx-log__ret">→ ' + escapeHTML(q(ret)) + '</span>') +
      '</span>' + (entry.err !== '0' && fn !== 'note' ? '<span class="hx-log__err">Error ' + entry.err + ': ' + escapeHTML(note) + '</span>' : '');
    logList.appendChild(li);
    li.scrollIntoView({ block: 'nearest' });
    var errs = log.filter(function (e) { return e.err !== '0'; }).length;
    logCount.textContent = log.length + (log.length === 1 ? ' entry' : ' entries');
    errCount.textContent = errs ? 'Error: ' + errs + (errs === 1 ? ' error' : ' errors') : 'No errors';
    errCount.classList.toggle('is-error', errs > 0);
  }
  function note(text, isError) { addLog('note', [], '', isError ? '101' : '0', text); }
  function setState(t) { stateEl.textContent = t; }

  /* Copy what scorm-again would send to a server into the saved record */
  function persist(final) {
    var cmi = api.renderCommitCMI(true).cmi;
    var core = cmi.core || {};
    record.lesson_status = core.lesson_status || record.lesson_status;
    record.lesson_location = core.lesson_location || '';
    record.score = { raw: core.score.raw || '', min: core.score.min || '', max: core.score.max || '' };
    record.suspend_data = cmi.suspend_data || '';
    record.exit = core.exit || '';
    if (final) {
      record.session_time = core.session_time || '';
      record.total_time = core.total_time || record.total_time; // scorm-again adds session_time to total_time
      var its = cmi.interactions || {};
      Object.keys(its).sort(function (a, b) { return a - b; }).forEach(function (k) { record.interactions.push(its[k]); });
      record.entry = record.exit === 'suspend' ? 'resume' : '';
    }
    saveRecord();
  }

  function buildAPI() {
    var a = new window.Scorm12API({ autocommit: false, logLevel: 5 });
    a.loadFromJSON({
      core: {
        student_id: 'learner-0042', student_name: 'Rivera, Sam', entry: record.entry,
        lesson_status: record.lesson_status, lesson_location: record.lesson_location,
        score: record.score, total_time: record.total_time
      },
      suspend_data: record.suspend_data,
      student_data: { mastery_score: masteryScore }
    });
    var lastError = a.LMSGetLastError.bind(a);
    ['LMSInitialize', 'LMSFinish', 'LMSGetValue', 'LMSSetValue', 'LMSCommit'].forEach(function (fn) {
      var real = a[fn].bind(a);
      a[fn] = function () {
        var args = [].slice.call(arguments);
        var ret = real.apply(null, args);
        var err = String(lastError());
        if (fn === 'LMSSetValue' && session && session.finished) err = 'late';
        var why = err === 'late' ? 'Called after LMSFinish' : (err !== '0' ? a.LMSGetErrorString(err) : '');
        addLog(fn, args, String(ret), err === 'late' ? '101' : err, why);
        if (fn === 'LMSInitialize' && String(ret) === 'true') { session.initialized = true; record.launches++; saveRecord(); }
        if (fn === 'LMSCommit' && String(ret) === 'true') persist(false);
        if (fn === 'LMSFinish' && String(ret) === 'true') { session.finished = true; persist(true); }
        return ret;
      };
    });
    return a;
  }

  function launch() {
    if (session && session.initialized && !session.finished) return;
    api = buildAPI();
    window.API = api;
    session = { initialized: false, finished: false };
    note('Launch ' + (record.launches + 1) + ': cmi.core.entry is "' + record.entry + '"');
    frame.src = MODULE_URL + '?launch=' + Date.now();
    setState('Module running.');
    btnLaunch.disabled = true;
    btnExit.disabled = false;
  }
  function exit() {
    var wasRunning = session && session.initialized && !session.finished;
    frame.src = 'about:blank';
    frame.addEventListener('load', function check() {
      frame.removeEventListener('load', check);
      if (wasRunning && !session.finished) note('Error: the module was closed without calling LMSFinish', true);
      setState('Module closed.');
      btnLaunch.disabled = false;
      btnExit.disabled = true;
      window.harness.exited++;
    });
  }
  function reset() {
    record = blankRecord();
    saveRecord();
    log.length = 0; logList.innerHTML = '';
    logCount.textContent = '0 entries'; errCount.textContent = 'No errors'; errCount.classList.remove('is-error');
    note('Learner record cleared. The next launch is a first attempt.');
  }

  function renderModel() {
    var rows = [
      ['cmi.core.lesson_status', record.lesson_status],
      ['cmi.core.score.raw', record.score.raw],
      ['cmi.core.score.min / max', record.score.min + ' / ' + record.score.max],
      ['cmi.core.lesson_location', record.lesson_location],
      ['cmi.core.entry (next launch)', record.entry === '' ? '(empty)' : record.entry],
      ['cmi.core.exit (last set)', record.exit === '' ? '(empty)' : record.exit],
      ['cmi.core.session_time (last)', record.session_time],
      ['cmi.core.total_time', record.total_time],
      ['cmi.student_data.mastery_score', masteryScore],
      ['cmi.interactions._count', String(record.interactions.length)],
      ['cmi.suspend_data (' + record.suspend_data.length + ' characters)', record.suspend_data]
    ];
    modelBody.innerHTML = rows.map(function (r) {
      return '<tr><th scope="row">' + escapeHTML(r[0]) + '</th><td>' + escapeHTML(r[1] === '' ? '(empty)' : r[1]) + '</td></tr>';
    }).join('');
  }

  function readManifest() {
    return fetch('../imsmanifest.xml').then(function (r) { return r.text(); }).then(function (xml) {
      var m = /<adlcp:masteryscore>(\d+)<\/adlcp:masteryscore>/.exec(xml);
      masteryScore = m ? m[1] : '';
      note('Read adlcp:masteryscore ' + (masteryScore || '(none)') + ' from imsmanifest.xml');
    }).catch(function () { note('Could not read imsmanifest.xml: run npm run build first', true); });
  }

  var btnLaunch = document.getElementById('btn-launch');
  var btnExit = document.getElementById('btn-exit');
  btnLaunch.addEventListener('click', launch);
  btnExit.addEventListener('click', exit);
  document.getElementById('btn-reset').addEventListener('click', reset);
  document.getElementById('btn-clear-log').addEventListener('click', function () {
    log.length = 0; logList.innerHTML = ''; logCount.textContent = '0 entries'; errCount.textContent = 'No errors'; errCount.classList.remove('is-error');
  });

  window.harness = {
    log: log,
    get record() { return record; },
    get api() { return api; },
    launch: launch, exit: exit, reset: reset, exited: 0,
    errors: function () { return log.filter(function (e) { return e.err !== '0'; }); }
  };
  if (!window.Scorm12API) { note('Error: vendor/scorm-again/scorm12.min.js did not load', true); return; }
  renderModel();
  window.harness.ready = readManifest().then(function () {
    setState(record.launches ? 'Saved learner record found. Press Launch to resume.' : 'Press Launch to start the module.');
    if (new URLSearchParams(location.search).get('autolaunch') !== '0') launch();
  });
})();
