'use strict';
/* --- CLEAR CACHED VIDEO/AUDIO BLOBS (PRESERVES METADATA & TASK IDS) --- */
async function clearCachedVideoBlobs() {
  if (!confirm('Delete the Video & Audio copies kept inside the browser?\n\nFiles in your save folder are not touched. History, prompts and Task IDs are kept.')) return;
  if (!await filmReadFiles()) return toast('Nothing was deleted, because the list of files used in films could not be read.', 'warn', 6000);
  const blobs = await dbGetAll('blobs'), inFilms = filmFileIds();
  let freed = 0, left = 0;
  const removed = new Set();
  for (const b of blobs) {
    const t = mediaOf(b);
    if (b.blob && (t === 'video' || t === 'audio')) {
      if (inFilms.has(b.id)) { left++; continue; }
      freed += b.size || b.blob.size;
      removed.add(b.id);
      if (objUrlCache.has(b.id)) {
        URL.revokeObjectURL(objUrlCache.get(b.id));
        objUrlCache.delete(b.id);
      }
      await dbDel('blobs', b.id);
    }
  }
  for (const h of vidState.hist) {
    let changed = false;
    for (const o of (h.outputs || [])) {
      if (removed.has(o.blobId)) { o.blobId = null; o.cached = false; changed = true; }
    }
    if (changed) await dbPut('video_history', h);
  }
  await renderVidHistory();
  await updateStorageStats();
  toast(`Freed ${(freed / (1024 * 1024)).toFixed(2)} MB (${removed.size} browser copies cleared). History metadata preserved.${left ? ` ${left} file(s) stay, because a film uses them.` : ''}`, 'ok', 4500);
}

