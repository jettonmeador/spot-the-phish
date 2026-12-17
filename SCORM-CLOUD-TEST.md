# Testing Spot the Phish on SCORM Cloud

SCORM Cloud (by Rustici Software) is the usual place to check a SCORM package against a real LMS engine. The free trial account is enough for this test. It takes about 20 minutes.

> These steps were written without opening SCORM Cloud, from how it's usually laid out. Menu names may differ a little. If a label doesn't match, look for the nearest equivalent.

## Before you start

- [ ] Build the package: `npm run build`. Upload `dist/spot-the-phish-scorm12.zip`. Don't unzip it.
- [ ] Have 2 browser windows ready, so you can close the course mid-way and reopen it.

## 1. Create a free account

1. Go to scorm.com and choose **SCORM Cloud**, then **Sign up** or **Try it free**.
2. Confirm your email and sign in. You land on the SCORM Cloud dashboard (the "App" or "Library" view).

## 2. Upload the package

1. Open **Library** (or **Content**), then **Add Content** (or **Import**).
2. Choose **Upload a file**, pick `spot-the-phish-scorm12.zip`, and press **Import Course**.
3. Check:
   - [ ] The import succeeds with no errors or warnings about the manifest.
   - [ ] The course title is **Spot the Phish**.
   - [ ] The learning standard shows as **SCORM 1.2**.

## 3. First launch: quit halfway

1. Open the course in the Library and press **Launch** (SCORM Cloud makes a test registration for you).
2. Check:
   - [ ] The opening screen shows with the title, "About 10 minutes" and the 4 goals.
   - [ ] There's **no** gold "Preview mode" bar. If you see it, the module didn't find the LMS.
   - [ ] There's **no** "guide for managers" link in the footer.
3. Press **Start the module**, go through the story and the 5 tells, and answer 3 or 4 emails in the practice inbox. Leave one email open.
4. Close the course window (or press **Exit** or **Return to SCORM Cloud** if the player shows one). Don't press Finish.

## 4. Check what was saved

Open the course's **Registrations** (or **Reports**), pick the test registration, and look at its details and the debug log ("View registration" or "Launch history").

- [ ] Completion/success: **incomplete**, no score yet.
- [ ] Total time is a few minutes, not zero.
- [ ] `cmi.core.lesson_location` is like `inbox-mailbox` (the email that was open).
- [ ] `cmi.suspend_data` is a short string starting `2~1~2~`, about 45 characters.
- [ ] `cmi.core.exit` was `suspend`.
- [ ] The debug log shows no errors (look for red entries or error codes other than 0).

## 5. Second launch: resume, then pass

1. Launch the course again from the same registration.
2. Check:
   - [ ] A **Welcome back** note greets the learner by first name.
   - [ ] The practice inbox opens on the same email, with earlier answers still marked.
3. Finish the inbox and take the check. **Get 2 questions wrong on purpose** the first time.
4. Check:
   - [ ] The result says **Not quite there yet** with 67%.
5. Press **Retake the check** and answer everything correctly.
6. Check:
   - [ ] The finished screen says **You've finished Spot the Phish**, Passed, 100%.
   - [ ] **Print this card** prints only the summary card (use Print preview).
7. Press **Finish the module**, then close the window.

## 6. Check the final record

Back in the registration details:

- [ ] Completion: **completed** or **passed**. Success: **passed**. (SCORM Cloud splits SCORM 1.2's single `lesson_status` into completion and success.)
- [ ] Score: **100** (raw), min 0, max 100.
- [ ] Total time is the sum of both visits.
- [ ] Interactions: **12** (6 from the failed attempt, 6 from the pass), with IDs `q1-sender` to `q6-clicked`. The first attempt's `q1-sender` and `q4-attachment` show as **wrong**.
- [ ] `cmi.core.exit` was empty on the last session (a normal finish, not suspend).
- [ ] The debug log has no errors, and no calls after `LMSFinish`.

## 7. Reopen and retest

1. Launch once more. Check:
   - [ ] It opens on the finished screen, still **passed**.
   - [ ] Status in the registration is still passed after you close it.
2. To test from scratch, **reset** or **delete** the registration (or make a new one) and repeat from step 3.

## Optional: other launch settings

In the course's **Launch behaviour** (or **Settings**), you can try:

- [ ] **New window** versus **Frameset** player. The module should work the same in both.
- [ ] A small or phone-sized window. Nothing should need sideways scrolling.

## If something fails

- Note the step, what you saw and what the registration details showed.
- Download or copy the debug log for that launch.
- To compare, run the same journey locally in the test harness (`npm run serve`, then `http://localhost:8080/harness/`), which logs every call.
