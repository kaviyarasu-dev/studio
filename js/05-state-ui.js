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
  mode: 'simple',
  activeCharId: '',
  selectedSceneChars: new Set(),
  selectedHistIds: new Set(),
  refs: [],              // [{ blobId, remoteUrl, uploadedAt, name }]
  chars: [],
  hist: [],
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

const ANTHROPIC_MODEL = 'claude-sonnet-5-6';
const ANTHROPIC_EFFORT = 'medium';

// reading must not throw where the browser blocks storage (a page opened from a phone's file manager)
function readStored(name) {
  let raw = null;
  try { raw = localStorage.getItem(name); } catch { return ''; }
  try { return JSON.parse(raw) || ''; } catch { return raw || ''; }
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

