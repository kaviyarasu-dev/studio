'use strict';
/* =========================
   15. HISTORY GALLERY & ZIP DOWNLOADS
   ========================= */
function getFilteredHistory() {
  const q = state.histSearch.trim().toLowerCase();
  return state.hist.filter(h => {
    if (state.histFilter === 'simple' && h.mode !== 'simple') return false;
    if (state.histFilter === 'character' && h.mode !== 'character') return false;
    if (state.histFilter === 'scene' && h.mode !== 'scene') return false;
    if (state.histFilter === 'multi' && (h.outputs || []).length <= 1) return false;
    if (q) {
      const hay = `${h.prompt || ''} ${h.endPrompt || ''} ${h.modelName || ''} ${h.modelId || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function updateHistBulkButtons() {
  const n = state.selectedHistIds.size;
  $('zipSelectedBtn').hidden = n === 0;
  $('zipSelectedBtn').textContent = `ZIP Selected (${n})`;
  $('selectAllHistBtn').textContent = (n > 0 && n === state.hist.length) ? 'Deselect All' : 'Select All';
}

async function downloadSingleOutput(h, o, idx) {
  const blob = await resolveOutputBlob(o);
  const stamp = new Date(h.createdAt || Date.now()).toISOString().replace(/[:T]/g, '-').slice(0, 16);
  const slug = (h.modelKey || 'img').replace(/[^a-z0-9_-]/gi, '');
  if (blob) {
    const ext = inferExt(blob.type, o.url);
    triggerDownloadBlob(blob, `${slug}-${stamp}-${idx + 1}.${ext}`);
  } else if (o.url) {
    window.open(o.url, '_blank', 'noopener');
    toast('Opened image in new tab (CORS prevented direct download).', 'warn');
  }
}

async function downloadHistoryAsZip(entries, zipName) {
  if (!entries.length) return toast('No history items to zip.', 'err');
  toast(`Building ZIP for ${entries.length} history item(s)…`, '', 2000);
  const files = [];
  const manifest = [];
  let skipped = 0;

  for (let i = 0; i < entries.length; i++) {
    const h = entries[i];
    const stamp = new Date(h.createdAt || Date.now()).toISOString().replace(/[:T]/g, '-').slice(0, 16);
    const slug = (h.modelKey || 'img').replace(/[^a-z0-9_-]/gi, '');
    const savedNames = [];

    for (let j = 0; j < (h.outputs || []).length; j++) {
      const o = h.outputs[j];
      const blob = await resolveOutputBlob(o);
      if (!blob) { skipped++; continue; }
      const ext = inferExt(blob.type, o.url);
      const fname = `${String(i + 1).padStart(2, '0')}-${slug}-${stamp}-${j + 1}.${ext}`;
      const buf = new Uint8Array(await blob.arrayBuffer());
      files.push({ name: fname, data: buf });
      savedNames.push(fname);
    }
    manifest.push({
      model: h.modelName || h.modelId,
      modelId: h.modelId,
      createdAt: new Date(h.createdAt).toISOString(),
      prompt: h.prompt,
      options: h.options,
      files: savedNames
    });
  }

  if (!files.length) return toast('No downloadable images found (all skipped due to CORS or missing files).', 'err');
  files.push({ name: 'manifest.json', data: new TextEncoder().encode(JSON.stringify(manifest, null, 2)) });

  const zipBlob = buildZipBlob(files);
  triggerDownloadBlob(zipBlob, zipName || `kie-history-${new Date().toISOString().slice(0, 10)}.zip`);
  toast(
    `ZIP downloaded (${files.length - 1} images, ${(zipBlob.size / 1024 / 1024).toFixed(2)} MB)${skipped ? ` · ${skipped} skipped` : ''}.`,
    'ok'
  );
}

function buildHistCard(h) {
  const isSel = state.selectedHistIds.has(h.id);
  const card = document.createElement('article');
  card.className = 'hist-card' + (isSel ? ' selected' : '');

  const allCached = (h.outputs || []).every(o => o.cached);
  const head = document.createElement('div');
  head.className = 'hist-head';
  head.innerHTML = `
    <label class="hist-head-left">
      <input type="checkbox" class="hist-sel" ${isSel ? 'checked' : ''}>
      <span class="hist-model" title="${esc(h.modelName || h.modelId)}">${esc(h.modelName || h.modelId)}</span>
    </label>
    <div class="row" style="gap:4px;flex-shrink:0">
      ${h.variations > 1 ? `<span class="pill acc mono">${h.variations}×</span>` : ''}
      ${(h.outputs || []).length > 1 && !(h.variations > 1) ? `<span class="pill mono">${h.outputs.length} layers</span>` : ''}
      <span class="pill ${allCached ? 'ok' : 'warn'}">${allCached ? 'Local' : '14d URL'}</span>
    </div>`;
  head.querySelector('.hist-sel').onchange = e => {
    if (e.target.checked) state.selectedHistIds.add(h.id);
    else state.selectedHistIds.delete(h.id);
    card.classList.toggle('selected', e.target.checked);
    updateHistBulkButtons();
  };

  const outs = h.outputs || [];
  const media = document.createElement('div');
  media.className = 'hist-media ' + (outs.length <= 1 ? 'n-1' : (outs.length === 2 ? 'n-2' : 'n-many'));

  for (let idx = 0; idx < outs.length; idx++) {
    const o = outs[idx];
    const tile = document.createElement('div');
    tile.className = 'img-tile';
    tile.innerHTML = `
      <img alt="Output ${idx + 1}">
      <div class="img-tile-bar">
        <div class="tile-pill-group">
          <button type="button" class="tile-btn dl-btn" title="Download">↓</button>
          <button type="button" class="tile-btn ref-btn" title="Use as Reference">+Ref</button>
          <button type="button" class="tile-btn char-btn" title="Add to Character">+Char</button>
          <button type="button" class="tile-btn vid-btn" title="Animate in Video Studio">🎬Vid</button>
          <button type="button" class="tile-btn mask-btn" title="Paint Mask">Mask</button>
        </div>
      </div>`;

    tile.onclick = e => {
      if (e.target.closest('button')) return;
      openLightbox(h, idx);
    };
    tile.querySelector('.dl-btn').onclick = () => downloadSingleOutput(h, o, idx);
    tile.querySelector('.ref-btn').onclick = () => {
      state.refs.push({ blobId: o.blobId, remoteUrl: o.url, uploadedAt: h.createdAt, name: 'history.png' });
      renderRefs();
      toast('Added output to reference images.', 'ok');
    };
    tile.querySelector('.char-btn').onclick = () => {
      openCharPickerModal({ blobId: o.blobId, remoteUrl: o.url, uploadedAt: h.createdAt, name: 'gen.png' });
    };
    tile.querySelector('.vid-btn').onclick = () => {
      sendImageToVideoSlot({ blobId: o.blobId, remoteUrl: o.url, uploadedAt: h.createdAt, name: 'frame.png' }, 'firstFrame', h.prompt || '');
    };
    tile.querySelector('.mask-btn').onclick = async () => openMaskEditor((await getBlobObjectUrl(o.blobId)) || o.url);
    lazyImage(tile.querySelector('img'), o.blobId, o.url);
    media.append(tile);
  }

  const body = document.createElement('div');
  body.className = 'hist-body';

  const promptEl = document.createElement('div');
  promptEl.className = 'hist-prompt';
  promptEl.title = 'Click to inspect full prompt & actions';
  promptEl.textContent = h.prompt || '(No prompt)';
  promptEl.onclick = () => openLightbox(h, 0);

  const foot = document.createElement('div');
  foot.className = 'hist-foot';
  const showLayersBtn = outs.length > 1;
  const pairedStart = h.startHistId ? state.hist.find(x => x.id === h.startHistId) : null;
  const pairedEnd = h.endHistId ? state.hist.find(x => x.id === h.endHistId) : null;
  const hasScenePair = !!(pairedStart || pairedEnd);
  foot.innerHTML = `
    <span class="hist-time">${formatShortTime(h.createdAt)}</span>
    <div class="row" style="gap:5px">
      ${hasScenePair ? '<button type="button" class="btn-ai btn-xs anim-pair-btn" title="Send Start + End frames straight to Video Studio">🎬 Start→End</button>' : ''}
      <button type="button" class="btn-soft btn-xs rerun-btn">Re-run</button>
      ${showLayersBtn ? '<button type="button" class="btn-xs layers-btn">Layers</button>' : ''}
      <button type="button" class="btn-danger btn-xs del-btn" title="Delete entry">Del</button>
    </div>`;

  if (hasScenePair) {
    foot.querySelector('.anim-pair-btn').onclick = () => animateScenePairInVideo(pairedStart || h, pairedEnd || h);
  }
  foot.querySelector('.rerun-btn').onclick = () => loadHistoryIntoComposer(h);
  if (showLayersBtn) foot.querySelector('.layers-btn').onclick = () => openLayerInspector(h);
  foot.querySelector('.del-btn').onclick = () => removeHistoryEntries('image', [h]);

  body.append(promptEl, foot);
  card.append(head, media, body);
  return card;
}

async function renderHistory() {
  sheetPaint();
  $('histCount').textContent = state.hist.length;
  updateHistBulkButtons();
  const grid = $('history');
  grid.className = 'gallery-grid' + (state.compactGallery ? ' compact' : '') + (modelSupportsMask() ? '' : ' no-mask');

  const items = getFilteredHistory();
  const cards = pendingCards('image');
  $('emptyStage').hidden = items.length + cards.length > 0;
  if (!items.length && !cards.length) {
    grid.replaceChildren();
    $('emptyTitle').textContent = state.hist.length ? 'No matching generations' : 'Ready to create';
    $('emptyDesc').innerHTML = state.hist.length
      ? 'Try clearing your search or switching the filter above.'
      : 'Pick a model (<span class="kbd">⌘K</span>), drop or paste (<span class="kbd">Ctrl+V</span>) reference images on the left, and hit <span class="kbd">⌘↵</span> to generate.';
    return;
  }
  renderPaged(grid, cards, items, buildHistCard);
}

function formatShortTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' · ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/* =========================
   16. EXPORT / IMPORT BACKUP
   ========================= */
// A backup is one text, and the browser holds no text above 536 million characters: about 390 MB of files.
const BACKUP_BYTES = 350 * 1024 * 1024;

async function exportBackup() {
  toast('Building JSON backup (encoding cached images)…', '', 2200);
  const blobs = await dbGetAll('blobs');
  const sizeOf = b => b.size || b.blob?.size || 0;
  const tooMuch = blobs.reduce((sum, b) => sum + sizeOf(b), 0) > BACKUP_BYTES;
  const blobMap = {};
  let skipped = 0, leftOut = 0, room = BACKUP_BYTES;
  for (const b of blobs) {
    if (tooMuch && (mediaOf(b) === 'video' || sizeOf(b) > room)) { leftOut++; continue; }
    const data = b.blob || (b.path ? await readFolderFile(b) : null);
    if (data) {
      blobMap[b.id] = await blobToDataURL(data);
      room -= sizeOf(b);
    } else skipped++;
  }
  await agentSkillState.ready;
  const films = await filmBackup();
  const payload = {
    version: 4,
    exportedAt: new Date().toISOString(),
    characters: state.chars,
    history: state.hist,
    video_history: vidState.hist,
    omni: { voices: omniList('voices'), characters: omniList('characters') },
    skills: agentSkillState.own,
    films: films.films,
    episodes: films.episodes,
    blobs: blobMap
  };
  const file = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  triggerDownloadBlob(file, `kie-studio-backup-${new Date().toISOString().slice(0,10)}.json`);
  toast(`Backup exported (${(file.size / 1024 / 1024).toFixed(2)} MB).${skipped ? ` ${skipped} file(s) are not in it: allow access to the folder and export again.` : ''}${leftOut ? ` ${leftOut} file(s), the videos first, are left out, because a backup holds only 350 MB. Keep ${folderState.handle ? 'your save folder' : 'them with "ZIP All"'} too.` : ''}${films.problem ? ` The films are not in it: ${films.problem}.` : ''}`,
    skipped || leftOut || films.problem ? 'warn' : 'ok', skipped || leftOut || films.problem ? 10000 : 3600);
}

async function importBackup(file) {
  toast('Importing backup…', '', 2000);
  const text = await file.text();
  const data = JSON.parse(text);
  if (!data || !Array.isArray(data.characters)) throw new Error('Invalid backup JSON file.');
  if (data.blobs) {
    const made = modelByBlob(data.history || [], data.video_history || []);
    for (const [id, durl] of Object.entries(data.blobs)) {
      if ((await dbGet('blobs', id))?.path) continue;   // already a file on this device
      const blob = dataURLToBlob(durl);
      const rec = { id, mime: blob.type, mediaType: mediaOf({ mime: blob.type }), size: blob.size, createdAt: Date.now() };
      await storeBlobRecord(rec, blob, { label: made.get(id) || '', made: made.has(id) });
    }
  }
  for (const kind of ['voices', 'characters']) {
    const have = omniList(kind);
    const add = (data.omni?.[kind] || []).filter(x => x?.id && x.name && !have.some(y => y.id === x.id));
    if (add.length) saveOmniList(kind, [...have, ...add]);
  }
  for (const c of data.characters) await dbPut('characters', c);
  for (const h of (data.history || [])) await dbPut('history', h);
  for (const vh of (data.video_history || [])) await dbPut('video_history', vh);
  const films = await filmTakeInBackup(data);
  await reloadDataFromDB();
  await agentSkillState.ready;
  const skills = await agentImportSkills(data.skills, 'the backup');
  if (!$('agentSkills').hidden) agentRenderSkills();
  toast(`Imported ${data.characters.length} chars, ${(data.history || []).length} image & ${(data.video_history || []).length} video items${films ? `, ${films} film(s)` : ''}.${skills.added.length ? ` Skills: ${skills.added.join(', ')}.` : ''}`, 'ok');
}

