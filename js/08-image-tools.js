'use strict';
/* =========================
   11. IN-APP LIGHTBOX & WORKFLOW CHAINING
   ========================= */
const lbState = {
  items: [], // [{ histEntry, outputObj, outputIdx }]
  index: 0
};

async function openLightbox(histEntry, outputIdx = 0) {
  const filtered = getFilteredHistory();
  const flat = [];
  let targetIdx = 0;
  for (const h of filtered) {
    for (let i = 0; i < (h.outputs || []).length; i++) {
      if (h.id === histEntry.id && i === outputIdx) targetIdx = flat.length;
      flat.push({ histEntry: h, outputObj: h.outputs[i], outputIdx: i });
    }
  }
  if (!flat.length) return;
  lbState.items = flat;
  lbState.index = targetIdx;
  $('lightboxModal').hidden = false;
  await renderLightboxItem();
}

async function renderLightboxItem() {
  const item = lbState.items[lbState.index];
  if (!item) return;
  const { histEntry: h, outputObj: o, outputIdx } = item;
  const src = (await getBlobObjectUrl(o.blobId)) || o.url;

  $('lbModelTitle').textContent = h.modelName || h.modelId;
  $('lbCacheBadge').className = 'pill ' + (o.cached ? 'ok' : 'warn');
  $('lbCacheBadge').textContent = o.cached ? 'Local Cache' : 'Remote URL (14d)';
  $('lbDimBadge').hidden = true;
  $('lbOpenRaw').href = src;
  $('lbCounter').textContent = `${lbState.index + 1} / ${lbState.items.length}`;
  $('lbPrevBtn').disabled = lbState.index <= 0;
  $('lbNextBtn').disabled = lbState.index >= lbState.items.length - 1;

  const img = $('lbImg');
  img.onload = () => {
    if (img.naturalWidth && img.naturalHeight) {
      $('lbDimBadge').textContent = `${img.naturalWidth} × ${img.naturalHeight}`;
      $('lbDimBadge').hidden = false;
    }
  };
  img.src = src;

  $('lbPrompt').textContent = h.prompt || '(No prompt)';
  $('lbEndPromptWrap').hidden = !h.endPrompt;
  if (h.endPrompt) $('lbEndPrompt').textContent = h.endPrompt;

  const meta = $('lbMetaPills');
  const pills = [
    `<span class="pill mono">${esc(h.modelId)}</span>`,
    `<span class="pill">${esc(h.mode || 'simple')}</span>`,
    `<span class="pill">${new Date(h.createdAt).toLocaleString()}</span>`
  ];
  for (const [k, v] of Object.entries(h.options || {})) {
    if (v !== '' && v !== null && v !== undefined && k !== 'mask_url' && k !== 'negative_prompt') {
      pills.push(`<span class="pill mono">${esc(k)}: ${esc(v)}</span>`);
    }
  }
  meta.innerHTML = pills.join('');

  $('lbInspectLayersBtn').hidden = (h.outputs || []).length <= 1;

  $('lbCopyPromptBtn').onclick = async () => {
    try {
      await navigator.clipboard.writeText(h.prompt || '');
      toast('Prompt copied to clipboard.', 'ok');
    } catch {
      toast('Could not access clipboard.', 'err');
    }
  };

  $('lbDownloadBtn').onclick = () => downloadSingleOutput(h, o, outputIdx);

  $('lbUseRefBtn').onclick = () => {
    state.refs.push({ blobId: o.blobId, remoteUrl: o.url, uploadedAt: h.createdAt, name: 'output.png' });
    renderRefs();
    toast('Added image to reference list.', 'ok');
  };

  $('lbAddCharBtn').onclick = () => {
    openCharPickerModal({ blobId: o.blobId, remoteUrl: o.url, uploadedAt: h.createdAt, name: 'gen.png' });
  };

  $('lbMaskBtn').onclick = () => {
    $('lightboxModal').hidden = true;
    if (!modelSupportsMask()) {
      selectModel('nb3');
      toast('Switched to Nano Banana 3 for mask editing.', 'ok');
    }
    const alreadyRef = state.refs.some(r => (o.blobId && r.blobId === o.blobId) || (o.url && r.remoteUrl === o.url));
    if (!alreadyRef) {
      state.refs.push({ blobId: o.blobId, remoteUrl: o.url, uploadedAt: h.createdAt, name: 'masked-base.png' });
      renderRefs();
    }
    openMaskEditor(src);
  };

  $('lbRerunBtn').onclick = () => {
    loadHistoryIntoComposer(h);
    $('lightboxModal').hidden = true;
  };

  const chainToModel = (targetKey, label) => {
    setMode('simple');
    state.refs = [{ blobId: o.blobId, remoteUrl: o.url, uploadedAt: h.createdAt, name: 'chained.png' }];
    selectModel(targetKey);
    $('lightboxModal').hidden = true;
    toast(`Loaded image into ${label}. Ready to Generate!`, 'ok');
  };

  $('lbChainUpscale').onclick = () => chainToModel('nb3_upscale', 'Nano Banana 3 Upscale (4K)');
  $('lbChainRmbg').onclick = () => chainToModel('recraft_rmbg', 'Recraft Remove Background');
  $('lbChainLayers').onclick = () => chainToModel('nb3_layers', 'Nano Banana 3 Layer Decomposition');
  $('lbInspectLayersBtn').onclick = () => {
    $('lightboxModal').hidden = true;
    openLayerInspector(h);
  };
  $('lbSendVidFirst').onclick = () => {
    $('lightboxModal').hidden = true;
    sendImageToVideoSlot({ blobId: o.blobId, remoteUrl: o.url, uploadedAt: h.createdAt, name: 'start-frame.png' }, 'firstFrame', h.prompt || '');
  };
  $('lbSendVidLast').onclick = () => {
    $('lightboxModal').hidden = true;
    sendImageToVideoSlot({ blobId: o.blobId, remoteUrl: o.url, uploadedAt: h.createdAt, name: 'end-frame.png' }, 'lastFrame', h.prompt || '');
  };
  $('lbSendVidRef').onclick = () => {
    $('lightboxModal').hidden = true;
    sendImageToVideoSlot({ blobId: o.blobId, remoteUrl: o.url, uploadedAt: h.createdAt, name: 'ref-img.png' }, 'imageRefs', h.prompt || '');
  };
}

