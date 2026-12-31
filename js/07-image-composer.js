'use strict';
/* =========================
   8. MODEL PICKER & COMPOSER OPTIONS
   ========================= */
function selectModel(modelKey, presetOptions = null) {
  const m = MODELS.find(x => x.key === modelKey);
  if (!m) return;
  if (m.key !== state.modelKey) { clearImageOverrides(); clearEnhanceNotes('image'); }
  state.modelKey = m.key;
  if (!m.categories.includes(state.category)) state.category = m.categories[0];
  if (m.categories.includes('upscale') || m.categories.includes('layers')) setVariationCount(1);
  renderActiveModelCard();
  renderImageSubjects();
  renderModelOptions(presetOptions);
  renderRefs();
  if (state.mode === 'character') renderCharManagePanel();
  // redrawing the whole history here made switching models slow
  $('history').classList.toggle('no-mask', !modelSupportsMask());
}

// the choices made for one model; they never carry over to another model
function chosenOf(key = getModel().key) {
  return (state.chosenByModel[key] ||= {});
}

const imageSubjects = (m = getModel()) => m.subjects ? (state.subjectsByModel[m.key] ||= []) : [];

function renderImageSubjects() {
  const m = getModel();
  renderSubjectsPanel($('imgSubjects'), {
    cfg: m.subjects, voicesCfg: null, list: imageSubjects(m), voices: [],
    changed: redraw => {
      if (redraw) renderImageSubjects();
      validateLive();
    }
  });
}

function clearImageOverrides() {
  $('customId').value = '';
  $('customRefField').value = '';
  $('extra').value = '';
  $('payloadPreview').hidden = true;
}

const readExtra = id => parseExtra($(id).value.trim());
function parseExtra(raw) {
  if (!raw) return {};
  const value = JSON.parse(raw);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Extra JSON must be an object like {"key": value}.');
  return value;
}

function renderActiveModelCard() {
  const m = getModel();
  const catObj = CATEGORIES.find(c => c.id === state.category) || CATEGORIES[0];
  $('activeModelCatLabel').textContent = catObj.label;
  $('activeModelName').textContent = m.name;
  $('activeModelDesc').textContent = m.desc;
  $('activeModelIdBadge').textContent = m.t2i;

  const refTag = m.maxRefs === 0
    ? 'Text only'
    : (m.requireRef ? `Req ${m.singleRef ? '1' : '1–' + m.maxRefs} ref` : `Up to ${m.maxRefs} refs`);

  $('activeModelBadges').innerHTML = `
    <span class="pill">${refTag}</span>
    ${m.noPrompt ? '<span class="pill ok">No Prompt</span>' : (m.promptRequired === false ? '<span class="pill">Prompt optional</span>' : '')}
    ${modelSupportsMask(m) ? '<span class="pill ok">Mask Edit</span>' : ''}
    ${m.i2i ? '<span class="pill">T2I + I2I</span>' : ''}
  `;
}

function openModelPicker() {
  $('modelPickerModal').hidden = false;
  $('modelSearchInput').value = '';
  renderModelPicker();
  setTimeout(() => $('modelSearchInput').focus(), 30);
}

