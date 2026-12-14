from playwright.sync_api import sync_playwright
from pathlib import Path
from tempfile import TemporaryDirectory
import os
with sync_playwright() as p, TemporaryDirectory(dir=os.environ.get('TMPDIR'),ignore_cleanup_errors=True) as tmp:
    import shutil,json
    ext=Path(tmp)/'extension'
    shutil.copytree('extension',ext)
    manifest=ext/'manifest.json'
    data=json.loads(manifest.read_text())
    data['host_permissions']=['https://jobs.test/*'] # simulate toolbar grant
    manifest.write_text(json.dumps(data))
    c=p.chromium.launch_persistent_context(tmp,channel='chromium',headless=True,args=[f'--disable-extensions-except={ext}',f'--load-extension={ext}'])
    worker=(c.service_workers or [c.wait_for_event('serviceworker',timeout=5000)])[0]
    page=c.pages[0]
    page.route('https://jobs.test/**',lambda r:r.fulfill(content_type='text/html',body='<form onsubmit="event.preventDefault();window.sent=true"><label>Full name<input id=n></label><label>City<input id=city></label><label>Phone<input value=existing></label><label>NIK<input></label><input type=password><input type=hidden><button>Submit</button></form>'))
    page.goto('https://jobs.test/apply')
    ui=c.new_page()
    ui.on('pageerror',lambda e:print(e))

    tab=worker.evaluate('async()=> (await chrome.tabs.query({})).find(t=>t.id!==undefined && !t.active).id')
    ui.goto(worker.url.replace('worker.js',f'panel.html?tab={tab}'))
    ui.locator('#profile').fill('Full name: Ada Lovelace\nCity: London')
    ui.click('#scan')
    ui.wait_for_function("document.querySelector('#scan').disabled===false",timeout=125000)
    print(ui.locator('body').inner_text())
    c.close()
