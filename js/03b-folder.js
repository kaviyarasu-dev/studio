'use strict';
/* =========================
   SAVE FOLDER: results and attachments as real files on this device
   A record in the "blobs" store holds either the bytes (`blob`) or the place of the file inside
   the chosen folder (`path`). Only the published page may use a folder: a page opened as a file
   shares its storage with the older single-file studios, which cannot read a path.
   ========================= */
const FOLDER_DB = 'kie_studio_folder';
const OLD_HISTORY_FILE = 'kie-old-history.json';
const MEDIA_DIR = { image: 'images', video: 'videos', audio: 'audio' };
const FOLDER_PATH = /^(images|videos|audio|uploads)\/[^\\/]+$/;   // the only places a list read from the folder may name
const folderState = { handle: null, ready: false, warned: false, oldHistory: null };

const folderSupported = () => typeof window.showDirectoryPicker === 'function' && location.protocol !== 'file:';

// the chosen folder is remembered in a database of its own, so the shared one keeps its version
function folderStore(mode, run) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(FOLDER_DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('handles');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('handles', mode);
      const req = run(tx.objectStore('handles'));
      tx.oncomplete = () => { open.result.close(); resolve(req.result); };
      tx.onabort = () => { open.result.close(); reject(tx.error); };
    };
  });
}

// `ask` shows the browser's prompt, which is only possible right after a tap
async function folderAccess(handle, ask) {
  const opts = { mode: 'readwrite' };
  if (!handle.queryPermission) return true;
  if (await handle.queryPermission(opts) === 'granted') return true;
  return ask ? await handle.requestPermission(opts) === 'granted' : false;
}

async function loadFolder() {
  if (!folderSupported()) return;
  try {
    folderState.handle = await folderStore('readonly', s => s.get('main')) || null;
    folderState.ready = !!folderState.handle && await folderAccess(folderState.handle, false);
  } catch {
    folderState.handle = null;
    folderState.ready = false;
  }
}

async function chooseFolder() {
  let handle;
  try {
    handle = await window.showDirectoryPicker({ mode: 'readwrite', id: 'kie-studio' });
    if (!await folderAccess(handle, true)) return toast('The browser did not allow saving into that folder.', 'err');
    await folderStore('readwrite', s => s.put(handle, 'main'));
  } catch (e) {
    if (e.name !== 'AbortError') toast('That folder cannot be used: ' + e.message, 'err', 6000);
    return;
  }
  Object.assign(folderState, { handle, ready: true, warned: false, oldHistory: null });
  await folderConnected();
  const missing = await countMissingFiles();
  if (missing) toast(`${missing} earlier file(s) are not in "${handle.name}". Copy the images, videos, audio and uploads folders from the old place into it.`, 'warn', 9000);
}

async function allowFolder() {
  if (!folderState.handle) return;
  try {
    folderState.ready = await folderAccess(folderState.handle, true);
  } catch (e) {
    return toast(e.message, 'err');
  }
  if (folderState.ready) await folderConnected();
}

/* ---- files ---- */
async function folderFile(path, create = false) {
  const [dir, name] = path.split('/');
  const sub = await folderState.handle.getDirectoryHandle(dir, { create });
  return sub.getFileHandle(name, { create });
}

async function sameBytes(a, b) {
  if (a.size !== b.size) return false;
  if (!crypto.subtle) return true;
  const [x, y] = await Promise.all([a, b].map(async f => new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))));
  return x.every((v, i) => v === y[i]);
}

// done only when the file is on disk and reads back the same
async function writeFolderFile(path, blob) {
  const file = await folderFile(path, true);
  try {
    const out = await file.createWritable();
    try {
      await out.write(blob);
      await out.close();
    } catch (e) {
      await out.abort().catch(() => {});
      throw e;
    }
    if (!await sameBytes(await file.getFile(), blob)) throw new Error('the saved file does not match');
  } catch (e) {
    await removeFolderFile(path);
    throw e;
  }
}

async function readFolderFile(rec) {
  if (!folderState.ready) return null;
  try {
    const file = await (await folderFile(rec.path)).getFile();
    return file.slice(0, file.size, rec.mime);
  } catch {
    return null;
  }
}

async function removeFolderFile(path) {
  const [dir, name] = path.split('/');
  try {
    await (await folderState.handle.getDirectoryHandle(dir)).removeEntry(name);
    return true;
  } catch (e) {
    return e.name === 'NotFoundError';
  }
}