function renderModelPicker() {
  const q = $('modelSearchInput').value.trim().toLowerCase();
  const tabsEl = $('pickerCatTabs');
  tabsEl.innerHTML = '';

  const allTabs = [
    { id: 'all', label: `All (${MODELS.length})` },
    { id: 'pinned', label: `★ Pinned (${state.pinnedModels.size})` },
    ...CATEGORIES.map(c => ({ id: c.id, label: `${c.label} (${MODELS.filter(m => m.categories.includes(c.id)).length})` }))
  ];

  for (const t of allTabs) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'picker-tab' + (state.pickerCat === t.id ? ' on' : '');
    b.textContent = t.label;
    b.onclick = () => { state.pickerCat = t.id; renderModelPicker(); };
    tabsEl.append(b);
  }

  let list = MODELS.filter(m => {
    if (state.pickerCat === 'pinned') return state.pinnedModels.has(m.key);
    if (state.pickerCat !== 'all') return m.categories.includes(state.pickerCat);
    return true;
  });

  if (q) {
    list = MODELS.filter(m => {
      const hay = `${m.name} ${m.desc} ${m.t2i} ${m.i2i || ''} ${m.categories.join(' ')} ${modelSupportsMask(m) ? 'mask inpaint' : ''} ${m.noPrompt ? 'no prompt' : ''}`.toLowerCase();
      return hay.includes(q);
    });
  }

  // Sort pinned models slightly higher when in 'all' without search
  if (state.pickerCat === 'all' && !q) {
    list = [...list].sort((a, b) => (state.pinnedModels.has(b.key) ? 1 : 0) - (state.pinnedModels.has(a.key) ? 1 : 0));
  }

  $('pickerResultCount').textContent = `${list.length} models`;
  const grid = $('pickerModelGrid');
  grid.innerHTML = '';

  if (!list.length) {
    grid.innerHTML = '<div class="muted" style="grid-column:1/-1;padding:20px;text-align:center">No models match your search.</div>';
    return;
  }

  for (const m of list) {
    const pinned = state.pinnedModels.has(m.key);
    const refTag = m.maxRefs === 0
      ? 'Text only'
      : (m.requireRef ? `Req ${m.singleRef ? '1' : '1–' + m.maxRefs} ref` : `Up to ${m.maxRefs} refs`);

    const card = document.createElement('div');
    card.className = 'm-card' + (m.key === state.modelKey ? ' on' : '');
    card.tabIndex = 0;
    card.innerHTML = `
      <div class="m-card-top">
        <span class="m-card-name">${esc(m.name)}</span>
        <button type="button" class="pin-btn ${pinned ? 'pinned' : ''}" title="${pinned ? 'Unpin model' : 'Pin model'}">${pinned ? '★' : '☆'}</button>
      </div>
      <div class="m-card-desc">${esc(m.desc)}</div>
      <div class="row" style="gap:4px;margin-top:2px">
        <span class="pill">${refTag}</span>
        ${m.noPrompt ? '<span class="pill ok">No Prompt</span>' : ''}
        ${modelSupportsMask(m) ? '<span class="pill ok">Mask</span>' : ''}
        ${m.i2i ? '<span class="pill">T2I+I2I</span>' : ''}
      </div>`;

    card.querySelector('.pin-btn').onclick = e => {
      e.stopPropagation();
      if (state.pinnedModels.has(m.key)) state.pinnedModels.delete(m.key);
      else state.pinnedModels.add(m.key);
      savePinnedModels();
      renderModelPicker();
    };
    const choose = () => {
      if (state.pickerCat !== 'all' && state.pickerCat !== 'pinned' && m.categories.includes(state.pickerCat)) {
        state.category = state.pickerCat;
      }
      selectModel(m.key);
      $('modelPickerModal').hidden = true;
    };
    card.onclick = choose;
    card.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } };
    grid.append(card);
  }
}

function renderModelOptions(presetValues = null) {
  const m = getModel();
  if (presetValues) state.chosenByModel[m.key] = { ...presetValues };
  const optsDiv = $('opts');
  optsDiv.innerHTML = '';
  for (const opt of m.options) {
    optsDiv.append(optionField(opt, 'k', value => {
      chosenOf(m.key)[opt.k] = value;
      validateLive();
    }));
  }
  validateLive();
}

async function getFirstAvailableRefSrc() {
  if (state.refs.length) {
    return (await getBlobObjectUrl(state.refs[0].blobId)) || state.refs[0].remoteUrl;
  }
  if (state.mode === 'character') {
    const ch = state.chars.find(c => c.id === state.activeCharId);
    if (ch && ch.refs.length) return (await getBlobObjectUrl(ch.refs[0].blobId)) || ch.refs[0].remoteUrl;
  }
  if (state.mode === 'scene') {
    for (const cid of state.selectedSceneChars) {
      const ch = state.chars.find(c => c.id === cid);
      if (ch && ch.refs.length) return (await getBlobObjectUrl(ch.refs[0].blobId)) || ch.refs[0].remoteUrl;
    }
  }
  return null;
}

function collectOptions() {
  return resolveImage(getModel(), chosenOf(), getCombinedRefCount()).shown;
}

