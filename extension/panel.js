import { form } from './form.js';
import {
  GEMINI_ENDPOINT,
  defaultConfigFor,
  exact,
  fetchModels,
  normalizeProvider,
  normalizeStoredProviders,
  safeEndpoint,
  suggest,
  testConnection,
} from './suggest.js';

const $ = s => document.querySelector(s);

const viewMain = $('#viewMain');
const viewProfile = $('#viewProfile');
const viewSettings = $('#viewSettings');

const pageSubtitle = $('#pageSubtitle');
const openSettingsBtn = $('#openSettingsBtn');
const footerSettingsBtn = $('#footerSettingsBtn');
const openProfileBtn = $('#openProfileBtn');
const backFromProfileBtn = $('#backFromProfileBtn');
const backFromSettingsBtn = $('#backFromSettingsBtn');

const statusTitle = $('#statusTitle');
const statusEl = $('#status');
const scanBtn = $('#scan');
const scanLabel = $('#scanLabel');
const stopBtn = $('#stopBtn');
const reviewBox = $('#reviewBox');
const tabMatched = $('#tabMatched');
const tabEmpty = $('#tabEmpty');
const tabSteps = $('#tabSteps');
const reviewList = $('#reviewList');
const toggleAllBtn = $('#toggleAllBtn');
const fillBtn = $('#fill');

const useAiToggle = $('#useAiToggle');
const agenticToggle = $('#agenticToggle');
const aiModeBadge = $('#aiModeBadge');
const aiModeSub = $('#aiModeSub');
const profileChip = $('#profileChip');
const editProfileBtn = $('#editProfileBtn');
const reviewMode = $('#reviewMode');
const clearDialog = $('#clearDialog');

const fileInput = $('#file');
const profileEl = $('#profile');
const doneProfileBtn = $('#doneProfileBtn');
const clearProfileBtn = $('#clearProfileBtn');
const profileStatus = $('#profileStatus');

const providerEl = $('#provider');
const endpointEl = $('#endpoint');
const endpointHint = $('#endpointHint');
const apiKeyEl = $('#apiKey');
const toggleKeyBtn = $('#toggleKeyBtn');
const modelEl = $('#model');
const modelSelect = $('#modelSelect');
const fetchModelsBtn = $('#fetchModelsBtn');
const saveSettingsBtn = $('#saveSettings');
const testConnectionBtn = $('#testConnectionBtn');
const forgetKeyBtn = $('#forgetKey');
const settingsStatus = $('#settingsStatus');

let activeTab = null;
let review = null;
let controls = [];
let activeFilter = 'matched';
let activeProvider = 'gemini';
let providerConfigs = {
  gemini: defaultConfigFor('gemini'),
  custom: defaultConfigFor('custom'),
};
let draftConfigs = {
  gemini: { ...providerConfigs.gemini, models: [] },
  custom: { ...providerConfigs.custom, models: [] },
};
let formProvider = 'gemini';
let useAi = true;
let agenticMode = true;
let lastAgentState = null;
let saveProfileTimer = null;

function getActiveSettings() {
  return { provider: activeProvider, ...providerConfigs[activeProvider] };
}

function isAiConfigured(settings = getActiveSettings()) {
  return !!(settings?.apiKey && settings?.endpoint && settings?.model);
}