function bindVideoEvents() {
  document.querySelectorAll('[data-studio]').forEach(b => b.onclick = () => setActiveStudio(b.dataset.studio));
  document.querySelectorAll('[data-vmode]').forEach(b => b.onclick = () => setVidMode(b.dataset.vmode));

  $('vidOpenModelPickerBtn').onclick = openVidModelPicker;
  $('vidModelPickerClose').onclick = () => { $('vidModelPickerModal').hidden = true; };
  $('vidModelPickerModal').onclick = e => { if (e.target === $('vidModelPickerModal')) $('vidModelPickerModal').hidden = true; };
  $('vidModelSearchInput').addEventListener('input', renderVidModelPicker);

  $('vidTaskIdPicker').onchange = e => {
    if (e.target.value) $('vidTaskIdInput').value = e.target.value;
    validateVidLive();
  };
  $('vidTaskIdInput').addEventListener('input', validateVidLive);

  $('vidAddShotBtn').onclick = () => {
    vidState.shots.push({ duration: 3, prompt: '' });
    renderVidShots();
  };
  $('vidEnhanceShotsBtn').onclick = enhanceShots;
  $('vidCheckShotsBtn').onclick = checkShotsCrew;
  attachCrewCheck($('vidPrompt'), $('aiCheckVidPrompt'), 'video_main');
  $('vidShotList').addEventListener('input', () => markCrewStale($('vidShotSummary'), 'shots'));
  $('vidUndoShotsBtn').onclick = undoEnhanceShots;
  $('vidSyncShotsBtn').onclick = () => {
    const compiled = compileStoryboardText();
    if (!compiled) return toast('Enter at least one shot description first.', 'warn');
    $('vidPrompt').value = compiled;
    validateVidLive();
    toast('Compiled storyboard into Video Prompt!', 'ok');
  };

  $('vidSwapFramesBtn').onclick = async () => {
    const tmp = vidState.slots.firstFrame;
    vidState.slots.firstFrame = vidState.slots.lastFrame;
    vidState.slots.lastFrame = tmp;
    await renderVidSlots();
    toast('Swapped First Frame ↔ Last Frame.', 'ok');
  };

  attachEnhanceControls($('vidPrompt'), $('aiBtnVidPrompt'), $('aiUndoVidPrompt'), 'video_main');
  $('vidPrompt').addEventListener('input', validateVidLive);
  $('vidCustomId').addEventListener('input', validateVidLive);

  document.querySelectorAll('.vid-var-btn').forEach(b => b.onclick = () => setVidVariationCount(b.dataset.vvar));
  $('vidVarCount').oninput = () => setVidVariationCount($('vidVarCount').value);
  $('vidGo').onclick = () => runVideoGeneration();

  const stopVidPoll = () => { vidState.pollingAbort = true; stopForegroundJobs('video'); toast('Stopping. The task stays in the list so you can check it again.', 'warn'); };
  $('vidCancelPollBtn').onclick = stopVidPoll;
  $('vidBannerStopBtn').onclick = stopVidPoll;

  $('vidPreviewPayloadBtn').onclick = () => {
    const pre = $('vidPayloadPreview');
    try {
      const composer = vidComposer();
      const st = resolveVideo(getVidModel(), vidChosen(), vidState.slots, countsOf(composer));
      const dummy = {};
      for (const sDef of st.slots) {
        dummy[sDef.id] = (vidState.slots[sDef.id] || []).map((_, i) => `<${sDef.id}_url_${i + 1}>`);
      }
      composer.subjects = subjectPlaceholders(composer.subjects);
      composer.voices = voicePlaceholders(composer.voices);
      if (!composer.prompt && !st.shown.multi_shots && !getVidModel().noPrompt && vidState.vidMode === 'storyboard') composer.prompt = compileStoryboardText();
      const req = buildVidRequest(composer, dummy);
      pre.textContent = JSON.stringify({ endpoint: 'https://api.kie.ai/api/v1/jobs/createTask', method: 'POST', payload: req.body }, null, 2);
      pre.hidden = false;
    } catch (e) {
      pre.textContent = 'Extra JSON: ' + e.message;
      pre.hidden = false;
    }
  };

  $('vidHistSearch').addEventListener('input', e => { vidState.histSearch = e.target.value; $('vidHistory').dataset.shown = ''; renderVidHistory(); });
  $('vidHistFilters').querySelectorAll('[data-vfilter]').forEach(btn => {
    btn.onclick = () => {
      vidState.histFilter = btn.dataset.vfilter;
      $('vidHistory').dataset.shown = '';
      $('vidHistFilters').querySelectorAll('[data-vfilter]').forEach(b => b.classList.toggle('on', b === btn));
      renderVidHistory();
    };
  });
  $('vidDensityBtn').onclick = () => {
    vidState.compactGallery = !vidState.compactGallery;
    $('vidDensityBtn').textContent = vidState.compactGallery ? 'Comfortable' : 'Compact';
    renderVidHistory();
  };
  $('vidSelectAllBtn').onclick = () => {
    if (vidState.selectedHistIds.size === vidState.hist.length && vidState.hist.length > 0) vidState.selectedHistIds.clear();
    else vidState.hist.forEach(h => vidState.selectedHistIds.add(h.id));
    renderVidHistory();
  };
  $('vidZipSelectedBtn').onclick = () => {
    const picked = vidState.hist.filter(h => vidState.selectedHistIds.has(h.id));
    downloadHistoryAsZip(picked, `kie-videos-selected-${new Date().toISOString().slice(0,10)}.zip`).catch(e => toast(e.message, 'err'));
  };
  $('vidZipAllBtn').onclick = () => {
    downloadHistoryAsZip(vidState.hist, `kie-all-videos-${new Date().toISOString().slice(0,10)}.zip`).catch(e => toast(e.message, 'err'));
  };
  $('vidClearHistBtn').onclick = () => removeHistoryEntries('video', [...vidState.hist], 'Clear all video/audio history entries?');

  const closeVlb = () => {
    $('vlbVideo').pause();
    $('vlbAudio').pause();
    $('vidLightboxModal').hidden = true;
  };
  $('vlbCloseBtn').onclick = closeVlb;
  $('vidLightboxModal').onclick = e => { if (e.target === $('vidLightboxModal')) closeVlb(); };
  $('vlbPrevBtn').onclick = () => { if (vlbState.index > 0) { vlbState.index--; renderVidLightboxItem(); } };
  $('vlbNextBtn').onclick = () => { if (vlbState.index < vlbState.items.length - 1) { vlbState.index++; renderVidLightboxItem(); } };

  $('vlbCapCurrentBtn').onclick = () => captureFrameFromVideo('current');
  $('vlbCapLastBtn').onclick = () => captureFrameFromVideo('last');
  $('vlbUseCapFirstBtn').onclick = async () => {
    if (!vlbState.capturedFrame) return;
    closeVlb();
    await sendImageToVideoSlot({ blobId: vlbState.capturedFrame.blobId, remoteUrl: '', uploadedAt: 0, name: 'captured-frame.png' }, 'firstFrame');
  };
  $('vlbUseCapImgBtn').onclick = async () => {
    if (!vlbState.capturedFrame) return;
    closeVlb();
    state.refs.push({ blobId: vlbState.capturedFrame.blobId, remoteUrl: '', uploadedAt: 0, name: 'video-frame.png' });
    setActiveStudio('image');
    await renderRefs();
    toast('Added captured video frame to Image Studio references!', 'ok');
  };
  $('vlbDlCapBtn').onclick = () => {
    if (!vlbState.capturedFrame) return;
    triggerDownloadBlob(vlbState.capturedFrame.blob, `captured-frame-${Date.now()}.png`);
  };

  $('assetPickerClose').onclick = () => { $('assetPickerModal').hidden = true; };
  $('assetPickerModal').onclick = e => { if (e.target === $('assetPickerModal')) $('assetPickerModal').hidden = true; };
  $('assetPickerTabs').querySelectorAll('[data-atab]').forEach(btn => {
    btn.onclick = () => {
      assetPickerTab = btn.dataset.atab;
      $('assetPickerTabs').querySelectorAll('[data-atab]').forEach(b => b.classList.toggle('on', b === btn));
      renderAssetPicker();
    };
  });
  $('assetPickerSearch').addEventListener('input', renderAssetPicker);

  $('autoCacheVideoToggle').checked = getAutoCacheVideo();
  $('autoCacheVideoToggle').onchange = e => {
    setAutoCacheVideo(e.target.checked);
    toast(e.target.checked ? 'Generated videos are saved on this device: ON' : 'Videos are no longer saved (Kie links expire after 14 days).', 'ok');
  };
  $('clearVideoBlobsBtn').onclick = () => clearCachedVideoBlobs().catch(e => toast(e.message, 'err'));

  $('vidPickerResultCount').textContent = `${VIDEO_MODELS.length} models`;
  $('vidEmptyDesc').innerHTML = `Choose from ${VIDEO_MODELS.length} active Kie.ai Video, Avatar, Upscale &amp; voice, music and audio models (<span class="kbd">⌘K</span>), upload media or pull images directly from Image Studio &amp; Saved Characters, and press <span class="kbd">⌘↵</span>.`;

  bindOmniEvents();

  renderVidActiveModelCard();
  renderVidTaskIdBlock();
  renderVidSubjects();
  renderOmniBlock();
  renderVidSlots();
  renderVidModelOptions();
  updateVidGoLabel();
  const savedStudio = (() => { try { return localStorage.getItem('kie_active_studio'); } catch { return 'image'; } })();
  setActiveStudio(savedStudio);
}

(async function init() {
  renderActiveModelCard();
  renderImageSubjects();
  renderModelOptions();
  bindEvents();
  bindVideoEvents();
  bindFolderEvents();
  bindDraftEvents();
  setMode('simple');
  draftRestore();
  try {
    db = await openDB();
    await migrateLegacyLocalStorage();
    await loadFolder();
    await reloadDataFromDB();
    await draftCheckFiles();
    navigator.storage?.persist?.().catch(() => {});   // ask the browser not to clear it when space runs low
    if (folderState.ready) await folderConnected();
    paintFolderUi();
    resumePendingJobs();
  } catch (err) {
    $('storageStats').textContent = 'IndexedDB unavailable: ' + (err?.message || err);
    toast('Storage warning: ' + (err?.message || err), 'err');
    paintFolderUi();
    await draftCheckFiles();
  }
})();
