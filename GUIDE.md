# Job AI Filler guide

**Choose Review first if you want to check answers before the extension writes them.** The default **Auto-fill** mode starts writing when you click **Fill application**. Both modes work without an AI provider.

## 1. Install or update

1. Open `chrome://extensions` in Chrome 106 or newer.
2. Turn on **Developer mode**, click **Load unpacked** and select this project's `extension` folder.
3. Keep that folder in place. After updating its files, click **Reload** on the extension's card.
4. Open an application form in a regular web tab. Click the extension icon and check the site name in the popup.

Chrome may ask for site access when you start a scan or fill. Access to an AI provider is a separate permission.

## 2. Add your profile

Click **Add profile** on first use or **Edit profile** to update your details. Paste text in **Resume or profile data**, or import a `.txt`, `.json` or `.md` file. Importing replaces the current text. Changes save automatically in this browser. Click **Done** to return.

The editor accepts up to **30,000 characters**. Imported files must also be at most **100,000 bytes**. Importing profile text does not attach a résumé to the employer's form.

### Sample JSON profile

Replace the example details with your own. Use strings for contact details so phone prefixes and leading zeros survive.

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

### Plain text or Markdown

For a quick start, put one label and value on each line.

```text
Full name: Ada Lovelace
Email: ada@example.com
Phone: +44 20 7946 0958
City: London
Country: United Kingdom
LinkedIn: https://www.linkedin.com/in/example
```

### How local matching works

The local matcher recognises common English and Indonesian labels for names, email, phone, city, province, address, country and LinkedIn. It ignores punctuation, spaces and capitalisation. For example, `full_name` matches **Full name**. **Your full name** needs a manual answer or an AI suggestion.

- Keep one value per contact field. Competing values can leave a field blank.
- JSON keys can be inside nested objects. Local matching skips arrays such as `experience` and `education`, and avoids using personal contact details in employer or school sections.
- Leave out identity numbers, birth dates, bank details, passwords, references, salary and sensitive personal information. The scanner filters many sensitive labels, but an AI request can still include everything you put in the profile.

## 3. Choose a fill mode

The popup remembers your selection. Review the current page before moving to the next one. Switching modes or rescanning clears the current review list and any edits in it.

### Review first

1. Select **Review first** and click **Scan & review**. Wait for matching to finish.
2. Open **Matched** to check suggested answers. Untick any you want to skip.
3. Open **Unmatched** to enter missing answers. Typing an answer selects it automatically. Clearing the answer deselects it. The groups reflect the original scan, so edited rows stay in their original group.
4. Use **Select all** or **Deselect all** to change only the visible group. The fill button counts selected answers across **both** groups.
5. Click the button showing your selection, for example **Fill 3 selected fields**. Compare the filled count with the selected count and check the page for skipped fields.

**Scan again** starts a fresh review. Use it if the page changed while you were editing.

### Auto-fill

1. Select **Auto-fill** and click **Fill application**. The extension checks the page, writes supported answers and looks again for newly visible fields. It runs up to eight steps on the current page.
2. Follow the run in **Filled**, **Empty** and **Steps**. **Filled** shows values written, **Empty** lists remaining detected fields, and **Steps** shows attempted fills and clicks, including skipped actions.
3. To interrupt a run, click **Stop filling**. Closing the popup lets the background run continue. Reopen it on the same tab to check progress. Stopping does not undo changes.
4. Check the page before continuing. **Fill again** starts another run.

With AI matching enabled, Auto-fill can choose options and click supported controls such as **Add Education**, **Add Experience** and **Save**. A site may save those changes immediately. Use **Review first** if you want to handle these controls yourself.

### Reading answer sources

| Label | What to check |
|---|---|
| `exact` | The local matcher used a recognised label and a profile value. Check that the value belongs in this section. |
| `AI` | The provider proposed a direct match. Check the fact and the field it was assigned to. |
| `AI derived` | The provider reshaped a value. Check split names, formatted dates and similar choices carefully. |
| `S2`, for example | Auto-fill wrote this answer during step 2. |

The extension checks proposed text against your profile, but derived answers can pass with partial word overlap. A valid dropdown option can still be the wrong answer. Always check the final form.

### Multi-page forms and supported fields

Both modes handle common text inputs, dates, numbers, text areas, single-choice dropdowns and supported radio groups. Auto-fill can also handle some checkboxes and custom dropdowns. The scanner looks for empty, visible, editable controls in the main document. Fields inside frames or shadow DOM and some custom widgets may need manual entry.

