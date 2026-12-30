'use strict';
/* =========================
   LIGHT GALLERIES: small previews, loaded when seen, a page at a time
   ========================= */
const PAGE_SIZE = 24;
const THUMB_PX = 480;
const thumbUrlCache = new Map();

const lazyObserver = 'IntersectionObserver' in window
  ? new IntersectionObserver(entries => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      lazyObserver.unobserve(e.target);
      e.target.lazyLoad();
    }
  }, { rootMargin: '300px' })
  : null;

function whenVisible(el, load) {
  el.lazyLoad = load;
  el.dataset.lazy = '1';
  if (lazyObserver) lazyObserver.observe(el);
  else load();
}

function dropLazy(container) {
  if (lazyObserver) container.querySelectorAll('[data-lazy]').forEach(el => lazyObserver.unobserve(el));
}

/* ---- previews ---- */
function shrinkToBlob(source, width, height) {
  const scale = Math.min(1, THUMB_PX / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.82));
}

async function imagePreview(blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    return await shrinkToBlob(bitmap, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

function videoPreview(blob) {
  return new Promise(resolve => {
    const url = URL.createObjectURL(blob);
    const video = document.createElement('video');
    let timer = 0;
    const done = preview => {
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      resolve(preview);
    };
    timer = setTimeout(() => done(null), 8000);
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.onloadeddata = () => { video.currentTime = Math.min(0.1, (video.duration || 1) / 2); };
    video.onseeked = () => {
      if (video.videoWidth) shrinkToBlob(video, video.videoWidth, video.videoHeight).then(done);
      else done(null);
    };
    video.onerror = () => done(null);
    video.src = url;
  });
}

// previews are made one at a time, so scrolling stays smooth
let previewQueue = Promise.resolve();

async function thumbUrl(blobId, kind) {
  if (thumbUrlCache.has(blobId)) return thumbUrlCache.get(blobId);
  let thumb = (await dbGet('blobs', blobId))?.thumb;
  if (!thumb) {
    const make = async () => {
      const blob = await getBlobRecord(blobId);
      if (!blob) return null;
      const made = await (kind === 'video' ? videoPreview(blob) : imagePreview(blob)).catch(() => null);
      if (made) await dbEdit('blobs', blobId, rec => ({ ...rec, thumb: made }));
      return made;
    };
    previewQueue = previewQueue.then(make, make);
    thumb = await previewQueue.catch(() => null);
  }
  if (!thumb) return null;
  if (!thumbUrlCache.has(blobId)) thumbUrlCache.set(blobId, URL.createObjectURL(thumb));
  return thumbUrlCache.get(blobId);
}

function lazyImage(img, blobId, fallback) {
  whenVisible(img, async () => {
    const src = (blobId && (await thumbUrl(blobId, 'image') || await getBlobObjectUrl(blobId))) || fallback;
    if (src) img.src = src;
  });
}

// shows the preview of a stored video in the <img> inside `box`
function lazyPoster(box, blobId) {
  if (!blobId) return;
  whenVisible(box, async () => {
    const src = await thumbUrl(blobId, 'video');
    if (src) box.querySelector('img').src = src;
  });
}

/* ---- paging ---- */
// Draws the first page and adds the next one when its button comes into view.
// `grid.dataset.shown` keeps the length across redraws; clear it to start over.
function renderPaged(grid, lead, items, build) {
  dropLazy(grid);
  let shown = Math.min(items.length, Number(grid.dataset.shown) || PAGE_SIZE);
  grid.replaceChildren(...lead, ...items.slice(0, shown).map(build));
  const addMore = () => {
    if (shown >= items.length) return;
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'btn-soft load-more';
    more.textContent = `Show more (${items.length - shown} left)`;
    const load = () => {
      if (!more.isConnected) return;
      lazyObserver?.unobserve(more);
      more.remove();
      const next = items.slice(shown, shown + PAGE_SIZE);
      shown += next.length;
      grid.dataset.shown = shown;
      grid.append(...next.map(build));
      addMore();
    };
    more.onclick = load;
    grid.append(more);
    whenVisible(more, load);
  };
  addMore();
}

/* ---- deleting ---- */
// `exceptFilms`: film records that are about to go (see filmDelete)
function blobIdsInUse(exceptFilms = []) {
  const used = new Set();
  const add = item => { if (item?.blobId) used.add(item.blobId); };
  for (const h of [...state.hist, ...vidState.hist]) (h.outputs || []).forEach(add);
  for (const c of state.chars) (c.refs || []).forEach(add);
  state.refs.forEach(add);
  for (const slots of [vidState.slots, ...Object.values(vidState.slotsByModel)]) Object.values(slots).flat().forEach(add);
  for (const list of [...Object.values(state.subjectsByModel), ...Object.values(vidState.subjectsByModel)]) subjectFiles(list).forEach(add);
  Object.values(vidState.voicesByModel).flat().forEach(v => add(v.audio));
  omniList('characters').forEach(add);
  sheetFiles().forEach(add);
  filmFileIds(exceptFilms).forEach(id => used.add(id));
  return used;
}

async function deleteBlob(id, { keepFile = false } = {}) {
  const rec = await dbGet('blobs', id);
  if (rec?.path && !keepFile && !(folderState.ready && await removeFolderFile(rec.path))) return false;
  await dbDel('blobs', id);
  for (const cache of [objUrlCache, thumbUrlCache]) {
    if (!cache.has(id)) continue;
    URL.revokeObjectURL(cache.get(id));
    cache.delete(id);
  }
  return true;
}

// 'files', 'keep', or null for cancel
function askAboutFiles(title, count) {
  return new Promise(resolve => {
    const done = answer => {
      $('deleteModal').hidden = true;
      resolve(answer);
    };
    $('delTitle').textContent = title;
    $('delText').textContent = `${count} file(s) of this are saved in your folder. Delete the files too?`;
    $('delFiles').onclick = async () => {
      if (!folderState.ready) await allowFolder();   // needs this tap
      done('files');
    };
    $('delKeep').onclick = () => done('keep');
    $('delCancel').onclick = () => done(null);
    $('deleteModal').onclick = e => { if (e.target === $('deleteModal')) done(null); };
    $('deleteModal').hidden = false;
  });
}

async function removeHistoryEntries(kind, entries, title = 'Delete this entry?') {
  if (!entries.length) return;
  const ids = [...new Set(entries.flatMap(h => (h.outputs || []).map(o => o.blobId).filter(Boolean)))];
  let files = 0;
  for (const id of ids) if ((await dbGet('blobs', id))?.path) files++;
  let answer = 'files';
  if (files) answer = await askAboutFiles(title, files);
  else if (!confirm(ids.length ? `${title}\n\nThe copy saved in the browser is removed too.` : title)) return;
  if (!answer) return;

  const gone = new Set(entries.map(h => h.id));
  const video = kind === 'video';
  for (const id of gone) await dbDel(video ? 'video_history' : 'history', id);
  const owner = video ? vidState : state;
  owner.hist = owner.hist.filter(h => !gone.has(h.id));
  gone.forEach(id => owner.selectedHistIds.delete(id));

  const filmsKnown = await filmReadFiles();   // without that list a film could lose its files
  const used = blobIdsInUse();
  let stuck = 0;
  for (const id of filmsKnown ? ids : []) {
    if (!used.has(id) && !await deleteBlob(id, { keepFile: answer === 'keep' })) stuck++;
  }
  if (video) {
    await renderVidHistory();
    refreshVidTaskIdPicker();
  } else {
    await renderHistory();
  }
  await updateStorageStats();
  if (stuck) toast(`${stuck} file(s) could not be deleted and are still in the folder.`, 'warn', 6000);
  if (!filmsKnown && ids.length) toast('The files were kept, because the list of files used in films could not be read.', 'warn', 6000);
}
