'use strict';
/* =========================
   19. VIDEO STUDIO ENGINE, SLOTS, DUAL API, LIGHTBOX & FRAME CAPTURE
   ========================= */
function loadPinnedVidModels() {
  try {
    const raw = localStorage.getItem('kie_pinned_vid_models');
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return new Set(arr);
    }
  } catch {}
  return new Set(['veo31_gen', 'kling_45_preview', 'kling_40_keyframe', 'seedance_26', 'gemini_omni_12', 'kling_30_motion', 'seed_audio_v2a']);
}
function savePinnedVidModels() {
  try { localStorage.setItem('kie_pinned_vid_models', JSON.stringify([...vidState.pinnedModels])); } catch {}
}

function getAutoCacheVideo() {
  try {
    const v = localStorage.getItem('kie_auto_cache_video');
    return v === null ? true : v === '1';
  } catch { return true; }
}
function setAutoCacheVideo(val) {
  try { localStorage.setItem('kie_auto_cache_video', val ? '1' : '0'); } catch {}
}

const SLOT_IDS = ['firstFrame','startFrame','lastFrame','loopFrame','keyframes','imageRefs','videoRefs','audioRefs','prevVideo','masks'];
const emptySlots = () => Object.fromEntries(SLOT_IDS.map(id => [id, []]));

const vidState = {
  activeStudio: 'image',
  vidMode: 'single',
  category: 'flagship',
  modelKey: 'veo31_gen',
  pickerCat: 'all',
  pinnedModels: loadPinnedVidModels(),
  slots: emptySlots(),
  detecting: false,   // OmniHuman speaker detection is running
  subjectsByModel: {},
  voicesByModel: {},
  omniByModel: {},
  shots: [
    { duration: 3, prompt: '' },
    { duration: 3, prompt: '' }
  ],
  hist: [],
  selectedHistIds: new Set(),
  histFilter: 'all',
  histSearch: '',
  compactGallery: false,
  pollingAbort: false,
  urlOpenSlot: null,
  assetPickerTarget: null,
  slotsByModel: {},
  chosenByModel: {}
};

const getVidModel = () => VIDEO_MODELS.find(m => m.key === vidState.modelKey) || VIDEO_MODELS[0];
const vidSubjects = (key = vidState.modelKey) => (vidState.subjectsByModel[key] ||= []);
const vidVoices = (key = vidState.modelKey) => (vidState.voicesByModel[key] ||= []);
// which file an item stands for
const itemKey = item => item ? item.blobId || item.remoteUrl : '';

function renderVidSubjects() {
  const m = getVidModel();
  renderSubjectsPanel($('vidSubjects'), {
    cfg: m.subjects, voicesCfg: m.voices, list: vidSubjects(m.key), voices: vidVoices(m.key),
    changed: redraw => {
      if (redraw) renderVidSubjects();
      validateVidLive();
    }
  });
}

function setActiveStudio(studio) {
  const s = ['video', 'film'].includes(studio) ? studio : 'image';
  vidState.activeStudio = s;
  try { localStorage.setItem('kie_active_studio', s); } catch {}
  document.querySelectorAll('[data-studio]').forEach(b => b.classList.toggle('on', b.dataset.studio === s));
  $('imgWorkspace').hidden = s !== 'image';
  $('vidWorkspace').hidden = s !== 'video';
  $('filmWorkspace').hidden = s !== 'film';
  $('imgModeSwitch').hidden = s !== 'image';
  $('vidModeSwitch').hidden = s !== 'video';
  if (s === 'video') {
    refreshVidTaskIdPicker();
    renderVidSubjects();   // characters may have been added in the Image Studio meanwhile
    validateVidLive();
  } else if (s === 'image') renderImageSubjects();
  else if (typeof filmShow === 'function') filmShow();   // while the app starts, its file is not loaded yet; it draws itself then
}

function setVidMode(mode) {
  vidState.vidMode = mode === 'storyboard' ? 'storyboard' : 'single';
  document.querySelectorAll('[data-vmode]').forEach(b => b.classList.toggle('on', b.dataset.vmode === vidState.vidMode));
  $('vidStoryboardBlock').hidden = vidState.vidMode !== 'storyboard';
  if (getVidModel().klingMultiPrompt) vidChosen().multi_shots = vidState.vidMode === 'storyboard';
  if (vidState.vidMode === 'storyboard') renderVidShots();
  validateVidLive();
}

// choices and attached files are kept per model, so nothing carries over to another one
const vidChosen = (key = vidState.modelKey) => (vidState.chosenByModel[key] ||= {});

function selectVidModel(modelKey, presetOptions = null) {
  const m = VIDEO_MODELS.find(x => x.key === modelKey);
  if (!m) return;
  const changed = m.key !== vidState.modelKey;
  vidState.slotsByModel[vidState.modelKey] = vidState.slots;
  vidState.modelKey = m.key;
  vidState.slots = (vidState.slotsByModel[m.key] ||= emptySlots());
  if (presetOptions) vidState.chosenByModel[m.key] = { ...presetOptions };
  if (changed) {
    $('vidCustomId').value = '';
    $('vidExtra').value = '';
    $('vidTaskIdInput').value = '';
    $('vidPayloadPreview').hidden = true;
    vidState.urlOpenSlot = null;
    clearEnhanceNotes('video');
    if (m.categories.includes('upscale')) setVidVariationCount(1);
  }
  if (!m.categories.includes(vidState.category)) vidState.category = m.categories[0];
  if (m.klingMultiPrompt && vidState.vidMode === 'storyboard') vidChosen().multi_shots = true;
  renderVidActiveModelCard();
  renderVidTaskIdBlock();
  renderVidSubjects();
  renderOmniBlock();
  renderVidModelOptions();
  renderVidSlots();
  if (vidState.vidMode === 'storyboard') renderVidShots();   // the longest shot differs between models
  updateVidGoLabel();
}

// picks the Input Type / tier that puts a slot on screen
function showSlot(slotId) {
  const m = getVidModel();
  if (!m.slots.some(s => s.id === slotId)) return false;
  const visible = () => resolveVideo(m, vidChosen(), vidState.slots).slots.some(s => s.id === slotId);
  if (visible()) return true;
  const chosen = vidChosen();
  for (const opt of m.options.filter(o => o.ui && o.type === 'select')) {
    const before = chosen[opt.k];
    for (const value of pick(opt.values, { o: {}, n: {} })) {
      chosen[opt.k] = value;
      if (visible()) return true;
    }
    if (before === undefined) delete chosen[opt.k];
    else chosen[opt.k] = before;
  }
  if (chosen.multi_shots) setVidMode('single');
  return visible();
}

