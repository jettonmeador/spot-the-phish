# Spot the Phish

A 10-minute phishing awareness module for front-line staff, packaged as **SCORM 1.2** so any LMS can track it. Learners read a short illustrated story, learn the 5 tells of a phishing email, practice on a mock inbox, and pass a 6-question check. It works on work laptops and phones, with a keyboard or a screen reader.

A Tideline Learning Studio project, built to the [Tideline brand kit](https://github.com/jettonmeador/brand-kit) rules (see `CLAUDE.md`). **All 3 milestones are done.**

Everything in it is fictional: Harborview Credit Union, its people and every address. Addresses use reserved domains (`.example`, `.test`, `example.com`) that can't reach a real site.

## What learners do

| Part | What happens | About |
| --- | --- | --- |
| Opening screen | The title, the time it takes, and what they'll be able to do by the end. | |
| 1. Why it works | A 5-scene illustrated story: Maya, a busy Monday, a convincing email, and the 5-second pause that stops it. | 2 min |
| 2. The 5 tells | Sender address, urgency, a link that doesn't match, an unexpected attachment, a request for a login or payment. Each one has a worked example. | 2 min |
| 3. Practice inbox | A mock mail app with 8 emails (5 phishing, 3 safe). Hover or press and hold a link to see its real address, then choose **Mark as safe** or **Report phishing**. Each answer explains which tells were there. | 4 min |
| 4. Check | 6 questions, one at a time, with feedback. The pass mark is 80% (5 of 6). Anyone who doesn't pass sees which answers missed and can retake the check straight away. | 2 min |
| Finished screen | The result, the score and a **What to do when you spot one** card that prints on its own. | |

A progress meter shows how far along learners are and about how many minutes are left. Their place is saved as they go, so they can stop between tasks and come back to the same spot.

## Preview it

**Locally:**

```bash
npm install
npm run serve
```

Then open `http://localhost:8080/`. Opened outside an LMS, the module runs in **preview mode**: a gold bar says so, nothing is reported anywhere, and the learner's place is kept in that browser (with a **Start over** button).

**On GitHub Pages:** in the repository's **Settings → Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`. The preview will be at `https://jettonmeador.github.io/spot-the-phish/`, with:

- the manager guide at `/manager.html`
- the test harness at `/harness/`

The `.nojekyll` file is already there.

The public preview:

- has Open Graph tags and a share image (`assets/share.png`), so a pasted link shows a proper card
- credits Tideline Learning Studio in the footer and links the guide for managers
- has `noindex, nofollow` on every page, so search engines leave it out

## Build the zip

```bash
npm install        # once
npm run build      # writes imsmanifest.xml and dist/spot-the-phish-scorm12.zip
```

The build:

- checks that every file the module uses is in the package, and nothing else
- removes the preview's share tags from the packaged copy of `index.html`
- **fails if the package has an outside address or anything that looks like tracking**
- validates the manifest against the SCORM 1.2 schemas

The zip is about 390 KB: the module, its fonts (self-hosted, so it works in LMSs that block outside requests), the manifest and its schema files. The manager guide, test harness, vendor code and tests aren't in it.

To remake the share image after changing the opening art: `node scripts/share-image.cjs`.

## Load it into an LMS

1. Upload `dist/spot-the-phish-scorm12.zip` as it is (don't unzip it) as a **SCORM 1.2** package. Most LMSs call this Add content, Upload course or Import package.
2. If the LMS asks how to decide completion, use the module's own status (“passed/failed” or “use SCORM status”). The 80% pass mark is in the manifest. If your LMS sends its own mastery score, that wins.
3. Any launch setting works: new window, same window or frame.
4. Launch it once yourself before assigning it. `SCORM-CLOUD-TEST.md` is a step-by-step check using SCORM Cloud's free account. `manager.html` explains what the LMS records and includes a 5-minute team huddle script.

### What it reports

- `cmi.core.lesson_status`: `incomplete` on the first launch, then `passed` or `failed`. It never downgrades `passed`.
- `cmi.core.score.raw` (0–100), with `score.min` 0 and `score.max` 100.
- `cmi.core.session_time` on every exit, adding up to `total_time`.
- `cmi.core.lesson_location` and `cmi.suspend_data`, with `cmi.core.exit = suspend`, so learners come back to the same email or question.
- One `cmi.interactions.n` per quiz answer: id (`q1-sender` to `q6-clicked`), type, response, correct pattern, result, weighting, latency and time.
- `cmi.core.exit = ""` when the learner presses **Finish the module**. Nothing is sent after `LMSFinish`.

### Built for awkward LMSs

- **Compact bookmark.** `suspend_data` is about 45 characters (never over 64), so an LMS that keeps only 255 characters still resumes. Format: `2~in~sec~max~st~tl~em~op~cur~q~qi~qr~att~sc~done`. Older milestone 1 bookmarks are still read.
- **Fallback.** If `suspend_data` comes back damaged, the module rebuilds the learner's place from `lesson_location`.
- **Saves less often.** Only changed values are sent. `LMSCommit` runs straight away only at milestones (start, a new part, a score, finish, leaving the page). Other changes are batched 20 seconds after the last one, and when the page is hidden.
- **Popups and frames.** The API is found up to 7 parent windows away, then through `window.opener`.
- **Guarded calls.** An LMS that throws an error can't stop the module.
- **Clean package.** No analytics, no outside requests, no outside links.

## Test it

```bash
npm run build      # the package and manifest
npm run check      # Tideline brand check: module, manager guide, harness pages
npm test           # SCORM end to end, scorm-again, LMS quirks, accessibility
```

Or run them all with `npm run verify`.

`TEST-PLAN.md` lists everything the tests cover, and what a person should check by hand in a real LMS, on a phone, and with a keyboard and a screen reader.

### Test harness

`harness/` is a local stand-in for an LMS. It launches the module, answers its SCORM 1.2 calls strictly, keeps the learner record between launches and logs every call, showing any rule broken as an error. Open it over `http://` (`npm run serve`), not as a file.

Its **LMS behaviour** menu (or `?quirk=` in the address) imitates awkward LMSs:

| Quirk | What the harness does |
| --- | --- |
| `slow-commit` | Every `LMSCommit` blocks for 750 ms |
| `popup` | Launches the module in a popup window |
| `frameset` | Loads the module inside an old-style frameset |
| `suspend255` | Silently cuts `cmi.suspend_data` to 255 characters |

`harness/scorm-again.html` runs the module against scorm-again, an independent open-source SCORM 1.2 runtime, as a second opinion.

## Files

| Path | What it is |
| --- | --- |
| `index.html` | The module (the story, tells and opening screen live here) |
| `js/content.js` | The 8 emails and 6 questions |
| `js/scorm.js` | `Tracker`: the SCORM 1.2 wrapper with a preview fallback |
| `js/app.js` | Module behaviour, including the bookmark format |
| `module.css` | Module styles (tokens only) |
| `fonts.css`, `fonts/` | Self-hosted Fraunces and Inter (SIL OFL) |
| `tokens.css`, `components.css`, `scripts/check.cjs` | Copied from the brand kit, unchanged |
| `assets/` | Logo mark, favicon and the preview's share image |
| `imsmanifest.xml`, `schemas/` | SCORM 1.2 manifest (generated) and its schema files |
| `dist/spot-the-phish-scorm12.zip` | **The package to upload to an LMS** |
| `manager.html`, `manager.css` | Guide for managers (preview only, not in the zip) |
| `SCORM-CLOUD-TEST.md` | Step-by-step SCORM Cloud check |
| `TEST-PLAN.md` | Automated and hand testing |
| `harness/` | The SCORM 1.2 test harness, quirk modes and the scorm-again page |
| `vendor/scorm-again/` | scorm-again 3.7.2 (MIT), for testing only |
| `scripts/` | `build.cjs` (zip), `serve.cjs` (local server), `share-image.cjs`, `check.cjs` (brand check) |
| `tests/` | The 4 test suites |