async function resolveTargetTab() {
  const paramId = Number(new URLSearchParams(location.search).get('tab'));
  if (paramId) {
    try {
      return await chrome.tabs.get(paramId);
    } catch {
      return null;
    }
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

function getTabHost(tab) {
  try {
    const u = new URL(tab?.url || '');
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.host;
  } catch {
    // Ignore invalid/internal URLs.
  }
  return '';
}

function showView(name) {
  $('.topbar').hidden = name !== 'main';
  viewMain.hidden = name !== 'main';
  viewProfile.hidden = name !== 'profile';
  viewSettings.hidden = name !== 'settings';
  if (name === 'main') refreshSummaryUI();
  window.scrollTo(0, 0);
  if (name === 'profile') profileEl.focus();
  if (name === 'settings') providerEl.focus();
  if (name === 'main') (openProfileBtn.hidden ? scanBtn : openProfileBtn).focus();
}

function setStatus(kind, title, message) {
  statusTitle.className = kind;
  statusTitle.textContent = title;
  statusEl.textContent = message;
}

function setNote(el, kind, message) {
  el.className = kind ? `status-note ${kind}` : 'status-note';
  el.textContent = message;
  if (message) el.scrollIntoView({ block: 'nearest' });
}

function refreshSummaryUI() {
  const profileText = profileEl.value.trim();
  const host = getTabHost(activeTab);
  pageSubtitle.textContent = host || 'No supported tab';
  const valid = profileText.length > 0 && profileText.length <= 30000;
  profileChip.textContent = `${profileText.length.toLocaleString()} characters · Saved locally`;
  $('#profileRow').hidden = !valid;
  openProfileBtn.hidden = valid;
  openProfileBtn.textContent = profileText ? 'Edit profile' : 'Add profile';

  const active = getActiveSettings();
  const configured = isAiConfigured(active);
  useAiToggle.checked = configured && useAi;
  agenticToggle.checked = agenticMode;
  reviewMode.checked = !agenticMode;
  $('#modeHint').textContent = agenticMode
    ? 'Opens sections and fills fields in steps. You submit the form.'
    : 'Check and edit answers before filling selected fields.';
  footerSettingsBtn.hidden = configured;
  useAiToggle.closest('.switch').hidden = !configured;
  aiModeBadge.hidden = !configured;

  const isRunning = lastAgentState?.status === 'running' && lastAgentState?.tabId === activeTab?.id;
  scanBtn.hidden = !valid || !host || isRunning;
  if (!review && !isRunning && reviewBox.hidden) {
    scanLabel.textContent = agenticMode ? 'Fill application' : 'Scan & review';
  }

  if (!configured) {
    aiModeSub.textContent = 'Using exact matches only.';
  } else {
    const pLabel = active.provider === 'gemini' ? 'Gemini' : 'Custom';
    aiModeBadge.className = 'tag tag-ready';
    aiModeBadge.textContent = pLabel;
    aiModeSub.textContent = useAi
      ? `Shares your profile with ${active.model}.`
      : 'Off · Using exact matches only.';
  }

  if (!review && (!lastAgentState || lastAgentState.tabId !== activeTab?.id)) {
    if (!profileText) {
      setStatus('', 'Set up your profile', 'Paste your résumé or import a file to reuse your answers across applications.');
    } else if (!valid) {
      setStatus('warn', 'Profile too long', 'Shorten your profile to 30,000 characters to save it.');
    } else if (!host) {
      setStatus('warn', 'Open an application form', 'Reopen this extension on the job application page.');
    } else {
      setStatus('ok', agenticMode ? 'Ready to fill' : 'Ready to scan', agenticMode
        ? 'Existing answers stay in place. Review the page before submitting.'
        : 'Scan the page for empty fields. Nothing changes until you confirm.');
    }
  }
}

function saveDraftFromForm(p) {
  draftConfigs[p] = {
    ...draftConfigs[p],
    endpoint: endpointEl.value,
    model: modelEl.value,
    apiKey: apiKeyEl.value,
  };
}

function applyProviderToForm(p) {
  formProvider = normalizeProvider(p);
  providerEl.value = formProvider;
  const cfg = draftConfigs[formProvider];

  if (formProvider === 'gemini') {
    endpointHint.textContent = 'Default: ' + GEMINI_ENDPOINT;
    endpointEl.placeholder = GEMINI_ENDPOINT;
    modelEl.placeholder = 'e.g. gemini-3.8-flash';
  } else {
    endpointHint.textContent = 'HTTPS base URL ending in /v1 (e.g. https://api.example.com/v1)';
    endpointEl.placeholder = 'https://api.example.com/v1';
    modelEl.placeholder = 'e.g. your-model-id';
  }

  endpointEl.value = cfg.endpoint || '';
  modelEl.value = cfg.model || '';
  apiKeyEl.value = cfg.apiKey || '';
  apiKeyEl.type = 'password';
  toggleKeyBtn.textContent = 'Show';

  modelSelect.replaceChildren();
  if (cfg.models?.length) {
    for (const m of cfg.models) modelSelect.add(new Option(m.label, m.id));
    if (cfg.models.some(m => m.id === modelEl.value.trim())) {
      modelSelect.value = modelEl.value.trim();
    }
    modelSelect.hidden = false;
  } else {
    modelSelect.hidden = true;
  }
}

function applyFilter(mode) {
  const changed = activeFilter !== mode;
  activeFilter = mode;
  tabMatched.classList.toggle('active', mode === 'matched');
  tabEmpty.classList.toggle('active', mode === 'empty');
  tabSteps.classList.toggle('active', mode === 'steps');
  tabMatched.setAttribute('aria-pressed', String(mode === 'matched'));
  tabEmpty.setAttribute('aria-pressed', String(mode === 'empty'));
  tabSteps.setAttribute('aria-pressed', String(mode === 'steps'));
  if (changed) reviewList.scrollTop = 0;

  if (lastAgentState && lastAgentState.tabId === activeTab?.id && !review) {
    renderAgentList(lastAgentState);
    return;
  }

  for (const c of controls) {
    c.section.hidden = mode === 'matched' ? !c.initiallyMatched : c.initiallyMatched;
  }
  updateSelection();
}

function updateSelection() {
  const answers = controls.filter(c => c.answer.value.trim());
  const visible = answers.filter(c => !c.section.hidden);
  const count = answers.filter(c => c.pick.checked).length;
  toggleAllBtn.disabled = !visible.length;
  toggleAllBtn.textContent = visible.length && visible.every(c => c.pick.checked) ? 'Deselect all' : 'Select all';
  fillBtn.disabled = !count || scanBtn.disabled;
  fillBtn.textContent = count ? `Fill ${count} selected field${count === 1 ? '' : 's'}` : 'Select answers to fill';
}

function resetReview() {
  reviewList.replaceChildren();
  reviewBox.hidden = true;
  fillBtn.hidden = true;
  stopBtn.hidden = true;
  toggleAllBtn.hidden = true;
  scanBtn.hidden = false;
  scanLabel.textContent = agenticMode ? 'Fill application' : 'Scan & review';
  scanBtn.className = 'btn-primary';
  controls = [];
  review = null;
}

function lock(flag) {
  for (const el of [
    scanBtn,
    fillBtn,
    fileInput,
    profileEl,
    editProfileBtn,
    agenticToggle,
    reviewMode,
    useAiToggle,
    clearProfileBtn,
    saveSettingsBtn,
    fetchModelsBtn,
    testConnectionBtn,
    forgetKeyBtn,
  ]) {
    el.disabled = flag;
  }
  if (review) updateSelection();
}

function badgeClass(source) {
  if (source === 'exact') return 'tag tag-exact';
  if (source === 'AI derived') return 'tag tag-derived';
  return 'tag tag-ai';
}

function renderManualRow(field, match) {
  const section = document.createElement('section');
  section.className = 'field-row';

  const top = document.createElement('div');
  top.className = 'field-top';

  const label = document.createElement('label');
  label.className = 'field-label';

  const pick = document.createElement('input');
  pick.className = 'pick';
  pick.type = 'checkbox';

  const labelText = document.createElement('span');
  labelText.textContent = [field.section, field.label].filter(Boolean).join(' · ');
  label.append(pick, labelText);
  top.append(label);

  if (match?.source) {
    const badge = document.createElement('span');
    badge.className = badgeClass(match.source);
    badge.textContent = match.source;
    top.append(badge);
  }

  const answer = document.createElement(
    field.options ? 'select' : field.type === 'textarea' ? 'textarea' : 'input'
  );
  answer.className = 'answer';
  answer.setAttribute('aria-label', field.label);

  if (field.options) {
    answer.add(new Option('Choose an option', ''));
    for (const opt of field.options) answer.add(new Option(opt, opt));
  } else {
    if (field.maxLength > 0) answer.maxLength = field.maxLength;
    answer.placeholder = 'No match. Enter a value or skip.';
  }

  answer.value = match?.value || '';
  pick.checked = !!answer.value;
  pick.disabled = !pick.checked;
  pick.onchange = updateSelection;
  answer.oninput = () => {
    pick.checked = !!answer.value.trim();
    pick.disabled = !pick.checked;
    updateSelection();
  };

  section.append(top, answer);
  reviewList.append(section);
  controls.push({
    id: field.id,
    pick,
    answer,
    section,
    initiallyMatched: !!match?.value,
  });
}

function renderAgentList(state) {
  reviewList.replaceChildren();
  const filled = state.filledItems || [];
  const unfilled = state.unfilledFields || [];
  const history = state.history || [];

  tabMatched.textContent = `Filled (${filled.length})`;
  tabEmpty.textContent = `Empty (${unfilled.length})`;
  tabSteps.textContent = `Steps (${history.length})`;

  if (activeFilter === 'matched') {
    if (!filled.length) {
      const p = document.createElement('p');
      p.className = 'row-sub';
      p.style.padding = '10px 0';
      p.textContent = state.status === 'running' ? 'Waiting for first filled field...' : 'No fields filled.';
      reviewList.append(p);
      return;
    }
    for (const item of filled) {
      const row = document.createElement('section');
      row.className = 'field-row';
      const top = document.createElement('div');
      top.className = 'field-top';
      const title = document.createElement('span');
      title.className = 'field-label';
      title.textContent = [item.section, item.label].filter(Boolean).join(' · ');
      const badge = document.createElement('span');
      badge.className = badgeClass(item.source);
      badge.textContent = `${item.source} · S${item.step}`;
      top.append(title, badge);
      const val = document.createElement('div');
      val.className = 'row-sub';
      val.textContent = item.value;
      row.append(top, val);
      reviewList.append(row);
    }
  } else if (activeFilter === 'empty') {
    if (!unfilled.length) {
      const p = document.createElement('p');
      p.className = 'row-sub';
      p.style.padding = '10px 0';
      p.textContent = 'No empty fields remaining.';
      reviewList.append(p);
      return;
    }
    for (const f of unfilled) {
      const row = document.createElement('section');
      row.className = 'field-row';
      const title = document.createElement('div');
      title.className = 'field-label';
      title.textContent = [f.section, f.label].filter(Boolean).join(' · ');
      const meta = document.createElement('div');
      meta.className = 'row-sub';
      meta.textContent = f.type;
      row.append(title, meta);
      reviewList.append(row);
    }
  } else {
    if (!history.length) {
      const p = document.createElement('p');
      p.className = 'row-sub';
      p.style.padding = '10px 0';
      p.textContent = 'No actions executed yet.';
      reviewList.append(p);
      return;
    }
    for (const h of history) {
      const row = document.createElement('section');
      row.className = 'field-row';
      const top = document.createElement('div');
      top.className = 'field-top';
      const title = document.createElement('span');
      title.className = 'field-label';
      title.textContent = `Step ${h.step} · ${h.action === 'click' ? 'Click' : 'Fill'} ${h.label}`;
      const badge = document.createElement('span');
      badge.className = h.ok ? 'tag tag-exact' : 'tag tag-derived';
      badge.textContent = h.ok ? 'OK' : 'Skip';
      top.append(title, badge);
      row.append(top);
      if (h.value) {
        const val = document.createElement('div');
        val.className = 'row-sub';
        val.textContent = h.value;
        row.append(val);
      }
      reviewList.append(row);
    }
  }
}

function renderAgentState(state) {
  if (!state || state.tabId !== activeTab?.id) return;
  lastAgentState = state;

  const isRunning = state.status === 'running';
  for (const el of [agenticToggle, reviewMode, editProfileBtn, useAiToggle, openSettingsBtn, footerSettingsBtn]) {
    el.disabled = isRunning;
  }
  reviewBox.hidden = false;
  fillBtn.hidden = true;
  toggleAllBtn.hidden = true;
  tabSteps.hidden = false;
  tabMatched.disabled = tabEmpty.disabled = false;

  if (isRunning) {
    scanBtn.hidden = true;
    stopBtn.hidden = false;
    setStatus('', `Filling step ${state.step || 1} of ${state.maxSteps || 8}`, state.message || 'Working…');
  } else {
    stopBtn.hidden = true;
    scanBtn.hidden = false;
    scanBtn.className = 'btn-secondary btn-full';
    scanLabel.textContent = 'Fill again';
    const filledCount = (state.filledItems || []).length;
    if (state.status === 'error') {
      setStatus('err', 'Stopped on error', state.message || 'Check provider settings or reload page.');
    } else if (state.status === 'stopped') {
      setStatus('warn', `Stopped (${filledCount} fields filled)`, state.message || 'Stopped by user.');
    } else {
      setStatus('ok', `Filled ${filledCount} field${filledCount === 1 ? '' : 's'}`, state.message || 'Check the page before submitting.');
    }
  }

  const scroll = reviewList.scrollTop;
  applyFilter(activeFilter);
  reviewList.scrollTop = scroll;
}

async function ensureOriginPermission(origin) {
  const already = await new Promise(resolve =>
    chrome.permissions.contains({ origins: [origin] }, resolve)
  );
  if (already) return true;
  return new Promise(resolve => chrome.permissions.request({ origins: [origin] }, resolve));
}

function readSettingsForm() {
  const provider = normalizeProvider(providerEl.value);
  const endpoint = safeEndpoint(endpointEl.value, provider);
  const model = modelEl.value.trim();
  const apiKey = apiKeyEl.value.trim();
  return { provider, endpoint, model, apiKey };
}

async function persistProfileNow() {
  clearTimeout(saveProfileTimer);
  const text = profileEl.value.trim();
  if (!text) {
    await Promise.all([
      chrome.storage.local.remove('profile'),
      chrome.storage.session.remove('profile'),
    ]);
    return;
  }
  if (text.length <= 30000) {
    await chrome.storage.local.set({ profile: profileEl.value });
  }
}

// Hydrate tab & stored state
activeTab = await resolveTargetTab();
const [localData, sessionData] = await Promise.all([
  chrome.storage.local.get([
    'profile',
    'activeProvider',
    'providerConfigs',
    'providerSettings',
    'useAi',
    'agenticMode',
    'agentState',
  ]),
  chrome.storage.session.get('profile'),
]);

profileEl.value = localData.profile || sessionData.profile || '';
useAi = localData.useAi !== false;
agenticMode = localData.agenticMode !== false;

const normalized = normalizeStoredProviders(localData);
activeProvider = normalized.activeProvider;
providerConfigs = normalized.providerConfigs;
draftConfigs = {
  gemini: { ...providerConfigs.gemini, models: [] },
  custom: { ...providerConfigs.custom, models: [] },
};

applyProviderToForm(activeProvider);
if (localData.agentState && localData.agentState.tabId === activeTab?.id &&
    (localData.agentState.status === 'running' || (agenticMode && profileEl.value.trim()))) {
  renderAgentState(localData.agentState);
}
refreshSummaryUI();

// Live updates from background service worker
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.agentState?.newValue) {
    renderAgentState(changes.agentState.newValue);
  }
});