Check repeated work and education sections against the right employer or school. Upload files and answer sensitive questions yourself. Click **Next** yourself, then run the extension again on the new page. Review the entire application before clicking **Submit**.

## 4. Optional AI setup

Click **Set up AI** beside **AI matching**, or open the gear in the popup header to edit an existing provider.

| Setting | Google Gemini API | Custom endpoint |
|---|---|---|
| API endpoint | `https://generativelanguage.googleapis.com/v1beta` | An HTTPS base URL ending in `/v1`, such as `https://your-gateway.example.com/v1` |
| API key | A key from Google AI Studio | A key for your chosen provider |
| Model | Choose an available Gemini model | Choose a compatible chat model |

1. Select the provider, verify the endpoint and enter your API key. **Show** and **Hide** control key visibility.
2. Click **Fetch models** and choose a model, or type its ID. Grant access to the provider if prompted.
3. Click **Test connection** to check the endpoint, key and model.
4. Click **Save settings**. This activates the provider and turns on **AI matching**. Use the back button to return.
5. To keep the settings but use only local matches, switch off **AI matching**. Saving provider settings again turns it back on.

Custom endpoints must support `POST /chat/completions` with JSON response formatting. **Fetch models** uses `GET /models`. Enter the base URL without credentials, a query string or a fragment. Use HTTPS even on localhost. Remote hosts must use port 443. For Google APIs, select **Google Gemini API**.

### What the provider receives

With AI enabled, the extension sends the full profile and details of unresolved fields, including labels, sections, hints, types and available options. **Review first** sends up to 18 fields per batch. Reviewing answers happens **after** those requests.

**Auto-fill** can send a request on each step. It includes the page host and title, up to 20 candidate fields, supported buttons, open options and up to 20 recent actions, which can include filled values. Model fetching and connection tests also contact the provider.

## 5. Troubleshooting

| Symptom | What to do |
|---|---|
| **Open an application form** or **Cannot read this tab** | Open the form on an HTTP or HTTPS page. Reload the page and reopen the popup on that tab. |
| **Site access needed** | Start again and allow access to the job site if prompted. |
| **Profile too long** | Shorten the text to 30,000 characters or fewer. Check the counter before leaving the editor. |
| **No empty fields found** | Check whether fields are already filled, hidden or inside an unsupported widget. Expand the section yourself and scan again. |
| A field stays blank | Check the profile label and remove competing values. In **Review first**, enter the answer under **Unmatched** if the field appears there. |
| **Select answers to fill** | Enter a nonblank answer and make sure its checkbox is selected. |
| **Page changed** or fewer fields filled than selected | Check for a page refresh, changed options or validation errors. Use `YYYY-MM-DD` for dates and `YYYY-MM` for months. Scan again after the page settles. |
| **API permission needed** | Check the configured endpoint, then grant provider access if you want to use AI. |
| HTTP 401 or 403 | Check the provider, API key and model access. Run **Test connection** again. |
| HTTP 429 | Check the provider's quota or wait before retrying. Turn off **AI matching** to continue locally. |
| **Reduce profile text size** | Shorten the profile. Field details and other context also count toward the request limit. |
| AI returns invalid JSON | Check that the model supports JSON responses. For custom providers, verify chat completions compatibility. |
| Values disappear after **Next** | Look for validation errors and re-enter affected values directly on the site. |

## 6. Manage saved data and access

The extension stores your profile, provider settings, API keys and latest Auto-fill run in `chrome.storage.local` in this Chrome profile. The saved run can include field labels, values and action history. The extension stores these in plain text and does not use Chrome sync storage.

| Goal | Action |
|---|---|
| Remove the profile and saved fill history | Click **Edit profile**, then **Clear profile**. Confirm **Clear profile** in the dialog. **Cancel** keeps the data. |
| Remove an API key | Open the gear, select the provider and click **Forget key**. Repeat for other saved providers. |
| Stop sending application data to AI | Switch off **AI matching** before the next run. |
| Change site access | Open `chrome://extensions`, find Job AI Filler and open **Details** to manage site access. |
| Disable or remove the extension | Use the extension's switch or **Remove** in `chrome://extensions`. |

Clearing local data does not undo changes on the job site or delete information already sent to a provider.

For the project files and test commands, see the [README](README.md#tests).