function getCombinedRefCount() {
  if (sheetOn()) return sheetMostRefs();
  let cRefs = 0;
  if (state.mode === 'character') {
    const ch = state.chars.find(c => c.id === state.activeCharId);
    if (ch) cRefs = ch.refs.length;
  } else if (state.mode === 'scene') {
    for (const cid of state.selectedSceneChars) {
      const ch = state.chars.find(c => c.id === cid);
      if (ch) cRefs += ch.refs.length;
    }
  }
  return cRefs + state.refs.length;
}

function validateLive() {
  const m = getModel();
  const customId = $('customId').value.trim();
  const refTotal = getCombinedRefCount();
  const st = resolveImage(m, chosenOf(), refTotal);
  paintOptions($('opts'), st.view);
  $('optsWrap').hidden = !st.view.some(v => v.on);
  $('activeModelIdBadge').textContent = customId || (refTotal && m.maxRefs && m.i2i ? m.i2i : m.t2i);

  const noPrompt = !!m.noPrompt && !customId;
  if ($('prompt').disabled !== noPrompt) {
    $('prompt').disabled = noPrompt;
    $('aiBtnPrompt').disabled = noPrompt;
    $('aiCheckPrompt').disabled = noPrompt;
  }
  $('refsSection').hidden = m.maxRefs === 0 && !customId;
  $('promptLabel').textContent = noPrompt
    ? 'Prompt (not used by this model)'
    : (m.promptLabel || (sheetOn() ? 'Prompt for every picture (optional)' : m.promptRequired === false ? 'Prompt (optional)' : (state.mode === 'scene' ? 'Start Frame Prompt' : 'Prompt')));

  const warns = sheetOn() ? sheetWarnings() : imageWarnings(m, { chosen: chosenOf(), prompt: noPrompt ? '' : $('prompt').value.trim(), refTotal, customId, subjects: imageSubjects(m) });
  $('modelWarn').textContent = warns.join(' · ');
  $('modelWarnBox').hidden = warns.length === 0;
  updateLimitsUI();
  sheetPaintFooter();
  draftSoon();
  return warns;
}

function updateLimitsUI() {
  const m = getModel();
  const totalRefs = getCombinedRefCount();
  const pLen = $('prompt').value.trim().length;
  $('promptCounter').textContent = m.maxPrompt ? `${pLen} / ${m.maxPrompt}` : `${pLen} chars`;
  const pill = $('limitsPill');
  pill.textContent = `${totalRefs} / ${m.maxRefs}`;
  const over = (m.maxRefs > 0 && totalRefs > m.maxRefs) || (m.maxRefs === 0 && totalRefs > 0);
  const reqMiss = m.requireRef && totalRefs === 0;
  pill.className = 'pill mono' + (over ? ' danger' : (reqMiss ? ' warn' : (totalRefs > 0 ? ' ok' : '')));
}

/* =========================
   9. WORKSPACE MODES, CHARACTERS & REFS
   ========================= */
// "Make this frame" of a film (31): the shot whose start frame the next picture of Scene Frames becomes
function setFilmShot(mark) {
  state.filmShot = mark || null;
  $('filmShotLine').hidden = !mark;
  if (mark) $('filmShotText').textContent = `Goes to: ${mark.label}, start frame`;
}

function setMode(mode) {
  if (mode !== 'scene') setFilmShot(null);
  state.mode = mode;
  document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
  $('charPanel').hidden = mode !== 'character';
  $('sceneCharPanel').hidden = mode !== 'scene';
  $('endPromptWrap').hidden = mode !== 'scene';
  if (mode === 'character') renderCharManagePanel();
  if (mode === 'scene') renderSceneCharPicker();
  setCharMany(state.charMany);
}

// Character Sheet: one character, or a list of them
function setCharMany(on) {
  state.charMany = on;
  $('charOne').hidden = on;
  $('charMany').hidden = !on;
  for (const [id, mine] of [['charOneBtn', !on], ['charManyBtn', on]]) {
    $(id).classList.toggle('on', mine);
    $(id).setAttribute('aria-pressed', mine);
  }
  $('sheetStyles').hidden = !sheetOn();
  $('prompt').placeholder = sheetOn() ? 'Style, light and background for every picture. What each picture shows is written above.' : {
    simple: 'Describe the image to generate or edit…',
    character: 'Describe the pose, outfit, or angle to generate & save into this character sheet…',
    scene: 'Start frame: environment, action, lighting, camera angle…'
  }[state.mode];
  if (sheetOn()) sheetRender();
  syncGoButtons();
  validateLive();
}