function loadHistoryIntoComposer(h) {
  setFilmShot(null);   // what the composer holds now is not the frame of that shot
  if (h.category && CATEGORIES.some(c => c.id === h.category)) state.category = h.category;
  const known = MODELS.some(m => m.key === h.modelKey);
  if (known && h.modelKey !== state.modelKey) {
    clearImageOverrides();
    state.modelKey = h.modelKey;
  }
  if (h.mode && ['simple', 'character', 'scene'].includes(h.mode)) {
    state.mode = h.mode;
    setCharMany(state.mode === 'character' ? false : state.charMany);   // an entry is one picture
    document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === state.mode));
    $('charPanel').hidden = state.mode !== 'character';
    $('sceneCharPanel').hidden = state.mode !== 'scene';
    $('endPromptWrap').hidden = state.mode !== 'scene';
  }
  renderActiveModelCard();
  renderImageSubjects();
  renderModelOptions(known ? (h.options || {}) : null);
  $('prompt').value = h.prompt || '';
  $('endPrompt').value = h.endPrompt || '';
  $('extra').value = h.extraJson || '';
  renderRefs();
  validateLive();
  toast(known ? `Loaded settings from "${h.modelName}".` : `"${h.modelName}" is no longer available; loaded the prompt only.`, known ? 'ok' : 'warn');
}

/* =========================
   12. VISUAL CHARACTER PICKER MODAL (Replaces window.prompt)
   ========================= */
async function openCharPickerModal(imgObj) {
  state.pendingCharImage = imgObj;
  $('quickCharName').value = '';
  const grid = $('charPickerGrid');
  grid.innerHTML = '';
  $('charPickerEmpty').hidden = state.chars.length > 0;

  for (const ch of state.chars) {
    const first = ch.refs[0];
    const thumb = first ? ((await getBlobObjectUrl(first.blobId)) || first.remoteUrl) : '';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'char-picker-card';
    btn.innerHTML = `
      ${thumb ? `<img src="${esc(thumb)}" alt="">` : '<div class="char-picker-ph"></div>'}
      <div style="min-width:0">
        <div style="font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(ch.name)}</div>
        <div class="muted">${ch.refs.length} saved ref${ch.refs.length === 1 ? '' : 's'}</div>
      </div>`;
    btn.onclick = async () => {
      ch.refs.push({ ...imgObj });
      await dbPut('characters', ch);
      if (state.mode === 'character') await renderCharManagePanel();
      if (state.mode === 'scene') await renderSceneCharPicker();
      await updateStorageStats();
      $('charPickerModal').hidden = true;
      toast(`Added image to "${ch.name}".`, 'ok');
    };
    grid.append(btn);
  }
  $('charPickerModal').hidden = false;
}

/* =========================
   13. MASK BRUSH EDITOR
   ========================= */
