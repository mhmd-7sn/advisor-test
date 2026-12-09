# RAFAAH Financial Coach Program: Final Exam

A static, Arabic (RTL), fully responsive web app for the final exam of the **RAFAAH Financial Coach Program** (Cohort 02).
There is no sign-in and no database. The site is plain HTML/CSS/JS served by **GitHub Pages**. Grading and email are handled by a
small **Google Apps Script** web app that runs under the Training Director's Google Workspace account (mhmd@rafaah.ai).

**What students go through:**

1. **Name**: first and last name in English (Latin) letters. A live preview shows the name in the certificate font, and the student must confirm the spelling.
2. **Email**: entered twice. A clear warning says the certificate goes to this address only, the address is not verified, and the certificate cannot be re-sent.
3. **Instructions**: 50 questions, 100 points (2 each), pass mark 70, one session, 90-minute limit, restart on timeout or refresh. A prominent notice says **AI tools are not allowed**.
4. **Exam**:
   - One question per screen.
   - A sticky progress bar with a gold shimmer, an "answered X of 50" counter, a countdown timer and level badges.
   - Milestone toasts at 25%, 50%, 75% and 100%. Correct answers are never revealed during the exam.
   - A question map, flag-for-review, case-study panels, and keyboard support (1–4 and the arrow keys).
5. **Results**:
   - **Pass**: confetti, an animated score, an on-screen certificate and a PDF download.
   - **Fail**: a calm, encouraging screen.
   - **Both**: a full, filterable answer review.
   - **Email**: one email (CC mhmd@rafaah.ai) with the score and a full review table. Students who pass also get the certificate PDF attached.

---

## How it works

```
 Student's browser (GitHub Pages, docs/)                Google Apps Script (runs as mhmd@rafaah.ai)
 ─────────────────────────────────────────              ──────────────────────────────────────────────
 questions + options only (NO answers)                  Code.gs       grading, validation, email HTML
 builds the certificate PDF (html2canvas+jsPDF)  ──►    AnswerKey.gs  PRIVATE answer key + explanations
 POST {name, email, answers[50], times,                 MailApp       one email to student, CC RAFAAH,
       certificateId, certificatePdfBase64}                           certificate attached only if passed
                                                 ◄──    {ok, score, correctCount, passed, review[], emailSent}
```

* The **answer key is not in this repository**. It lives only in `AnswerKey.gs`, which you paste into the Apps Script project by hand.
  `.gitignore` blocks it from being committed. If it's missing, the service refuses to grade with a clear error message.
* The browser sends `Content-Type: text/plain` with a JSON body, which avoids a CORS preflight. Apps Script replies with JSON.
* The certificate PDF is built in the browser **before** submission, because it doesn't depend on the score.
  Apps Script attaches it **only if the student passed**.

## Repository structure

```
/                          (repository root)
├── docs/                  ← THE WEBSITE (GitHub Pages serves this folder: "main" branch, "/docs")
│   ├── index.html
│   ├── config.js          ← paste the Apps Script URL here
│   ├── .nojekyll
│   └── assets/
│       ├── css/styles.css
│       ├── js/app.js            exam flow, timer, gamification, results
│       ├── js/certificate.js    A4 landscape certificate → PDF
│       ├── js/questions.js      50 questions + 3 case studies (NO answers / explanations)
│       ├── img/                 RAFAAH logo (resized, unaltered), favicon, certificate corner ornament
│       ├── fonts/               Noto Sans Arabic, EB Garamond, Great Vibes (self-hosted, SIL OFL)
│       └── vendor/              canvas-confetti 1.9.3, html2canvas 1.4.1, jsPDF 2.5.2 (same files jsDelivr serves)
├── apps-script/
│   ├── Code.gs            ← paste into the Apps Script project
│   └── appsscript.json    ← optional manifest (scopes, web-app settings, time zone)
├── .gitignore             ← keeps AnswerKey.gs, dev tools, screenshots and zips out of the repo
├── .nojekyll
└── README.md

NOT in the repository (kept privately):
  AnswerKey.gs             ← the answer key; you receive it separately and paste it into Apps Script
  dev/                     ← local build script, mock server and automated tests (developer only)
```

All paths in the site are relative, so it works at `https://<user>.github.io/<repo>/` and on any other static host.
Fonts and libraries are self-hosted, so the site makes no third-party requests and the certificate always renders with the right fonts.

---

## Deployment guide (step by step, no coding needed)

You need: the `apps-script/Code.gs` file from this repo, the **private** `AnswerKey.gs` file (sent to you separately), and about 20 minutes.

### Step 1: Create the grading service (Google Apps Script)

