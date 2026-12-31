'use strict';
/* =========================
   17. EVENTS, SHORTCUTS & INIT
   ========================= */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
}

async function reloadDataFromDB() {
  state.chars = (await dbGetAll('characters')).sort((a,b) => (b.createdAt||0) - (a.createdAt||0));
  state.hist  = (await dbGetAll('history')).sort((a,b) => (b.createdAt||0) - (a.createdAt||0));
  if (db.objectStoreNames.contains('video_history')) {
    vidState.hist = (await dbGetAll('video_history')).sort((a,b) => (b.createdAt||0) - (a.createdAt||0));
  }
  await renderCharManagePanel({ keepText: true });
  await renderSceneCharPicker();
  await renderHistory();
  await renderVidHistory();
  refreshVidTaskIdPicker();
  // the saved characters and the Gemini thumbnails are readable only now
  renderImageSubjects();
  renderVidSubjects();
  renderOmniBlock();
  await updateStorageStats();
  state.dataRead = true;
  if (typeof filmDataRead === 'function') filmDataRead();   // its file may still be loading
}

function setVariationCount(n) {
  const v = Math.max(1, Math.min(8, parseInt(n, 10) || 1));
  $('varCount').value = v;
  document.querySelectorAll('.var-seg-btn:not(.vid-var-btn)').forEach(b => b.classList.toggle('on', Number(b.dataset.var) === v));
  $('goLabel').textContent = uploadsInFlight ? 'Uploading…' : (v > 1 ? `Generate ${v}×` : 'Generate');
  sheetPaintFooter();
}

async function fetchCredits() {
  if (!getKey()) {
    toast('Save your Kie.ai API key first.', 'err');
    openSettingsModal('key');
    return;
  }
  $('creditVal').textContent = '…';
  try {
    const c = await api('https://api.kie.ai/api/v1/chat/credit');
    $('creditVal').textContent = `${c} cr`;
    $('creditOut').textContent = `Balance: ${c} credits`;
    toast(`Credits remaining: ${c}`, 'ok');
  } catch (e) {
    $('creditVal').textContent = 'Credits';
    toast(e.message, 'err');
  }
}

/* What the Generate button does. Returns { entry } or { error }, which a running agent plan reads.
   `tag` marks the history entry as the result of a plan step. */