const maskState = {
  tool: 'brush',
  drawing: false,
  lastX: 0,
  lastY: 0,
  undoStack: [],
  natW: 0,
  natH: 0
};

function openMaskEditor(imgSrc) {
  $('maskModal').hidden = false;
  maskState.undoStack = [];
  maskState.tool = 'brush';
  updateMaskToolUI();
  if (imgSrc) {
    loadMaskBaseImage(imgSrc);
  } else {
    $('maskStage').hidden = true;
    $('maskEmptyHint').hidden = false;
    $('maskInfo').textContent = 'Load an image to start painting a mask.';
  }
}

function loadMaskBaseImage(src) {
  const img = $('maskBaseImg');
  img.onload = () => {
    maskState.natW = img.naturalWidth || 1024;
    maskState.natH = img.naturalHeight || 1024;
    const canvas = $('maskCanvas');
    canvas.width = maskState.natW;
    canvas.height = maskState.natH;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    maskState.undoStack = [];
    $('maskEmptyHint').hidden = true;
    $('maskStage').hidden = false;
    $('maskInfo').textContent = `Canvas: ${maskState.natW} × ${maskState.natH} px`;
    canvas.style.opacity = ($('maskAlpha').value / 100).toString();
  };
  img.src = src;
}

function updateMaskToolUI() {
  $('maskToolBrush').className = (maskState.tool === 'brush' ? 'btn-primary' : '') + ' btn-sm';
  $('maskToolErase').className = (maskState.tool === 'erase' ? 'btn-primary' : '') + ' btn-sm';
}

function pushMaskUndo() {
  const canvas = $('maskCanvas');
  if (!canvas.width || !canvas.height) return;
  const ctx = canvas.getContext('2d');
  maskState.undoStack.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
  if (maskState.undoStack.length > 20) maskState.undoStack.shift();
}

function getCanvasPoint(e) {
  const canvas = $('maskCanvas');
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return {
    x: (e.clientX - rect.left) * scaleX,
    y: (e.clientY - rect.top) * scaleY,
    scale: (scaleX + scaleY) / 2
  };
}

function drawMaskStroke(x1, y1, x2, y2, scale) {
  const canvas = $('maskCanvas');
  const ctx = canvas.getContext('2d');
  const size = Number($('maskSize').value) * scale;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size;
  if (maskState.tool === 'erase') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
  } else {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = '#ff2a6d';
  }
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

function exportMaskPngBlob() {
  return new Promise((resolve, reject) => {
    const srcCanvas = $('maskCanvas');
    if (!srcCanvas.width || !srcCanvas.height) return reject(new Error('No image loaded in Mask Editor.'));
    const w = srcCanvas.width, h = srcCanvas.height;
    const srcCtx = srcCanvas.getContext('2d');
    const srcData = srcCtx.getImageData(0, 0, w, h).data;

    const outCanvas = document.createElement('canvas');
    outCanvas.width = w;
    outCanvas.height = h;
    const outCtx = outCanvas.getContext('2d');
    const outImg = outCtx.createImageData(w, h);
    const out = outImg.data;
    const invert = $('maskInvert').checked;

    for (let i = 0; i < srcData.length; i += 4) {
      const painted = srcData[i + 3] > 20;
      const isWhite = invert ? !painted : painted;
      const v = isWhite ? 255 : 0;
      out[i] = v;
      out[i + 1] = v;
      out[i + 2] = v;
      out[i + 3] = 255;
    }
    outCtx.putImageData(outImg, 0, 0);
    outCanvas.toBlob(b => b ? resolve(b) : reject(new Error('Failed to export mask PNG.')), 'image/png');
  });
}