let charShown = { id: '', name: '', desc: '' };   // what the panel last wrote into its two boxes
const charTextUnsaved = () => $('charName').value !== charShown.name || $('charDesc').value !== charShown.desc;
let charRenderToken = 0;

// `keepText`: a redraw the user did not ask for must not wipe a name or notes they have not saved
async function renderCharManagePanel({ keepText = false } = {}) {
  const token = ++charRenderToken;
  const sel = $('charManageSelect');
  sel.innerHTML = '<option value="">+ Create New Character</option>';
  for (const c of state.chars) sel.add(new Option(`${c.name} (${c.refs.length} refs)`, c.id));
  sel.value = state.activeCharId;
  const ch = state.chars.find(c => c.id === state.activeCharId);
  dropOtherCharacterNotes();
  paintCharLook();
  if (!(keepText && charShown.id === state.activeCharId && charTextUnsaved())) {
    $('charName').value = ch ? ch.name : '';
    $('charDesc').value = ch ? ch.desc : '';
    charShown = { id: state.activeCharId, name: $('charName').value, desc: $('charDesc').value };
  }
  $('delCharBtn').disabled = !ch;
  $('charRefCount').textContent = ch ? ch.refs.length : 0;

  const grid = $('charRefsGrid');
  grid.innerHTML = '';
  const hasRefs = !!(ch && ch.refs.length);
  grid.hidden = !hasRefs;
  $('charRefsEmpty').hidden = hasRefs;
  if (!hasRefs) return;

  const canMask = modelSupportsMask();
  for (let i = 0; i < ch.refs.length; i++) {
    const r = ch.refs[i];
    const src = (await getBlobObjectUrl(r.blobId)) || r.remoteUrl;
    if (token !== charRenderToken) return;   // a newer render has started
    const div = document.createElement('div');
    div.className = 'thumb-item';
    div.innerHTML = `
      <img src="${esc(src)}" alt="Char ref">
      <div class="thumb-overlay">
        <span class="thumb-badge">${r.blobId ? 'Local' : 'URL'}</span>
        <div class="thumb-actions">
          ${canMask ? '<button type="button" class="thumb-btn mask-btn" title="Paint mask">Mask</button>' : ''}
          <button type="button" class="thumb-btn del rm-btn" title="Remove">×</button>
        </div>
      </div>`;
    if (canMask) div.querySelector('.mask-btn').onclick = () => openMaskEditor(src);
    div.querySelector('.rm-btn').onclick = async () => {
      ch.refs.splice(i, 1);
      await dbPut('characters', ch);
      await renderCharManagePanel();
      updateLimitsUI();
    };
    grid.append(div);
  }
}

let sceneRenderToken = 0;
async function renderSceneCharPicker() {
  const token = ++sceneRenderToken;
  const list = $('sceneCharList'), cards = [];
  if (!state.chars.length) {
    list.innerHTML = '<div class="muted" style="grid-column:1/-1">No saved characters yet. Switch to Character Sheet mode to create one.</div>';
    $('sceneCharCountPill').textContent = '0 selected';
    $('sceneCharSummary').textContent = '';
    return;
  }
  for (const c of state.chars) {
    const on = state.selectedSceneChars.has(c.id);
    const firstRef = c.refs[0];
    const thumb = firstRef ? ((await getBlobObjectUrl(firstRef.blobId)) || firstRef.remoteUrl) : '';
    if (token !== sceneRenderToken) return;   // a newer render has started
    const card = document.createElement('div');
    card.className = 'char-chip' + (on ? ' on' : '');
    card.innerHTML = `
      ${thumb ? `<img src="${esc(thumb)}" alt="">` : '<div class="char-chip-ph"></div>'}
      <div class="char-chip-info">
        <div class="char-chip-name">${esc(c.name)}</div>
        <div class="char-chip-meta">${c.refs.length} ref${c.refs.length === 1 ? '' : 's'}</div>
      </div>
      <input type="checkbox" ${on ? 'checked' : ''} style="pointer-events:none">`;
    card.onclick = () => {
      if (state.selectedSceneChars.has(c.id)) state.selectedSceneChars.delete(c.id);
      else state.selectedSceneChars.add(c.id);
      renderSceneCharPicker();
      validateLive();
    };
    cards.push(card);
  }
  list.replaceChildren(...cards);
  const picked = state.chars.filter(c => state.selectedSceneChars.has(c.id));
  const totalCharRefs = picked.reduce((a, c) => a + c.refs.length, 0);
  $('sceneCharCountPill').textContent = `${picked.length} selected`;
  $('sceneCharCountPill').className = 'pill' + (picked.length ? ' acc' : '');
  $('sceneCharSummary').textContent = picked.length
    ? `Attaching ${totalCharRefs} ref(s) from: ${picked.map(c => c.name).join(', ')}.`
    : 'Select characters to attach their references & appearance notes.';
}

