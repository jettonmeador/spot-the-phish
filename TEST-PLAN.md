# Spot the Phish: test plan

What's tested automatically on every change, what a person should check by hand, and how to run it all. The automated checks catch regressions. The hand checks cover what a script can't judge: a real LMS, a real phone, and how it feels with a keyboard and a screen reader.

## How to run the checks

```bash
npm install            # once: axe-core and Playwright (Chromium)
npm run build          # imsmanifest.xml + dist/spot-the-phish-scorm12.zip
npm run check          # Tideline brand check: module, manager guide, harness pages
npm test               # all 4 test suites, in order
```

Or run the build, the check and the tests in one go:

```bash
npm run verify
```

Each suite can also run on its own, for example `node tests/quirks.test.cjs`. To look around by hand, run `npm run serve` and open:

- `http://localhost:8080/` (the module in preview mode)
- `http://localhost:8080/manager.html`
- `http://localhost:8080/harness/` (the strict LMS harness, with quirk modes)
- `http://localhost:8080/harness/scorm-again.html`

The harness only works over `http://`, not as a file.

## What's tested automatically

### `npm run build`: the package

- Every file the module references is in the zip, and nothing else: no manager guide, harness, vendor code or tests.
- **The package is clean.** The build fails if a packaged file has an address outside reserved domains (`.example`, `.test`, `example.com`; schema and SVG namespaces are allowed), anything that looks like tracking, or the preview's Open Graph tags (they're removed from the packaged `index.html`).
- `imsmanifest.xml` is valid against the IMS content packaging and ADL SCORM 1.2 schemas, with `adlcp:masteryscore` 80.

### `npm run check`: Tideline brand check (`scripts/check.cjs`)

On `index.html`, `manager.html`, `harness/index.html` and `harness/scorm-again.html`, at 1280px and 390px:

- every visible text element meets WCAG AA contrast
- form control borders reach 3:1
- no sideways scrolling at 390px
- no undefined `--tl-*` tokens and no raw hex colors in stylesheets

### `tests/scorm.test.cjs`: SCORM 1.2 end to end (strict harness)

1. **Launch 1:** opening screen, story, tells, 4 of 8 emails, then quit.
   - Checks every value sent: `entry` ab-initio, `lesson_status` incomplete, score min and max, exit suspend.
   - Checks the bookmark format and its length, and that commits are batched.
   - Checks the call order on quitting.
2. **Launch 2:** resume in the same email with the answers restored, fail at 67%, retake, pass at 100%, Finish.
   - Checks all 12 interactions, exit "", one `LMSFinish`, nothing sent after it, and `total_time`.
3. **Launch 3:** reopen and check nothing is undone.
4. **Preview mode:**
   - no LMS, a bookmark in the browser, Start over
   - the footer credit and the manager guide link
   - noindex, the Open Graph title, description and image
   - reopening at the top, and the welcome-back note going once the learner moves on

It also checks that the strict harness logged no SCORM errors.

### `tests/scorm-again.test.cjs`: second opinion

The same journey against scorm-again 3.7.2, an independent SCORM 1.2 runtime. It checks scorm-again's error code after every call and the record it would send to a server. scorm-again accepts calls after `LMSFinish`, so the strict harness stays the main check.

### `tests/quirks.test.cjs`: awkward LMSs

Quit and resume, then pass, under each harness quirk:

- `slow-commit`: 750 ms per commit, with few commits
- `popup`: launched in a new window
- `frameset`: an old-style frameset
- `suspend255`: `suspend_data` cut at 255 characters, and the bookmark never needs cutting

It also damages the saved bookmark to check that the module falls back to `lesson_location`.

### `tests/a11y.test.cjs`: accessibility and layout

- **Every state at 1280px and 390px:** axe-core (WCAG 2.2 A and AA) plus the brand rules. States include the opening screen, every scene and tell, the inbox, the link popover, feedback, the check, errors, not passed and passed.
- **Keyboard:**
  - the skip link
  - focus moves to each new heading, scene, email subject and piece of feedback
  - links show their real address on focus
  - Escape closes the popover and returns focus
  - the quiz uses real radio buttons and arrow keys
  - feedback starts with “Correct” or “Not quite”, not just a color