// Navigation
function openSettingsView() {
  draftConfigs = {
    gemini: { ...providerConfigs.gemini, models: draftConfigs.gemini.models },
    custom: { ...providerConfigs.custom, models: draftConfigs.custom.models },
  };
  applyProviderToForm(activeProvider);
  setNote(settingsStatus, '', '');
  showView('settings');
}

openSettingsBtn.onclick = openSettingsView;
footerSettingsBtn.onclick = openSettingsView;

function updateProfileCount() {
  const count = profileEl.value.trim().length;
  $('#profileCount').textContent = `${count.toLocaleString()} / 30,000 characters`;
  clearProfileBtn.disabled = !count;
  doneProfileBtn.disabled = count > 30000;
}

editProfileBtn.onclick = openProfileBtn.onclick = () => {
  updateProfileCount();
  setNote(profileStatus, '', '');
  showView('profile');
};
backFromSettingsBtn.onclick = () => showView('main');
backFromProfileBtn.onclick = async () => {
  await persistProfileNow();
  showView('main');
};
doneProfileBtn.onclick = async () => {
  await persistProfileNow();
  showView('main');
};

document.addEventListener('keydown', async ev => {
  if (ev.key !== 'Escape' || clearDialog.open) return;
  if (!viewProfile.hidden) {
    await persistProfileNow();
    showView('main');
  } else if (!viewSettings.hidden) {
    showView('main');
  }
});

