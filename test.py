from playwright.sync_api import sync_playwright
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os
import shutil

with sync_playwright() as p, TemporaryDirectory(dir=os.environ.get('TMPDIR'), ignore_cleanup_errors=True) as tmp:
    ext = Path(tmp) / 'extension'
    shutil.copytree('extension', ext)
    manifest = ext / 'manifest.json'
    data = json.loads(manifest.read_text())
    data['host_permissions'] = ['https://jobs.test/*', 'https://ai.test/*']  # simulate permission grants
    manifest.write_text(json.dumps(data))

    c = p.chromium.launch_persistent_context(
        tmp,
        channel='chromium',
        headless=True,
        args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}'],
    )
    worker = (c.service_workers or [c.wait_for_event('serviceworker', timeout=5000)])[0]
    page = c.pages[0]

    form_html = """
    <form onsubmit="event.preventDefault();window.sent=true">
      <section>
        <h2>My Information</h2>
        <div data-automation-id="formField-firstName">
          <label>Given Name<input id="fn"></label>
        </div>
        <label>City<input id="city"></label>
        <label>Phone<input value="existing"></label>
        <label>NIK<input id="nik"></label>
        <input type="password" aria-label="Password">
        <input type="hidden" value="tok">
      </section>
      <section>
        <h2>Work Experience</h2>
        <label>Company<input id="c1"></label>
      </section>
      <section>
        <h2>Work Experience</h2>
        <label>Company<input id="c2"></label>
      </section>
      <button type="submit">Submit</button>
    </form>
    """
    page.route('https://jobs.test/**', lambda r: r.fulfill(content_type='text/html', body=form_html))
    page.goto('https://jobs.test/apply')

    ui = c.new_page()
    ui.on('pageerror', lambda e: print('PAGEERROR:', e))
    ui.route(
        'https://ai.test/v1/models',
        lambda r: r.fulfill(
            content_type='application/json',
            body=json.dumps({'data': [{'id': 'stub-model'}]}),
        ),
    )
    ui.route(
        'https://ai.test/v1/chat/completions',
        lambda r: r.fulfill(
            content_type='application/json',
            body=json.dumps({
                'choices': [{
                    'message': {
                        'content': json.dumps({
                            'actions': [
                                {'action': 'fill', 'id': 0, 'value': 'Ada', 'kind': 'derived'},
                                {'action': 'fill', 'id': 2, 'value': 'Example Ltd', 'kind': 'fact'},
                                {'action': 'fill', 'id': 3, 'value': 'Invented Corp', 'kind': 'fact'},
                            ],
                            'done': True,
                            'note': 'Filled supported fields',
                        })
                    }
                }]
            }),
        ),
    )

    tab = worker.evaluate('async()=> (await chrome.tabs.query({})).find(t=>t.id!==undefined && !t.active).id')
    ui.goto(worker.url.replace('worker.js', f'panel.html?tab={tab}'))

    # Open AI provider settings, fetch models, test connection, and save
    ui.click('#openSettingsBtn')
    ui.select_option('#provider', 'custom')
    ui.fill('#endpoint', 'https://ai.test/v1')
    ui.fill('#apiKey', 'stub-key')
    ui.click('#fetchModelsBtn')
    ui.wait_for_function("document.querySelector('#settingsStatus').textContent.includes('Loaded 1 models')")
    ui.click('#testConnectionBtn')
    ui.wait_for_function("document.querySelector('#settingsStatus').textContent.includes('Connected')")
    ui.click('#saveSettings')
    ui.wait_for_function("document.querySelector('#settingsStatus').textContent.includes('Saved')")
    ui.click('#backFromSettingsBtn')

    # Open profile view and load profile
    ui.click('#openProfileBtn')
    profile = json.dumps({
        'full_name': 'Ada Lovelace',
        'city': 'London',
        'experience': [{'company': 'Example Ltd'}],
    })
    ui.locator('#profile').fill(profile)
    ui.click('#doneProfileBtn')

    ui.click('#scan')
    ui.wait_for_function("document.querySelector('#statusTitle').textContent.includes('Filled')", timeout=15000)

    body_text = ui.locator('body').inner_text()
    print(body_text)
    assert 'NIK' not in body_text
    assert 'Password' not in body_text
    assert 'AI derived' in body_text
    assert 'exact' in body_text
    assert 'Invented Corp' not in body_text  # ungrounded value must be dropped

    assert page.locator('#fn').input_value() == 'Ada'
    assert page.locator('#city').input_value() == 'London'
    assert page.locator('#c1').input_value() == 'Example Ltd'
    assert page.locator('#c2').input_value() == ''
    assert page.evaluate('window.sent') is None  # extension never submits
    c.close()