- **Touch:** press and hold shows the real address. Every control is at least 36px tall.
- **Reduced motion:** the wave and the scene movement stop, and only a short fade is left.
- **Print:** printing the finished screen prints only the summary card.
- **Not passed:** your answers come first, and the meter wording makes sense.
- **Small screens:**
  - on a 360 × 640 phone, the preview bar stays short and the title is on the first screen
  - on a 1366 × 768 laptop, an opened email's sender and subject are in view
- **Search engines:** every HTML page has `noindex, nofollow`.
- **Manager guide:** axe, the skip link and the heading structure.

## What a person should check by hand

Tick these before a release. Note the browser, device and LMS for each.

### In a real LMS

Use `SCORM-CLOUD-TEST.md` for the step-by-step version on SCORM Cloud, then repeat the short version in the LMS your learners will use.

- [ ] The zip uploads as SCORM 1.2 with no warnings, and the title is Spot the Phish.
- [ ] There's no gold Preview mode bar and no manager guide link inside the LMS.
- [ ] Quit halfway, then relaunch: it reopens in the same place with a Welcome back note, and the status is incomplete.
- [ ] Fail once, then pass: the status shows passed, the score 100 (or your last score), and the time adds up across visits.
- [ ] The LMS's question or interaction report shows the IDs `q1-sender` to `q6-clicked` (see `manager.html`).
- [ ] Reopening a passed module doesn't reset it.
- [ ] It works in each launch setting your LMS offers (new window, same window or frame) and in the LMS's own mobile app, if learners use one.
- [ ] Leave it idle for 30 minutes mid-way, then carry on: nothing is lost. LMS sessions can time out, but the module saves when the tab is hidden.

### On a phone

On an iPhone (Safari) and an Android phone (Chrome), ideally a small one:

- [ ] The opening screen, story and tells read well without zooming, and nothing scrolls sideways.
- [ ] In the inbox, opening an email replaces the list, and Inbox goes back.
- [ ] Press and hold on a link shows its real address and doesn't open anything. A quick tap does the same.
- [ ] Turn the phone sideways and back: the layout holds.
- [ ] Switch to another app mid-way, wait a minute, come back: still in the same place.
- [ ] With the text size set to the largest, buttons and the step bar still fit.
- [ ] Print the summary card (Share, then Print), or save it as a PDF.

### With a keyboard only

On a laptop, with no mouse:

- [ ] Tab reaches Skip to content first, then everything in a sensible order, always with a visible focus ring.
- [ ] Enter or Space works every button. Arrow keys choose quiz answers.
- [ ] In an email, Tab to a link: the real address shows at the bottom of the reader. Enter shows it in a popover, and Escape closes it and returns focus to the link.
- [ ] Nothing traps focus, and you can finish the whole module.
- [ ] At 200% and 400% browser zoom, the content reflows with no sideways scrolling, and nothing is cut off.

### With a screen reader

Try at least one of these pairings: VoiceOver with Safari (macOS or iPhone), NVDA with Firefox or Chrome (Windows), or TalkBack with Chrome (Android).

- [ ] The page title, the headings (one h1 per screen, then h2s) and the landmarks make sense when you browse them.
- [ ] The step bar reads each part's name, with done or locked, and the current step.
- [ ] The progress meter reads as a progress bar with “X% complete”.
- [ ] Each scene's picture has a description that adds to the text. Decorative pictures are skipped.
- [ ] In an email, each link reads its real address as its description.
- [ ] After Mark as safe or Report phishing, the feedback is read out, starting with “Correct” or “Not quite”.
- [ ] Quiz answers are a radio group with the question as its name, and feedback is read after Check answer.
- [ ] The finished screen reads the result, the score and the summary card.
- [ ] The Welcome back note is read when you return mid-way.

### Motion and display

- [ ] With “reduce motion” turned on, nothing slides or drifts.
- [ ] With Windows high contrast (forced colors) on, buttons, focus and Correct/Not quite labels are still visible.

### The public preview (GitHub Pages)

- [ ] The module, `manager.html` and the harness load.
- [ ] View the page source: `noindex, nofollow` is on every page.
- [ ] Paste the preview link into a chat or social app: the card shows the title, description and the share image (`assets/share.png`). Some apps cache cards, so try a fresh link if an old card shows.
- [ ] Start over clears the preview.

## Sign-off

| Check | Who | Device, browser, LMS | Date | Result |
| --- | --- | --- | --- | --- |
| Automated (`npm run verify`) | | | | |
| Real LMS | | | | |
| Phone | | | | |
| Keyboard only | | | | |
| Screen reader | | | | |
| Public preview | | | | |