useAiToggle.onchange = async () => {
  if (!isAiConfigured()) {
    useAiToggle.checked = false;
    openSettingsView();
    setNote(settingsStatus, '', 'Configure your AI provider to enable AI matching.');
    return;
  }
  useAi = useAiToggle.checked;
  await chrome.storage.local.set({ useAi });
  refreshSummaryUI();
};

reviewMode.onchange = agenticToggle.onchange = async () => {
  agenticMode = agenticToggle.checked;
  await chrome.storage.local.set({ agenticMode });
  resetReview();
  lastAgentState = null;
  refreshSummaryUI();
};

tabMatched.onclick = () => applyFilter('matched');
tabEmpty.onclick = () => applyFilter('empty');
tabSteps.onclick = () => applyFilter('steps');

// Profile editing & auto-save
profileEl.oninput = () => {
  resetReview();
  lastAgentState = null;
  updateProfileCount();
  setNote(profileStatus, '', '');
  clearTimeout(saveProfileTimer);
  const text = profileEl.value.trim();
  if (text.length > 30000) {
    setNote(profileStatus, 'err', 'Profile exceeds 30,000 characters and was not saved.');
    return;
  }
  saveProfileTimer = setTimeout(() => {
    persistProfileNow();
  }, 250);
};

fileInput.onchange = async () => {
  const f = fileInput.files[0];
  if (!f) return;
  if (f.size > 100000) {
    setNote(profileStatus, 'err', 'Choose a text file under 100 KB.');
    fileInput.value = '';
    return;
  }
  const text = await f.text();
  fileInput.value = '';
  if (text.trim().length > 30000) {
    setNote(profileStatus, 'err', 'Imported file exceeds 30,000 characters.');
    return;
  }
  profileEl.value = text;
  resetReview();
  lastAgentState = null;
  updateProfileCount();
  await persistProfileNow();
  setNote(profileStatus, 'ok', `Loaded ${f.name} (${text.trim().length.toLocaleString()} chars).`);
};

