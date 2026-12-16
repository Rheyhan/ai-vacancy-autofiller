# Job AI Filler

A Chrome extension that fills job applications from a saved résumé or profile. It matches common fields locally. You can also connect Gemini or a compatible custom endpoint for fields the local matcher misses.

**Auto-fill is the default.** Choose **Review first** before scanning if you want to approve each answer. The extension remembers your choice.

| Fill mode | Start with | What happens |
|---|---|---|
| **Auto-fill** | **Fill application** | Writes answers immediately and checks for newly visible fields for up to eight steps. With AI enabled, it can also click supported **Add** and **Save** buttons. |
| **Review first** | **Scan & review** | Shows proposed answers for the current page. Edit, select or skip answers before writing them. |

## Install and try it

1. In Chrome 106 or newer, open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the project's `extension` folder. If you already loaded it, click **Reload** on the extension after updating the files.
3. Open a job application and click the extension icon. Check the site name at the top of the popup.
4. Click **Add profile**. Paste your details or import a `.txt`, `.json` or `.md` file, then click **Done**. See the [sample profile](GUIDE.md#sample-json-profile).
5. For a first run, select **Review first** and click **Scan & review**. Allow site access if Chrome asks.
6. Check **Matched** and **Unmatched**. Edit any answers, then click the fill button showing the number of selected fields. The total includes both groups.
7. Check the application, attach files and handle **Next** and **Submit** yourself.

See the [user guide](GUIDE.md) for the Auto-fill activity log, AI setup, troubleshooting and data removal.

## Privacy and limitations

- Leave **AI matching** off to use only local matches. **Save settings** enables AI matching. AI requests can include your full profile, field details and, in Auto-fill, page context and recent actions. A run may send multiple requests.
- Chrome stores your profile, provider settings, API keys and latest Auto-fill results locally in plain text. **Edit profile → Clear profile** removes the profile and saved run. Use **Forget key** separately for each provider.
- The scanner skips many sensitive fields, but labels vary. Leave identity numbers, financial details and other sensitive information out of the profile. Check all answers, especially dropdowns and AI-derived values.
- Closing the popup does not stop Auto-fill. Use **Stop filling** to request a stop. Changes already made stay on the page.

## Project files

| File | Purpose |
|---|---|
| `extension/manifest.json` | Chrome Manifest V3 configuration and permissions |
| `extension/panel.html`, `extension/panel.css`, `extension/panel.js` | Popup layout, styling, profile editor, settings and review workflow |
| `extension/worker.js` | Background Auto-fill loop, progress and stop handling |
| `extension/form.js` | Page scanning, control checks and form actions |
| `extension/suggest.js` | Local matching, provider requests and answer checks |
| `tests/form.test.mjs`, `tests/unit.test.mjs` | Form and matching tests |
| `test.py` | Playwright browser integration test |

## Tests

From the repository root, run both Node test suites with a recent Node.js release that supports ES module detection.

```sh
node --test tests/form.test.mjs tests/unit.test.mjs
```

To run the browser integration test with Python and Chromium, install Playwright first.

```sh
python -m pip install playwright
python -m playwright install chromium
python test.py
```

The browser test loads a temporary copy of the extension, opens a sample application and uses a stub provider. No live API key is required.