function renderVidActiveModelCard() {
  const m = getVidModel();
  const catObj = VIDEO_CATEGORIES.find(c => c.id === vidState.category) || VIDEO_CATEGORIES[0];
  $('vidActiveCatLabel').textContent = catObj.label;
  $('vidActiveModelName').textContent = m.name;
  $('vidActiveModelDesc').textContent = m.desc;
  $('vidActiveModelIdBadge').textContent = m.t2v;

  const slotSummary = m.slots.length
    ? [...new Set(m.slots.map(s => s.label.split('(')[0].trim()))].slice(0, 3).join(' · ')
    : (m.needsTaskId ? 'Task ID Input' : 'Text Only');
  $('vidActiveModelBadges').innerHTML = `
    <span class="pill">${esc(slotSummary)}</span>
    ${m.outputType === 'audio' ? '<span class="pill ok">Audio Out</span>' : ''}
    ${m.quotaLimit ? `<span class="pill warn">${m.quotaLimit}-Unit Quota</span>` : ''}
    ${m.extendTarget ? '<span class="pill ok">Extendable</span>' : ''}
    ${m.noPrompt ? '<span class="pill ok">No Prompt</span>' : ''}
    ${m.unverified ? `<span class="pill warn" title="${esc(m.unverifiedNote)}">⚠ Not in Kie's list</span>` : '<span class="pill ok">Live schema</span>'}
  `;
}

function openVidModelPicker() {
  $('vidModelPickerModal').hidden = false;
  $('vidModelSearchInput').value = '';
  renderVidModelPicker();
  setTimeout(() => $('vidModelSearchInput').focus(), 30);
}

function renderVidModelPicker() {
  const q = $('vidModelSearchInput').value.trim().toLowerCase();
  const tabsEl = $('vidPickerCatTabs');
  tabsEl.innerHTML = '';

  const allTabs = [
    { id: 'all', label: `All (${VIDEO_MODELS.length})` },
    { id: 'pinned', label: `★ Pinned (${vidState.pinnedModels.size})` },
    ...VIDEO_CATEGORIES.map(c => ({ id: c.id, label: `${c.label} (${VIDEO_MODELS.filter(m => m.categories.includes(c.id)).length})` }))
  ];

  for (const t of allTabs) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'picker-tab' + (vidState.pickerCat === t.id ? ' on' : '');
    b.textContent = t.label;
    b.onclick = () => { vidState.pickerCat = t.id; renderVidModelPicker(); };
    tabsEl.append(b);
  }

  let list = VIDEO_MODELS.filter(m => {
    if (vidState.pickerCat === 'pinned') return vidState.pinnedModels.has(m.key);
    if (vidState.pickerCat !== 'all') return m.categories.includes(vidState.pickerCat);
    return true;
  });

  if (q) {
    list = VIDEO_MODELS.filter(m => {
      const hay = `${m.name} ${m.desc} ${m.t2v} ${m.i2v || ''} ${m.categories.join(' ')} ${m.apiType} ${m.outputType} ${m.slots.map(s=>s.label).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }

  if (vidState.pickerCat === 'all' && !q) {
    list = [...list].sort((a, b) => (vidState.pinnedModels.has(b.key) ? 1 : 0) - (vidState.pinnedModels.has(a.key) ? 1 : 0));
  }

  $('vidPickerResultCount').textContent = `${list.length} models`;
  const grid = $('vidPickerModelGrid');
  grid.innerHTML = '';

  if (!list.length) {
    grid.innerHTML = '<div class="muted" style="grid-column:1/-1;padding:20px;text-align:center">No video or audio models match your search.</div>';
    return;
  }

  for (const m of list) {
    const pinned = vidState.pinnedModels.has(m.key);
    const card = document.createElement('div');
    card.className = 'm-card' + (m.key === vidState.modelKey ? ' on' : '');
    card.tabIndex = 0;
    card.innerHTML = `
      <div class="m-card-top">
        <span class="m-card-name">${esc(m.name)}</span>
        <button type="button" class="pin-btn ${pinned ? 'pinned' : ''}" title="${pinned ? 'Unpin model' : 'Pin model'}">${pinned ? '★' : '☆'}</button>
      </div>
      <div class="m-card-desc">${esc(m.desc)}</div>
      <div class="row" style="gap:4px;margin-top:2px">
        ${m.outputType === 'audio' ? '<span class="pill ok">Audio</span>' : ''}
        ${m.needsTaskId ? '<span class="pill acc">Task ID</span>' : ''}
        ${m.quotaLimit ? `<span class="pill warn">${m.quotaLimit}u Quota</span>` : ''}
        ${m.extendTarget ? '<span class="pill ok">Extend</span>' : ''}
        ${m.unverified ? '<span class="pill warn">⚠ Not in Kie\'s list</span>' : ''}
      </div>`;

    card.querySelector('.pin-btn').onclick = e => {
      e.stopPropagation();
      if (vidState.pinnedModels.has(m.key)) vidState.pinnedModels.delete(m.key);
      else vidState.pinnedModels.add(m.key);
      savePinnedVidModels();
      renderVidModelPicker();
    };
    const choose = () => {
      if (vidState.pickerCat !== 'all' && vidState.pickerCat !== 'pinned' && m.categories.includes(vidState.pickerCat)) {
        vidState.category = vidState.pickerCat;
      }
      selectVidModel(m.key);
      $('vidModelPickerModal').hidden = true;
    };
    card.onclick = choose;
    card.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } };
    grid.append(card);
  }
}

/* --- TASK ID PICKER FOR EXTEND & UPSCALE --- */
function renderVidTaskIdBlock() {
  const m = getVidModel();
  $('vidTaskIdBlock').hidden = !m.needsTaskId;
  if (m.needsTaskId) refreshVidTaskIdPicker();
}

function refreshVidTaskIdPicker() {
  const m = getVidModel();
  const sel = $('vidTaskIdPicker');
  if (!sel || !m.needsTaskId) return;
  const current = $('vidTaskIdInput').value.trim();
  // only results this model can actually work on
  const list = vidState.hist.filter(h => h.taskId && (!m.sources || m.sources(h)));
  sel.innerHTML = `<option value="">${list.length ? '-- Pick a generated video task --' : '-- No eligible result in history yet --'}</option>`;
  for (const h of list) {
    const ids = h.taskIds?.length ? h.taskIds : [h.taskId];
    ids.forEach((id, i) => {
      const label = `${h.modelName}${ids.length > 1 ? ` #${i + 1}` : ''} · ${formatShortTime(h.createdAt)} · ${(h.prompt || 'Untitled').slice(0, 34)} (${id.slice(0, 12)}…)`;
      sel.add(new Option(label, id));
    });
  }
  if (current) sel.value = current;
}