function bindMaskEditorEvents() {
  const canvas = $('maskCanvas');
  $('maskCloseBtn').onclick = () => { $('maskModal').hidden = true; };
  $('maskToolBrush').onclick = () => { maskState.tool = 'brush'; updateMaskToolUI(); };
  $('maskToolErase').onclick = () => { maskState.tool = 'erase'; updateMaskToolUI(); };
  $('maskSize').oninput = () => { $('maskSizeVal').textContent = $('maskSize').value; };
  $('maskAlpha').oninput = () => { canvas.style.opacity = ($('maskAlpha').value / 100).toString(); };

  $('maskUndoBtn').onclick = () => {
    if (!maskState.undoStack.length) return;
    const prev = maskState.undoStack.pop();
    canvas.getContext('2d').putImageData(prev, 0, 0);
  };
  $('maskClearBtn').onclick = () => {
    if (!canvas.width) return;
    pushMaskUndo();
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
  };
  $('maskLoadFile').onchange = e => {
    const f = e.target.files[0];
    if (f) loadMaskBaseImage(URL.createObjectURL(f));
    e.target.value = '';
  };

  canvas.addEventListener('pointerdown', e => {
    if (!canvas.width) return;
    canvas.setPointerCapture(e.pointerId);
    pushMaskUndo();
    maskState.drawing = true;
    const pt = getCanvasPoint(e);
    maskState.lastX = pt.x;
    maskState.lastY = pt.y;
    drawMaskStroke(pt.x, pt.y, pt.x + 0.1, pt.y + 0.1, pt.scale);
  });
  canvas.addEventListener('pointermove', e => {
    if (!maskState.drawing) return;
    const pt = getCanvasPoint(e);
    drawMaskStroke(maskState.lastX, maskState.lastY, pt.x, pt.y, pt.scale);
    maskState.lastX = pt.x;
    maskState.lastY = pt.y;
  });
  const endDraw = () => { maskState.drawing = false; };
  canvas.addEventListener('pointerup', endDraw);
  canvas.addEventListener('pointercancel', endDraw);

  $('maskDownloadBtn').onclick = async () => {
    try {
      const blob = await exportMaskPngBlob();
      triggerDownloadBlob(blob, `mask-${Date.now()}.png`);
    } catch (e) { toast(e.message, 'err'); }
  };

  $('maskApplyBtn').onclick = async () => {
    try {
      $('maskApplyBtn').disabled = true;
      $('maskInfo').textContent = 'Exporting & uploading mask PNG to Kie.ai…';
      const blob = await exportMaskPngBlob();
      const maskUrl = await uploadBlobToKie(blob, 'mask.png');
      if (folderState.ready) {
        const rec = { id: uid('mask'), mime: 'image/png', mediaType: 'image', createdAt: Date.now() };
        writeFolderFile(folderPath(rec, { label: 'mask' }), blob).catch(() => {});
      }
      chosenOf().mask_url = maskUrl;
      state.maskLinks[maskUrl] = Date.now();
      validateLive();
      $('maskModal').hidden = true;
      toast('Mask uploaded and applied to mask_url!', 'ok');
    } catch (err) {
      $('maskInfo').textContent = 'Error: ' + err.message;
      toast(err.message, 'err');
    } finally {
      $('maskApplyBtn').disabled = false;
    }
  };
}

/* =========================
   14. LAYER DECOMPOSITION INSPECTOR
   ========================= */
const layerState = {
  histEntry: null,
  layers: []
};

async function openLayerInspector(h) {
  layerState.histEntry = h;
  layerState.layers = [];
  for (let i = 0; i < (h.outputs || []).length; i++) {
    const o = h.outputs[i];
    const src = (await getBlobObjectUrl(o.blobId)) || o.url;
    layerState.layers.push({
      idx: i,
      name: o.layer?.name || (i === 0 ? 'Layer 1 (Base / BG)' : `Layer ${i + 1}`),
      box: o.layer?.box || null,   // [x1, y1, x2, y2] as parts of the base image; null = covers it all
      src,
      outObj: o,
      visible: true,
      opacity: 1
    });
  }
  $('layerSubTitle').textContent = `${h.modelName} · ${layerState.layers.length} layers`;
  $('layerModal').hidden = false;
  renderLayerInspector();
}