1. In your browser, make sure you're signed in to Google as **mhmd@rafaah.ai**. Emails will be sent from this account.
2. Go to **https://script.google.com** and click **New project**.
3. Click **Untitled project** at the top and rename it to `RAFAAH Exam Grader`.
4. **Paste Code.gs:**
   - In the editor you'll see a file called `Code.gs`. Select everything in it and delete it.
   - Open `apps-script/Code.gs` from this repository, copy **all** of it, and paste it in.
   - Click the save icon.
5. **Add the answer key:**
   - In the left panel, click **+** next to *Files* and choose **Script**. Name it `AnswerKey`. The editor adds `.gs` automatically.
   - Delete the sample text in the new file.
   - Paste the **entire contents of your private `AnswerKey.gs`** and save.
6. *(Recommended)* **Set the manifest and time zone:**
   - Click the gear icon (**Project Settings**) and tick **Show "appsscript.json" manifest file in editor**.
   - Back in the editor, open `appsscript.json` and replace its content with `apps-script/appsscript.json` from this repo.
   - Change `"timeZone"` if needed, for example `"Africa/Cairo"`, `"Asia/Riyadh"` or `"Asia/Dubai"`. This only affects the submission time shown in emails.
7. **Authorize and send yourself a test email:**
   - In the toolbar's function drop-down, choose **`sendTestEmailToMe`** and click **Run**.
   - Google will ask for permission: click **Review permissions**, choose mhmd@rafaah.ai, then click **Allow**. The script only asks to send email as you.
   - Check your inbox for a "[TEST]" result email.
8. **Deploy it as a web app:**
   - Click **Deploy → New deployment**. Click the gear next to *Select type* and choose **Web app**.
   - Description: `RAFAAH exam v1`.
   - **Execute as: Me (mhmd@rafaah.ai)**.
   - **Who has access: Anyone**. This is required so students can submit without signing in.
   - Click **Deploy** and authorize again if asked.
   - **Copy the Web app URL.** It looks like `https://script.google.com/macros/s/AKfy…/exec`.
9. **Check it works:** paste that URL into a new browser tab. You should see something like
   `{"ok":true,"service":"RAFAAH exam grader","answerKeyLoaded":true,...}`.
   If you see `"answerKeyLoaded":false`, the AnswerKey file is missing or incomplete. Repeat step 5.

> **Updating the script later:** if you ever edit Code.gs or AnswerKey.gs, go to **Deploy → Manage deployments**, click the pencil,
> set **Version: New version**, then click **Deploy**. This keeps the **same URL**. Choosing *New deployment* instead creates a different URL.

### Step 2: Connect the website to the grading service

1. Open `docs/config.js`. On GitHub, open the file and click the pencil icon to edit.
2. Replace `PASTE_YOUR_APPS_SCRIPT_WEB_APP_URL_HERE` with the URL you copied. Keep the quotes:
   ```js
   APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfy..../exec',
   ```
3. Save or commit the change. Until this is done, the site shows "the exam is not activated yet" and won't let anyone start.

### Step 3: Publish the website with GitHub Pages

1. Create a **public** repository on GitHub (GitHub Free only serves Pages from public repos) and push this project to it.
   Because of `.gitignore`, the answer key and developer files are never uploaded.
2. In the repository, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **Deploy from a branch**.
4. Under **Branch**, choose **`main`** and folder **`/docs`**, then click **Save**.
5. Wait 1–2 minutes and refresh the page. GitHub shows your site address, for example `https://<your-user>.github.io/<repo-name>/`.
   Share this link with students.

