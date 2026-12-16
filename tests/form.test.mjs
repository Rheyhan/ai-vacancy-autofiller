import test from 'node:test';
import assert from 'node:assert/strict';
import { form } from '../extension/form.js';

function makeNode(tag, attrs = {}, children = []) {
  const listeners = {};
  const node = {
    tagName: tag.toUpperCase(),
    type: attrs.type || (tag === 'textarea' ? 'textarea' : tag === 'select' ? 'select-one' : 'text'),
    id: attrs.id || '',
    name: attrs.name || '',
    placeholder: attrs.placeholder || '',
    autocomplete: attrs.autocomplete || '',
    value: attrs.value || '',
    checked: !!attrs.checked,
    readOnly: !!attrs.readOnly,
    multiple: !!attrs.multiple,
    maxLength: attrs.maxLength ?? -1,
    hidden: !!attrs.hidden,
    disabled: !!attrs.disabled,
    innerText: attrs.innerText || '',
    textContent: attrs.textContent || attrs.innerText || '',
    attributes: { ...attrs },
    children: [],
    parentElement: null,
    isConnected: true,
    validity: { valid: true },
    labels: attrs.labels || [],
    options: attrs.options || undefined,
    click() {
      this.checked = true;
    },
    getAttribute(k) {
      return this.attributes[k] ?? null;
    },
    getClientRects() {
      return this.hidden ? [] : [{ width: 100, height: 20 }];
    },
    matches(sel) {
      return sel.split(',').some(part => {
        const s = part.trim();
        if (s === ':disabled') return this.disabled;
        if (s === 'fieldset' || s === 'section' || s === 'label') return this.tagName.toLowerCase() === s;
        if (s === 'nav' || s === 'header' || s === 'footer') return this.tagName.toLowerCase() === s;
        if (s === '.form-group') return (this.attributes.class || '').split(/\s+/).includes('form-group');
        if (s === '.field') return (this.attributes.class || '').split(/\s+/).includes('field');
        if (s === '.form-field') return (this.attributes.class || '').split(/\s+/).includes('form-field');
        if (s === '.mb-3') return (this.attributes.class || '').split(/\s+/).includes('mb-3');
        if (s === '.col') return (this.attributes.class || '').split(/\s+/).includes('col');
        if (s === '[class*="col-"]') return /(^|\s)col-/.test(this.attributes.class || '');
        if (s === '[role=group]') return this.attributes.role === 'group';
        if (s === '[role=radiogroup]') return this.attributes.role === 'radiogroup';
        if (s === '[role=region]') return this.attributes.role === 'region';
        if (s === '[role=combobox]') return this.attributes.role === 'combobox';
        if (s.startsWith('[data-automation-id*=')) {
          const needle = s.slice('[data-automation-id*='.length, -1);
          return (this.attributes['data-automation-id'] || '').includes(needle);
        }
        return false;
      });
    },
    closest(sel) {
      for (let cur = this; cur; cur = cur.parentElement) {
        if (cur.matches(sel)) return cur;
      }
      return null;
    },
    querySelectorAll(sel) {
      const results = [];
      const parts = sel.split(',').map(s => s.trim());
      const walk = root => {
        for (const c of root.children) {
          const hit = parts.some(p => {
            if (p === 'input,textarea,select' || p === 'input' || p === 'textarea' || p === 'select') {
              return p.split(',').includes(c.tagName.toLowerCase());
            }
            if (p === 'input[type="radio"]' || p === 'input[type="checkbox"]') {
              return c.tagName === 'INPUT' && p.includes(`"${c.type}"`);
            }
            if (p === 'button') return c.tagName === 'BUTTON';
            if (p === '[role="button"]') return c.attributes.role === 'button';
            if (p === '[role="combobox"]') return c.attributes.role === 'combobox';
            if (p === 'button[aria-haspopup="listbox"]') {
              return c.tagName === 'BUTTON' && c.attributes['aria-haspopup'] === 'listbox';
            }
            if (p === '[role="option"]') return c.attributes.role === 'option';
            return false;
          });
          if (hit) results.push(c);
          walk(c);
        }
      };
      walk(this);
      return results;
    },
    querySelector(sel) {
      const parts = sel.split(',').map(s => s.trim().replace(/^:scope\s*>\s*/, ''));
      const search = root => {
        for (const c of root.children) {
          for (const p of parts) {
            if (
              (p === 'label' && c.tagName === 'LABEL') ||
              (p === 'legend' && c.tagName === 'LEGEND') ||
              (p === 'h1' && c.tagName === 'H1') ||
              (p === 'h2' && c.tagName === 'H2') ||
              (p === 'h3' && c.tagName === 'H3') ||
              (p === 'h4' && c.tagName === 'H4') ||
              (p === '[role=heading]' && c.attributes.role === 'heading')
            ) {
              return c;
            }
          }
          const found = search(c);
          if (found) return found;
        }
        return null;
      };
      return search(this);
    },
    addEventListener(type, fn) {
      (listeners[type] ||= []).push(fn);
    },
    dispatchEvent(ev) {
      for (const fn of listeners[ev.type] || []) fn(ev);
      return true;
    },
  };
  for (const child of children) {
    child.parentElement = node;
    node.children.push(child);
  }
  return node;
}