/* --- MULTI-SHOT STORYBOARD BUILDER --- */
function renderVidShots() {
  const list = $('vidShotList');
  list.innerHTML = '';
  const longest = getVidModel().klingMultiPrompt ? 12 : 15;
  vidState.shots.forEach((sh, idx) => {
    sh.duration = Math.min(sh.duration, longest);
    const row = document.createElement('div');
    row.className = 'shot-row';
    row.innerHTML = `
      <div class="shot-row-head">
        <span style="font-size:12px;font-weight:700">Shot ${idx + 1}</span>
        <div class="row" style="gap:5px">
          <label style="font-size:11px;color:var(--muted)">Sec:</label>
          <input type="number" class="shot-dur-input mono" min="1" max="${longest}" value="${sh.duration}">
          <button type="button" class="btn-danger btn-xs shot-rm" ${vidState.shots.length <= 1 ? 'disabled' : ''}>×</button>
        </div>
      </div>
      <textarea rows="2" class="shot-prompt" placeholder="Shot ${idx + 1} camera angle, action & audio…">${esc(sh.prompt)}</textarea>`;
    row.querySelector('.shot-dur-input').oninput = e => {
      sh.duration = Math.max(1, Math.min(longest, Number(e.target.value) || 3));
      updateVidShotSummary();
      validateVidLive();
    };
    row.querySelector('.shot-prompt').oninput = e => { sh.prompt = e.target.value; validateVidLive(); };
    row.querySelector('.shot-rm').onclick = () => {
      if (vidState.shots.length <= 1) return;
      vidState.shots.splice(idx, 1);
      renderVidShots();
    };
    list.append(row);
  });
  updateVidShotSummary();
}

function updateVidShotSummary() {
  const totalSec = vidState.shots.reduce((a, s) => a + (Number(s.duration) || 0), 0);
  $('vidShotSummary').textContent = `${vidState.shots.length} shot(s) · Total ~${totalSec}s. Click "Apply to Prompt" or generate directly.`;
}

function compileStoryboardText() {
  let cursor = 0;
  return vidState.shots
    .filter(s => s.prompt.trim())
    .map((s, idx) => {
      const start = cursor;
      const dur = Number(s.duration) || 3;
      cursor += dur;
      return `[Shot ${idx + 1} · ${start}s–${cursor}s] ${s.prompt.trim()}`;
    })
    .join('\n');
}

/* --- DYNAMIC MEDIA INPUT SLOTS --- */
function acceptAttrForMedia(media) {
  if (media === 'video') return 'video/mp4,video/webm,video/quicktime,video/*';
  if (media === 'audio') return 'audio/mpeg,audio/wav,audio/mp4,audio/ogg,audio/flac,audio/*';
  return 'image/png,image/jpeg,image/webp,image/*';
}

function mediaLabelIcon(media) {
  if (media === 'video') return '🎬';
  if (media === 'audio') return '🔊';
  return '🖼';
}

