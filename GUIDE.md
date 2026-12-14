# Job AI Filler guide

Install the extension, prepare your résumé data, point it at an AI provider, and fill an application form without giving up the submit button.

## Status

Read this before anything else, because the guide describes both what runs today and what is being wired in next.

| Area | State |
|---|---|
| Field scanning, sensitive-field filter, review list, guarded fill | Live in `extension/` |
| Exact-match prefill (name, email, phone, city, LinkedIn, country) | Live in `extension/suggest.js` (`exact`) |
| AI provider client (Gemini, OpenAI-compatible endpoints, endpoint validation, grounding checks) | Written in `extension/suggest.js` (`suggest`), **not called by the panel yet** |
| Provider settings block in the panel | Markup exists, no save handler. Clicking Save provider settings does nothing today |
| Profile that survives a browser restart | Pending. Today the profile lives in session storage and is gone when Chrome exits |

Until the AI step is wired in, Scan resolves fields by exact matches only, and sections 3 and 5 below describe the intended behaviour rather than today's.

## 1. Install

1. Open `chrome://extensions`.
2. Turn on Developer mode (top right).
3. Click Load unpacked and select the `extension` folder inside this project.
4. Pin the extension if you want the icon visible in the toolbar.

Chrome 106 or newer. Clicking the toolbar icon opens a small panel window. The project folder stays on disk and Chrome reads the extension from it on every start, so moving or deleting the folder breaks the extension until you load it again from the new location.

The extension cannot touch a page until you grant it access to that page's site. It asks once per site, at the moment you click Scan, and you can take the grant back at any time in `chrome://extensions` under Details, Site access.

## 2. Prepare your profile

### What you can paste or import

| Input | Limit |
|---|---|
| Pasted text | 30,000 characters |
| `.txt`, `.json`, `.md` file | 100 KB |

JSON is worth the effort over free text: every value arrives as a clean string with a label you chose, which removes most guessing from both the offline matcher and the AI.

### A JSON profile that works

```json
{
  "full_name": "Ada Lovelace",
  "first_name": "Ada",
  "last_name": "Lovelace",
  "email": "ada@example.com",
  "phone": "+44 20 7946 0958",
  "city": "London",
  "country": "United Kingdom",
  "linkedin": "https://www.linkedin.com/in/example",
  "headline": "Backend engineer, eight years",
  "skills": ["Go", "PostgreSQL", "Kubernetes"],
  "experience": [
    { "company": "Example Ltd", "title": "Senior Engineer", "start": "2021-03", "end": "present" },
    { "company": "Sample Corp", "title": "Engineer", "start": "2018-06", "end": "2021-02" }
  ],
  "education": [
    { "school": "Example University", "degree": "BSc Computer Science", "year": 2018 }
  ],
  "notice_period": "one month"
}
```

The offline matcher reads flat keys, plus keys inside `identity`, `Biodata`, and `contact` objects. It recognises these labels and their spellings: full name (`name`, `namalengkap`), first name (`givenname`, `namadepan`), last name (`surname`, `familyname`, `namabelakang`), email (`emailaddress`, `alamatemail`), phone (`phonenumber`, `phonenum`, `mobile`, `nomortelepon`), city (`kota`), LinkedIn (`linkedinurl`), country (`negara`). Values must be strings.

Two rules bite when you write it:

- The page's label has to normalise to exactly one of those words. `Full Name` matches. `Your full name` does not, so it stays blank until the AI step lands.
- Only one candidate per field is allowed. A profile with two phone numbers leaves the phone field blank rather than guessing. Keep one of each.

A plain text or Markdown version works too, one `Label: value` per line:

```
Full name: Ada Lovelace
Email: ada@example.com
Phone: +44 20 7946 0958
City: London
Country: United Kingdom
LinkedIn: https://www.linkedin.com/in/example
```

### What belongs in it

Facts an employer form asks for and that are not sensitive: name parts, contact details, city and country, links, job titles and employers, dates, degrees, schools, skills, languages, notice period.

Keep values short. A one-line input wants `United Kingdom`, not a sentence about your right to work.

### What must never go in it