class FakeInput {
  set value(v) {
    this._value = String(v);
  }
  get value() {
    return this._value ?? '';
  }
}

test('form scans Workday + Manatal forms, extracts form-group labels, handles radios, and filters secrets', () => {
  const origDocument = globalThis.document;
  const origGetComputedStyle = globalThis.getComputedStyle;
  const origLocation = globalThis.location;
  const origEvent = globalThis.Event;

  try {
    // 1. Manatal style select with numeric name="2184002" and <label for="">Provinsi sesuai KTP: *</label>
    const provSelect = Object.assign(
      new FakeInput(),
      makeNode('select', {
        id: 'field2184002',
        name: '2184002',
        options: [
          { value: '', label: 'Select Provinsi sesuai KTP', matches: () => false, hidden: false },
          { value: 'Jawa Barat', label: 'Jawa Barat', matches: () => false, hidden: false },
          { value: 'DKI Jakarta', label: 'DKI Jakarta', matches: () => false, hidden: false },
        ],
      })
    );
    const provWrap = makeNode('div', { class: 'form-group' }, [
      makeNode('label', { innerText: 'Provinsi sesuai KTP: *' }),
      makeNode('div', {}, [provSelect]),
    ]);

    // 2. Manatal style radio group
    const rYes = makeNode('input', { type: 'radio', name: '2184003', value: 'Yes / Ya' });
    const rNo = makeNode('input', { type: 'radio', name: '2184003', value: 'No / Tidak' });
    const radioWrap = makeNode('div', { class: 'form-group' }, [
      makeNode('label', { innerText: 'Apakah alamat domisili saat ini sama dengan alamat KTP?: *' }),
      makeNode('div', {}, [
        makeNode('label', { innerText: 'Yes / Ya' }, [rYes]),
        makeNode('label', { innerText: 'No / Tidak' }, [rNo]),
      ]),
    ]);

    // 3. Manatal multi-input Education block inside a single .form-group
    const schoolInput = Object.assign(new FakeInput(), makeNode('input', { name: 'school', placeholder: 'School *' }));
    const degreeSelect = Object.assign(
      new FakeInput(),
      makeNode('select', {
        options: [
          { value: '', label: 'Select Degree *', matches: () => false, hidden: false },
          { value: 'S1', label: 'S1', matches: () => false, hidden: false },
        ],
      })
    );
    const eduGroup = makeNode('div', { class: 'form-group' }, [
      makeNode('label', { innerText: 'Educations:' }),
      schoolInput,
      degreeSelect,
    ]);

    // 4. Sensitive fields that MUST still be skipped
    const nikInput = Object.assign(new FakeInput(), makeNode('input', { id: 'nik', name: 'nik' }));
    nikInput.labels = [makeNode('label', { innerText: 'Nomor KTP / NIK' })];
    const ktpCityInput = Object.assign(new FakeInput(), makeNode('input', { id: 'ktpCity', placeholder: 'Kota atau Kabupaten sesuai KTP' }));

    // 5. Workday repeated Work Experience sections
    const c1Input = Object.assign(new FakeInput(), makeNode('input', { id: 'c1' }));
    c1Input.labels = [makeNode('label', { innerText: 'Company' })];
    const work1 = makeNode('section', {}, [makeNode('h2', { innerText: 'Work Experience' }), c1Input]);

    const c2Input = Object.assign(new FakeInput(), makeNode('input', { id: 'c2' }));
    c2Input.labels = [makeNode('label', { innerText: 'Company' })];
    const work2 = makeNode('section', {}, [makeNode('h2', { innerText: 'Work Experience' }), c2Input]);

    const root = makeNode('div', {}, [provWrap, radioWrap, eduGroup, nikInput, ktpCityInput, work1, work2]);
    const body = makeNode('body', {}, [root]);
    root.parentElement = body;

    for (const c of [provSelect, schoolInput, degreeSelect, nikInput, ktpCityInput, c1Input, c2Input]) {
      Object.setPrototypeOf(c, FakeInput.prototype);
    }

    globalThis.document = {
      body,
      getElementById: () => null,
      querySelectorAll: sel => body.querySelectorAll(sel),
    };
    globalThis.getComputedStyle = () => ({ visibility: 'visible', opacity: '1' });
    globalThis.location = { href: 'https://www.careers-page.com/freeportindonesia/job/RYW46Y8X/apply', host: 'www.careers-page.com' };
    globalThis.Event = class {
      constructor(type, opts) {
        this.type = type;
        this.bubbles = !!opts?.bubbles;
      }
    };

    const scanResult = form();
    assert.deepEqual(
      scanResult.fields.map(f => ({ id: f.id, label: f.label, section: f.section, type: f.type })),
      [
        { id: 0, label: 'Provinsi sesuai KTP', section: '', type: 'select-one' },
        { id: 1, label: 'Apakah alamat domisili saat ini sama dengan alamat KTP?', section: '', type: 'radio' },
        { id: 2, label: 'School', section: 'Educations', type: 'text' },
        { id: 3, label: 'Degree', section: 'Educations', type: 'select-one' },
        { id: 4, label: 'Kota atau Kabupaten sesuai KTP', section: '', type: 'text' },
        { id: 5, label: 'Company', section: 'Work Experience #1', type: 'text' },
        { id: 6, label: 'Company', section: 'Work Experience #2', type: 'text' },
      ]
    );

    const written = form({
      token: scanResult.token,
      rows: [
        { id: 0, value: 'jawa barat' },
        { id: 1, value: 'Yes / Ya' },
        { id: 2, value: 'Institut Teknologi Bandung' },
        { id: 4, value: 'Kota Bandung' },
      ],
    });
    assert.equal(written, 4);
    assert.equal(provSelect.value, 'Jawa Barat');
    assert.equal(rYes.checked, true);
    assert.equal(rNo.checked, false);
    assert.equal(schoolInput.value, 'Institut Teknologi Bandung');
    assert.equal(ktpCityInput.value, 'Kota Bandung');
  } finally {
    globalThis.document = origDocument;
    globalThis.getComputedStyle = origGetComputedStyle;
    globalThis.location = origLocation;
    globalThis.Event = origEvent;
  }
});