// e.g. videos/2026-12-25_15-04_veo31_gen_k3x9qa.mp4
function folderPath(rec, { label = '', made = false } = {}) {
  const d = new Date(rec.createdAt || Date.now());
  const two = n => String(n).padStart(2, '0');
  const when = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}_${two(d.getHours())}-${two(d.getMinutes())}`;
  const name = label.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[^a-z0-9_-]+/gi, '-').slice(0, 40) || 'file';
  const dir = made ? MEDIA_DIR[mediaOf(rec)] : 'uploads';
  return `${dir}/${when}_${name}_${rec.id.slice(-6)}.${inferExt(rec.mime, label)}`;
}

// which model made each saved result
function modelByBlob(...histories) {
  const made = new Map();
  for (const h of histories.flat()) for (const o of h.outputs || []) if (o.blobId) made.set(o.blobId, h.modelKey || 'result');
  return made;
}

// Browser copies (older history, imports, results that arrived before access was allowed)
// become files. A copy is removed only after its file has been read back and compared.
async function moveToFolder() {
  const result = { moved: 0, failed: 0 };
  if (!folderState.ready || !db) return result;
  const run = async () => {
    const made = modelByBlob(state.hist, vidState.hist);
    for (const id of await idbReq('blobs', 'readonly', st => st.getAllKeys())) {
      const rec = await dbGet('blobs', id);
      if (!rec?.blob) continue;
      const path = folderPath(rec, { label: made.get(id) || rec.label || '', made: made.has(id) || rec.made });
      try {
        await writeFolderFile(path, rec.blob);
        await dbEdit('blobs', id, current => {
          const next = { ...current, path };
          delete next.blob;
          return next;
        });
        result.moved++;
      } catch {
        result.failed++;
      }
    }
  };
  await (navigator.locks ? navigator.locks.request('kie-move-files', run) : run());
  return result;
}

async function countMissingFiles() {
  let missing = 0;
  for (const rec of await dbGetAll('blobs')) {
    if (rec.path && !await folderFile(rec.path).then(() => true, () => false)) missing++;
  }
  return missing;
}

async function folderConnected() {
  const { moved, failed } = await moveToFolder();
  if (moved) toast(`Moved ${moved} saved file(s) from the browser into "${folderState.handle.name}".`, 'ok', 5000);
  if (failed) toast(`${failed} file(s) could not be written to the folder. They stay in the browser.`, 'warn', 7000);
  folderState.oldHistory = await readOldHistory();
  await reloadDataFromDB();
  await renderRefs();
  await renderVidSlots();
  paintFolderUi();
  if (typeof filmCopyOutdated === 'function') await filmCopyOutdated();   // its file may still be loading
}

/* ---- history carried over from the single-file studio ---- */
async function readOldHistory() {
  try {
    const file = await (await folderState.handle.getFileHandle(OLD_HISTORY_FILE)).getFile();
    const data = JSON.parse(await file.text());
    if (data?.app !== 'kie-studio-move' || !Array.isArray(data.history)) return null;
    let done = '';
    try { done = localStorage.getItem('kie_moved_at') || ''; } catch {}
    return data.exportedAt === done ? null : data;
  } catch {
    return null;
  }
}

async function importOldHistory() {
  const data = folderState.oldHistory;
  if (!data) return;
  let missing = 0;
  for (const rec of data.blobs || []) {
    if (!FOLDER_PATH.test(rec.path || '') || await dbGet('blobs', rec.id)) continue;
    const there = await folderFile(rec.path).then(h => h.getFile()).then(f => f.size === rec.size, () => false);
    if (there) await dbPut('blobs', rec);
    else missing++;
  }
  // entries made here since then are never overwritten
  for (const [store, list] of [['characters', data.characters], ['history', data.history], ['video_history', data.video_history]]) {
    for (const item of list || []) if (item?.id && !await dbGet(store, item.id)) await dbPut(store, item);
  }
  try { localStorage.setItem('kie_moved_at', data.exportedAt); } catch {}
  folderState.oldHistory = null;
  await reloadDataFromDB();
  paintFolderUi();
  toast(`Old history imported.${missing ? ` ${missing} file(s) were not found in the folder.` : ''}`, missing ? 'warn' : 'ok', 6000);
}

/* ---- the bar under the header and the Settings block ---- */
function folderBarContent() {
  const { handle, ready, oldHistory } = folderState;
  if (!db) return { text: 'This page cannot save anything here. Open the published https link in Chrome.' };
  if (handle && !ready) return { text: `Your files are in the folder "${handle.name}". Allow access to show and save them.`, action: 'Allow', run: allowFolder };
  if (oldHistory) {
    return {
      text: `This folder holds your old history (${oldHistory.history.length} image and ${(oldHistory.video_history || []).length} video entries).`,
      action: 'Import', run: importOldHistory, later: () => { folderState.oldHistory = null; }
    };
  }
  let dismissed = '';
  try { dismissed = localStorage.getItem('kie_folder_later') || ''; } catch {}
  if (folderSupported() && !handle && !dismissed) {
    return {
      text: 'Choose a folder once to save results as files on this device.',
      action: 'Choose folder', run: chooseFolder, later: () => { try { localStorage.setItem('kie_folder_later', '1'); } catch {} }
    };
  }
  return { text: '' };
}

function paintFolderUi() {
  const { text, action, run, later } = folderBarContent();
  $('folderBar').hidden = !text;
  $('folderBarText').textContent = text;
  $('folderBarAction').hidden = !action;
  $('folderBarAction').textContent = action || '';
  $('folderBarAction').onclick = run ? () => run() : null;
  $('folderBarLater').hidden = !later;
  $('folderBarLater').onclick = later ? () => { later(); paintFolderUi(); } : null;

  const { handle, ready } = folderState;
  $('folderStatus').textContent = location.protocol === 'file:'
    ? 'This page is opened as a file, so it keeps files in the browser. Use the published https page to save into a folder.'
    : !folderSupported()
      ? 'This browser cannot save into a folder. Files stay in the browser; use the download buttons.'
      : handle
        ? (ready ? `Saving into "${handle.name}" (images, videos, audio, uploads).` : `"${handle.name}" is chosen. Access has to be allowed again.`)
        : 'No folder chosen. Files stay in the browser.';
  $('folderPickBtn').hidden = !folderSupported();
  $('folderPickBtn').textContent = handle ? 'Change folder' : 'Choose folder';
  $('folderAllowBtn').hidden = !(handle && !ready);
}

function bindFolderEvents() {
  $('folderPickBtn').onclick = () => chooseFolder();
  $('folderAllowBtn').onclick = () => allowFolder();
}