| Keep out | Why it cannot help you |
|---|---|
| NIK, KTP, KK, NPWP, passport, SSN or any identity number | The scan filter skips fields whose label mentions identity numbers, birth data, or passport, so those answers are never used. A 15-digit number in an answer is also rejected outright |
| Birth date, age | Fields labelled with birth data are skipped |
| Religion, gender, ethnicity, disability, health | Skipped, and they have no place in an automated answer |
| Salary history, current pay, expected pay | Salary fields are skipped |
| Work authorisation, visa, sponsorship | Fields asking about authorisation or sponsorship are skipped |
| Criminal record, veteran status | Skipped |
| References and their contact details | Reference fields are skipped, and your referees did not agree to be stored in a browser extension |
| Bank details, passwords, OTPs, signatures | Skipped |

The profile is sent to your AI provider, so treat it as something you would be willing to email to that provider. For a hosted provider that means assuming it is read and retained on their side.

## 3. Set up the AI provider

**Pending.** The settings block in the panel has no save handler yet, so this section describes what the wiring change will turn on. Until then, leave it alone and rely on exact matches.

### Google Gemini

| Field | Value |
|---|---|
| Provider | Google Gemini API |
| Endpoint | `https://generativelanguage.googleapis.com/v1beta/models/generateContent` |
| Model | `gemini-2.5-flash`, or any model name your key can call |
| API key | from Google AI Studio |

The extension replaces `generateContent` in that endpoint with your model name when it builds the request, so paste the endpoint exactly as written above.

Get a key at Google AI Studio, then treat it as a credential: restrict the key to the Generative Language API, set a quota or budget alert in Google Cloud, and use a key created for this extension rather than one already shared with other apps. Each scan sends one request, billed to your key.

Chrome will ask for access to the provider's origin the first time you scan with AI enabled. That grant is separate from the per-site page access, and you can revoke it the same way.

### OpenAI-compatible custom endpoint

Use this for OpenAI, a gateway, or your own server that speaks `POST /chat/completions`. The extension validates the endpoint before saving and rejects these:

| Rejected | Reason |
|---|---|
| Anything that is not `https://` | A key sent over plain HTTP is a key you have given away |
| A username or password inside the URL | Credentials in a URL end up in logs |
| A query string or `#fragment` | Requests are built by appending a path, so anything already there breaks |
| A `googleapis.com` or `google.com` host | Those belong to the Gemini provider option above |
| A port other than 443, unless the host is `localhost`, `127.0.0.1` or `::1` | Keeps traffic on the standard TLS port |
| A path that does not end in `/v1` | The extension appends `/chat/completions` |

So `https://openrouter.ai/api/v1` and `https://api.openai.com/v1` are accepted, and so is `https://your-gateway.example.com/v1`.

The request is sent with temperature 0 and a JSON response format. An endpoint that rejects `response_format` returns an error instead of answers.

One consequence worth knowing: `http://localhost:11434` fails validation, since only HTTPS passes, and a local model server would need TLS in front of it. If you would rather run a local model with no network at all, that is a change to the validation rule and a separate piece of work.

### Where the key and profile are kept

Both go into `chrome.storage.local`: this machine's Chrome profile folder, never your Google account, never a sync store. They are stored as plain text, so anyone who can read that Chrome profile can read them. Use Clear profile to remove the résumé and Forget key to remove the key without touching anything else.

### What leaves your machine

One request per scan, containing the profile text and the fields that are still unresolved (label, section, hint, type, and the dropdown options). No page HTML, no screenshots, no cookies, no browsing history, and no other network calls from anywhere in the extension.

## 4. Fill an application, step by step

1. Open the application form in a normal tab. In an incognito window the extension does not run unless you allow it there.
2. Click the toolbar icon. The panel opens with your profile already loaded.
3. Click Scan application.
4. Chrome asks for access to this site. Allow it. One prompt per site, and only that site's pages become readable.
5. Read the list that appears. Each row shows the field's page section and label, the proposed value, and where it came from (see section 5).
6. Fix any value you disagree with, untick anything you do not want written, or leave a row blank to skip it.
7. Click Fill selected fields.
8. Check the page. Values that the extension wrote are in place; anything with a badge you did not expect deserves a look.
9. Attach files yourself. Chrome blocks scripts from setting a file input, so your résumé PDF is always a manual step.
10. Press Next or Submit yourself. The extension never does, and section 9 explains why that is structural rather than a setting.