async function clearStoredProfile() {
  clearTimeout(saveProfileTimer);
  resetReview();
  lastAgentState = null;
  profileEl.value = '';
  fileInput.value = '';
  await Promise.all([
    chrome.storage.local.remove(['profile', 'agentState']),
    chrome.storage.session.remove('profile'),
  ]);
  refreshSummaryUI();
}

clearProfileBtn.onclick = () => {
  clearDialog.returnValue = '';
  clearDialog.showModal();
};

clearDialog.onclose = async () => {
  if (clearDialog.returnValue !== 'clear') return;
  await clearStoredProfile();
  updateProfileCount();
  profileEl.focus();
  setNote(profileStatus, 'ok', 'Saved profile cleared.');
};

// Settings controls
providerEl.onchange = () => {
  saveDraftFromForm(formProvider);
  setNote(settingsStatus, '', '');
  applyProviderToForm(providerEl.value);
};

toggleKeyBtn.onclick = () => {
  const show = apiKeyEl.type === 'password';
  apiKeyEl.type = show ? 'text' : 'password';
  toggleKeyBtn.textContent = show ? 'Hide' : 'Show';
};

modelSelect.onchange = () => {
  if (modelSelect.value) {
    modelEl.value = modelSelect.value;
    saveDraftFromForm(formProvider);
  }
};

