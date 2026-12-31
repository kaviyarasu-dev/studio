'use strict';
/* =========================
   4. APPLICATION STATE & STORAGE PREFS
   ========================= */
function loadPinnedModels() {
  try {
    const raw = localStorage.getItem('kie_pinned_models');
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return new Set(arr);
    }
  } catch {}
  return new Set(['nb3', 'gpt26_sunburst', 'ideo_char', 'nb3_upscale', 'recraft_rmbg']);
}
function savePinnedModels() {
  try { localStorage.setItem('kie_pinned_models', JSON.stringify([...state.pinnedModels])); } catch {}
}

const state = {
  category: 'generate',
  modelKey: 'nb3',
  chosenByModel: {},
  subjectsByModel: {},   // elements (@name) per model
  maskLinks: {},         // link of a painted mask -> when it was uploaded
  mode: 'simple',
  charMany: false,       // Character Sheet: false = One, true = Many (the list, see 10b)
  activeCharId: '',
  selectedSceneChars: new Set(),
  selectedHistIds: new Set(),
  refs: [],              // [{ blobId, remoteUrl, uploadedAt, name }]
  filmShot: null,        // Scene Frames: the shot of a film that gets the picture (31)
  chars: [],
  hist: [],
  dataRead: false,       // chars and hist have been read from storage
  pollingAbort: false,
  pinnedModels: loadPinnedModels(),
  pickerCat: 'all',
  histFilter: 'all',
  histSearch: '',
  compactGallery: false,
  pendingCharImage: null // { blobId, remoteUrl, uploadedAt, name }
};

const getModel = () => MODELS.find(m => m.key === state.modelKey) || MODELS[0];
const modelSupportsMask = (m = getModel()) => Array.isArray(m.options) && m.options.some(o => o.k === 'mask_url');

// The Claude models the user can pick. Rates are USD per 1M tokens, for the cost estimate.
const CLAUDE_MODELS = [
  { id: 'claude-sonnet-5-6', name: 'Sonnet 5.6', fallback: true, rates: { input: 2, write: 2.5, read: 0.1, output: 10 } },
  { id: 'claude-opus-5-6', name: 'Opus 5.6', fallback: true, rates: { input: 4, write: 5, read: 0.2, output: 20 } },
  // Haiku has no server-side fallback, and costs more for a prompt over 100,000 tokens
  { id: 'claude-haiku-5-5', name: 'Haiku 5.5', fallback: false, rates: { input: 0.1, write: 0.125, read: 0.01, output: 0.5 },
    longRates: { over: 100000, input: 0.5, write: 0.625, read: 0.05, output: 2.5 } }
];
const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const claudePicked = {};   // also kept here, for browsers that block storage

// reading must not throw where the browser blocks storage (a page opened from a phone's file manager)
function readStored(name) {
  let raw = null;
  try { raw = localStorage.getItem(name); } catch { return ''; }
  try { return JSON.parse(raw) || ''; } catch { return raw || ''; }
}

// `use` is 'agent' (the chat), 'enhance' (Enhance and Check crew) or 'film'; each keeps its own choice
const CLAUDE_START = { film: { model: 'claude-opus-5-6', effort: 'high' } };   // until the user picks; else the first model, medium
function claudeChoice(use) {
  const model = claudePicked[use + '_model'] || readStored(`kie_${use}_model`);
  const effort = claudePicked[use + '_effort'] || readStored(`kie_${use}_effort`);
  return {
    model: CLAUDE_MODELS.find(m => m.id === model) || CLAUDE_MODELS.find(m => m.id === CLAUDE_START[use]?.model) || CLAUDE_MODELS[0],
    effort: CLAUDE_EFFORTS.includes(effort) ? effort : CLAUDE_START[use]?.effort || 'medium'
  };
}

function bindClaudeSelects(modelSelect, effortSelect, use) {
  modelSelect.replaceChildren(...CLAUDE_MODELS.map(m => new Option(m.name, m.id)));
  effortSelect.replaceChildren(...CLAUDE_EFFORTS.map(e => new Option('Effort: ' + e, e)));
  const picked = claudeChoice(use);
  modelSelect.value = picked.model.id;
  effortSelect.value = picked.effort;
  for (const [key, select] of [['model', modelSelect], ['effort', effortSelect]]) {
    select.onchange = () => {
      claudePicked[`${use}_${key}`] = select.value;
      try { localStorage.setItem(`kie_${use}_${key}`, JSON.stringify(select.value)); } catch {}
    };
  }
}
const getKey = () => readStored('key');
const setKey = k => { try { localStorage.setItem('key', JSON.stringify(k)); } catch {} };
const getAnthropicKey = () => readStored('anthropic_key');
const setAnthropicKey = k => { try { localStorage.setItem('anthropic_key', JSON.stringify(k)); } catch {} };

/* =========================
   5. TOASTS, THEME & STATUS
   ========================= */
function toast(msg, type = '', duration = 3600) {
  const stack = $('toastStack');
  const el = document.createElement('div');
  el.className = 'toast' + (type ? ' ' + type : '');
  el.innerHTML = `<span>${esc(msg)}</span><button type="button" class="btn-ghost btn-icon-sm" style="width:20px;height:20px;padding:0;flex-shrink:0" aria-label="Dismiss">×</button>`;
  const close = () => { el.remove(); };
  el.querySelector('button').onclick = close;
  stack.append(el);
  if (duration > 0) setTimeout(close, duration);
}

function setStatus(msg, type = '') {
  if (!$('jobBanner').hidden) {
    $('jobStatusText').textContent = msg;
  }
  if (type === 'ok' || type === 'err' || type === 'warn') {
    toast(msg, type, type === 'err' ? 5500 : 3400);
  }
}

function applyTheme(theme) {
  const t = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', t);
  try { localStorage.setItem('kie_theme', t); } catch {}
  $('themeToggleBtn').innerHTML = t === 'dark'
    ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
  $('themeToggleBtn').title = t === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme';
}

function updateKeyIndicators() {
  const hasKie = !!getKey();
  const hasAnt = !!getAnthropicKey();
  $('dotKie').className = 'dot ' + (hasKie ? 'ok' : 'off');
  $('dotKie').title = hasKie ? 'Kie.ai key saved' : 'Kie.ai key missing';
  $('dotAnthropic').className = 'dot ' + (hasAnt ? 'ok' : 'off');
  $('dotAnthropic').title = hasAnt ? 'Anthropic key saved' : 'Anthropic key missing';
  $('settingsKieStatus').className = 'pill ' + (hasKie ? 'ok' : 'danger');
  $('settingsKieStatus').textContent = hasKie ? 'Saved' : 'Missing';
}

function openSettingsModal(focusId = null) {
  $('key').value = getKey();
  $('anthropicKey').value = getAnthropicKey();
  updateKeyIndicators();
  updateStorageStats();
  $('settingsModal').hidden = false;
  if (focusId && $(focusId)) setTimeout(() => $(focusId).focus(), 40);
}