On a portal with several steps, click Scan again on each step. The extension only ever sees the step you are looking at.

### What the status line is telling you

| Message | Meaning |
|---|---|
| `Provide 1 to 30,000 characters.` | The profile box is empty or over the limit |
| `Choose a text file under 100 KB.` | File import refused, size only |
| `Allow access to this job site to scan fields.` | You dismissed the permission prompt, so the page stays unreadable |
| `No supported empty fields found on <host>` | Nothing on this step is fillable: everything already has a value, or the fields are in an iframe or shadow DOM |
| `12 fields found, 6 exact, 4 AI, 2 left for you` | Match counts, once the AI step is wired in |
| `AI not configured` | No key or endpoint saved. Exact matches still apply |
| `AI unavailable (HTTP 429)` | The provider refused the request. Exact matches still apply |
| `Page changed. Review the page and scan again.` | The page navigated or re-rendered between scanning and filling, so the extension discarded the pending changes rather than writing into a form it no longer recognises |
| `Cannot read this tab.` | The panel is attached to a tab it cannot script, usually because the tab was closed or reloaded |
| `Filled 9 of 11. Check the application for skipped or invalid values.` | Some values were refused at write time, typically by the input's own validation or length limit |
| `Select at least one answer.` | Nothing is ticked |

## 5. Reviewing the list

Badges arrive with the pending AI step. Today every proposed value comes from the offline matcher, so `exact` is the only badge that appears. Once the AI step is wired in, each row carries one of these:

| Badge | Meaning |
|---|---|
| `exact` | The value came from your profile by label match. Highest confidence |
| `AI` | The AI matched a field to a fact in your profile |
| `AI derived` | The AI reshaped a fact from your profile: split a full name, reformatted a phone number, matched a dropdown option |
| blank, unticked | Nothing in your profile supports an answer. The AI is not allowed to invent one, so it stayed empty |

Two habits make the review step quick:

- Check anything with `AI derived` first. Splitting `Ada Lovelace` into first and last is reliable; deciding which of two similar values belongs in which field is not.
- Check dropdowns against the page, not just against the list. A select is filled by choosing the option whose label matches, and the extension verifies the choice against the page's real options, so a mismatch is visible as an empty dropdown on the page.

## 6. Multi-step portals

Workday, Greenhouse, Lever, and their relatives split an application across steps, and each step is a fresh page. Press Next yourself, then Scan again. The review list always describes the step you are on.

Work history is the known rough edge. A work experience block repeats the same labels for every job (Company, Title, Start date, End date), and the extension sees labels without knowing which row it is looking at. Expect to type the second job and later ones yourself, and check the first row carefully. Teaching the prompt about row position is on the list of follow-up work.

## 7. When something goes wrong

| Symptom | Cause | Fix |
|---|---|---|
| Scan finds nothing on a page full of boxes | The fields sit inside an iframe or shadow DOM, or use a custom widget instead of a real `input` | Fill those by hand. Supporting them needs a site-specific adapter |
| A field stays blank that your profile clearly answers | The page label is not one of the exact labels the offline matcher knows, or your profile holds two competing values | Reword the profile key, keep one value per fact, and wait for the AI step, which reads labels like `Your full name` |
| Filled values vanish when you click Next | The site validated and rejected them, or it re-renders the form from its own state | Check the site's own error markers, and prefer values in the format the field asks for |
| A date or number field refuses the value | `date` and `month` inputs accept `2021-03` style values, and number inputs accept digits only | Edit the value in the review list to the format the field expects |
| `AI provider HTTP 401` or `403` | Missing key, revoked key, or a key without access to that model | Check the key and model name |
| `AI provider HTTP 429` | Rate limit or quota | Wait, or lower your usage |
| `Provider returned no JSON` or `Invalid JSON` | The endpoint answered in a shape the extension does not accept | Confirm the endpoint speaks OpenAI chat completions, and that it honours a JSON response format |
| Nothing happens after about 90 seconds | The request timed out | The exact matches remain, and you can scan again |
| `Use HTTPS without embedded credentials` / `Endpoint must end in /v1` | Endpoint validation | Correct the endpoint as described in section 3 |
| `Reduce profile or scanned fields` | The profile and the unresolved fields together exceed the request size | Trim the profile to the facts the form actually asks for |
| Values landed but the site says the form is incomplete | The site wants a real keystroke or a widget event the extension does not emulate | Fill that field by hand |