fetchModelsBtn.onclick = async () => {
  setNote(settingsStatus, '', '');
  saveDraftFromForm(formProvider);
  let draft;
  try {
    const provider = normalizeProvider(providerEl.value);
    const endpoint = safeEndpoint(endpointEl.value, provider);
    const apiKey = apiKeyEl.value.trim();
    if (!apiKey) throw Error('Enter an API key first.');
    draft = { provider, endpoint, apiKey };
  } catch (err) {
    setNote(settingsStatus, 'err', err.message || 'Invalid settings.');
    return;
  }

  lock(true);
  setNote(settingsStatus, '', 'Fetching available models...');
  try {
    const granted = await ensureOriginPermission(new URL(draft.endpoint).origin + '/*');
    if (!granted) throw Error('Allow access to the provider endpoint to fetch models.');

    const models = await fetchModels(draft);
    draftConfigs[draft.provider].models = models;
    modelSelect.replaceChildren();
    for (const m of models) {
      modelSelect.add(new Option(m.label, m.id));
    }
    const current = modelEl.value.trim();
    if (models.some(m => m.id === current)) {
      modelSelect.value = current;
    } else {
      modelEl.value = models[0].id;
      modelSelect.value = models[0].id;
    }
    modelSelect.hidden = false;
    endpointEl.value = draft.endpoint;
    saveDraftFromForm(draft.provider);
    setNote(settingsStatus, 'ok', `Loaded ${models.length} models.`);
  } catch (err) {
    setNote(settingsStatus, 'err', err.message || 'Could not load models.');
  } finally {
    lock(false);
  }
};

testConnectionBtn.onclick = async () => {
  setNote(settingsStatus, '', '');
  saveDraftFromForm(formProvider);
  let draft;
  try {
    draft = readSettingsForm();
    if (!draft.apiKey) throw Error('Enter an API key first.');
  } catch (err) {
    setNote(settingsStatus, 'err', err.message || 'Invalid API endpoint.');
    return;
  }

  lock(true);
  setNote(settingsStatus, '', 'Testing API connection...');
  try {
    const granted = await ensureOriginPermission(new URL(draft.endpoint).origin + '/*');
    if (!granted) throw Error('Allow access to the provider endpoint to test connection.');

    const res = await testConnection(draft);
    endpointEl.value = draft.endpoint;
    modelEl.value = res.model;
    saveDraftFromForm(draft.provider);
    setNote(settingsStatus, 'ok', `Connected (${res.latencyMs}ms) · ${res.model}`);
  } catch (err) {
    setNote(settingsStatus, 'err', err.message || 'Connection failed.');
  } finally {
    lock(false);
  }
};