async function runImageGeneration({ tag = '' } = {}) {
  if (uploadsInFlight || imageRunning) return { error: 'An upload or another generation is still running.' };
  const refuse = (message, duration) => { toast(message, 'err', duration); return { error: message }; };
  const m = getModel();
  const customId = $('customId').value.trim();
  const noPrompt = !!m.noPrompt && !customId;
  const rawPrompt = noPrompt ? '' : $('prompt').value.trim();
  if (!getKey()) {
    openSettingsModal('key');
    return refuse('Save your Kie.ai API key first.');
  }
  if (m.promptRequired !== false && !rawPrompt && !customId) {
    $('prompt').focus();
    return refuse('Write a prompt first.');
  }
  const warns = validateLive().filter(w => !w.startsWith('Note:'));
  if (warns.length) return refuse(warns[0]);

  // everything is read now, before the first await
  let extra;
  try { extra = readExtra('extra'); } catch (e) { return refuse('Extra input JSON: ' + e.message); }
  const count = Math.max(1, Math.min(8, parseInt($('varCount').value, 10) || 1));
  setVariationCount(count);
  const takesRefs = m.maxRefs > 0 || !!customId;

  const refQueue = [];
  let prefix = '';
  let charId = '';

  if (state.mode === 'character') {
    const ch = state.chars.find(c => c.id === state.activeCharId);
    if (ch) {
      charId = ch.id;
      if (charNotes(ch)) prefix += `Keep this character identical (${ch.name}: ${charNotes(ch)}). `;
      for (const r of ch.refs) refQueue.push({ ref: r, onPersist: () => dbPut('characters', ch) });
    }
  } else if (state.mode === 'scene') {
    const picked = state.chars.filter(c => state.selectedSceneChars.has(c.id));
    if (picked.length) {
      const descParts = picked.map(c => charNotes(c) ? `${c.name} (${charNotes(c)})` : c.name);
      prefix += `Maintain exact appearance of these characters from the reference images: ${descParts.join('; ')}. `;
      for (const ch of picked) {
        for (const r of ch.refs) refQueue.push({ ref: r, onPersist: () => dbPut('characters', ch) });
      }
    }
  }
  for (const r of state.refs) refQueue.push({ ref: r, onPersist: null });
  if (noPrompt) prefix = '';
  if (!takesRefs) refQueue.length = 0;

  const endPrompt = state.mode === 'scene' && !noPrompt ? $('endPrompt').value.trim() : '';
  const takesStartFrame = takesRefs && !m.categories.includes('upscale') && !m.categories.includes('layers');
  const endText = prefix + 'Same scene, lighting, and style as the last reference image. ' + endPrompt;
  if (!customId && m.maxPrompt) {
    if (prefix.length + rawPrompt.length > m.maxPrompt)
      return refuse(`With the character notes the prompt is ${prefix.length + rawPrompt.length} characters; ${m.name} allows ${m.maxPrompt}.`, 6000);
    if (endPrompt && takesStartFrame && endText.length > m.maxPrompt)
      return refuse(`The end frame prompt is ${endText.length} characters with the added notes; ${m.name} allows ${m.maxPrompt}.`, 6000);
  }

  // a new sheet travels with the job, so a result collected after a reload still has a place to go
  let newChar = null;
  if (state.mode === 'character' && !charId) {
    newChar = {
      id: uid('char'),
      name: $('charName').value.trim() || ('Character ' + (state.chars.length + 1)),
      desc: $('charDesc').value.trim() || rawPrompt
    };
    charId = newChar.id;
  }

  const plan = {
    model: m, modelName: m.name, category: state.category, mode: state.mode,
    chosen: { ...chosenOf() }, options: collectOptions(),
    extra, extraJson: $('extra').value.trim(),
    customId, customRefField: $('customRefField').value.trim(),
    subjects: imageSubjects(m).map(s => ({ ...s, images: [...s.images] })),
    charId, newChar, endPrompt,
    filmPic: !tag && state.mode === 'scene' ? state.filmShot : null,
    tag: tag || agentTakeTag('image', m.key)
  };

  imageRunning = true;
  syncGoButtons();
  try {
    const res1 = await runGenerationGroup(prefix + rawPrompt, refQueue, plan, count);

    if (endPrompt && res1.outputs.length) {
      if (!takesStartFrame) {
        toast(`End frame not generated: ${m.name} cannot take the start frame as a reference.`, 'warn', 6000);
      } else {
        const first = res1.outputs[0];
        const startRef = { ref: { blobId: first.blobId, remoteUrl: first.url, uploadedAt: Date.now(), name: 'start-frame.png' }, onPersist: null };
        // the start frame must fit inside the model's limit, so it takes the place of the last extra reference
        const max = (m.singleRef ? 1 : m.maxRefs) - plan.subjects.length;   // elements take places too
        if (!customId && max < 1) {
          toast(`End frame not generated: with ${plan.subjects.length} elements, ${m.name} has no place left for the start frame.`, 'warn', 6000);
        } else {
          const endQueue = !customId && refQueue.length + 1 > max ? [...refQueue.slice(0, max - 1), startRef] : [...refQueue, startRef];
          await runGenerationGroup(endText, endQueue,
            { ...plan, modelName: m.name + ' (End Frame)', charId: '', newChar: null, endPrompt: '', startHistId: res1.histEntry.id, tag: '', filmPic: null }, 1);
        }
      }
    }

    const anyUncached = res1.outputs.some(o => !o.cached);
    const errNote = res1.errors.length ? ` (${res1.errors.length} failed: ${res1.errors[0]})` : '';
    toast(
      anyUncached
        ? `Done! Saved ${res1.outputs.length} output(s)${errNote} (URL fallback used).`
        : `Done! Saved ${res1.outputs.length} image(s) on this device${errNote}.`,
      res1.errors.length ? 'warn' : 'ok',
      4200
    );
    return { entry: res1.histEntry };
  } catch (err) {
    toast(err.message, 'err', 6500);
    return { error: err.message };
  } finally {
    imageRunning = false;
    syncGoButtons();
  }
}

