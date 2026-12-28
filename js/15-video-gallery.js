'use strict';
/* --- VIDEO GALLERY & ZIP --- */
function getFilteredVidHistory() {
  const q = vidState.histSearch.trim().toLowerCase();
  return vidState.hist.filter(h => {
    if (vidState.histFilter === 'video' && h.outputType === 'audio') return false;
    if (vidState.histFilter === 'audio' && h.outputType !== 'audio') return false;
    if (vidState.histFilter === 'extendable') {
      const m = VIDEO_MODELS.find(x => x.key === h.modelKey);
      if (!h.taskId || !(m && m.extendTarget && chainTarget(h, m.extendTarget))) return false;
    }
    if (vidState.histFilter === 'cached' && !(h.outputs || []).some(o => o.cached)) return false;
    if (q) {
      const hay = `${h.prompt || ''} ${h.modelName || ''} ${h.modelId || ''} ${h.taskId || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function updateVidBulkButtons() {
  const n = vidState.selectedHistIds.size;
  $('vidZipSelectedBtn').hidden = n === 0;
  $('vidZipSelectedBtn').textContent = `ZIP Selected (${n})`;
  $('vidSelectAllBtn').textContent = (n > 0 && n === vidState.hist.length) ? 'Deselect All' : 'Select All';
}

async function downloadSingleVidOutput(h, o, idx) {
  const blob = await resolveOutputBlob(o);
  const stamp = new Date(h.createdAt || Date.now()).toISOString().replace(/[:T]/g, '-').slice(0, 16);
  const slug = (h.modelKey || 'vid').replace(/[^a-z0-9_-]/gi, '');
  if (blob) {
    const media = o.mediaType || h.outputType;
    const fallback = media === 'audio' ? 'wav' : media === 'image' ? 'jpg' : 'mp4';
    const ext = inferExt(blob.type, o.url) || fallback;
    const what = o.role === 'lastFrame' ? 'last-frame' : o.label || idx + 1;
    triggerDownloadBlob(blob, `${slug}-${stamp}-${what}.${ext}`);
  } else if (o.url) {
    window.open(o.url, '_blank', 'noopener');
    toast('Opened media in new tab (CORS prevented direct download).', 'warn');
  }
}

async function playVideo(poster, o) {
  const src = (await getBlobObjectUrl(o.blobId)) || o.url;
  if (!src) return toast('This file is not available. Allow access to the save folder.', 'warn');
  const video = document.createElement('video');
  video.controls = true;
  video.autoplay = true;
  video.playsInline = true;
  video.src = src;
  poster.replaceWith(video);
}

// what Seed Audio calls the tracks it splits
const TRACK_NAMES = { speaker: 'Speech / vocals', sfx: 'Sound effects', bgm: 'Music' };
const trackTitle = (o, idx, total) => TRACK_NAMES[o.label] || o.label || `Audio Output ${total > 1 ? '#' + (idx + 1) : ''}`;

// the extra last-frame image some models return, with a button to continue from it
function lastFrameTile(h, o, idx) {
  const tile = document.createElement('div');
  tile.className = 'vid-media-tile';
  tile.innerHTML = `
    <img class="vid-still" alt="Last frame">
    <div class="row-between" style="padding:5px 8px;background:var(--surface)">
      <span class="muted mono" style="font-size:10.5px">Last frame</span>
      <div class="row" style="gap:4px">
        <button type="button" class="btn-soft btn-xs use-frame-btn">Use as First Frame</button>
        ${!o.cached ? '<button type="button" class="btn-xs cache-btn">Cache</button>' : ''}
        <button type="button" class="btn-xs dl-btn" title="Download">↓</button>
      </div>
    </div>`;
  lazyImage(tile.querySelector('img'), o.blobId, o.url);
  tile.querySelector('.use-frame-btn').onclick = () => sendImageToVideoSlot({ blobId: o.blobId, remoteUrl: o.url, uploadedAt: h.createdAt, name: 'last-frame.jpg' }, 'firstFrame');
  tile.querySelector('.dl-btn').onclick = () => downloadSingleVidOutput(h, o, idx);
  const cacheBtn = tile.querySelector('.cache-btn');
  if (cacheBtn) cacheBtn.onclick = () => manualCacheOutput(h, idx);
  return tile;
}

function buildVidCard(h) {
  const isSel = vidState.selectedHistIds.has(h.id);
  const card = document.createElement('article');
  card.className = 'hist-card' + (isSel ? ' selected' : '');
  const allCached = (h.outputs || []).length > 0 && (h.outputs || []).every(o => o.cached);

  const head = document.createElement('div');
  head.className = 'hist-head';
  head.innerHTML = `
    <label class="hist-head-left">
      <input type="checkbox" class="vhist-sel" ${isSel ? 'checked' : ''}>
      <span class="hist-model" title="${esc(h.modelName || h.modelId)}">${esc(h.modelName || h.modelId)}</span>
    </label>
    <div class="row" style="gap:4px;flex-shrink:0">
      ${h.taskId ? `<button type="button" class="task-id-chip copy-tid" title="Click to copy Task ID: ${esc(h.taskId)}">${esc(h.taskId.slice(0, 10))}…</button>` : ''}
      <span class="pill ${allCached ? 'ok' : 'warn'}">${allCached ? 'Local' : '14d URL'}</span>
    </div>`;

  head.querySelector('.vhist-sel').onchange = e => {
    if (e.target.checked) vidState.selectedHistIds.add(h.id);
    else vidState.selectedHistIds.delete(h.id);
    card.classList.toggle('selected', e.target.checked);
    updateVidBulkButtons();
  };
  const tidBtn = head.querySelector('.copy-tid');
  if (tidBtn) tidBtn.onclick = async e => {
    e.preventDefault();
    try { await navigator.clipboard.writeText(h.taskId); toast('Copied Task ID!', 'ok'); } catch {}
  };

  const mediaBox = document.createElement('div');
  mediaBox.className = 'vid-media-box';
  const outs = h.outputs || [];
  for (let idx = 0; idx < outs.length; idx++) {
    const o = outs[idx];
    if (o.mediaType === 'image') {
      mediaBox.append(lastFrameTile(h, o, idx));
      continue;
    }
    const isAudio = (o.mediaType || h.outputType) === 'audio';
    const tile = document.createElement('div');
    if (isAudio) {
      tile.className = 'vid-audio-tile';
      tile.innerHTML = `
        <div class="row-between">
          <span style="font-size:12px;font-weight:600">🔊 ${esc(trackTitle(o, idx, outs.length))}</span>
          <div class="row" style="gap:4px">
            <button type="button" class="btn-xs inspect-btn">Inspect</button>
            <button type="button" class="btn-xs dl-btn">↓</button>
          </div>
        </div>
        <audio controls preload="none"></audio>`;
    } else {
      tile.className = 'vid-media-tile';
      tile.innerHTML = `
        <button type="button" class="vid-poster" aria-label="Play video"><img alt=""><span class="vid-play">▶</span></button>
        <div class="row-between" style="padding:5px 8px;background:var(--surface)">
          <span class="muted mono" style="font-size:10.5px">${o.size ? formatBytes(o.size) : (outs.length > 1 ? `Clip ${idx+1}` : 'MP4')}</span>
          <div class="row" style="gap:4px">
            <button type="button" class="btn-soft btn-xs inspect-btn">Inspect &amp; Chain</button>
            ${!o.cached ? '<button type="button" class="btn-xs cache-btn">Cache</button>' : ''}
            <button type="button" class="btn-xs dl-btn" title="Download">↓</button>
          </div>
        </div>`;
    }
    if (isAudio) {
      const audio = tile.querySelector('audio');
      whenVisible(tile, async () => { const src = (await getBlobObjectUrl(o.blobId)) || o.url; if (src) audio.src = src; });
    } else {
      // the player is made only when asked for
      const poster = tile.querySelector('.vid-poster');
      lazyPoster(poster, o.blobId);
      poster.onclick = () => playVideo(poster, o);
    }
    tile.querySelector('.inspect-btn').onclick = () => openVidLightbox(h, idx);
    tile.querySelector('.dl-btn').onclick = () => downloadSingleVidOutput(h, o, idx);
    const cacheBtn = tile.querySelector('.cache-btn');
    if (cacheBtn) cacheBtn.onclick = () => manualCacheOutput(h, idx);
    mediaBox.append(tile);
  }

  const body = document.createElement('div');
  body.className = 'hist-body';
  const promptEl = document.createElement('div');
  promptEl.className = 'hist-prompt';
  promptEl.textContent = h.prompt || '(No prompt)';
  promptEl.onclick = () => openVidLightbox(h, 0);

  const foot = document.createElement('div');
  foot.className = 'hist-foot';
  foot.innerHTML = `
    <span class="hist-time">${formatShortTime(h.createdAt)}</span>
    <div class="row" style="gap:5px">
      <button type="button" class="btn-soft btn-xs rerun-btn">Re-run</button>
      <button type="button" class="btn-danger btn-xs del-btn">Del</button>
    </div>`;
  foot.querySelector('.rerun-btn').onclick = () => loadVidHistoryIntoComposer(h);
  foot.querySelector('.del-btn').onclick = () => removeHistoryEntries('video', [h]);

  body.append(promptEl, foot);
  card.append(head, mediaBox, body);
  return card;
}

async function renderVidHistory() {
  $('vidHistCount').textContent = vidState.hist.length;
  updateVidBulkButtons();
  const grid = $('vidHistory');
  grid.className = 'gallery-grid' + (vidState.compactGallery ? ' compact' : '');

  const items = getFilteredVidHistory();
  const cards = pendingCards('video');
  $('vidEmptyStage').hidden = items.length + cards.length > 0;
  if (!items.length && !cards.length) {
    grid.replaceChildren();
    $('vidEmptyTitle').textContent = vidState.hist.length ? 'No matching videos / audio' : 'Ready for Video & Audio';
    return;
  }
  renderPaged(grid, cards, items, buildVidCard);
}

// the model that can carry on from this result, or null
function chainTarget(h, key) {
  const model = VIDEO_MODELS.find(x => x.key === key);
  if (!model) return null;
  if (model.needsTaskId && !(h.taskId && (!model.sources || model.sources(h)))) return null;
  return model;
}

function loadVidHistoryIntoComposer(h) {
  if (h.category && VIDEO_CATEGORIES.some(c => c.id === h.category)) vidState.category = h.category;
  const known = VIDEO_MODELS.some(m => m.key === h.modelKey);
  if (known && h.omni) {
    const gone = ['voices', 'characters'].flatMap(kind => h.omni[kind].filter(id => !omniList(kind).some(x => x.id === id)));
    if (gone.length) toast(`${gone.length} Gemini voice/character used then is not saved on this device any more.`, 'warn', 7000);
    vidState.omniByModel[h.modelKey] = { voices: [...h.omni.voices], characters: [...h.omni.characters] };
  }
  if (h.options?.kling_elements) toast('This older video used "Elements JSON". Add the elements again in the Elements panel.', 'warn', 7000);
  if (known) selectVidModel(h.modelKey, h.options || {});
  $('vidPrompt').value = h.prompt || '';
  $('vidExtra').value = h.extraJson || '';
  if (getVidModel().needsTaskId && h.sourceTaskId) {
    $('vidTaskIdInput').value = h.sourceTaskId;
    refreshVidTaskIdPicker();
  }
  validateVidLive();
  toast(known ? `Loaded settings from "${h.modelName}".` : `"${h.modelName}" is no longer available; loaded the prompt only.`, known ? 'ok' : 'warn');
}

/* --- VIDEO LIGHTBOX, CANVAS FRAME CAPTURE & 1-CLICK CHAINING --- */
const vlbState = {
  items: [],
  index: 0,
  capturedFrame: null
};

async function openVidLightbox(histEntry, outputIdx = 0) {
  const filtered = getFilteredVidHistory();
  const flat = [];
  let targetIdx = 0;
  for (const h of filtered) {
    for (let i = 0; i < (h.outputs || []).length; i++) {
      if (h.outputs[i].mediaType === 'image') continue;   // last frames are shown on the card only
      if (h.id === histEntry.id && i === outputIdx) targetIdx = flat.length;
      flat.push({ histEntry: h, outputObj: h.outputs[i], outputIdx: i });
    }
  }
  if (!flat.length) return;
  vlbState.items = flat;
  vlbState.index = targetIdx;
  vlbState.capturedFrame = null;
  $('vlbCapturedStrip').hidden = true;
  $('vidLightboxModal').hidden = false;
  await renderVidLightboxItem();
}

async function captureFrameFromVideo(mode = 'current') {
  const video = $('vlbVideo');
  if (!video || video.hidden || !video.videoWidth) {
    return toast('Video is not ready yet. Wait a moment for it to load.', 'warn');
  }
  try {
    if (mode === 'last' && isFinite(video.duration) && video.duration > 0.1) {
      video.pause();
      await new Promise((resolve) => {
        const onSeeked = () => { video.removeEventListener('seeked', onSeeked); resolve(); };
        video.addEventListener('seeked', onSeeked);
        video.currentTime = Math.max(0, video.duration - 0.08);
      });
    } else {
      video.pause();
    }
    const c = document.createElement('canvas');
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    const ctx = c.getContext('2d');
    ctx.drawImage(video, 0, 0, c.width, c.height);
    const blob = await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('Canvas export failed')), 'image/png'));
    const blobId = await saveBlob(blob, 'image', { label: 'frame' });
    const objUrl = await getBlobObjectUrl(blobId);
    vlbState.capturedFrame = { blobId, blob, objUrl };
    $('vlbCapturedThumb').src = objUrl;
    $('vlbCapturedStrip').hidden = false;
    await updateStorageStats();
    toast(`Captured ${mode === 'last' ? 'last' : 'current'} frame (${c.width}×${c.height} PNG)!`, 'ok');
    return vlbState.capturedFrame;
  } catch (err) {
    toast('Frame capture blocked by CORS on remote video URL. Click "Cache Locally" first, then capture!', 'err', 6000);
    return null;
  }
}

async function renderVidLightboxItem() {
  const item = vlbState.items[vlbState.index];
  if (!item) return;
  const { histEntry: h, outputObj: o, outputIdx } = item;
  const src = (await getBlobObjectUrl(o.blobId)) || o.url;
  const isAudio = (o.mediaType || h.outputType) === 'audio';

  vlbState.capturedFrame = null;
  $('vlbCapturedStrip').hidden = true;

  $('vlbModelTitle').textContent = h.modelName || h.modelId;
  $('vlbCacheBadge').className = 'pill ' + (o.cached ? 'ok' : 'warn');
  $('vlbCacheBadge').textContent = o.cached ? 'Local Cache' : 'Remote URL (14d)';
  $('vlbDimBadge').hidden = true;
  $('vlbDurBadge').hidden = true;
  $('vlbOpenRaw').href = src;
  $('vlbCounter').textContent = `${vlbState.index + 1} / ${vlbState.items.length}`;
  $('vlbPrevBtn').disabled = vlbState.index <= 0;
  $('vlbNextBtn').disabled = vlbState.index >= vlbState.items.length - 1;

  const vidEl = $('vlbVideo');
  const audWrap = $('vlbAudioWrap');
  const audEl = $('vlbAudio');
  vidEl.pause();
  audEl.pause();

  if (isAudio) {
    vidEl.hidden = true;
    audWrap.hidden = false;
    $('vlbFrameBar').hidden = true;
    $('vlbAudioTitle').textContent = `${h.modelName} · ${TRACK_NAMES[o.label] || o.label || 'Audio Output'}`;
    audEl.src = src;
    audEl.onloadedmetadata = () => {
      if (isFinite(audEl.duration)) {
        $('vlbDurBadge').textContent = `${audEl.duration.toFixed(1)}s`;
        $('vlbDurBadge').hidden = false;
      }
    };
  } else {
    audWrap.hidden = true;
    vidEl.hidden = false;
    $('vlbFrameBar').hidden = false;
    vidEl.onloadedmetadata = () => {
      if (vidEl.videoWidth) {
        $('vlbDimBadge').textContent = `${vidEl.videoWidth} × ${vidEl.videoHeight}`;
        $('vlbDimBadge').hidden = false;
      }
      if (isFinite(vidEl.duration)) {
        $('vlbDurBadge').textContent = `${vidEl.duration.toFixed(1)}s`;
        $('vlbDurBadge').hidden = false;
      }
    };
    vidEl.src = src;
  }

  $('vlbPrompt').textContent = h.prompt || '(No prompt)';
  paintResultCrew(h, o);
  $('vlbTaskIdWrap').hidden = !h.taskId;
  if (h.taskId) $('vlbTaskIdVal').textContent = h.taskId;

  const pills = [
    `<span class="pill mono">${esc(h.modelId)}</span>`,
    `<span class="pill">${new Date(h.createdAt).toLocaleString()}</span>`
  ];
  if (o.size) pills.push(`<span class="pill mono">${formatBytes(o.size)}</span>`);
  for (const [k, v] of Object.entries(h.options || {})) {
    if (v !== '' && v !== null && v !== undefined && k !== 'negative_prompt') {
      pills.push(`<span class="pill mono">${esc(k)}: ${esc(v)}</span>`);
    }
  }
  $('vlbMetaPills').innerHTML = pills.join('');

  $('vlbCacheBtn').hidden = !!o.cached;
  $('vlbCacheBtn').onclick = async () => {
    const ok = await manualCacheOutput(h, outputIdx);
    if (ok) renderVidLightboxItem();
  };

  $('vlbCopyPromptBtn').onclick = async () => {
    try { await navigator.clipboard.writeText(h.prompt || ''); toast('Prompt copied.', 'ok'); } catch {}
  };
  $('vlbCopyTaskIdBtn').onclick = async () => {
    try { await navigator.clipboard.writeText(h.taskId || ''); toast('Task ID copied.', 'ok'); } catch {}
  };
  $('vlbDownloadBtn').onclick = () => downloadSingleVidOutput(h, o, outputIdx);
  $('vlbRerunBtn').onclick = () => {
    loadVidHistoryIntoComposer(h);
    $('vidLightboxModal').hidden = true;
  };

  const srcModel = VIDEO_MODELS.find(x => x.key === h.modelKey);
  // the task that made this particular file (a job with several variations has several)
  const source = { ...h, taskId: o.taskId || h.taskId };
  const extModel = srcModel?.extendTarget ? chainTarget(source, srcModel.extendTarget) : null;
  const upModel = (srcModel?.upscaleTarget && chainTarget(source, srcModel.upscaleTarget))
    || VIDEO_MODELS.find(x => x.key === 'topaz_video_upscale');

  $('vlbChainsWrap').hidden = isAudio;
  // Muse continues from the whole previous clip
  const continues = srcModel?.slots.some(s => s.id === 'prevVideo');
  $('vlbChainExtendLabel').textContent = extModel ? `⏩ Extend via ${extModel.name}`
    : continues ? `⏩ Continue this shot (${srcModel.name})`
    : `⏩ Continue (Capture Last Frame → First Frame)`;
  $('vlbChainUpscaleLabel').textContent = `✨ Upscale via ${upModel.name}`;

  const loadVideoIntoTargetModel = async (targetKey, slotId = 'videoRefs') => {
    selectVidModel(targetKey);
    showSlot(slotId);
    vidState.slots[slotId] = [{
      blobId: o.blobId,
      remoteUrl: o.url,
      uploadedAt: h.createdAt,
      name: `${h.modelKey || 'clip'}.mp4`,
      media: 'video',
      size: o.size || 0
    }];
    await renderVidSlots();
    $('vidLightboxModal').hidden = true;
    toast(`Loaded video into ${getVidModel().name}!`, 'ok');
  };

  const openWithTask = model => {
    selectVidModel(model.key);
    $('vidTaskIdInput').value = source.taskId;
    refreshVidTaskIdPicker();
    validateVidLive();
    $('vidLightboxModal').hidden = true;
  };

  $('vlbChainExtend').onclick = async () => {
    if (extModel) {
      openWithTask(extModel);
      toast(`Loaded Task ID into ${extModel.name}. Describe what happens next!`, 'ok');
      return;
    }
    if (continues) {
      await loadVideoIntoTargetModel(srcModel.key, 'prevVideo');
      toast('Describe only what happens next.', 'ok', 5000);
      return;
    }
    const cap = await captureFrameFromVideo('last');
    if (!cap) return;
    const takesFrame = srcModel && srcModel.categories.some(c => c === 'flagship' || c === 'cinematic')
      && srcModel.slots.some(s => s.id === 'firstFrame');
    selectVidModel(takesFrame ? srcModel.key : 'kling_45_preview');
    showSlot('firstFrame');
    vidState.slots.firstFrame = [{ blobId: cap.blobId, remoteUrl: '', uploadedAt: 0, name: 'last-frame.png', media: 'image', size: cap.blob.size }];
    await renderVidSlots();
    $('vidLightboxModal').hidden = true;
    toast(`Captured Last Frame → loaded as First Frame in ${getVidModel().name}!`, 'ok');
  };

  $('vlbChainUpscale').onclick = async () => {
    if (upModel.needsTaskId) {
      openWithTask(upModel);
      toast(`Loaded Task ID into ${upModel.name}. Ready to upscale!`, 'ok');
    } else {
      await loadVideoIntoTargetModel(upModel.key, 'videoRefs');
    }
  };

  $('vlbChainV2A').onclick = () => loadVideoIntoTargetModel('seed_audio_v2a', 'videoRefs');
  $('vlbChainDub').onclick = () => loadVideoIntoTargetModel('seed_audio_dub', 'videoRefs');
  $('vlbChainSep').onclick = () => {
    selectVidModel('seed_audio_sep');
    $('vidLightboxModal').hidden = true;
    toast('Seed Audio 1.5 Separation requires an audio file (audio_url only — Kie.ai rejects video_url). Upload or pick an audio clip!', 'warn', 5000);
  };
  $('vlbChainV2V').onclick = () => loadVideoIntoTargetModel('wan_26_v2v', 'videoRefs');
  $('vlbChainMotion').onclick = () => loadVideoIntoTargetModel('kling_30_motion', 'videoRefs');
  $('vlbChainLipsync').onclick = () => loadVideoIntoTargetModel('volcengine_lipsync', 'videoRefs');
}

/* --- IMAGE STUDIO -> VIDEO STUDIO BRIDGES --- */
async function sendImageToVideoSlot(imgObj, slotId = 'firstFrame', promptHint = '') {
  setActiveStudio('video');
  if (!getVidModel().slots.some(s => s.id === slotId && s.media === 'image')) {
    selectVidModel(slotId === 'imageRefs' ? 'veo31_gen' : 'kling_45_preview');
    toast(`Switched to ${getVidModel().name}, which takes this kind of image.`, '', 2500);
  }
  showSlot(slotId);
  await addAssetToVidSlot(slotId, { ...imgObj, media: 'image' });
  if (promptHint && !$('vidPrompt').value.trim()) $('vidPrompt').value = promptHint;
  validateVidLive();
  toast('Sent image to Video Studio.', 'ok');
}

async function animateScenePairInVideo(startEntry, endEntry) {
  const startOut = startEntry?.outputs?.[0];
  const endOut = endEntry?.outputs?.[0];
  if (!startOut || !endOut) return toast('Start or End frame output not found.', 'err');
  setActiveStudio('video');
  const supportsBoth = ['firstFrame', 'lastFrame'].every(id => getVidModel().slots.some(s => s.id === id && s.media === 'image'));
  if (!supportsBoth) selectVidModel('kling_45_preview');
  showSlot('lastFrame');
  vidState.slots.firstFrame = [{ blobId: startOut.blobId, remoteUrl: startOut.url, uploadedAt: startEntry.createdAt, name: 'start-frame.png', media: 'image' }];
  vidState.slots.lastFrame = [{ blobId: endOut.blobId, remoteUrl: endOut.url, uploadedAt: endEntry.createdAt, name: 'end-frame.png', media: 'image' }];
  $('vidPrompt').value = startEntry.endPrompt
    ? `Smooth cinematic transition from start frame to end frame: ${startEntry.endPrompt}`
    : (startEntry.prompt || '');
  await renderVidSlots();
  validateVidLive();
  toast(`Loaded Start & End Frames into ${getVidModel().name}! Ready to Animate.`, 'ok');
}