async function addFilesToRefs(fileList) {
  const validFiles = [...fileList].filter(f => f && f.type && f.type.startsWith('image/'));
  if (!validFiles.length) return;
  const list = state.refs;   // if the user clears the list meanwhile, these do not come back
  await whileUploading(async () => {
    try {
      for (const f of validFiles) {
        const blobId = await saveBlob(f, '', { label: f.name });
        let remoteUrl = '', uploadedAt = 0;
        if (getKey()) {
          toast(`Uploading ${f.name || 'image'}…`, '', 1800);
          try {
            remoteUrl = await uploadBlobToKie(f, f.name || 'pasted.png');
            uploadedAt = Date.now();
          } catch (err) {
            toast(`${f.name || 'Image'}: upload failed (${err.message}). It stays attached and is uploaded again when you generate.`, 'warn', 6000);
          }
        }
        list.push({ blobId, remoteUrl, uploadedAt, name: f.name || 'pasted.png' });
      }
      await renderRefs();
      await updateStorageStats();
      toast(`Added ${validFiles.length} reference image${validFiles.length > 1 ? 's' : ''}.`, 'ok');
    } catch (err) {
      toast(err.message, 'err');
    }
  });
}

let refRenderToken = 0;
async function renderRefs() {
  const token = ++refRenderToken;
  $('refCount').textContent = state.refs.length;
  $('clearRefsBtn').hidden = state.refs.length === 0;
  const grid = $('refs');
  grid.hidden = state.refs.length === 0;
  const canMask = modelSupportsMask();
  const items = [];
  for (const r of [...state.refs]) {
    const src = (await getBlobObjectUrl(r.blobId)) || r.remoteUrl;
    if (token !== refRenderToken) return;   // a newer render has started
    const div = document.createElement('div');
    div.className = 'thumb-item';
    div.innerHTML = `
      <img src="${esc(src)}" alt="Ref">
      <div class="thumb-overlay">
        <span class="thumb-badge">${r.blobId ? 'Local' : 'URL'}</span>
        <div class="thumb-actions">
          ${canMask ? '<button type="button" class="thumb-btn mask-btn" title="Paint mask">Mask</button>' : ''}
          <button type="button" class="thumb-btn del rm-btn" title="Remove">×</button>
        </div>
      </div>`;
    if (canMask) div.querySelector('.mask-btn').onclick = () => openMaskEditor(src);
    div.querySelector('.rm-btn').onclick = () => {
      state.refs.splice(state.refs.indexOf(r), 1);
      renderRefs();
    };
    items.push(div);
  }
  grid.replaceChildren(...items);
  validateLive();
}

/* =========================
   10. PAYLOAD BUILDER & GENERATION ENGINE
   ========================= */
function buildTaskPayload(promptText, remoteUrls) {
  return buildImageRequest(getModel(), {
    chosen: chosenOf(),
    prompt: promptText,
    urls: remoteUrls,
    extra: readExtra('extra'),
    customId: $('customId').value.trim(),
    customRefField: $('customRefField').value.trim(),
    subjects: subjectPlaceholders(imageSubjects())
  });
}

// A picture the model would refuse (wrong format or too large) is sent as a converted copy, so
// it does not stop a generation. The original stays where it is.
const fittedImages = new Map();   // file + limits -> the copy

