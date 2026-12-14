# Job AI Filler

A Chrome extension that fills job application forms from your own résumé data. It reads the form's fields, works out which fact from your profile belongs in each one, shows you the result for approval, and writes only the rows you tick.

Your résumé can be JSON, TXT, or Markdown. The AI provider can be Google Gemini or any OpenAI-compatible endpoint. Nothing is submitted by the extension: Next and Submit stay yours.

**New here? Read [GUIDE.md](GUIDE.md).** It covers installation, profile preparation, provider setup, the daily workflow, troubleshooting, and the safety rules.

## Status

| Area | State |
|---|---|
| Field scanning, sensitive-field filter, review list, guarded fill, per-site permission prompt | Working |
| Offline prefill for name, email, phone, city, LinkedIn, country | Working |
| AI provider client: Gemini and OpenAI-compatible endpoints, endpoint validation, grounding checks | Written in `extension/suggest.js`, not called by the panel yet |
| Provider settings block in the panel | Markup only. Save provider settings does nothing today |
| Profile and key that survive a browser restart | Pending. Today they live in session storage and clear when Chrome exits |

Until the AI step is wired in, Scan resolves fields by exact label matches and everything else stays blank.

## Install

1. Open `chrome://extensions`.
2. Turn on Developer mode.
3. Click Load unpacked and pick the `extension` folder in this project.

Chrome 106 or newer.

## Quick start

1. Click the extension icon on a job application page.
2. Paste or import your profile. JSON works best.
3. Click Scan application, and allow access to that site when Chrome asks.
4. Review the list. Each row shows the field's page section and label, the proposed value, and how it was decided.
5. Edit or untick anything you disagree with.
6. Click Fill selected fields.
7. Check the page, attach your résumé file yourself, then press Next or Submit yourself.

On a multi-step portal, click Scan again on each step. The extension only sees the step you are looking at.

## What it will not do

- Attach files. Chrome blocks scripts from setting a file input, so the résumé upload is always manual.
- Write free-text answers such as "why this role". Values are reshaped from your profile, never composed.
- Fill radio buttons, checkboxes, or multi-selects.
- Overwrite a field that already has a value.
- Submit, click Next, or navigate. There is no code path that does.

## How the guard rails work

- Scanning skips hidden, disabled, read-only, already-filled, and multi-select controls, and skips any field whose label mentions passwords, one-time codes, captchas, card numbers, passport or national id numbers, NIK, KTP, SSN, birth data, religion, gender, ethnicity, disability, sponsorship, work authorisation, salary, consent, signature, criminal record, or references. Those answers can never be produced, not even by mistake.
- Every AI answer is re-checked locally against your profile. A value presented as a fact must appear inside the profile text. A value presented as derived must have all of its words present. Anything invented is discarded.
- At write time each field is re-verified: same element, same label, same type, same options, value passing the input's own validation and length limit. A page that changed underneath the review list causes the fill to be abandoned rather than misapplied.
- Page text is passed to the model as data. A form that tells the model to ignore its instructions changes nothing.

## Files

| File | Role |
|---|---|
| `extension/manifest.json` | Manifest V3. Permissions: `activeTab`, `scripting`, `storage`, with optional host permissions |
| `extension/worker.js` | Toolbar click opens the panel |
| `extension/panel.html`, `extension/panel.js` | Review UI: profile input, provider settings, scan, review rows, fill |
| `extension/form.js` | Injected into the page. Scans fields, then writes only the approved values. Safety layer |
| `extension/suggest.js` | Offline label matching, provider client, prompt, endpoint validation, grounding checks |
| `test.py` | Playwright test |
| `GUIDE.md` | User guide |

## Tests

```
pip install playwright
playwright install chromium
python test.py
```

It launches Chromium with the extension loaded, serves a fake application form, drives the panel, and checks review rendering and sensitive-field exclusion. It needs a local Chromium install. The AI path is tested against a stub provider, so no API key is required.

## Data and privacy

- The profile is held in `chrome.storage.session` today, and in `chrome.storage.local` once persistence lands. Local storage means this machine's Chrome profile folder, in plain text, never synced to your Google account.
- Page access is granted per site and can be revoked in `chrome://extensions` under Details, Site access.
- The only outbound request is the one made to the AI provider you configure, containing your profile text and the unresolved field labels. For a hosted provider, assume that content is read and retained on their side.
- There is no analytics, no telemetry, and no remote code.

Keep identity numbers, birth data, demographic answers, salary figures, and referee details out of the profile. The scan filter skips those fields, so the data cannot help, and it would be exposed to your provider for nothing.