*(Other option: you can also drag-and-drop the `docs` folder onto https://app.netlify.com/drop or any static host.)*

### Step 4: Do a full test submission

1. Open the site on your phone and on a computer, and check that the logo, fonts and layout look right.
2. Take the exam using **your own email address**. Answer quickly, because you don't need to pass for this test.
3. Check that:
   - the result screen appears;
   - an email arrives at your address, with a copy at mhmd@rafaah.ai;
   - the review table lists all 50 questions;
   - if you passed, the certificate PDF is attached and matches the download button.
4. If the email doesn't arrive, open the Apps Script project, go to **Executions** (left panel), and read the error message.

---

## Changing settings

| What | Where |
|---|---|
| **Pass mark** (default 70) | `apps-script/Code.gs` → `CONFIG.PASS_MARK` (enforced) **and** `docs/config.js` → `PASS_MARK` (display). Keep both in sync. |
| **Time limit** (default 90 min) | `Code.gs` → `CONFIG.TIME_LIMIT_MINUTES` (server check, with `TIME_GRACE_MINUTES` tolerance) **and** `docs/config.js` → `TIME_LIMIT_MINUTES` (the countdown). The instructions text in `docs/index.html` says "90 دقيقة"; update it too. |
| **Warning colour threshold** | `docs/config.js` → `WARNING_MINUTES` (default 10). |
| **CC address / reply-to / contact** | `Code.gs` → `CONFIG.CC_EMAIL`, `REPLY_TO`, `CONTACT_EMAIL`; `docs/config.js` → `CONTACT_EMAIL`; the two `mailto:` links in `docs/index.html`. |
| **Logo in the email** | Once the site is live, set `Code.gs` → `CONFIG.LOGO_URL` to `https://<user>.github.io/<repo>/assets/img/rafaah-logo-256.png`. Without it, the email shows the "RAFAAH.ai" wordmark. |
| **Signatory on the certificate** | `docs/config.js` → `SIGNATORY_NAME`, `SIGNATORY_TITLE`, `COURSE_NAME_EN`. |

After changing `Code.gs`, redeploy as a **new version** (see the note in Step 1). After changing files in `docs/`, commit; Pages republishes automatically.

**Changing the questions:**
- `docs/assets/js/questions.js` (public) and `AnswerKey.gs` (private) must describe the same 50 questions in the same order.
- The developer build script (`dev/build.py`) regenerates both from the master JSON file.
- Re-paste `AnswerKey.gs` into Apps Script and redeploy a new version.

## Email quota

Apps Script `MailApp` on Google Workspace can send to about **1,500 recipients per day**. Each submission uses **2** (the student plus the CC), so that's about **750 submissions per day**.
A personal @gmail.com account would be limited to 100 recipients per day.
If the quota runs out, students still see their result on screen. They're told the email couldn't be sent and to contact RAFAAH, and passed students can still download their certificate.

## Security, privacy and known limitations

* **Answer key:** not in the repository or the website. Students only see correct answers and explanations **after** they submit, in the review.
  Anyone who has submitted once could share those answers with others. If that matters, rotate or shuffle questions between cohorts.
* **Certificate authenticity:** the PDF is generated in the student's browser, so the app can't make it tamper-proof.
  The authoritative record is the result email CC'd to mhmd@rafaah.ai, which includes the student's name, score and certificate ID (`RFCP-YYYYMMDD-XXXXXX`).
  Use it to verify any certificate presented to you.
* **Open endpoint:** the Apps Script URL accepts submissions from anyone who has it, as required for no sign-in.
  - Submissions are validated: 50 answers, a valid email, a Latin-letter name, a certificate ID and a time window.
  - Resending the same certificate ID within 6 hours doesn't send a second email.
* **Time limit:**
  - The browser enforces the 90-minute countdown.
  - The script also rejects submissions whose own timestamps show more than 90 + 5 minutes.
  - These timestamps come from the student's device, so a technically skilled user could fake them.
* **"No AI" rule:** this is a policy the student agrees to. The app adds light deterrents: copying the question text and right-clicking are disabled during the exam. It cannot technically detect AI use.
* **One session:** answers are kept only in memory, never in localStorage or cookies. Refreshing, closing the page or timing out means starting again, and the browser warns before leaving mid-exam.
* **Data:** nothing is stored by the site. Personal data (name, email, answers) goes only to the Apps Script, which emails it and keeps no copy apart from its standard execution logs.

## Developer notes (`dev/`, kept out of the public repo)

* `python3 dev/build.py` regenerates `docs/assets/js/questions.js` (public) and `AnswerKey.gs` (private) from `dev/source/exam-master.json`. It also builds the self-hosted fonts and logo sizes.
* `node dev/mock-server.js 8787` serves `docs/` locally and runs the **real** `Code.gs` + `AnswerKey.gs` with stubbed Google services. "Sent" emails and PDFs are written to `dev/outbox/`.
* `node dev/tests/test-apps-script.js` runs the grading, validation and email unit tests.
* `python3 dev/tests/e2e.py` runs the Playwright end-to-end tests at mobile, tablet and desktop sizes and saves screenshots.
* `python3 dev/check-no-key.py` scans every tracked file and the release zip for leaked answers or explanations.

## Brand

Colours follow the RAFAAH brand book:
- **Emerald `#003D27`**: primary colour.
- **Gold `#D8A649`**: details and highlights, used as a subtle metallic gradient. Never used for errors or long text.
- **Ivory `#FDFCF8`**: space and backgrounds.

Fonts: Noto Sans Arabic for the Arabic UI and EB Garamond for Latin display text. The certificate signature uses Great Vibes.

The logo is only resized, never recoloured or stretched. It always sits on ivory, with the clear space built into the file.