async function fitImage(item, types, maxMB) {
  const key = `${item.blobId}|${types}|${maxMB}`;
  if (fittedImages.has(key)) return fittedImages.get(key);
  const blob = item.blobId ? await getBlobRecord(item.blobId) : null;
  if (!blob || !blob.type.startsWith('image/') || !fileProblem(blob, types, maxMB)) return item;
  let bitmap;
  try { bitmap = await createImageBitmap(blob); } catch { return item; }   // the file check explains it
  const takes = types || ['image/png', 'image/jpeg', 'image/webp'];
  const limit = maxMB ? maxMB * 1048576 : Infinity;
  let type = takes.includes(blob.type) ? blob.type : (takes.includes('image/png') ? 'image/png' : 'image/jpeg');
  let scale = 1, out = null;
  for (let attempt = 0; attempt < 8 && !(out && out.size <= limit); attempt++) {
    if (out) {
      if (type !== 'image/jpeg' && takes.includes('image/jpeg')) type = 'image/jpeg';
      else scale *= 0.8;
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const g = canvas.getContext('2d');
    if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); }
    g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    out = await new Promise(resolve => canvas.toBlob(resolve, type, 0.92));
  }
  bitmap.close();
  const blobId = await saveBlob(out, 'image', { label: item.name });
  const name = (item.name || 'picture').replace(/\.\w+$/, '') + (out.type === 'image/jpeg' ? '.jpg' : out.type === 'image/webp' ? '.webp' : '.png');
  const copy = { blobId, remoteUrl: '', uploadedAt: 0, name, media: 'image', size: out.size };
  fittedImages.set(key, copy);
  return copy;
}

async function fitImages(items, types, maxMB) {
  const out = [];
  for (const item of items) out.push(await fitImage(item, types, maxMB));
  return out;
}

async function checkFiles(items, types, maxMB, label, modelName) {
  for (let i = 0; i < items.length; i++) {
    const blob = items[i].blobId ? await getBlobRecord(items[i].blobId) : null;
    const problem = fileProblem(blob, types, maxMB);
    if (problem) throw new Error(`${label} ${i + 1}: ${problem}. ${modelName} cannot use it.`);
  }
}

async function saveImageResult(job, results) {
  const id = job.id.replace(/^job/, 'hist');
  // saved already: the page closed just before the job was crossed off
  let entry = state.hist.find(h => h.id === id);
  if (!entry) {
    entry = { id, createdAt: job.createdAt, ...job.entry, outputs: [] };
    for (const r of results) entry.outputs.push({ ...(await cacheGeneratedOutput(r.url, job.entry.modelKey)), taskId: r.taskId, ...(r.layer && { layer: r.layer }) });
  }

  if (job.startHistId) {
    const start = state.hist.find(h => h.id === job.startHistId);
    if (start) {
      start.endHistId = entry.id;
      entry.startHistId = start.id;
      await dbPut('history', start);
    }
  }
  await dbPut('history', entry);
  state.hist = [entry, ...state.hist.filter(h => h.id !== entry.id)].sort((a, b) => b.createdAt - a.createdAt);
  if (entry.agentStep) agentOnResult(entry);

  const made = entry.outputs[0];
  if (job.charId && made) {
    let ch = state.chars.find(c => c.id === job.charId);
    if (!ch && job.newChar) {
      ch = { ...job.newChar, refs: [], createdAt: Date.now() };
      state.chars.unshift(ch);
      openNewCharacter(ch);
    }
    const ref = { blobId: made.blobId, remoteUrl: made.url, uploadedAt: Date.now(), name: 'char-gen.png', ...(entry.sheet && { sheet: entry.sheet }) };
    if (ch && !ch.refs.some(r => itemKey(r) === itemKey(ref) || (ref.sheet && r.sheet === ref.sheet))) {
      if (ref.sheet) sheetPlaceRef(ch, ref);
      else ch.refs.push(ref);
      await dbPut('characters', ch);
    }
    if (ch) await renderCharManagePanel({ keepText: true });
  }
  if (entry.sheet) sheetOnResult(entry);   // after the character has it: another open tab reads it then
  if (entry.filmPic && !entry.filmPicDone && typeof filmOnPicture === 'function') await filmOnPicture(entry);
  else if (job.charId && typeof filmPaintCast === 'function') filmPaintCast();   // a person of the open film may show it
  await renderHistory();
  await updateStorageStats();
  return entry;
}

