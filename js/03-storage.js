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

async function saveBlob(blob, mediaType = '') {
  const id = uid('blob');
  const mime = blob.type || (mediaType === 'video' ? 'video/mp4' : (mediaType === 'audio' ? 'audio/mpeg' : 'image/png'));
  const mType = mediaType || (mime.startsWith('video/') ? 'video' : (mime.startsWith('audio/') ? 'audio' : 'image'));
  await dbPut('blobs', { id, blob, mime, mediaType: mType, size: blob.size || 0, createdAt: Date.now() });
  return id;
}

async function getBlobRecord(blobId) {
  if (!blobId) return null;
  const rec = await dbGet('blobs', blobId);
  return rec && rec.blob ? rec.blob : null;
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
    for (const b of blobs) {
      const sz = b.size || (b.blob ? b.blob.size : 0);
      const t = b.mediaType || (b.mime?.startsWith('video/') ? 'video' : (b.mime?.startsWith('audio/') ? 'audio' : 'image'));
      if (t === 'video') { vidB += sz; vidC++; }
      else if (t === 'audio') { audB += sz; audC++; }
      else { imgB += sz; imgC++; }
    }
    const totMb = ((imgB + vidB + audB) / (1024 * 1024)).toFixed(2);
    const vCount = (typeof vidState !== 'undefined' && vidState.hist) ? vidState.hist.length : 0;
    $('storageStats').textContent = `IndexedDB v2 · ${state.chars.length} chars · ${state.hist.length} image jobs · ${vCount} video/audio jobs · Total ${totMb} MB`;
    if ($('statImgMb')) {
      $('statImgMb').textContent = `${(imgB / (1024 * 1024)).toFixed(2)} MB`;
      $('statImgCnt').textContent = `${imgC} cached`;
      $('statVidMb').textContent = `${(vidB / (1024 * 1024)).toFixed(2)} MB`;
      $('statVidCnt').textContent = `${vidC} cached`;
      $('statAudMb').textContent = `${(audB / (1024 * 1024)).toFixed(2)} MB`;
      $('statAudCnt').textContent = `${audC} cached`;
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

