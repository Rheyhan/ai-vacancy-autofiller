export function form(batch) {
  const sensitiveRe =
    /password|passcode|one.time|\botp\b|\bpin\b|captcha|recaptcha|turnstile|cc-|card number|credit card|\bcvv\b|\bcvc\b|iban|bank account|rekening|terms_and_condition|terms and condition|privacy policy|consent|signature|tanda tangan|\b(nik|nkk|npwp|ssn)\b|no\.?\s*ktp|nomor\s*ktp|ktp\s*(no|number)|passport\s*(no|number)|national\s*id\s*(no|number)|social\s*security/i;

  const safeBtnAllowRe =
    /^(add(\s+another|\s+new|\s+education|\s+experience|\s+work.*|\s+skill.*|\s+language.*|\s+license.*|\s+certification.*)?|save|tambah.*)$/i;
  const unsafeBtnRe =
    /submit|apply|next|continue|finish|sign|log|register|delete|remove|cancel|close|reset|back|prev|upload|attach/i;

  const cleanLabel = s =>
    String(s || '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[:*\s]+$/g, '')
      .trim();

  const isNumericId = s => /^\d+$/.test(s) || /^(field|input|select|textarea)[_-]?\d+$/i.test(s);

  function isElementVisible(el, allowHiddenCustomControl = false) {
    if (!el || !el.isConnected) return false;
    if (el.closest('[hidden],[inert],[aria-hidden=true],[aria-disabled=true]')) {
      return false;
    }
    const target = allowHiddenCustomControl ? el.closest('label') || el.parentElement || el : el;
    if (!target.getClientRects().length) return false;
    if (getComputedStyle(target).visibility !== 'visible') return false;
    for (let n = target; n; n = n.parentElement) {
      if (getComputedStyle(n).opacity === '0') return false;
    }
    return true;
  }

  function containerHeading(node) {
    const aria = (node.getAttribute('aria-labelledby') || '')
      .split(/\s+/)
      .map(id => document.getElementById(id)?.innerText)
      .filter(Boolean)
      .join(' ')
      .trim();
    const heading = node.querySelector(
      ':scope > legend, :scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > [role=heading], legend, h2, h3, [role=heading]'
    )?.innerText;
    return cleanLabel(aria || node.getAttribute('aria-label') || heading || '');
  }

  function findSection(el) {
    const parts = [];
    const secSelector =
      'fieldset,section,[role=group],[role=region],[data-automation-id*=Section],[data-automation-id*=section],[data-automation-id*=workExperience],[data-automation-id*=education]';
    for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
      if (!node.matches(secSelector)) continue;
      const title = containerHeading(node);
      if (!title || parts.some(p => p.base === title)) continue;

      let label = title;
      if (node.parentElement) {
        const sameTitleSiblings = Array.from(node.parentElement.children).filter(
          sib => sib.matches(secSelector) && containerHeading(sib) === title
        );
        if (sameTitleSiblings.length > 1) {
          label = `${title} #${sameTitleSiblings.indexOf(node) + 1}`;
        }
      }
      parts.unshift({ base: title, label });
      if (parts.length === 2) break;
    }
    return parts.map(p => p.label).join(' - ');
  }

  function countDistinctFields(wrap) {
    if (!wrap) return 0;
    const seenGroup = new Set();
    let count = 0;
    for (const c of wrap.querySelectorAll('input,textarea,select')) {
      if (['hidden', 'file', 'submit', 'button', 'reset', 'image'].includes(c.type)) continue;
      if (c.type === 'radio' || c.type === 'checkbox') {
        const key = `${c.type}:${c.name || c.id || Math.random()}`;
        if (seenGroup.has(key)) continue;
        seenGroup.add(key);
      }
      count++;
      if (count > 1) break;
    }
    return count;
  }

  function selectPlaceholderLabel(el) {
    if (!el.options?.length) return '';
    const first = el.options[0];
    if (first.value) return '';
    const txt = cleanLabel(first.label || first.textContent || '');
    return txt.replace(/^(select|choose|pilih)\s+/i, '').trim();
  }

  function extractLabelAndSection(el) {
    const aria = (el.getAttribute('aria-labelledby') || '')
      .split(/\s+/)
      .map(id => document.getElementById(id)?.innerText)
      .filter(Boolean)
      .join(' ')
      .trim();
    const directLabel = el.labels?.[0] && countDistinctFields(el.labels[0]) <= 1 ? el.labels[0].innerText : '';

    const fieldWrap = el.closest(
      '[data-automation-id*=formField],.form-group,.form-field,.field,.mb-3,fieldset,section,[role=group]'
    );
    const wrapFieldCount = countDistinctFields(fieldWrap);
    const wrapLabel = fieldWrap?.querySelector(':scope > label, :scope > legend, label, legend')?.innerText || '';

    let label = cleanLabel(aria || el.getAttribute('aria-label') || directLabel);
    let section = findSection(el);

    if (!label) {
      if (fieldWrap && wrapFieldCount <= 1 && wrapLabel) {
        label = cleanLabel(wrapLabel);
      } else {
        const colWrap = el.closest('.col, [class*="col-"], .field-item');
        const colLabel =
          colWrap && fieldWrap?.contains(colWrap) && countDistinctFields(colWrap) <= 1
            ? colWrap.querySelector('label')?.innerText
            : '';
        const fallbackName = el.name && !isNumericId(el.name) ? el.name : '';
        const fallbackAuto = el.getAttribute('data-automation-id') || '';
        label = cleanLabel(
          colLabel ||
            el.placeholder ||
            selectPlaceholderLabel(el) ||
            fallbackName ||
            fallbackAuto ||
            wrapLabel
        );
        if (!section && wrapLabel && cleanLabel(wrapLabel) !== label) {
          section = cleanLabel(wrapLabel);
        }
      }
    }

    return { label, section };
  }

  function describeControl(el) {
    if (
      !el.isConnected ||
      el.value ||
      el.readOnly ||
      el.multiple ||
      el.matches(':disabled') ||
      el.closest('[role=combobox]') ||
      !['text', 'email', 'tel', 'url', 'number', 'date', 'month', 'textarea', 'select-one'].includes(el.type) ||
      !isElementVisible(el)
    ) {
      return;
    }

    const automationId = el.getAttribute('data-automation-id') || '';
    const describedBy = (el.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .map(id => document.getElementById(id)?.innerText)
      .filter(Boolean)
      .join(' ')
      .trim();
    const { label, section } = extractLabelAndSection(el);

    const hintParts = [automationId, el.placeholder, describedBy]
      .map(s => cleanLabel(s))
      .filter((s, i, arr) => s && s !== label && !isNumericId(s) && arr.indexOf(s) === i);
    const hint = hintParts.join(' | ');
    const text = [label, section, el.name, el.id, hint, el.autocomplete].join(' ');

    if (!label || sensitiveRe.test(text)) return;

    const options = el.options
      ? Array.from(el.options)
          .filter(o => o.value && !o.matches(':disabled') && !o.hidden)
          .map(o => String(o.label || o.textContent || '').replace(/\s+/g, ' ').trim())
          .filter(Boolean)
      : undefined;

    return {
      label: label.slice(0, 180),
      section: section.slice(0, 120),
      hint: hint.slice(0, 140),
      type: el.type,
      ...(el.maxLength > 0 ? { maxLength: el.maxLength } : {}),
      options,
    };
  }

  function describeChoiceGroup(group, type) {
    const active = group.filter(r => r.isConnected && !r.matches(':disabled') && isElementVisible(r, true));
    if (!active.length) return;
    if (type === 'radio' && (active.length < 2 || active.some(r => r.checked))) return;
    if (type === 'checkbox-group' && (active.length < 2 || active.some(r => r.checked))) return;

    const first = active[0];
    const fieldWrap =
      first.closest('[data-automation-id*=formField],.form-group,.form-field,.field,.mb-3,fieldset,[role=radiogroup],[role=group]') ||
      first.parentElement;
    const aria = (fieldWrap?.getAttribute('aria-labelledby') || '')
      .split(/\s+/)
      .map(id => document.getElementById(id)?.innerText)
      .filter(Boolean)
      .join(' ')
      .trim();
    const rawHeading = fieldWrap?.querySelector(':scope > label, :scope > legend, legend, h2, h3, label')?.innerText || '';
    const label = cleanLabel(aria || fieldWrap?.getAttribute('aria-label') || rawHeading);
    const section = findSection(first);
    const text = [label, section, first.name].join(' ');

    if (!label || sensitiveRe.test(text)) return;

    const options = active
      .map(r => cleanLabel(r.closest('label')?.innerText || r.labels?.[0]?.innerText || r.value))
      .filter(Boolean);
    if (options.length < 2) return;

    return {
      group: active,
      info: {
        label: label.slice(0, 180),
        section: section.slice(0, 120),
        hint: '',
        type,
        options,
      },
    };
  }

  function describeSingleCheckbox(el) {
    if (!el.isConnected || el.checked || el.matches(':disabled') || !isElementVisible(el, true)) return;
    const { label, section } = extractLabelAndSection(el);
    const text = [label, section, el.name, el.id].join(' ');
    if (!label || sensitiveRe.test(text)) return;
    if (/agree|terms|policy|privacy|acknowledge/i.test(text)) return;
    return {
      label: label.slice(0, 180),
      section: section.slice(0, 120),
      hint: '',
      type: 'checkbox',
      options: ['true', 'false'],
    };
  }

  function describeCustomSelect(el) {
    if (!el.isConnected || el.matches(':disabled,[aria-disabled=true]') || !isElementVisible(el)) return;
    const currentText = cleanLabel(el.innerText || el.value || '');
    if (
      currentText &&
      !/^(select|choose|pilih|none|--|select one)/i.test(currentText) &&
      currentText.length > 0
    ) {
      return;
    }
    const { label, section } = extractLabelAndSection(el);
    const text = [label, section, el.id, el.getAttribute('data-automation-id') || ''].join(' ');
    if (!label || sensitiveRe.test(text)) return;
    return {
      label: label.slice(0, 180),
      section: section.slice(0, 120),
      hint: cleanLabel(el.getAttribute('data-automation-id') || ''),
      type: 'custom-select',
    };
  }

  function collectScan(includeAgentic) {
    const fields = [];
    const nodes = [];
    const buttons = [];
    const openOptions = [];
    const seenGroups = new Set();

    for (const el of document.querySelectorAll('input,textarea,select')) {
      if (el.type === 'radio' || (includeAgentic && el.type === 'checkbox')) {
        const wrap = el.closest(
          '[data-automation-id*=formField],.form-group,.form-field,.field,.mb-3,fieldset,[role=radiogroup],[role=group]'
        );
        const sameName = el.name
          ? Array.from(document.querySelectorAll(`input[type="${el.type}"]`)).filter(r => r.name === el.name)
          : wrap
            ? Array.from(wrap.querySelectorAll(`input[type="${el.type}"]`))
            : [el];

        if (el.type === 'checkbox' && sameName.length === 1) {
          if (seenGroups.has(el)) continue;
          seenGroups.add(el);
          const info = describeSingleCheckbox(el);
          if (!info) continue;
          fields.push({ id: nodes.length, ...info });
          nodes.push({ el, info });
          if (nodes.length >= 120) break;
          continue;
        }

        const groupKey = el.name ? `${el.type}:${el.name}` : wrap || el;
        if (seenGroups.has(groupKey)) continue;
        seenGroups.add(groupKey);

        const gType = el.type === 'radio' ? 'radio' : 'checkbox-group';
        const desc = describeChoiceGroup(sameName, gType);
        if (!desc) continue;
        fields.push({ id: nodes.length, ...desc.info });
        nodes.push({ el: desc.group[0], group: desc.group, info: desc.info });
        if (nodes.length >= 120) break;
        continue;
      }

      const info = describeControl(el);
      if (!info) continue;
      fields.push({ id: nodes.length, ...info });
      nodes.push({ el, info });
      if (nodes.length >= 120) break;
    }

    if (includeAgentic && nodes.length < 120) {
      for (const el of document.querySelectorAll('[role="combobox"],button[aria-haspopup="listbox"],.select2-selection--single')) {
        if (nodes.some(n => n.el === el)) continue;
        const info = describeCustomSelect(el);
        if (!info) continue;
        fields.push({ id: nodes.length, ...info });
        nodes.push({ el, info });
        if (nodes.length >= 120) break;
      }

      for (const btn of document.querySelectorAll('button,[role="button"]')) {
        if (btn.type === 'submit' || btn.matches(':disabled') || !isElementVisible(btn)) continue;
        if (btn.closest('nav,header,footer')) continue;
        const label = cleanLabel(btn.innerText || btn.getAttribute('aria-label') || '');
        if (!label || unsafeBtnRe.test(label) || !safeBtnAllowRe.test(label)) continue;

        const section = findSection(btn) || cleanLabel(btn.closest('.form-group')?.querySelector('label')?.innerText || '');
        // Avoid clicking Save on a completely empty draft block
        if (/^save$/i.test(label)) {
          const row = btn.closest('.row, .education-experience-item, .form-group');
          const hasValue = row && Array.from(row.querySelectorAll('input,select,textarea')).some(c => c.value);
          if (!hasValue) continue;
        }
        const id = nodes.length;
        buttons.push({ id, label: label.slice(0, 80), section: section.slice(0, 120), type: 'button' });
        nodes.push({ el: btn, info: { label, section, type: 'button' } });
      }

      for (const opt of document.querySelectorAll('[role="listbox"] [role="option"], .location-picker-popup li, .dropdown-menu.show .dropdown-item, .select2-results__option')) {
        if (!isElementVisible(opt)) continue;
        const label = cleanLabel(opt.innerText);
        if (!label) continue;
        const id = nodes.length;
        openOptions.push({ id, label: label.slice(0, 140), type: 'open-option' });
        nodes.push({ el: opt, info: { label, type: 'open-option' } });
        if (openOptions.length >= 40) break;
      }
    }

    const token = crypto.randomUUID();
    globalThis.jobReview = { nodes, token, url: location.href };
    return {
      fields,
      buttons,
      openOptions,
      token,
      host: location.host,
      url: location.href,
      title: document.title,
    };
  }

  async function writeStandardRow(item, value) {
    if (item.info.type === 'radio' || item.info.type === 'checkbox-group') {
      const desc = describeChoiceGroup(item.group, item.info.type);
      if (!desc || JSON.stringify(desc.info) !== JSON.stringify(item.info)) return false;
      const needle = cleanLabel(value).toLowerCase();
      const target = desc.group.find(
        r => cleanLabel(r.closest('label')?.innerText || r.labels?.[0]?.innerText || r.value).toLowerCase() === needle
      );
      if (!target) return false;
      target.click();
      target.checked = true;
      target.dispatchEvent(new Event('input', { bubbles: true }));
      target.dispatchEvent(new Event('change', { bubbles: true }));
      return !!target.checked;
    }

    if (item.info.type === 'checkbox') {
      const want = String(value).toLowerCase() === 'true';
      if (!want) return false;
      const el = item.el;
      if (!isElementVisible(el, true) || el.checked) return false;
      el.click();
      el.checked = true;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return !!el.checked;
    }

    if (item.info.type === 'custom-select') {
      const el = item.el;
      if (!isElementVisible(el)) return false;
      el.click();
      await new Promise(r => setTimeout(r, 220));
      const needle = cleanLabel(value).toLowerCase();
      const candidates = Array.from(
        document.querySelectorAll('[role="option"], [role="listbox"] li, .select2-results__option, .dropdown-menu.show .dropdown-item')
      ).filter(o => isElementVisible(o));
      const match =
        candidates.find(o => cleanLabel(o.innerText).toLowerCase() === needle) ||
        candidates.find(o => cleanLabel(o.innerText).toLowerCase().includes(needle));
      if (!match) return false;
      match.click();
      await new Promise(r => setTimeout(r, 120));
      return true;
    }

    const { el, info } = item;
    if (JSON.stringify(describeControl(el)) !== JSON.stringify(info)) return false;

    const raw = info.options
      ? Array.from(el.options).find(
          o =>
            !o.matches(':disabled') &&
            !o.hidden &&
            String(o.label || o.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase() ===
              value.trim().toLowerCase()
        )?.value
      : value;
    if (!raw || (el.maxLength >= 0 && raw.length > el.maxLength)) return false;

    el.dispatchEvent(new Event('focus', { bubbles: true }));
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set;
    setter.call(el, raw);
    if (el.value !== raw || !el.validity.valid) {
      setter.call(el, '');
      return false;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    const ok = el.value === raw;
    el.dispatchEvent(new Event('blur', { bubbles: true }));
    return ok;
  }

  if (!batch) return collectScan(false);
  if (batch.mode === 'observe') return collectScan(true);

  const review = globalThis.jobReview;
  if (!review || review.token !== batch.token || review.url !== location.href) return -1;
  delete globalThis.jobReview;

  if (batch.mode === 'act') {
    return (async () => {
      const results = [];
      for (const act of batch.actions || []) {
        if (location.href !== review.url) break;
        const item = review.nodes[act.id];
        if (!item) {
          results.push({ id: act.id, ok: false });
          continue;
        }
        if (act.action === 'click') {
          if (item.info.type !== 'button' && item.info.type !== 'open-option') {
            results.push({ id: act.id, ok: false });
            continue;
          }
          if (!isElementVisible(item.el)) {
            results.push({ id: act.id, ok: false });
            continue;
          }
          item.el.click();
          await new Promise(r => setTimeout(r, 150));
          results.push({ id: act.id, ok: true, label: item.info.label });
          continue;
        }
        if (act.action === 'fill') {
          const ok = await writeStandardRow(item, act.value);
          results.push({ id: act.id, ok, label: item.info.label, value: act.value });
        }
      }
      return results;
    })();
  }

  // Legacy synchronous batch write (used when Auto-fill is disabled)
  let count = 0;
  for (const { id, value } of batch.rows || []) {
    const item = review.nodes[id];
    if (!item || !value || location.href !== review.url) continue;
    if (item.info.type === 'radio') {
      const desc = describeChoiceGroup(item.group, 'radio');
      if (!desc || JSON.stringify(desc.info) !== JSON.stringify(item.info)) continue;
      const needle = cleanLabel(value).toLowerCase();
      const target = desc.group.find(
        r => cleanLabel(r.closest('label')?.innerText || r.labels?.[0]?.innerText || r.value).toLowerCase() === needle
      );
      if (!target) continue;
      target.click();
      target.checked = true;
      target.dispatchEvent(new Event('input', { bubbles: true }));
      target.dispatchEvent(new Event('change', { bubbles: true }));
      if (target.checked) count++;
      continue;
    }

    const { el, info } = item;
    if (JSON.stringify(describeControl(el)) !== JSON.stringify(info)) continue;
    const raw = info.options
      ? Array.from(el.options).find(
          o =>
            !o.matches(':disabled') &&
            !o.hidden &&
            String(o.label || o.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase() ===
              value.trim().toLowerCase()
        )?.value
      : value;
    if (!raw || (el.maxLength >= 0 && raw.length > el.maxLength)) continue;
    el.dispatchEvent(new Event('focus', { bubbles: true }));
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set;
    setter.call(el, raw);
    if (el.value !== raw || !el.validity.valid) {
      setter.call(el, '');
      continue;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    if (el.value === raw) count++;
    el.dispatchEvent(new Event('blur', { bubbles: true }));
  }
  return count;
}