// The panel moves on to a character that a generation has just made, unless the user is writing another
// one by now. Notes changed since the press stay in the box, not saved yet.
function openNewCharacter(ch) {
  const name = $('charName').value.trim(), desc = $('charDesc').value.trim();
  if (state.activeCharId || (name && name !== ch.name)) return;
  state.activeCharId = ch.id;
  if (!desc || desc === ch.desc) return;   // the redraw fills the boxes
  $('charName').value = ch.name;
  charShown = { id: ch.id, name: ch.name, desc: ch.desc };
}

// Suno lists its tracks as { id, audio_url, stream_audio_url, image_url, title, duration } under `data`
const resultTracks = (parsed, data) => [parsed?.data, data?.response?.data].find(x => Array.isArray(x) && x.some(t => t?.audio_url)) || [];

// What some models say about their files besides the links: where each layer sits (Seedream),
// what each audio track holds (Seed Audio separation), the name and length of each music track (Suno),
// and the extra last-frame image (HappyWan).
function resultDetails(data) {
  const byUrl = {}, extra = [];
  let parsed = data?.resultJson;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); } catch { parsed = null; }
  }
  for (const t of resultTracks(parsed, data)) if (t?.audio_url) byUrl[t.audio_url] = { label: t.title || '', seconds: Number(t.duration) || 0, trackId: t.id || '' };
  const layers = parsed?.resultObject?.layers_data;
  if (Array.isArray(layers)) {
    const urls = extractResultUrls(data);
    layers.forEach((l, i) => {
      if (typeof l === 'string') {
        if (urls[i]) byUrl[urls[i]] = { label: l };   // track names come in the same order as the files
      } else if (l?.url) {
        const box = l.bounding_box?.normalized;   // [x1, y1, x2, y2] on a 0–1000 grid
        byUrl[l.url] = { layer: { z: l.z_index ?? i, name: l.name || '', box: box?.length === 4 ? box.map(v => v / 1000) : null } };
      }
    });
  }
  const last = [parsed?.lastFrameUrl, parsed?.resultObject?.lastFrameUrl, parsed?.data?.lastFrameUrl, data?.lastFrameUrl]
    .flat().find(u => typeof u === 'string' && u.startsWith('http'));
  if (last) extra.push({ url: last, role: 'lastFrame' });
  return { byUrl, extra };
}

function extractResultUrls(data) {
  if (!data) return [];
  if (typeof data === 'string') return data.startsWith('http') ? [data] : [];
  const onlyLinks = list => [...new Set(list.filter(u => typeof u === 'string' && u.startsWith('http')))];
  let parsed = data.resultJson;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); } catch { parsed = null; }
  }
  // Veo lists the file in the quality that was asked for under data.result_urls
  const best = onlyLinks([parsed?.data?.result_urls, data.response?.data?.result_urls].filter(Array.isArray).flat());
  if (best.length) return best;
  // of a music track only the finished file: the stream is temporary and the image is a cover picture
  const tracks = onlyLinks(resultTracks(parsed, data).map(t => t?.audio_url));
  if (tracks.length) return tracks;

  const urls = [];
  const collect = obj => {
    if (!obj || typeof obj !== 'object') return;
    for (const key of ['resultUrls', 'result_urls', 'videoUrls', 'audioUrls']) if (Array.isArray(obj[key])) urls.push(...obj[key]);
    for (const key of ['images', 'videos', 'audios', 'stems']) if (Array.isArray(obj[key])) urls.push(...obj[key].map(x => typeof x === 'string' ? x : x?.url));
    for (const key of ['resultUrl', 'videoUrl', 'video_url', 'audioUrl', 'audio_url', 'url']) if (typeof obj[key] === 'string') urls.push(obj[key]);
    if (obj.response && typeof obj.response === 'object') collect(obj.response);
    if (obj.result && typeof obj.result === 'object') collect(obj.result);
    if (obj.stems && !Array.isArray(obj.stems) && typeof obj.stems === 'object') urls.push(...Object.values(obj.stems));
  };
  collect(parsed);
  collect(data);
  const found = onlyLinks(urls);
  return found.length ? found : onlyLinks(parsed?.data?.origin_urls || []);
}