function formatBytes(bytes) {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function addFilesToVidSlot(slotId, fileList, expectedMedia) {
  const m = getVidModel();
  const sDef = m.slots.find(s => s.id === slotId);
  if (!sDef) return;
  const bag = vidState.slots;   // these files belong to this model, even if another one is picked while they upload
  const files = [...fileList].filter(f => {
    if (!f || !f.type) return true;
    return f.type.startsWith(expectedMedia + '/');
  });
  if (!files.length) return toast(`Please choose a valid ${expectedMedia} file.`, 'err');

  await whileUploading(async () => {
    try {
      let added = 0;
      for (const f of files) {
        if (sDef.max > 1 && bag[slotId].length >= sDef.max) {
          toast(`${sDef.label} accepts max ${sDef.max} file(s).`, 'warn');
          break;
        }
        const item = await makeUploadItem(f, expectedMedia, { types: sDef.types, maxMB: sDef.maxMB, uploadPath: 'studio-video' });
        if (!item) continue;
        if (sDef.max === 1) bag[slotId] = [item];
        else bag[slotId].push(item);
        added++;
      }
      await renderVidSlots();
      await updateStorageStats();
      if (added) toast(`Added ${added} ${expectedMedia} file(s) to ${sDef.label}.`, 'ok');
    } catch (err) {
      toast('Upload error: ' + err.message, 'err', 5500);
    }
  });
}

async function addAssetToVidSlot(slotId, assetObj) {
  const m = getVidModel();
  const sDef = m.slots.find(s => s.id === slotId);
  if (!sDef) return;
  if (sDef.max === 1) vidState.slots[slotId] = [];
  else if (vidState.slots[slotId].length >= sDef.max) {
    toast(`${sDef.label} is full (max ${sDef.max}).`, 'warn');
    return;
  }
  vidState.slots[slotId].push({
    blobId: assetObj.blobId || null,
    remoteUrl: assetObj.remoteUrl || assetObj.url || '',
    uploadedAt: assetObj.uploadedAt || 0,
    name: assetObj.name || `${sDef.media}-asset`,
    media: sDef.media,
    size: assetObj.size || 0
  });
  await renderVidSlots();
}

let slotRenderToken = 0;
async function renderVidSlots() {
  const m = getVidModel();
  const bag = vidState.slots;
  const token = ++slotRenderToken;
  const cards = [];
  // speaker masks belong to the photo they were detected on
  bag.masks = bag.masks.filter(x => !x.for || x.for === itemKey(bag.firstFrame[0]));

  for (const sDef of m.slots) {
    const items = bag[sDef.id] || [];
    const card = document.createElement('div');
    card.className = 'vid-slot-card';
    card.dataset.slot = sDef.id;
    const isUrlOpen = vidState.urlOpenSlot === sDef.id;
    const countPillClass = sDef.required && !items.length ? 'warn' : (items.length ? 'ok' : '');
    const limits = [
      sDef.types ? [...new Set(sDef.types.map(t => t.split('/')[1].replace('mpeg', 'mp3').replace('x-wav', 'wav').replace('wave', 'wav').replace('quicktime', 'mov').replace('x-matroska', 'mkv')))].join(', ').toUpperCase() : '',
      sDef.maxMB ? `max ${sDef.maxMB} MB` : ''
    ].filter(Boolean).join(' · ');

    card.innerHTML = `
      <div class="vid-slot-head">
        <span class="vid-slot-title">
          <span>${mediaLabelIcon(sDef.media)}</span>
          <span>${esc(sDef.label)}</span>
          <span class="pill mono ${countPillClass}">${items.length}/${sDef.max}</span>
        </span>
        <div class="vid-slot-actions">
          <label class="btn-xs" style="border:1px solid var(--line);border-radius:6px;padding:3px 7px;cursor:pointer;background:var(--panel);font-weight:500">
            Upload<input type="file" class="slot-file-in" accept="${acceptAttrForMedia(sDef.media)}" ${sDef.max > 1 ? 'multiple' : ''} hidden>
          </label>
          ${sDef.detect ? `<button type="button" class="btn-soft btn-xs slot-detect-btn" ${vidState.detecting ? 'disabled' : ''}>${vidState.detecting ? 'Detecting…' : 'Detect speakers (free)'}</button>` : ''}
          <button type="button" class="btn-soft btn-xs slot-pick-btn">From Studio</button>
          <button type="button" class="btn-xs slot-url-toggle">URL</button>
          ${items.length ? '<button type="button" class="btn-ghost btn-xs slot-clear-btn">Clear</button>' : ''}
        </div>
      </div>
      ${limits ? `<div class="muted" style="font-size:11px;margin-top:-3px">${esc(limits)}</div>` : ''}
      <div class="vid-url-row" ${isUrlOpen ? '' : 'hidden'}>
        <input type="url" class="slot-url-in" placeholder="Paste https://… ${sDef.media} URL">
        <button type="button" class="btn-xs slot-url-direct">Add Direct</button>
        <button type="button" class="btn-soft btn-xs slot-url-mirror" title="Upload remote URL to Kie.ai via file-url-upload">Mirror to Kie</button>
      </div>
      <div class="vid-slot-strip ${sDef.max === 1 ? 'single' : ''}" ${items.length ? '' : 'hidden'}></div>
    `;

    ['dragenter','dragover'].forEach(evt => card.addEventListener(evt, e => {
      e.preventDefault();
      card.classList.add('dragover');
    }));
    ['dragleave','drop'].forEach(evt => card.addEventListener(evt, e => {
      e.preventDefault();
      card.classList.remove('dragover');
    }));
    card.addEventListener('drop', async e => {
      if (e.dataTransfer?.files?.length) await addFilesToVidSlot(sDef.id, e.dataTransfer.files, sDef.media);
    });

    card.querySelector('.slot-file-in').onchange = async e => {
      const picked = [...(e.target.files || [])];
      e.target.value = '';
      if (picked.length) await addFilesToVidSlot(sDef.id, picked, sDef.media);
    };
    card.querySelector('.slot-pick-btn').onclick = () => openAssetPicker(sDef.id, sDef.media);
    const detect = card.querySelector('.slot-detect-btn');
    if (detect) detect.onclick = detectSpeakers;
    card.querySelector('.slot-url-toggle').onclick = () => {
      vidState.urlOpenSlot = isUrlOpen ? null : sDef.id;
      renderVidSlots();
    };
    const clearBtn = card.querySelector('.slot-clear-btn');
    if (clearBtn) clearBtn.onclick = () => { bag[sDef.id] = []; renderVidSlots(); };

    const urlIn = card.querySelector('.slot-url-in');
    card.querySelector('.slot-url-direct').onclick = async () => {
      const u = urlIn.value.trim();
      if (!/^https?:\/\//i.test(u)) return toast('Paste a valid http(s) URL first.', 'err');
      vidState.urlOpenSlot = null;
      await addAssetToVidSlot(sDef.id, { remoteUrl: u, uploadedAt: Date.now(), name: u.split('/').pop()?.split('?')[0] || 'remote-url' });
      toast('Added URL directly to slot.', 'ok');
    };
    card.querySelector('.slot-url-mirror').onclick = async () => {
      const u = urlIn.value.trim();
      if (!/^https?:\/\//i.test(u)) return toast('Paste a valid http(s) URL first.', 'err');
      await whileUploading(async () => {
        try {
          toast('Mirroring URL to Kie.ai via file-url-upload…', '', 2200);
          const mirrored = await uploadUrlToKie(u, u.split('/').pop()?.split('?')[0] || 'remote', 'studio-video');
          vidState.urlOpenSlot = null;
          await addAssetToVidSlot(sDef.id, { remoteUrl: mirrored, uploadedAt: Date.now(), name: 'kie-mirrored' });
          toast('Mirrored URL to Kie.ai and attached!', 'ok');
        } catch (err) {
          toast('Mirror failed: ' + err.message, 'err', 5000);
        }
      });
    };

    const strip = card.querySelector('.vid-slot-strip');
    for (const it of items) {
      if (sDef.timed && it.t === undefined) it.t = Math.max(0, ...items.map(x => Number(x.t) || 0)) + 1;
      const src = (await getBlobObjectUrl(it.blobId)) || it.remoteUrl;
      if (token !== slotRenderToken) return;   // a newer render has started
      const box = document.createElement('div');
      box.className = `vid-slot-item is-${sDef.media === 'image' ? 'img' : sDef.media}`;
      if (sDef.media === 'image') {
        box.innerHTML = `
          <img src="${esc(src)}" alt="">
          <div class="thumb-overlay">
            <span class="thumb-badge">${it.blobId ? 'Local' : 'URL'}</span>
            <div class="thumb-actions">
              <button type="button" class="thumb-btn del rm-btn">×</button>
            </div>
          </div>`;
      } else {
        const tag = sDef.media === 'video' ? 'video' : 'audio';
        box.innerHTML = `
          <${tag} src="${esc(src)}" controls ${tag === 'video' ? 'muted' : ''} preload="metadata"></${tag}>
          <div class="vid-slot-meta" ${tag === 'audio' ? 'style="border-radius:6px"' : ''}>
            <span class="vid-slot-name" title="${esc(it.name)}">${esc(it.name)}</span>
            <span class="mono muted">${it.size ? formatBytes(it.size) : (it.blobId ? 'Local' : 'URL')}</span>
            <button type="button" class="btn-danger btn-xs rm-btn" style="padding:1px 6px">×</button>
          </div>`;
      }
      box.querySelector('.rm-btn').onclick = () => {
        bag[sDef.id].splice(bag[sDef.id].indexOf(it), 1);
        renderVidSlots();
      };
      if (sDef.timed) {
        const when = document.createElement('label');
        when.className = 'slot-time';
        when.innerHTML = `at <input type="number" min="1" step="1" value="${esc(it.t)}" aria-label="Keyframe time in seconds"> s`;
        when.querySelector('input').oninput = e => {
          it.t = e.target.value === '' ? '' : Number(e.target.value);
          validateVidLive();
        };
        const wrap = document.createElement('div');
        wrap.append(box, when);
        strip.append(wrap);
      } else strip.append(box);
    }
    cards.push(card);
  }

  if (token !== slotRenderToken) return;
  $('vidSlotsContainer').replaceChildren(...cards);
  validateVidLive();
}

// only models whose documentation gives a tag syntax get tag buttons
function renderVidRefTagBar(visibleSlots, names = []) {
  const m = getVidModel();
  const bar = $('vidRefTagBar');
  const tags = [...names];
  for (const s of visibleSlots) {
    const tag = m.refTags?.[s.id];
    if (!tag) continue;
    const count = (vidState.slots[s.id] || []).length;
    for (let i = 1; i <= count; i++) tags.push(s.single ? tag : tag + i);
  }
  bar.hidden = tags.length === 0;
  if (!tags.length) return;
  bar.innerHTML = '<span class="muted" style="font-size:11px">Insert tag:</span>';
  for (const tag of tags) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ref-tag-chip';
    btn.textContent = tag;
    btn.onclick = () => {
      const ta = $('vidPrompt');
      const start = ta.selectionStart ?? ta.value.length;
      const end = ta.selectionEnd ?? ta.value.length;
      const spacer = start > 0 && !/\s$/.test(ta.value.slice(0, start)) ? ' ' : '';
      ta.value = ta.value.slice(0, start) + spacer + tag + ' ' + ta.value.slice(end);
      ta.focus();
      validateVidLive();
    };
    bar.append(btn);
  }
}

/* --- OMNIHUMAN 1.5: who in the photo is talking (a free Kie task that returns one mask per person) --- */
function maskUrls(record) {
  let result = record?.resultJson;
  if (typeof result === 'string') {
    try { result = JSON.parse(result); } catch { return []; }
  }
  const list = result?.resultObject?.mask_urls;
  return Array.isArray(list) ? list.filter(u => typeof u === 'string' && u.startsWith('http')) : [];
}

async function detectSpeakers() {
  const bag = vidState.slots;
  const portrait = bag.firstFrame[0];
  if (vidState.detecting) return;
  if (!getKey()) return openSettingsModal('key');
  if (!portrait) return toast('Attach the portrait photo first.', 'warn');
  const blob = portrait.blobId ? await getBlobRecord(portrait.blobId) : null;
  const problem = fileProblem(blob, JPG_PNG, 5);
  if (problem) return toast(`Speaker detection needs a JPG or PNG up to 5 MB (${problem}).`, 'err', 6000);

  // only this button waits: both studios stay usable meanwhile
  vidState.detecting = true;
  try {
    await renderVidSlots();
    toast('Looking for people in the photo…', '', 4000);
    const image_url = await ensureFreshRemoteUrl(portrait);
    const made = await createKieTask({ model: 'omnihuman-1-5/subject-detection', input: { image_url } });
    const started = Date.now();
    const urls = maskUrls(await waitForTask(made.taskId, () => Date.now() - started > 3 * 60 * 1000));
    if (!urls.length) return toast('No person was found in this photo.', 'warn');
    const masks = [];
    for (const [i, url] of urls.slice(0, 5).entries()) {
      // Kie keeps these links for one hour only, so a copy is saved and uploaded again when used
      const file = await downloadKieFile(url);
      const blobId = file ? await saveBlob(file, 'image', { label: 'mask' }) : null;
      masks.push({
        blobId, remoteUrl: url, name: `speaker-${i + 1}.png`, media: 'image', for: itemKey(portrait),
        ...(blobId ? { uploadedAt: 0 } : { uploadedAt: Date.now(), expiresAt: Date.now() + 50 * 60 * 1000 })
      });
    }
    bag.masks = masks;
    await updateStorageStats();
    toast(`${masks.length} person(s) found. Remove the ones who should stay silent.`, 'ok', 6000);
  } catch (err) {
    toast('Speaker detection: ' + err.message, 'err', 7000);
  } finally {
    vidState.detecting = false;
    await renderVidSlots();
  }
}

/* --- VIDEO MODEL OPTIONS & LIVE VALIDATION --- */
function renderVidModelOptions() {
  const m = getVidModel();
  const optsDiv = $('vidOpts');
  optsDiv.innerHTML = '';
  for (const opt of m.options) {
    optsDiv.append(optionField(opt, 'vk', value => {
      vidChosen(m.key)[opt.k] = value;
      // Kling multi-shot is written in the storyboard, so the two are switched together
      if (opt.k === 'multi_shots' && m.klingMultiPrompt) setVidMode(value ? 'storyboard' : 'single');
      else validateVidLive();
    }));
  }
  validateVidLive();
}

const currentShots = () => vidState.shots
  .filter(s => s.prompt.trim())
  .map(s => ({ prompt: s.prompt.trim(), duration: Math.max(1, parseInt(s.duration, 10) || 3) }));

// what the composer holds right now, in the form the model engine reads
function vidComposer(prompt = $('vidPrompt').value.trim()) {
  const m = getVidModel();
  const customId = $('vidCustomId').value.trim();
  return {
    chosen: vidChosen(),
    bag: vidState.slots,
    times: { keyframes: vidState.slots.keyframes.map(x => x.t) },
    subjects: m.subjects ? vidSubjects(m.key) : [],
    voices: m.voices ? vidVoices(m.key) : [],
    omni: m.omni ? omniForRequest(m.key) : { voices: [], characters: [] },
    prompt: m.noPrompt && !customId ? '' : prompt,
    shots: currentShots(),
    taskId: m.needsTaskId ? $('vidTaskIdInput').value.trim() : '',
    customId
  };
}



function validateVidLive() {
  const m = getVidModel();
  const a = vidComposer();
  const st = resolveVideo(m, a.chosen, a.bag, countsOf(a));

  paintOptions($('vidOpts'), st.view);
  $('vidSubjects').hidden = !subjectsOn(m, st.shown);
  $('vidOmniBlock').hidden = !omniOn(m, st.shown);
  $('vidOptsWrap').hidden = !st.view.some(v => v.on);
  $('vidActiveModelIdBadge').textContent = a.customId || (m.id ? m.id({ o: st.shown, n: st.n }) : m.t2v);

  const visible = new Set(st.slots.map(s => s.id));
  document.querySelectorAll('#vidSlotsContainer [data-slot]').forEach(card => { card.hidden = !visible.has(card.dataset.slot); });
  $('vidSlotsWrap').hidden = st.slots.length === 0;
  $('vidSwapFramesBtn').hidden = !(visible.has('firstFrame') && visible.has('lastFrame')
    && (vidState.slots.firstFrame.length || vidState.slots.lastFrame.length));
  renderVidRefTagBar(st.slots, subjectsOn(m, st.shown) ? [...a.subjects, ...a.voices].filter(x => x.name.trim()).map(x => '@' + x.name.trim()) : []);

  $('vidPromptWrap').hidden = !!m.noPrompt && !a.customId;
  const required = !!pick(m.promptRequired, { o: st.shown, n: st.n });
  const label = m.needsTaskId ? 'Continuation Prompt' : (m.outputType === 'audio' ? 'Audio Prompt' : 'Video Prompt');
  $('vidPromptLabel').textContent = required ? label : `${label} (optional)`;

  if (m.quotaLimit) {
    const q = videoQuota(m, st, a);
    $('vidQuotaBox').hidden = false;
    $('vidQuotaFill').style.width = Math.min(100, Math.round((q.total / m.quotaLimit) * 100)) + '%';
    $('vidQuotaFill').className = 'vid-quota-fill' + (q.total > m.quotaLimit ? ' over' : (q.total >= m.quotaLimit - 1 ? ' warn' : ''));
    $('vidQuotaLabel').textContent = `${q.total} / ${m.quotaLimit} units`;
    $('vidQuotaLabel').className = 'pill mono' + (q.total > m.quotaLimit ? ' danger' : (q.total > 0 ? ' acc' : ''));
    $('vidQuotaSub').textContent = `Used: Images ${q.image}u · Videos ${q.video}u${q.character ? ` · Characters ${q.character}u` : ''} (max ${m.quotaLimit} units)`;
  } else {
    $('vidQuotaBox').hidden = true;
  }

  const max = pick(m.maxPrompt, { o: st.shown, n: st.n });
  const len = $('vidPrompt').value.trim().length;
  $('vidPromptCounter').textContent = max ? `${len} / ${max}` : `${len} chars`;

  const warns = videoWarnings(m, a);
  $('vidModelWarn').textContent = warns.join(' · ');
  $('vidModelWarnBox').hidden = warns.length === 0;
  draftSoon();
  return warns;
}

function setVidVariationCount(n) {
  const v = Math.max(1, Math.min(4, parseInt(n, 10) || 1));
  $('vidVarCount').value = v;
  document.querySelectorAll('.vid-var-btn').forEach(b => b.classList.toggle('on', Number(b.dataset.vvar) === v));
  updateVidGoLabel();
}

function updateVidGoLabel() {
  const m = getVidModel();
  const v = parseInt($('vidVarCount').value, 10) || 1;
  const noun = m.outputType === 'audio' ? 'Audio' : (m.categories.includes('upscale') ? 'Upscale' : (m.key.endsWith('extend') ? 'Extend' : 'Video'));
  $('vidGoLabel').textContent = uploadsInFlight ? 'Uploading…' : (v > 1 ? `Generate ${v}× ${noun}` : `Generate ${noun}`);
}

/* --- UNIFIED STUDIO ASSET PICKER --- */
let assetPickerTab = 'images';

// picks from earlier results: into a slot, or wherever `custom` = { label, multi, add } says
function openAssetPicker(slotId, media, custom = null) {
  const sDef = custom ? null : getVidModel().slots.find(s => s.id === slotId);
  const target = custom || { label: sDef ? sDef.label : slotId, multi: sDef?.max > 1, add: item => addAssetToVidSlot(slotId, item) };
  vidState.assetPickerTarget = { ...target, media };
  $('assetPickerTitle').textContent = `Pick ${media.toUpperCase()} for ${target.label}`;
  $('assetPickerSlotBadge').textContent = media.toUpperCase();
  $('assetPickerSearch').value = '';
  assetPickerTab = media === 'image' ? 'images' : 'videos';
  document.querySelectorAll('#assetPickerTabs [data-atab]').forEach(b => b.classList.toggle('on', b.dataset.atab === assetPickerTab));
  $('assetPickerModal').hidden = false;
  renderAssetPicker();
}

async function renderAssetPicker() {
  const grid = $('assetPickerGrid');
  grid.innerHTML = '';
  const q = $('assetPickerSearch').value.trim().toLowerCase();
  const target = vidState.assetPickerTarget;
  if (!target) return;

  let count = 0;

  grid.dataset.shown = '';
  if (assetPickerTab === 'images') {
    const list = [];
    for (const h of state.hist) {
      if (q && !`${h.prompt || ''} ${h.modelName || ''}`.toLowerCase().includes(q)) continue;
      (h.outputs || []).forEach((o, i) => { if (o.blobId || o.url) list.push({ h, o, i }); });
    }
    count = list.length;
    renderPaged(grid, [], list, ({ h, o, i }) => {
      const tile = document.createElement('div');
      tile.className = 'asset-tile';
      tile.innerHTML = `
        <img alt="">
        <div class="asset-tile-body">
          <div class="asset-tile-title">${esc(h.modelName || 'Image')}</div>
          <div class="muted" style="font-size:10.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc((h.prompt || '').slice(0, 38))}</div>
        </div>`;
      lazyImage(tile.querySelector('img'), o.blobId, o.url);
      tile.onclick = async () => {
        await target.add({ blobId: o.blobId, remoteUrl: o.url, uploadedAt: h.createdAt, name: `${h.modelKey || 'img'}-${i+1}.png`, media: 'image' });
        $('assetPickerModal').hidden = true;
        toast('Attached image from history!', 'ok');
      };
      return tile;
    });
  } else if (assetPickerTab === 'chars') {
    for (const c of state.chars) {
      if (q && !`${c.name} ${c.desc}`.toLowerCase().includes(q)) continue;
      if (!c.refs.length) continue;
      for (let i = 0; i < c.refs.length; i++) {
        const r = c.refs[i];
        const src = (await getBlobObjectUrl(r.blobId)) || r.remoteUrl;
        if (!src) continue;
        count++;
        const tile = document.createElement('div');
        tile.className = 'asset-tile';
        tile.innerHTML = `
          <img src="${esc(src)}" loading="lazy" alt="">
          <div class="asset-tile-body">
            <div class="asset-tile-title">${esc(c.name)} #${i + 1}</div>
            <div class="row-between">
              <span class="muted" style="font-size:10.5px">${c.refs.length} total</span>
              ${(target.multi && i === 0 && c.refs.length > 1) ? '<button type="button" class="btn-soft btn-xs add-all-btn">+ All</button>' : ''}
            </div>
          </div>`;
        const allBtn = tile.querySelector('.add-all-btn');
        if (allBtn) {
          allBtn.onclick = async e => {
            e.stopPropagation();
            if (target.media !== 'image') return toast('This slot expects ' + target.media + '.', 'warn');
            for (const rr of c.refs) {
              await target.add({ blobId: rr.blobId, remoteUrl: rr.remoteUrl, uploadedAt: rr.uploadedAt, name: rr.name || c.name + '.png', media: 'image' });
            }
            $('assetPickerModal').hidden = true;
            toast(`Attached all ${c.refs.length} refs from "${c.name}"!`, 'ok');
          };
        }
        tile.onclick = async () => {
          if (target.media !== 'image') return toast('This slot expects ' + target.media + ', not an image.', 'warn');
          await target.add({ blobId: r.blobId, remoteUrl: r.remoteUrl, uploadedAt: r.uploadedAt, name: r.name || c.name + '.png', media: 'image' });
          $('assetPickerModal').hidden = true;
          toast(`Attached ref from "${c.name}"!`, 'ok');
        };
        grid.append(tile);
      }
    }
  } else {
    const list = [];
    for (const h of vidState.hist) {
      if (q && !`${h.prompt || ''} ${h.modelName || ''} ${h.taskId || ''}`.toLowerCase().includes(q)) continue;
      (h.outputs || []).forEach((o, i) => {
        const oMedia = o.mediaType || h.outputType || 'video';
        if (target.media !== oMedia && !(target.media === 'audio' && oMedia === 'video')) return;
        if (o.blobId || o.url) list.push({ h, o, i, oMedia });
      });
    }
    count = list.length;
    renderPaged(grid, [], list, ({ h, o, i, oMedia }) => {
      const tile = document.createElement('div');
      tile.className = 'asset-tile';
      tile.innerHTML = `
        ${oMedia === 'audio'
          ? '<div style="height:95px;display:grid;place-items:center;background:var(--surface-2);font-size:26px">🔊</div>'
          : oMedia === 'image' ? '<img class="asset-still" alt="">'
          : '<div class="asset-poster"><img alt=""><span class="vid-play">▶</span></div>'}
        <div class="asset-tile-body">
          <div class="asset-tile-title">${esc(h.modelName || 'Media')}</div>
          <div class="muted" style="font-size:10.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc((h.prompt || h.taskId || '').slice(0, 38))}</div>
        </div>`;
      const poster = tile.querySelector('.asset-poster');
      if (poster) lazyPoster(poster, o.blobId);
      const still = tile.querySelector('.asset-still');
      if (still) lazyImage(still, o.blobId, o.url);
      tile.onclick = async () => {
        await target.add({ blobId: o.blobId, remoteUrl: o.url, uploadedAt: h.createdAt, name: `${h.modelKey || 'vid'}-${i+1}.${inferExt(null, o.url)}`, media: oMedia });
        $('assetPickerModal').hidden = true;
        toast(`Attached ${oMedia} from Video History!`, 'ok');
      };
      return tile;
    });
  }

  $('assetPickerEmpty').hidden = count > 0;
}

/* --- DUAL API PAYLOAD BUILDER & EXECUTION ENGINE --- */
function buildVidRequest(composer, urlsBySlot) {
  return buildVideoRequest(getVidModel(), {
    ...composer,
    bag: urlsBySlot,
    extra: readExtra('vidExtra'),
    callbackUrl: $('vidCallbackUrl').value.trim()
  });
}

const AUDIO_EXT = ['wav','mp3','m4a','ogg','flac','aac'];

async function saveVideoResult(job, results) {
  const id = job.id.replace(/^job/, 'vhist');
  // saved already: the page closed just before the job was crossed off
  const saved = vidState.hist.find(h => h.id === id);
  if (saved) {
    if (saved.agentStep) agentOnResult(saved);
    await tellFilm(saved);
    return saved;
  }
  const outputs = [];
  for (const r of results) {
    const type = r.role === 'lastFrame' ? 'image' : AUDIO_EXT.includes(inferExt(null, r.url)) ? 'audio' : job.entry.outputType;
    // a film clip is kept whatever the switch says: it is made into a film later, and Kie deletes it after 14 days
    const file = await cacheGeneratedMedia(r.url, type, job.entry.modelKey, !!job.entry.film);
    outputs.push({ ...file, taskId: r.taskId, ...(r.label && { label: r.label }), ...(r.role && { role: r.role }), ...(r.seconds && { seconds: r.seconds }), ...(r.trackId && { trackId: r.trackId }) });
  }
  const taskIds = [...new Set(results.map(r => r.taskId).filter(Boolean))];
  const entry = { id, createdAt: job.createdAt, ...job.entry, taskId: taskIds[0] || '', taskIds, outputs };
  await dbPut('video_history', entry);
  vidState.hist = [entry, ...vidState.hist.filter(h => h.id !== entry.id)].sort((a, b) => b.createdAt - a.createdAt);
  if (entry.agentStep) agentOnResult(entry);
  await tellFilm(entry);
  await renderVidHistory();
  refreshVidTaskIdPicker();
  await updateStorageStats();
  return entry;
}


// The film's file may not be loaded yet; it looks in the history itself then. A film that cannot be written
// must not stop the result from being saved.
async function tellFilm(entry) {
  if (entry.film && typeof filmOnResult === 'function') await filmOnResult(entry).catch(e => toast('The clip is in the Video history, but the film could not take it: ' + e.message, 'warn', 8000));
}

async function cacheGeneratedMedia(origUrl, defaultMediaType = 'video', label = '', always = false) {
  if (!always && !getAutoCacheVideo()) {
    return { url: origUrl, blobId: null, cached: false, mediaType: defaultMediaType };
  }
  const blob = await downloadKieFile(origUrl);
  if (!blob) return { url: origUrl, blobId: null, cached: false, mediaType: defaultMediaType };
  const mType = blob.type?.startsWith('audio/') ? 'audio' : (blob.type?.startsWith('video/') ? 'video' : defaultMediaType);
  const blobId = await saveBlob(blob, mType, { label, made: true });
  return { url: origUrl, blobId, cached: true, mediaType: mType, size: blob.size };
}

async function manualCacheOutput(h, outIdx) {
  const o = h.outputs[outIdx];
  if (!o || !o.url) return false;
  toast('Downloading and saving on this device…', '', 2500);
  const blob = await downloadKieFile(o.url);
  if (!blob) {
    toast('Could not cache locally (CORS or expired URL). Use Open Tab ↗ to download.', 'err', 5000);
    return false;
  }
  const mType = blob.type?.startsWith('audio/') ? 'audio' : (blob.type?.startsWith('video/') ? 'video' : (o.mediaType || h.outputType || 'video'));
  o.blobId = await saveBlob(blob, mType, { label: h.modelKey, made: true });
  o.cached = true;
  o.size = blob.size;
  o.mediaType = mType;
  await dbPut('video_history', h);
  await renderVidHistory();
  await updateStorageStats();
  toast(`Cached locally (${formatBytes(blob.size)})!`, 'ok');
  return true;
}

/* Prepares the files, builds the request and runs the job to its end: what the Generate button and the Film tab
   share. No screen. `aborted` is asked before the task is created; the rest goes to runJob, whose result comes back. */
async function launchVideo({ m, snapshot, files, count = 1, entry, jobId = uid('job'), foreground = false, strict = false, onSent, aborted = () => false }, onStatus = () => {}) {
  if (!snapshot.customId) {
    for (const f of files) if (f.slot.media === 'image') f.items = await fitImages(f.items, f.slot.types, f.slot.maxMB);
    for (const s of snapshot.subjects) s.images = await fitImages(s.images, m.subjects.imageTypes, m.subjects.imageMB);
    for (const { slot, items } of files) await checkFiles(items, slot.types, slot.maxMB, slot.label, m.name);
    if (snapshot.subjects.length) await checkSubjectFiles(m.subjects, snapshot.subjects, m.name);
  }
  if (snapshot.subjects.length || snapshot.voices.length) onStatus('Preparing elements…');
  const subjects = await subjectUrls(snapshot.subjects);
  const voices = await voiceUrls(snapshot.voices);
  const urls = {};
  for (const { slot, items } of files) {
    urls[slot.id] = [];
    for (let i = 0; i < items.length; i++) {
      onStatus(`Preparing ${slot.label} (${i + 1}/${items.length})…`);
      urls[slot.id].push(await ensureFreshRemoteUrl(items[i], null));
    }
  }
  if (aborted()) throw new Error('Stopped before the task was created.');

  const req = buildVideoRequest(m, { ...snapshot, bag: urls, subjects, voices });
  onStatus(count > 1 ? `Launching ${count} parallel jobs on ${req.modelId}…` : `Submitting task to ${req.modelId}…`);
  const job = { id: jobId, studio: 'video', createdAt: Date.now(), taskIds: [], ready: [], entry: { modelId: req.modelId, ...entry } };
  return runJob(job, {
    body: req.body, count, foreground, strict,
    onSent: () => onSent?.(job),
    onTick: (stateName, done) => onStatus(stateName === 'saving'
      ? (entry.film || getAutoCacheVideo() ? 'Saving output file(s)…' : 'Saving output link(s)…')
      : (count > 1 ? `Jobs: ${done}/${count} done (${stateName})…` : `Rendering (${stateName})…`))
  });
}

/* What the Video Studio's Generate button does. Returns { entry } or { error }, which a running
   agent plan reads. `tag` marks the history entry as the result of a plan step. */
async function runVideoGeneration({ tag = '' } = {}) {
  if (uploadsInFlight || videoRunning) return { error: 'An upload or another generation is still running.' };
  const refuse = (message, type = 'err') => { toast(message, type); return { error: message }; };
  const m = getVidModel();
  if (!getKey()) {
    openSettingsModal('key');
    return refuse('Save your Kie.ai API key first.');
  }

  const composer = vidComposer();
  const st = resolveVideo(m, composer.chosen, composer.bag, countsOf(composer));
  // Kling multi-shot sends the shots themselves; other models get the storyboard as prompt text
  if (!composer.prompt && !st.shown.multi_shots && !m.noPrompt && vidState.vidMode === 'storyboard') {
    composer.prompt = compileStoryboardText();
  }
  if (pick(m.promptRequired, { o: st.shown, n: st.n }) && !composer.prompt && !composer.customId) {
    $('vidPrompt').focus();
    return refuse('Write a prompt first.');
  }
  const warns = videoWarnings(m, composer).filter(w => !w.startsWith('Note:'));
  if (warns.length) return refuse(warns[0]);
  if (vidState.detecting && m.slots?.some(s => s.detect)) return refuse('Speaker detection is still running.', 'warn');

  // read everything before the first await, so switching model meanwhile changes nothing
  let extra, callbackUrl;
  try {
    extra = readExtra('vidExtra');
    callbackUrl = $('vidCallbackUrl').value.trim();
  } catch (e) {
    return refuse('Extra JSON: ' + e.message);
  }
  const stepTag = tag || agentTakeTag('video', m.key);
  const useSubjects = subjectsOn(m, st.shown);
  const snapshot = {
    ...composer, chosen: { ...composer.chosen }, extra, callbackUrl,
    subjects: useSubjects ? composer.subjects.map(s => ({ ...s, images: [...s.images] })) : [],
    voices: useSubjects ? composer.voices.map(v => ({ ...v })) : []
  };
  const files = st.slots.map(s => ({ slot: s, items: [...(composer.bag[s.id] || [])] }));
  const extraJson = $('vidExtra').value.trim();
  const category = vidState.category;

  const count = Math.max(1, Math.min(4, parseInt($('vidVarCount').value, 10) || 1));
  setVidVariationCount(count);

  videoRunning = true;
  syncGoButtons();
  $('vidJobBanner').hidden = false;
  $('vidCancelPollBtn').hidden = false;
  $('vidStageScroll').scrollTo({ top: 0, behavior: 'smooth' });
  $('vidJobStatusSub').textContent = `${m.name}${count > 1 ? ` · ${count}× parallel` : ''}`;
  vidState.pollingAbort = false;
  const start = Date.now();
  $('vidStatusTimer').textContent = '0s';
  const timerId = setInterval(() => {
    $('vidStatusTimer').textContent = `${Math.floor((Date.now() - start) / 1000)}s`;
  }, 1000);

  try {
    const entry = {
      modelKey: m.key, modelName: m.name, category,
      apiType: 'jobs', outputType: m.outputType || 'video',
      variations: count > 1 ? count : 1, prompt: snapshot.prompt,
      options: st.shown, extraJson, sourceTaskId: snapshot.taskId,
      ...(m.omni && { omni: { voices: [...snapshot.omni.voices], characters: snapshot.omni.characters.map(x => x.id) } }),
      ...(stepTag && { agentStep: stepTag })
    };
    const res = await launchVideo({ m, snapshot, files, count, entry, foreground: true, aborted: () => vidState.pollingAbort },
      text => { $('vidJobStatusText').textContent = text; });

    const anyUncached = res.outputs.some(o => !o.cached);
    const errNote = res.errors.length ? ` (${res.errors.length} failed: ${res.errors[0]})` : '';
    const lastFrames = res.outputs.filter(o => o.role === 'lastFrame').length;
    toast(
      anyUncached
        ? `Done! Saved ${res.outputs.length} output(s)${errNote} (remote URL; click Cache to save it on this device).`
        : `Done! Saved ${res.outputs.length - lastFrames} ${m.outputType || 'video'}(s)${lastFrames ? ' and the last frame' : ''} on this device${errNote}.`,
      res.errors.length ? 'warn' : 'ok',
      4500
    );
    return { entry: res.entry };
  } catch (err) {
    const hint = /processing/i.test(err.message) ? ' Try again in a few minutes.' : '';
    toast(err.message + hint, 'err', 7000);
    return { error: err.message + hint };
  } finally {
    clearInterval(timerId);
    videoRunning = false;
    syncGoButtons();
    $('vidCancelPollBtn').hidden = true;
    $('vidJobBanner').hidden = true;
  }
}