saveSettingsBtn.onclick = async () => {
  setNote(settingsStatus, '', '');
  saveDraftFromForm(formProvider);
  let draft;
  try {
    draft = readSettingsForm();
    if (!draft.model) throw Error('Enter or select a model name.');
    if (!draft.apiKey) throw Error('Enter an API key.');
  } catch (err) {
    setNote(settingsStatus, 'err', err.message || 'Invalid settings.');
    return;
  }

  const granted = await ensureOriginPermission(new URL(draft.endpoint).origin + '/*');
  if (!granted) {
    setNote(settingsStatus, 'err', 'Allow access to the AI provider endpoint to save settings.');
    return;
  }

  activeProvider = draft.provider;
  providerConfigs[draft.provider] = {
    endpoint: draft.endpoint,
    model: draft.model,
    apiKey: draft.apiKey,
  };
  draftConfigs[draft.provider] = {
    ...providerConfigs[draft.provider],
    models: draftConfigs[draft.provider].models,
  };
  useAi = true;

  await chrome.storage.local.set({ activeProvider, providerConfigs, useAi });
  await chrome.storage.local.remove('providerSettings');
  endpointEl.value = draft.endpoint;
  refreshSummaryUI();
  setNote(
    settingsStatus,
    'ok',
    `Saved & active (${draft.provider === 'gemini' ? 'Google Gemini' : 'Custom endpoint'}).`
  );
};

forgetKeyBtn.onclick = async () => {
  const p = normalizeProvider(providerEl.value);
  apiKeyEl.value = '';
  draftConfigs[p].apiKey = '';
  providerConfigs[p] = { ...providerConfigs[p], apiKey: '' };
  await chrome.storage.local.set({ providerConfigs });
  refreshSummaryUI();
  setNote(
    settingsStatus,
    'ok',
    `API key removed for ${p === 'gemini' ? 'Google Gemini' : 'Custom endpoint'}.`
  );
};

// Scan / Start Agent / Stop / Manual Fill
toggleAllBtn.onclick = () => {
  const visible = controls.filter(c => !c.section.hidden && c.answer.value.trim());
  if (!visible.length) return;
  const anyUnchecked = visible.some(c => !c.pick.checked);
  for (const c of visible) c.pick.checked = anyUnchecked;
  updateSelection();
};

stopBtn.onclick = async () => {
  await chrome.runtime.sendMessage({ type: 'STOP_AGENT' });
};

async function ensureTabScriptAccess(tabId, tabUrl) {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, func: () => true });
    return true;
  } catch {
    const siteOrigin = tabUrl.origin + '/*';
    return await ensureOriginPermission(siteOrigin);
  }
}