// Makes the files of one request ready: converted where the model needs it, checked, and uploaded.
// `refObjs` = [{ ref, onPersist }]. Returns the links, and the elements with links instead of files.
async function prepareImageFiles(plan, refObjs, onStep = () => {}) {
  const m = plan.model;
  const queue = [];
  for (const x of refObjs) {
    const ref = plan.customId ? x.ref : await fitImage(x.ref, m.refTypes, m.refMaxMB);
    queue.push(ref === x.ref ? x : { ref, onPersist: null });
  }
  if (!plan.customId) await checkFiles(queue.map(x => x.ref), m.refTypes, m.refMaxMB, 'Reference', m.name);
  const urls = [];
  for (let i = 0; i < queue.length; i++) {
    onStep(`Preparing reference ${i + 1} / ${queue.length}…`);
    urls.push(await ensureFreshRemoteUrl(queue[i].ref, queue[i].onPersist));
  }
  let elements = plan.subjects || [];
  if (elements.length) {
    onStep('Preparing elements…');
    if (!plan.customId) {
      elements = await Promise.all(elements.map(async s => ({ ...s, images: await fitImages(s.images, m.subjects.imageTypes, m.subjects.imageMB) })));
      await checkSubjectFiles(m.subjects, elements, m.name);
    }
  }
  return { urls, subjects: await subjectUrls(elements) };
}

// the record of a request, which also becomes its history entry
const imageJob = (plan, promptText, modelId, count) => ({
  id: uid('job'), studio: 'image', createdAt: Date.now(), taskIds: [], ready: [],
  charId: plan.charId || '', newChar: plan.newChar || null, startHistId: plan.startHistId || '',
  entry: {
    modelKey: plan.model.key, modelId, modelName: plan.modelName,
    category: plan.category, mode: plan.mode, variations: count > 1 ? count : 1,
    prompt: promptText, endPrompt: plan.endPrompt || '',
    options: plan.options, extraJson: plan.extraJson,
    ...(plan.tag && { agentStep: plan.tag }), ...(plan.sheet && { sheet: plan.sheet }), ...(plan.filmPic && { filmPic: plan.filmPic })
  }
});

// `plan` is everything read from the composer at the moment Generate was pressed
async function runGenerationGroup(promptText, refObjs, plan, count = 1) {
  const m = plan.model;
  $('jobBanner').hidden = false;
  $('stageScroll').scrollTo({ top: 0, behavior: 'smooth' });
  $('jobStatusSub').textContent = `${plan.modelName}${count > 1 ? ` · ${count}× parallel` : ''}`;
  $('cancelPollBtn').hidden = false;
  state.pollingAbort = false;
  const start = Date.now();
  $('statusTimer').textContent = '0s';
  const timerId = setInterval(() => {
    $('statusTimer').textContent = `${Math.floor((Date.now() - start) / 1000)}s`;
  }, 1000);

  try {
    const files = await prepareImageFiles(plan, refObjs, text => { $('jobStatusText').textContent = text; });
    if (state.pollingAbort) throw new Error('Stopped before the task was created.');

    const payload = buildImageRequest(m, { ...plan, prompt: promptText, ...files });
    $('jobStatusText').textContent = count > 1
      ? `Launching ${count} parallel variations on ${payload.model}…`
      : `Creating task on ${payload.model}…`;

    const res = await runJob(imageJob(plan, promptText, payload.model, count), {
      body: payload,
      count,
      foreground: true,
      onTick: (stateName, done) => {
        $('jobStatusText').textContent = stateName === 'saving'
          ? 'Saving output image(s)…'
          : (count > 1 ? `Variations: ${done}/${count} done (${stateName})…` : `Generating (${stateName})…`);
      }
    });
    return { histEntry: res.entry, outputs: res.outputs, errors: res.errors };
  } finally {
    clearInterval(timerId);
    $('cancelPollBtn').hidden = true;
    $('jobBanner').hidden = true;
  }
}