function bindEvents() {
  // Theme toggle
  const savedTheme = (() => { try { return localStorage.getItem('kie_theme'); } catch { return null; } })();
  applyTheme(savedTheme || 'dark');
  $('themeToggleBtn').onclick = () => {
    const cur = document.documentElement.getAttribute('data-theme');
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  };

  // Topbar & Settings
  updateKeyIndicators();
  $('creditBtn').onclick = fetchCredits;
  $('credit').onclick = fetchCredits;
  $('openSettingsBtn').onclick = () => openSettingsModal();
  $('settingsCloseBtn').onclick = () => { $('settingsModal').hidden = true; };
  $('settingsModal').onclick = e => { if (e.target === $('settingsModal')) $('settingsModal').hidden = true; };

  $('toggleKieVis').onclick = () => {
    const show = $('key').type === 'password';
    $('key').type = show ? 'text' : 'password';
    $('toggleKieVis').textContent = show ? 'Hide' : 'Show';
  };
  $('toggleAntVis').onclick = () => {
    const show = $('anthropicKey').type === 'password';
    $('anthropicKey').type = show ? 'text' : 'password';
    $('toggleAntVis').textContent = show ? 'Hide' : 'Show';
  };
  $('saveKey').onclick = () => {
    setKey($('key').value.trim());
    updateKeyIndicators();
    toast('Kie.ai API key saved locally.', 'ok');
  };
  bindClaudeSelects($('enhanceModel'), $('enhanceEffort'), 'enhance');
  $('saveAnthropicKey').onclick = () => {
    setAnthropicKey($('anthropicKey').value.trim());
    updateKeyIndicators();
    toast('Anthropic API key saved locally.', 'ok');
  };

  $('exportBtn').onclick = () => exportBackup().catch(e => toast(e.message, 'err'));
  $('importFile').onchange = async e => {
    const f = e.target.files[0];
    if (f) await importBackup(f).catch(err => toast(err.message, 'err'));
    e.target.value = '';
  };

  // Model Picker
  $('openModelPickerBtn').onclick = openModelPicker;
  $('modelPickerClose').onclick = () => { $('modelPickerModal').hidden = true; };
  $('modelPickerModal').onclick = e => { if (e.target === $('modelPickerModal')) $('modelPickerModal').hidden = true; };
  $('modelSearchInput').addEventListener('input', renderModelPicker);

  // Lightbox
  $('lbCloseBtn').onclick = () => { $('lightboxModal').hidden = true; };
  $('lightboxModal').onclick = e => { if (e.target === $('lightboxModal')) $('lightboxModal').hidden = true; };
  $('lbPrevBtn').onclick = () => { if (lbState.index > 0) { lbState.index--; renderLightboxItem(); } };
  $('lbNextBtn').onclick = () => { if (lbState.index < lbState.items.length - 1) { lbState.index++; renderLightboxItem(); } };

  // Character Picker Modal
  $('charPickerClose').onclick = () => { $('charPickerModal').hidden = true; };
  $('charPickerModal').onclick = e => { if (e.target === $('charPickerModal')) $('charPickerModal').hidden = true; };
  $('quickCharCreateBtn').onclick = async () => {
    const name = $('quickCharName').value.trim();
    if (!name) return toast('Enter a character name first.', 'err');
    const ch = {
      id: uid('char'),
      name,
      desc: '',
      refs: state.pendingCharImage ? [{ ...state.pendingCharImage }] : [],
      createdAt: Date.now()
    };
    state.chars.unshift(ch);
    await dbPut('characters', ch);
    if (state.mode === 'character') { state.activeCharId = ch.id; await renderCharManagePanel(); }
    if (state.mode === 'scene') await renderSceneCharPicker();
    await updateStorageStats();
    $('charPickerModal').hidden = true;
    toast(`Created "${ch.name}" and attached image.`, 'ok');
  };

  // Prompt Enhancers
  attachEnhanceControls($('prompt'), $('aiBtnPrompt'), $('aiUndoPrompt'), 'main');
  attachEnhanceControls($('endPrompt'), $('aiBtnEndPrompt'), $('aiUndoEndPrompt'), 'end_frame');
  attachEnhanceControls($('charDesc'), $('aiBtnCharDesc'), $('aiUndoCharDesc'), 'appearance');
  attachCrewCheck($('prompt'), $('aiCheckPrompt'), 'main');
  attachCrewCheck($('endPrompt'), $('aiCheckEndPrompt'), 'end_frame');
  $('charLookResetBtn').onclick = resetCharLook;

  // Workspace Mode Switcher
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => setMode(b.dataset.mode));
  $('filmShotClear').onclick = () => setFilmShot(null);

  // Variations Segmented Controls
  document.querySelectorAll('.var-seg-btn').forEach(b => {
    b.onclick = () => setVariationCount(b.dataset.var);
  });
  $('varCount').oninput = () => setVariationCount($('varCount').value);

  // Character Management
  $('charManageSelect').onchange = e => {
    state.activeCharId = e.target.value;
    renderCharManagePanel();
    validateLive();
  };
  $('newCharBtn').onclick = () => {
    state.activeCharId = '';
    renderCharManagePanel();
    $('charName').focus();
  };
  $('saveCharMetaBtn').onclick = async () => {
    const name = $('charName').value.trim();
    if (!name) return toast('Enter a character name first.', 'err');
    const desc = $('charDesc').value.trim();
    let ch = state.chars.find(c => c.id === state.activeCharId);
    if (!ch) {
      ch = { id: uid('char'), name, desc, refs: [], createdAt: Date.now() };
      state.chars.unshift(ch);
      state.activeCharId = ch.id;
    } else {
      ch.name = name;
      ch.desc = desc;
    }
    await dbPut('characters', ch);
    await renderCharManagePanel();
    await updateStorageStats();
    toast(ch.look ? `Saved "${ch.name}". The current look is still used instead of these notes; press Original look to use the notes.` : `Saved character "${ch.name}".`, 'ok', ch.look ? 6000 : 3600);
  };
  $('delCharBtn').onclick = async () => {
    if (!state.activeCharId || !confirm('Delete this character?')) return;
    await dbDel('characters', state.activeCharId);
    state.selectedSceneChars.delete(state.activeCharId);
    state.chars = state.chars.filter(c => c.id !== state.activeCharId);
    state.activeCharId = '';
    await renderCharManagePanel();
    await updateStorageStats();
    toast('Character deleted.');
  };

  $('charRefUpload').onchange = async e => {
    const picked = [...e.target.files];
    e.target.value = '';
    await whileUploading(async () => {
      try {
        let ch = state.chars.find(c => c.id === state.activeCharId);
        if (!ch) {
          const name = $('charName').value.trim() || ('Character ' + (state.chars.length + 1));
          ch = { id: uid('char'), name, desc: $('charDesc').value.trim(), refs: [], createdAt: Date.now() };
          state.chars.unshift(ch);
          state.activeCharId = ch.id;
        }
        for (const f of picked) {
          const blobId = await saveBlob(f, '', { label: f.name });
          let remoteUrl = '', uploadedAt = 0;
          if (getKey()) {
            try {
              remoteUrl = await uploadBlobToKie(f, f.name);
              uploadedAt = Date.now();
            } catch (err) {
              toast(`${f.name}: upload failed (${err.message}). It is uploaded again when you generate.`, 'warn', 6000);
            }
          }
          ch.refs.push({ blobId, remoteUrl, uploadedAt, name: f.name });
        }
        await dbPut('characters', ch);
        await renderCharManagePanel();
        await updateStorageStats();
        validateLive();
        toast(`Added reference(s) to "${ch.name}".`, 'ok');
      } catch (err) { toast(err.message, 'err'); }
    });
  };

  // Reference Upload + Drag & Drop + Clipboard Paste
  $('files').onchange = async e => {
    await addFilesToRefs(e.target.files);
    e.target.value = '';
  };

  const dz = $('refDropzone');
  ['dragenter', 'dragover'].forEach(evt => dz.addEventListener(evt, e => {
    e.preventDefault();
    dz.classList.add('dragover');
  }));
  ['dragleave', 'drop'].forEach(evt => dz.addEventListener(evt, e => {
    e.preventDefault();
    dz.classList.remove('dragover');
  }));
  dz.addEventListener('drop', async e => {
    if (e.dataTransfer?.files?.length) await addFilesToRefs(e.dataTransfer.files);
  });

  document.addEventListener('paste', async e => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files = [];
    for (const it of items) {
      if (it.type && it.type.startsWith('image/')) {
        const f = it.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length && $('maskModal').hidden && vidState.activeStudio !== 'film') {
      e.preventDefault();
      if (vidState.activeStudio === 'video') {
        const m = getVidModel();
        const imgSlot = resolveVideo(m, vidChosen(), vidState.slots).slots.find(s => s.media === 'image');
        if (imgSlot) await addFilesToVidSlot(imgSlot.id, files, 'image');
        else toast(`${m.name} has no image input slot.`, 'warn');
      } else {
        await addFilesToRefs(files);
      }
    }
  });

  $('clearRefsBtn').onclick = () => { state.refs = []; renderRefs(); };
  $('prompt').addEventListener('input', validateLive);
  $('customId').addEventListener('input', validateLive);
  $('customRefField').addEventListener('input', validateLive);

  const stopPolling = () => { state.pollingAbort = true; stopForegroundJobs('image'); toast('Stopping. The task stays in the list so you can check it again.', 'warn'); };
  $('cancelPollBtn').onclick = stopPolling;
  $('bannerStopBtn').onclick = stopPolling;

  $('previewPayloadBtn').onclick = () => {
    const pre = $('payloadPreview');
    try {
      if (sheetOn()) {
        pre.textContent = JSON.stringify(sheetPreview(), null, 2);
        pre.hidden = false;
        return;
      }
      const dummyRefs = Array.from({ length: getCombinedRefCount() }, (_, i) => `<ref_url_${i+1}>`);
      const p = buildTaskPayload($('prompt').disabled ? '' : $('prompt').value.trim(), dummyRefs);
      pre.textContent = JSON.stringify(p, null, 2);
      pre.hidden = false;
    } catch (e) {
      pre.textContent = (sheetOn() ? '' : 'Extra input JSON: ') + e.message;
      pre.hidden = false;
    }
  };

  // Gallery Search, Filters & Bulk Actions
  $('histSearch').addEventListener('input', e => {
    state.histSearch = e.target.value;
    $('history').dataset.shown = '';
    renderHistory();
  });
  $('histFilters').querySelectorAll('[data-filter]').forEach(btn => {
    btn.onclick = () => {
      state.histFilter = btn.dataset.filter;
      $('history').dataset.shown = '';
      $('histFilters').querySelectorAll('[data-filter]').forEach(b => b.classList.toggle('on', b === btn));
      renderHistory();
    };
  });
  $('densityBtn').onclick = () => {
    state.compactGallery = !state.compactGallery;
    $('densityBtn').textContent = state.compactGallery ? 'Comfortable' : 'Compact';
    renderHistory();
  };

  $('selectAllHistBtn').onclick = () => {
    if (state.selectedHistIds.size === state.hist.length && state.hist.length > 0) {
      state.selectedHistIds.clear();
    } else {
      state.hist.forEach(h => state.selectedHistIds.add(h.id));
    }
    renderHistory();
  };
  $('zipSelectedBtn').onclick = () => {
    const picked = state.hist.filter(h => state.selectedHistIds.has(h.id));
    downloadHistoryAsZip(picked, `kie-selected-${new Date().toISOString().slice(0,10)}.zip`).catch(e => toast(e.message, 'err'));
  };
  $('zipAllBtn').onclick = () => {
    downloadHistoryAsZip(state.hist, `kie-all-history-${new Date().toISOString().slice(0,10)}.zip`).catch(e => toast(e.message, 'err'));
  };
  $('clearHistBtn').onclick = () => removeHistoryEntries('image', [...state.hist], 'Clear all history entries?');

  // Generate Action
  $('go').onclick = () => sheetOn() ? sheetRun() : runImageGeneration();

  // Global Keyboard Shortcuts (Unified Image + Video Studio)
  document.addEventListener('keydown', e => {
    const mod = e.metaKey || e.ctrlKey;
    // in the Film tab they would open or start something of a studio that is not on the screen
    if (mod && vidState.activeStudio === 'film' && (e.key.toLowerCase() === 'k' || e.key === 'Enter')) return;
    if (mod && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (vidState.activeStudio === 'video') {
        if ($('vidModelPickerModal').hidden) openVidModelPicker();
        else $('vidModelPickerModal').hidden = true;
      } else {
        if ($('modelPickerModal').hidden) openModelPicker();
        else $('modelPickerModal').hidden = true;
      }
      return;
    }
    if (mod && e.key === 'Enter') {
      const noModal = $('modelPickerModal').hidden && $('vidModelPickerModal').hidden && $('lightboxModal').hidden && $('vidLightboxModal').hidden && $('assetPickerModal').hidden && $('settingsModal').hidden && $('maskModal').hidden && $('layerModal').hidden && $('deleteModal').hidden && $('omniModal').hidden;
      if (noModal) {
        e.preventDefault();
        if (vidState.activeStudio === 'video') {
          if (!$('vidGo').disabled) $('vidGo').click();
        } else {
          if (!$('go').disabled) $('go').click();
        }
      }
      return;
    }
    if (e.key === 'Escape') {
      if (!$('deleteModal').hidden) { $('delCancel').click(); return; }
      if (!$('omniModal').hidden) { $('omniModal').hidden = true; return; }
      if (!$('assetPickerModal').hidden) { $('assetPickerModal').hidden = true; return; }
      if (!$('charPickerModal').hidden) { $('charPickerModal').hidden = true; return; }
      if (!$('vidLightboxModal').hidden) { $('vlbVideo').pause(); $('vlbAudio').pause(); $('vidLightboxModal').hidden = true; return; }
      if (!$('lightboxModal').hidden) { $('lightboxModal').hidden = true; return; }
      if (!$('vidModelPickerModal').hidden) { $('vidModelPickerModal').hidden = true; return; }
      if (!$('modelPickerModal').hidden) { $('modelPickerModal').hidden = true; return; }
      if (!$('settingsModal').hidden) { $('settingsModal').hidden = true; return; }
      if (!$('maskModal').hidden) { $('maskModal').hidden = true; return; }
      if (!$('layerModal').hidden) { $('layerModal').hidden = true; return; }
    }
    // the arrows move the text cursor while a crew fix is being edited
    if (!$('vidLightboxModal').hidden && $('assetPickerModal').hidden && !e.target.matches?.('textarea, input')) {
      if (e.key === 'ArrowLeft' && vlbState.index > 0) { vlbState.index--; renderVidLightboxItem(); }
      if (e.key === 'ArrowRight' && vlbState.index < vlbState.items.length - 1) { vlbState.index++; renderVidLightboxItem(); }
    }
    if (!$('lightboxModal').hidden && $('charPickerModal').hidden) {
      if (e.key === 'ArrowLeft' && lbState.index > 0) { lbState.index--; renderLightboxItem(); }
      if (e.key === 'ArrowRight' && lbState.index < lbState.items.length - 1) { lbState.index++; renderLightboxItem(); }
    }
    if (!$('maskModal').hidden) {
      if (e.key === '[') {
        $('maskSize').value = Math.max(6, Number($('maskSize').value) - 8);
        $('maskSizeVal').textContent = $('maskSize').value;
      } else if (e.key === ']') {
        $('maskSize').value = Math.min(140, Number($('maskSize').value) + 8);
        $('maskSizeVal').textContent = $('maskSize').value;
      } else if (e.key.toLowerCase() === 'b') {
        maskState.tool = 'brush'; updateMaskToolUI();
      } else if (e.key.toLowerCase() === 'e') {
        maskState.tool = 'erase'; updateMaskToolUI();
      } else if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault(); $('maskUndoBtn').click();
      }
    }
  });

  bindMaskEditorEvents();
  bindLayerInspectorEvents();
  bindSheetEvents();
}