scanBtn.onclick = async () => {
  resetReview();
  activeTab = await resolveTargetTab();

  const text = profileEl.value.trim();
  if (!text || text.length > 30000) {
    setStatus('warn', 'Profile required', 'Provide 1 to 30,000 characters in Profile.');
    return;
  }

  let tabUrl;
  try {
    tabUrl = new URL(activeTab?.url || '');
  } catch {
    setStatus('err', 'Cannot read this tab', 'Open a job application page first.');
    return;
  }

  if (tabUrl.protocol !== 'http:' && tabUrl.protocol !== 'https:') {
    setStatus('warn', 'Unsupported page', 'Open a standard http or https job application page.');
    return;
  }

  const activeSettings = getActiveSettings();
  const aiEnabled = isAiConfigured(activeSettings) && useAi;
  if (aiEnabled) {
    try {
      const providerOrigin = new URL(activeSettings.endpoint).origin + '/*';
      const ok = await ensureOriginPermission(providerOrigin);
      if (!ok) {
        setStatus('warn', 'API permission needed', 'Allow access to your AI provider endpoint.');
        return;
      }
    } catch {
      // Let suggest/agent report malformed endpoint if needed.
    }
  }

  const hasTabAccess = await ensureTabScriptAccess(activeTab.id, tabUrl);
  if (!hasTabAccess) {
    setStatus('warn', 'Site access needed', 'Allow access to this job site to scan fields.');
    return;
  }

  await persistProfileNow();

  // Agentic multi-step mode (runs in background worker.js so popup close does not interrupt)
  if (agenticMode) {
    activeFilter = 'matched';
    lastAgentState = {
      status: 'running',
      tabId: activeTab.id,
      host: tabUrl.host,
      step: 1,
      maxSteps: 8,
      filledItems: [],
      unfilledFields: [],
      history: [],
      message: `Starting agent on ${tabUrl.host}...`,
    };
    renderAgentState(lastAgentState);
    await chrome.runtime.sendMessage({
      type: 'START_AGENT',
      tabId: activeTab.id,
      settings: activeSettings,
      profile: text,
      useAi: aiEnabled,
    });
    return;
  }

  // Classic single-step Scan & Review mode
  lastAgentState = null;
  lock(true);
  tabSteps.hidden = true;
  setStatus('', `Scanning ${tabUrl.host}`, 'Checking visible form fields...');
  try {
    const [doc] = await chrome.scripting.executeScript({ target: { tabId: activeTab.id }, func: form });
    const { fields, token, host } = doc.result;

    if (!fields.length) {
      setStatus('warn', 'No empty fields found', `No supported empty fields found on ${host}.`);
      return;
    }

    review = { token, documentId: doc.documentId };
    const matches = {};
    const unresolved = [];

    for (const f of fields) {
      const val = exact(text, f);
      if (val) matches[f.id] = { value: val, source: 'exact' };
      else unresolved.push(f);
    }

    let aiError = '';
    if (aiEnabled && unresolved.length > 0) {
      setStatus('', `Matching on ${host}`, `Asking AI (0 / ${unresolved.length} fields)...`);
      try {
        const aiMatches = await suggest(activeSettings, text, unresolved, (done, total) => {
          setStatus('', `Matching on ${host}`, `Asking AI (${done} / ${total} fields)...`);
        });
        for (const [id, match] of Object.entries(aiMatches)) {
          if (!matches[id]) matches[id] = match;
        }
      } catch (err) {
        aiError = err.message || 'AI request failed';
      }
    }

    let exactCount = 0;
    let aiCount = 0;
    let blankCount = 0;
    for (const f of fields) {
      const m = matches[f.id] || null;
      renderManualRow(f, m);
      if (!m) blankCount++;
      else if (m.source === 'exact') exactCount++;
      else aiCount++;
    }

    const matchedTotal = exactCount + aiCount;
    tabMatched.textContent = `Matched (${matchedTotal})`;
    tabEmpty.textContent = `Unmatched (${blankCount})`;
    tabMatched.disabled = !matchedTotal;
    tabEmpty.disabled = !blankCount;
    applyFilter(matchedTotal > 0 ? 'matched' : 'empty');

    reviewBox.hidden = false;
    toggleAllBtn.hidden = false;
    fillBtn.hidden = false;
    scanBtn.className = 'btn-secondary btn-full';
    scanLabel.textContent = 'Scan again';

    if (aiError) {
      setStatus('warn', `Review ${fields.length} fields`, `${exactCount} exact matched. AI skipped (${aiError}).`);
    } else {
      setStatus('ok', `Review ${fields.length} fields`, `${exactCount} exact, ${aiCount} AI, ${blankCount} left for you.`);
    }
  } catch {
    setStatus('err', 'Cannot read this tab', 'Reload the application tab and reopen the extension.');
  } finally {
    lock(false);
  }
};

fillBtn.onclick = async () => {
  const rows = controls
    .filter(c => c.pick.checked && c.answer.value.trim())
    .map(c => ({ id: c.id, value: c.answer.value.trim() }));

  if (!review || !rows.length) {
    setStatus('warn', 'Nothing selected', 'Select at least one answer to fill.');
    return;
  }

  lock(true);
  let kind = 'err';
  let title = 'Page changed';
  let message = 'Review the page and scan again.';
  try {
    const [doc] = await chrome.scripting.executeScript({
      target: { tabId: activeTab.id, documentIds: [review.documentId] },
      func: form,
      args: [{ token: review.token, rows }],
    });
    if (doc.result >= 0) {
      kind = 'ok';
      title = `Filled ${doc.result} of ${rows.length} field${rows.length === 1 ? '' : 's'}`;
      message = 'Review the page before continuing or submitting.';
    }
  } catch {
    // Keep default message on page navigation/detachment.
  } finally {
    resetReview();
    lock(false);
    setStatus(kind, title, message);
  }
};