function renderLayerInspector() {
  const stack = $('layerStack');
  stack.innerHTML = '';
  if (layerState.layers.length) {
    const sizer = document.createElement('img');
    sizer.className = 'base-sizer';
    // the base image gives the canvas its shape, wherever it sits in the order
    sizer.src = (layerState.layers.find(l => l.idx === 0) || layerState.layers[0]).src;
    stack.append(sizer);
  }
  for (const l of layerState.layers) {
    const im = document.createElement('img');
    im.className = 'stack-item';
    im.src = l.src;
    if (l.box) {
      const [x1, y1, x2, y2] = l.box;
      Object.assign(im.style, { inset: 'auto', left: `${x1 * 100}%`, top: `${y1 * 100}%`, width: `${(x2 - x1) * 100}%`, height: `${(y2 - y1) * 100}%`, objectFit: 'fill' });
    }
    im.style.display = l.visible ? 'block' : 'none';
    im.style.opacity = String(l.opacity);
    stack.append(im);
  }

  const list = $('layerList');
  list.innerHTML = '';
  const total = layerState.layers.length;
  for (let rev = total - 1; rev >= 0; rev--) {
    const l = layerState.layers[rev];
    const row = document.createElement('div');
    row.className = 'layer-row';
    row.innerHTML = `
      <div class="layer-row-top">
        <input type="checkbox" class="l-vis" ${l.visible ? 'checked' : ''} title="Toggle visibility">
        <img src="${esc(l.src)}" alt="">
        <div style="flex:1 1 auto;min-width:0">
          <div style="font-weight:600;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(l.name)}</div>
          <div class="muted mono">${Math.round(l.opacity * 100)}% opacity</div>
        </div>
        <button type="button" class="btn-xs l-up" ${rev === total - 1 ? 'disabled' : ''} title="Move Up">↑</button>
        <button type="button" class="btn-xs l-dn" ${rev === 0 ? 'disabled' : ''} title="Move Down">↓</button>
      </div>
      <div class="row-between">
        <input type="range" class="l-op" min="0" max="100" value="${Math.round(l.opacity * 100)}" style="flex:1 1 100px">
        <button type="button" class="btn-xs l-solo">Solo</button>
        <button type="button" class="btn-xs l-dl">↓ PNG</button>
      </div>`;

    row.querySelector('.l-vis').onchange = e => { l.visible = e.target.checked; renderLayerInspector(); };
    row.querySelector('.l-op').oninput = e => {
      l.opacity = Number(e.target.value) / 100;
      const items = stack.querySelectorAll('img.stack-item');
      if (items[rev]) items[rev].style.opacity = String(l.opacity);
      row.querySelector('.muted').textContent = `${e.target.value}% opacity`;
    };
    row.querySelector('.l-up').onclick = () => {
      if (rev >= total - 1) return;
      [layerState.layers[rev], layerState.layers[rev + 1]] = [layerState.layers[rev + 1], layerState.layers[rev]];
      renderLayerInspector();
    };
    row.querySelector('.l-dn').onclick = () => {
      if (rev <= 0) return;
      [layerState.layers[rev], layerState.layers[rev - 1]] = [layerState.layers[rev - 1], layerState.layers[rev]];
      renderLayerInspector();
    };
    row.querySelector('.l-solo').onclick = () => {
      layerState.layers.forEach((x, idx) => { x.visible = (idx === rev); });
      renderLayerInspector();
    };
    row.querySelector('.l-dl').onclick = async () => {
      const b = await resolveOutputBlob(l.outObj);
      if (b) triggerDownloadBlob(b, `layer-${rev + 1}.${inferExt(b.type, l.outObj.url)}`);
      else window.open(l.outObj.url, '_blank', 'noopener');
    };
    list.append(row);
  }
}

function bindLayerInspectorEvents() {
  $('layerCloseBtn').onclick = () => { $('layerModal').hidden = true; };
  $('layerShowAllBtn').onclick = () => {
    layerState.layers.forEach(l => { l.visible = true; l.opacity = 1; });
    renderLayerInspector();
  };
  $('layerZipBtn').onclick = async () => {
    if (!layerState.histEntry) return;
    await downloadHistoryAsZip([layerState.histEntry], `layers-${Date.now()}.zip`);
  };
  $('layerMergeBtn').onclick = async () => {
    try {
      const visible = layerState.layers.filter(l => l.visible && l.opacity > 0);
      if (!visible.length) return ($('layerStatus').textContent = 'No visible layers to merge.');
      $('layerStatus').textContent = 'Compositing visible layers…';
      const bitmaps = [];
      for (const l of visible) {
        const blob = await resolveOutputBlob(l.outObj);
        if (!blob) throw new Error('One or more layers could not be read as a local Blob (CORS).');
        bitmaps.push({ bmp: await createImageBitmap(blob), opacity: l.opacity, box: l.box });
      }
      // the picture is as big as the base image, even when the base is hidden
      const baseBlob = await resolveOutputBlob(layerState.histEntry.outputs[0]);
      const base = baseBlob ? await createImageBitmap(baseBlob) : bitmaps[0].bmp;
      const w = base.width, h = base.height;
      if (baseBlob) base.close();
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      for (const item of bitmaps) {
        ctx.globalAlpha = item.opacity;
        const [x1, y1, x2, y2] = item.box || [0, 0, 1, 1];
        ctx.drawImage(item.bmp, x1 * w, y1 * h, (x2 - x1) * w, (y2 - y1) * h);
        item.bmp.close();
      }
      c.toBlob(blob => {
        if (blob) {
          triggerDownloadBlob(blob, `merged-layers-${Date.now()}.png`);
          $('layerStatus').textContent = `Merged PNG exported (${w}×${h}).`;
          toast(`Exported merged PNG (${w}×${h}).`, 'ok');
        }
      }, 'image/png');
    } catch (err) {
      $('layerStatus').textContent = 'Merge failed: ' + err.message;
      toast(err.message, 'err');
    }
  };
}

