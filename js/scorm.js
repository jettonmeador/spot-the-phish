/* =====================================================================
   Spot the Phish · Tracking layer
   ---------------------------------------------------------------------
   One small interface, two back ends:

   - LMS mode: finds the SCORM 1.2 API (window.API) in a parent frame or
     the opener, and reports lesson_status, score, session_time,
     lesson_location, suspend_data and quiz interactions.
   - Preview mode: no LMS found (for example on GitHub Pages). Nothing is
     reported anywhere; the learner's place is kept in this browser's
     localStorage so the bookmark still works.

   The rest of the module only talks to Tracker, never to window.API.

   Built to survive messy LMSs:
   - Bookmark is a short string (under 60 characters), so an LMS that
     cuts cmi.suspend_data at 255 characters still resumes correctly.
   - Values are only sent when they change, and LMSCommit runs right
     away only at milestones (a new part, a score, leaving). Everything
     else is committed in one batch after a quiet spell, so an LMS that
     is slow to commit doesn't make every click wait.
   - Every API call is guarded: an LMS that throws can't stop the module.
   ===================================================================== */
(function (global) {
  'use strict';

  var PASS_MARK = 80;              // Matches adlcp:masteryscore in imsmanifest.xml
  var SUSPEND_LIMIT = 255;         // SCORM 1.2 allows 4096, but some LMSs keep only 255. Stay under the smaller.
  var COMMIT_DELAY = 20000;        // Batch routine saves: commit 20 seconds after the last change
  var PREVIEW_KEY = 'spot-the-phish:preview:v2';

  /* ---------- Find the API (SCORM 1.2 RTE, section 3.3.6.1) ---------- */
  function scanForAPI(win) {
    var tries = 0;
    try {
      while (win && !win.API && win.parent && win.parent !== win && tries < 7) {
        tries++;
        win = win.parent;
      }
      return win && win.API ? win.API : null;
    } catch (e) {
      return null; // A cross-origin parent we can't read
    }
  }
  function findAPI() {
    var api = scanForAPI(global);
    if (!api) {
      try { if (global.opener) api = scanForAPI(global.opener); } catch (e) { api = null; }
    }
    return api;
  }

  /* ---------- CMITimespan: HHHH:MM:SS.SS ---------- */
  function timespan(ms) {
    var totalCs = Math.max(0, Math.round(ms / 10));
    var cs = totalCs % 100;
    var s = Math.floor(totalCs / 100) % 60;
    var m = Math.floor(totalCs / 6000) % 60;
    var h = Math.min(9999, Math.floor(totalCs / 360000));
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    return pad(h) + ':' + pad(m) + ':' + pad(s) + '.' + pad(cs);
  }

  var Tracker = {
    mode: 'preview',
    api: null,
    started: Date.now(),
    passMark: PASS_MARK,
    entry: 'ab-initio',
    learnerName: '',
    finished: false,
    interactionCount: 0,
    lastError: null,
    apiFound: false,
    sent: {},                      // Last value sent per key, so unchanged values aren't sent again
    dirty: false,                  // Values set since the last LMSCommit
    commitTimer: null,
    commits: 0,

    /* Start a session. Returns { state, location } saved last time, or nulls. */
    init: function () {
      var api = findAPI();
      this.started = Date.now();
      if (api) {
        this.apiFound = true;
        var ok = false;
        try { ok = String(api.LMSInitialize('')) === 'true'; } catch (e) { ok = false; }
        if (ok) {
          this.api = api;
          this.mode = 'lms';
        } else {
          // An API that refuses to start is reported, then we fall back to preview
          this.lastError = this.errorText();
        }
      }
      if (this.mode === 'lms') return this.initLMS();
      return this.initPreview();
    },

    initLMS: function () {
      var status = this.get('cmi.core.lesson_status');
      this.entry = this.get('cmi.core.entry') || 'ab-initio';
      this.learnerName = this.get('cmi.core.student_name') || '';
      var mastery = parseFloat(this.get('cmi.student_data.mastery_score'));
      if (!isNaN(mastery) && mastery >= 0 && mastery <= 100) this.passMark = mastery;
      var count = parseInt(this.get('cmi.interactions._count'), 10);
      this.interactionCount = isNaN(count) ? 0 : count;

      if (!status || status === 'not attempted') this.set('cmi.core.lesson_status', 'incomplete');
      this.set('cmi.core.score.min', '0');
      this.set('cmi.core.score.max', '100');
      this.set('cmi.core.exit', 'suspend'); // Until the learner finishes, leaving means "come back here"
      this.commit();

      var raw = this.get('cmi.suspend_data');
      this.sent['cmi.suspend_data'] = raw;
      this.sent['cmi.core.lesson_location'] = this.get('cmi.core.lesson_location');
      return {
        state: raw || null,
        location: this.get('cmi.core.lesson_location') || null,
        status: status
      };
    },

    initPreview: function () {
      var saved = null;
      try { saved = JSON.parse(global.localStorage.getItem(PREVIEW_KEY) || 'null'); } catch (e) { saved = null; }
      if (saved && typeof saved.state !== 'string') saved = null;
      if (saved) this.entry = 'resume';
      return { state: saved ? saved.state : null, location: saved ? saved.location : null, status: saved ? saved.status : null };
    },

    /* ---------- Low-level LMS calls ---------- */
    get: function (key) {
      if (this.mode !== 'lms' || this.finished) return '';
      try {
        var v = this.api.LMSGetValue(key);
        return v == null ? '' : String(v);
      } catch (e) { this.lastError = key + ': ' + e.message; return ''; }
    },
    set: function (key, value) {
      if (this.mode !== 'lms' || this.finished) return true; // Nothing may be sent after LMSFinish
      value = String(value);
      try {
        var ok = String(this.api.LMSSetValue(key, value)) === 'true';
        if (!ok) this.lastError = key + ': ' + this.errorText();
        else { this.sent[key] = value; this.dirty = true; }
        return ok;
      } catch (e) { this.lastError = key + ': ' + e.message; return false; }
    },
    /* Set only if the value differs from what the LMS already has */
    setChanged: function (key, value) {
      if (this.sent[key] === String(value)) return true;
      return this.set(key, value);
    },
    commit: function () {
      if (this.mode !== 'lms' || this.finished) return true;
      clearTimeout(this.commitTimer);
      this.commitTimer = null;
      this.dirty = false;
      this.commits++;
      try { return String(this.api.LMSCommit('')) === 'true'; }
      catch (e) { this.lastError = 'LMSCommit: ' + e.message; return false; }
    },
    /* Commit later, in one batch, unless something urgent commits first */
    commitSoon: function () {
      if (this.mode !== 'lms' || this.finished || this.commitTimer) return;
      var self = this;
      this.commitTimer = setTimeout(function () { self.commitTimer = null; if (self.dirty) self.commit(); }, COMMIT_DELAY);
    },
    /* Commit now if anything is waiting (the page is being hidden or closed) */
    flush: function () {
      if (this.dirty) this.commit();
    },
    errorText: function () {
      try {
        var code = this.api.LMSGetLastError();
        return code + ' ' + this.api.LMSGetErrorString(code);
      } catch (e) { return 'unknown'; }
    },

    /* ---------- What the module calls ---------- */
    /* Save the bookmark: where the learner is (location) and what they've
       done (bookmark, a short string the module builds). opts.urgent
       commits now; otherwise the commit is batched. */
    save: function (bookmark, location, opts) {
      opts = opts || {};
      if (bookmark.length > SUSPEND_LIMIT) bookmark = bookmark.slice(0, SUSPEND_LIMIT); // Never happens: about 50 characters
      if (this.mode === 'lms') {
        this.setChanged('cmi.core.lesson_location', location);
        this.setChanged('cmi.suspend_data', bookmark);
        if (opts.commit === false) return;
        if (opts.urgent) { if (this.dirty) this.commit(); }
        else if (this.dirty) this.commitSoon();
      } else {
        try {
          var prev = JSON.parse(global.localStorage.getItem(PREVIEW_KEY) || 'null');
          global.localStorage.setItem(PREVIEW_KEY, JSON.stringify({
            state: bookmark, location: location, status: prev && prev.status ? prev.status : 'incomplete'
          }));
        } catch (e) { /* Private browsing: no bookmark, the module still works */ }
      }
    },

    /* Record one quiz answer as a SCORM 1.2 interaction (write-only in 1.2). */
    recordInteraction: function (q) {
      if (this.mode !== 'lms') return;
      var n = 'cmi.interactions.' + this.interactionCount + '.';
      this.set(n + 'id', q.id);
      this.set(n + 'type', 'choice');
      this.set(n + 'correct_responses.0.pattern', q.correct);
      this.set(n + 'student_response', q.response);
      this.set(n + 'result', q.isCorrect ? 'correct' : 'wrong');
      this.set(n + 'weighting', '1');
      this.set(n + 'latency', timespan(q.latencyMs));
      this.set(n + 'time', new Date().toTimeString().slice(0, 8));
      this.interactionCount++;
    },

    /* Report the check result. score is 0-100. */
    reportScore: function (score) {
      var status = score >= this.passMark ? 'passed' : 'failed';
      if (this.mode === 'lms') {
        this.setChanged('cmi.core.score.raw', String(score));
        this.setChanged('cmi.core.lesson_status', status);
        this.commit();
      } else {
        try {
          var prev = JSON.parse(global.localStorage.getItem(PREVIEW_KEY) || 'null') || {};
          prev.status = status;
          global.localStorage.setItem(PREVIEW_KEY, JSON.stringify(prev));
        } catch (e) { /* ignore */ }
      }
      return status;
    },

    /* The learner reached the end. A fresh launch after this starts over. */
    markComplete: function () {
      if (this.mode === 'lms') {
        this.set('cmi.core.exit', '');
        this.commit();
      }
    },

    /* End the session: session_time, then LMSFinish. Safe to call twice. */
    finish: function () {
      if (this.finished) return;
      if (this.mode !== 'lms') { this.finished = true; return; }
      this.set('cmi.core.session_time', timespan(Date.now() - this.started));
      this.commit();
      this.finished = true; // From here on, set and commit send nothing
      try { this.api.LMSFinish(''); } catch (e) { this.lastError = 'LMSFinish: ' + e.message; }
    },

    /* Preview only: forget the saved place. */
    resetPreview: function () {
      try { global.localStorage.removeItem(PREVIEW_KEY); } catch (e) { /* ignore */ }
    },

    timespan: timespan
  };

  global.Tracker = Tracker;
})(window);
