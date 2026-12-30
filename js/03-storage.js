'use strict';
/* =========================
   2. INDEXEDDB STORAGE ENGINE (100% compatible with v2/v5 DB)
   ========================= */
const DB_NAME = 'kie_character_studio_v2';
const DB_VER = 2;
let db = null;
const objUrlCache = new Map();

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = e => {
      const d = e.target.result;
      if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('characters')) d.createObjectStore('characters', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('history')) d.createObjectStore('history', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('video_history')) d.createObjectStore('video_history', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbReq(storeName, mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = fn(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const dbGetAll = s => idbReq(s, 'readonly', st => st.getAll());
const dbGet    = (s, k) => idbReq(s, 'readonly', st => st.get(k));
const dbPut    = (s, v) => idbReq(s, 'readwrite', st => st.put(v));
const dbDel    = (s, k) => idbReq(s, 'readwrite', st => st.delete(k));
const dbClear  = s => idbReq(s, 'readwrite', st => st.clear());

const uid = (p='id') => p + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2,8);

const mediaOf = rec => rec.mediaType
  || (rec.mime?.startsWith('video/') ? 'video' : (rec.mime?.startsWith('audio/') ? 'audio' : 'image'));

// read, change and write one record in a single transaction
function dbEdit(storeName, key, change) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    store.get(key).onsuccess = e => { if (e.target.result) store.put(change(e.target.result)); };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}

// into the chosen folder when it can be written, otherwise into the browser
async function storeBlobRecord(rec, blob, where = {}) {
  if (folderState.ready) {
    const path = folderPath(rec, where);
    try {
      await writeFolderFile(path, blob);
      await dbPut('blobs', { ...rec, path });
      return;
    } catch (e) {
      if (!folderState.warned) toast(`Could not save into the folder (${e.message}). The file is kept in the browser for now.`, 'warn', 7000);
      folderState.warned = true;
    }
  }
  await dbPut('blobs', { ...rec, blob, ...where });
}

// `where`: { label: part of the file name, made: true for a generated result }
async function saveBlob(blob, mediaType = '', where = {}) {
  const id = uid('blob');
  const mime = blob.type || (mediaType === 'video' ? 'video/mp4' : (mediaType === 'audio' ? 'audio/mpeg' : 'image/png'));
  const rec = { id, mime, mediaType: mediaType || mediaOf({ mime }), size: blob.size || 0, createdAt: Date.now() };
  await storeBlobRecord(rec, blob, where);
  return id;
}

async function getBlobRecord(blobId) {
  if (!blobId) return null;
  const rec = await dbGet('blobs', blobId);
  if (!rec) return null;
  return rec.blob || (rec.path ? readFolderFile(rec) : null);
}

async function getBlobObjectUrl(blobId) {
  if (!blobId) return null;
  if (objUrlCache.has(blobId)) return objUrlCache.get(blobId);
  const blob = await getBlobRecord(blobId);
  if (!blob) return null;
  const u = URL.createObjectURL(blob);
  objUrlCache.set(blobId, u);
  return u;
}

function blobToDataURL(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}

function dataURLToBlob(dataUrl) {
  const [head, b64] = dataUrl.split(',');
  const mime = (head.match(/:(.*?);/) || [])[1] || 'image/png';
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

async function updateStorageStats() {
  try {
    const blobs = await dbGetAll('blobs');
    let imgB = 0, imgC = 0, vidB = 0, vidC = 0, audB = 0, audC = 0;
    let folderB = 0;
    for (const b of blobs) {
      const sz = b.size || (b.blob ? b.blob.size : 0);
      const t = mediaOf(b);
      if (b.path) folderB += sz;
      if (t === 'video') { vidB += sz; vidC++; }
      else if (t === 'audio') { audB += sz; audC++; }
      else { imgB += sz; imgC++; }
    }
    const totMb = ((imgB + vidB + audB) / (1024 * 1024)).toFixed(2);
    const kept = await navigator.storage?.persisted?.().catch(() => false);
    const vCount = (typeof vidState !== 'undefined' && vidState.hist) ? vidState.hist.length : 0;
    $('storageStats').textContent = `IndexedDB v2 · ${state.chars.length} chars · ${state.hist.length} image jobs · ${vCount} video/audio jobs · Total ${totMb} MB (${(folderB / (1024 * 1024)).toFixed(2)} MB in the folder) · ${kept ? 'The browser keeps this until you clear its data' : 'The browser may delete this when space runs low'}`;
    if ($('statImgMb')) {
      $('statImgMb').textContent = `${(imgB / (1024 * 1024)).toFixed(2)} MB`;
      $('statImgCnt').textContent = `${imgC} saved`;
      $('statVidMb').textContent = `${(vidB / (1024 * 1024)).toFixed(2)} MB`;
      $('statVidCnt').textContent = `${vidC} saved`;
      $('statAudMb').textContent = `${(audB / (1024 * 1024)).toFixed(2)} MB`;
      $('statAudCnt').textContent = `${audC} saved`;
    }
  } catch {
    $('storageStats').textContent = 'IndexedDB active';
  }
}

async function migrateLegacyLocalStorage() {
  try {
    const oldChars = JSON.parse(localStorage.getItem('chars') || 'null');
    const oldHist = JSON.parse(localStorage.getItem('hist') || 'null');
    if (Array.isArray(oldChars) && oldChars.length && !localStorage.getItem('migrated_v2')) {
      for (const c of oldChars) {
        await dbPut('characters', {
          id: uid('char'),
          name: c.name || 'Imported Character',
          desc: c.desc || '',
          refs: c.url ? [{ blobId: null, remoteUrl: c.url, uploadedAt: 0 }] : [],
          createdAt: Date.now()
        });
      }
    }
    if (Array.isArray(oldHist) && oldHist.length && !localStorage.getItem('migrated_v2')) {
      for (const h of oldHist) {
        await dbPut('history', {
          id: uid('hist'),
          createdAt: Date.now(),
          modelKey: 'nbpro',
          modelId: 'legacy',
          modelName: 'Legacy Import',
          category: 'generate',
          mode: 'simple',
          prompt: h.prompt || '',
          endPrompt: '',
          options: {},
          extraJson: '',
          outputs: h.url ? [{ url: h.url, blobId: null, cached: false }] : []
        });
      }
    }
    if (oldChars || oldHist) localStorage.setItem('migrated_v2', '1');
  } catch {}
}