test('form agentic observe & act supports custom-select dropdowns and safe Add buttons only', async () => {
  const origDocument = globalThis.document;
  const origGetComputedStyle = globalThis.getComputedStyle;
  const origLocation = globalThis.location;
  const origEvent = globalThis.Event;

  try {
    let clickedAdd = false;
    let pickedCountry = '';

    const optId = makeNode('div', { role: 'option', innerText: 'Indonesia', hidden: true });
    optId.click = () => {
      pickedCountry = 'Indonesia';
    };

    const countryBtn = makeNode('button', {
      type: 'button',
      'aria-haspopup': 'listbox',
      'aria-label': 'Country',
      innerText: 'Select One',
    });
    countryBtn.click = () => {
      optId.hidden = false;
    };

    const addEduBtn = makeNode('button', { type: 'button', innerText: 'Add Education' });
    addEduBtn.click = () => {
      clickedAdd = true;
    };
    const submitBtn = makeNode('button', { type: 'submit', innerText: 'Apply' });
    const nextBtn = makeNode('button', { type: 'button', innerText: 'Next' });

    const root = makeNode('div', {}, [countryBtn, optId, addEduBtn, submitBtn, nextBtn]);
    const body = makeNode('body', {}, [root]);
    root.parentElement = body;

    globalThis.document = {
      body,
      title: 'Apply Job',
      getElementById: () => null,
      querySelectorAll: sel => body.querySelectorAll(sel),
    };
    globalThis.getComputedStyle = () => ({ visibility: 'visible', opacity: '1' });
    globalThis.location = { href: 'https://company.wd5.myworkdayjobs.com/apply', host: 'company.wd5.myworkdayjobs.com' };
    globalThis.Event = class {
      constructor(type, opts) {
        this.type = type;
        this.bubbles = !!opts?.bubbles;
      }
    };

    const obs = form({ mode: 'observe' });
    assert.equal(obs.fields.length, 1);
    assert.deepEqual(obs.fields[0], {
      id: 0,
      label: 'Country',
      section: '',
      hint: '',
      type: 'custom-select',
    });
    // Only safe Add Education button is exposed; Apply and Next are excluded!
    assert.deepEqual(obs.buttons, [{ id: 1, label: 'Add Education', section: '', type: 'button' }]);

    const actRes = await form({
      mode: 'act',
      token: obs.token,
      actions: [
        { action: 'fill', id: 0, value: 'Indonesia' },
        { action: 'click', id: 1 },
      ],
    });
    assert.equal(actRes[0].ok, true);
    assert.equal(actRes[1].ok, true);
    assert.equal(pickedCountry, 'Indonesia');
    assert.equal(clickedAdd, true);
  } finally {
    globalThis.document = origDocument;
    globalThis.getComputedStyle = origGetComputedStyle;
    globalThis.location = origLocation;
    globalThis.Event = origEvent;
  }
});