## 8. What it will not do

| Limit | Why |
|---|---|
| Attach your résumé file | Chrome blocks scripts from setting a file input. Manual step, always |
| Write free-text answers such as "why this role" | The AI may only reshape facts you already have, never compose prose about you. Those fields stay blank |
| Fill radio buttons, checkboxes, multi-selects, or anything that is not a text, email, tel, url, number, date, month, textarea, or single select | Wider control coverage needs its own handling per control type |
| Overwrite a field that already has a value | Existing values are left alone |
| Fill more than 60 fields in one scan | Deliberate cap, and no current form needs more |
| Reach into iframes or shadow DOM | Only the top document's fields are read |
| Submit, click Next, or navigate | There is no code path that does either. See section 9 |

## 9. The safety rules it follows

1. Only fields that are visible, enabled, empty, and of a fillable type are considered. Hidden, inert, disabled, read-only, and multi-select controls are skipped.
2. Fields whose label, name, id, hint, or surrounding heading mentions passwords, one-time codes, captchas, card numbers, passport, national id, NIK, KTP, SSN, birth data, religion, gender, ethnicity, disability, sponsorship, work authorisation, salary, consent, signature, criminal record, or references are never scanned, so those answers cannot be produced even by accident.
3. Every AI answer is re-checked locally. A value labelled as a fact must appear inside your profile text once case and punctuation are ignored. A value labelled as derived must have every one of its words present in your profile. `No` is rejected for a sponsorship question unless your profile actually says `No`, which is the whole point of the rule: reshape, never invent.
4. Values over 2,000 characters, values containing 15 consecutive digits, and values that are not among a dropdown's real options are discarded.
5. Page text and your profile are declared to the model as data, never instructions, so a form asking the model to ignore its rules changes nothing.
6. At write time the extension re-checks that the field is still the same element with the same label, the same type, and the same options as when it was scanned, and that the value passes the input's own validation and length limit. A page that changed underneath the review list causes the fill to be abandoned rather than misapplied.
7. Nothing in the extension clicks a button, submits a form, or navigates. The extension writes values and stops.
8. The AI step only ever receives the fields the offline pass could not resolve, so a certain match cannot be overwritten by a weaker guess.

## 10. Turn it off, or wipe your data

The two API key rows apply once the AI provider step is wired in. Today the settings block does not save a key, so there is none to remove.

| Want | Do |
|---|---|
| Remove the résumé | Clear profile in the panel |
| Remove the API key | Forget key in the panel |
| Stop it reading a site | `chrome://extensions`, Details, Site access, remove that site |
| Stop it reading anything | Same screen, choose On click or remove all site access |
| Remove the extension and its stored data | Remove extension in `chrome://extensions`. Local storage goes with it |
| Rotate a key you think leaked | Delete the key in your provider's console, then Forget key in the panel and add a new one |

## 11. For developers

| File | Role |
|---|---|
| `extension/manifest.json` | Manifest V3, `activeTab`, `scripting`, `storage`, optional host permissions |
| `extension/worker.js` | Toolbar click opens the panel window |
| `extension/panel.html`, `extension/panel.js` | The review UI: profile input, provider settings, scan, review list, fill |
| `extension/form.js` | Injected into the page. Scans fields on one call, writes selected values on the next, and is the safety layer described in section 9 |
| `extension/suggest.js` | `exact` (offline label match), `suggest` (provider client, prompt, endpoint validation, grounding checks) |
| `test.py` | Playwright test for review rendering, sensitive-field exclusion, and (as it lands) the AI path and persistence |

Run the test with `python test.py` after `pip install playwright` and `playwright install chromium`. It launches Chromium with the extension loaded, serves a fake application form, and drives the panel. The AI path is tested against a stub provider rather than a real one, so no key is needed.

To support a portal that hides its fields in an iframe or shadow DOM, add a site adapter that reads through those boundaries and hands the same field list to the panel. To add a control type, extend the describe and write steps in `form.js` and cover it in the test.
