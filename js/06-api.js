'use strict';
/* =========================
   7. KIE.AI API & SMART CACHING
   ========================= */
async function api(url, body) {
  const key = getKey();
  if (!key) throw new Error('Save your Kie.ai API key first.');
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || (j.code && j.code !== 200)) {
    const err = new Error(j.msg || j.message || `Request failed (${res.status})`);
    err.code = j.code || res.status;
    err.data = j.data;
    throw err;
  }
  return j.data ?? j;
}

async function uploadBlobToKie(blob, fileName = 'ref.png', uploadPath = 'studio') {
  const key = getKey();
  if (!key) throw new Error('Save your Kie.ai API key first.');
  const safeName = Date.now() + '-' + (fileName || 'file.bin').replace(/[^a-zA-Z0-9._-]/g, '_');

  // Binary multipart stream upload for large files (>10 MB, e.g. videos/audio)
  if (blob.size > 10 * 1024 * 1024) {
    const fd = new FormData();
    fd.append('file', blob, safeName);
    fd.append('uploadPath', uploadPath);
    fd.append('fileName', safeName);
    const res = await fetch('https://kieai.redpandaai.co/api/file-stream-upload', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key },
      body: fd
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || (j.code && j.code !== 200)) {
      throw new Error(j.msg || j.message || `Stream upload failed (${res.status})`);
    }
    const d = j.data ?? j;
    const url = d.downloadUrl || d.fileUrl || d.url;
    if (!url) throw new Error('Stream upload succeeded but no downloadUrl returned.');
    return url;
  }

  // Base64 upload for files <= 10 MB
  const base64Data = await blobToDataURL(blob);
  const d = await api('https://kieai.redpandaai.co/api/file-base64-upload', {
    base64Data,
    uploadPath,
    fileName: safeName
  });
  const url = d.downloadUrl || d.fileUrl || d.url;
  if (!url) throw new Error('Upload succeeded but no downloadUrl returned.');
  return url;
}

async function uploadUrlToKie(fileUrl, fileName = 'remote-file', uploadPath = 'studio') {
  const safeName = Date.now() + '-' + (fileName || 'remote').replace(/[^a-zA-Z0-9._-]/g, '_');
  const d = await api('https://kieai.redpandaai.co/api/file-url-upload', {
    fileUrl,
    uploadPath,
    fileName: safeName
  });
  const url = d.downloadUrl || d.fileUrl || d.url;
  if (!url) throw new Error('URL upload succeeded but no downloadUrl returned.');
  return url;
}

// Kie.ai temporary uploaded files expire after ~24h; re-upload from local IndexedDB after 20h
const REF_TTL_MS = 20 * 60 * 60 * 1000;
async function ensureFreshRemoteUrl(refObj, onPersist) {
  // a link with no saved copy behind it that Kie has already deleted
  if (!refObj.blobId && refObj.expiresAt && Date.now() > refObj.expiresAt) throw new Error('These speaker masks have expired. Press "Detect speakers" again.');
  const fresh = refObj.remoteUrl && refObj.uploadedAt && (Date.now() - refObj.uploadedAt < REF_TTL_MS);
  if (fresh) return refObj.remoteUrl;
  if (refObj.blobId) {
    const blob = await getBlobRecord(refObj.blobId);
    if (blob) {
      const newUrl = await uploadBlobToKie(blob, refObj.name || 'ref.png');
      refObj.remoteUrl = newUrl;
      refObj.uploadedAt = Date.now();
      if (onPersist) await onPersist();
      return newUrl;
    }
  }
  const rec = refObj.blobId ? await dbGet('blobs', refObj.blobId) : null;
  if (rec?.path && !folderState.ready) throw new Error('Allow access to your save folder first (the bar at the top), then try again.');
  if (refObj.remoteUrl) return refObj.remoteUrl;
  throw new Error(rec?.path ? `The file ${rec.path} is not in the save folder any more.` : 'Reference image has neither a local Blob nor a valid URL.');
}

// the file behind a Kie result link, or null when the browser is not allowed to read it
async function downloadKieFile(origUrl) {
  let fetchUrl = origUrl;
  try {
    const dl = await api('https://api.kie.ai/api/v1/common/download-url', { url: origUrl });
    if (typeof dl === 'string' && dl.startsWith('http')) fetchUrl = dl;
    else if (dl && dl.url) fetchUrl = dl.url;
  } catch {}

  for (const target of [fetchUrl, origUrl]) {
    try {
      const r = await fetch(target);
      if (!r.ok) continue;
      const blob = await r.blob();
      if (blob && blob.size > 0) return blob;
    } catch {}
  }
  return null;
}

async function cacheGeneratedOutput(origUrl, label) {
  const blob = await downloadKieFile(origUrl);
  if (!blob) return { url: origUrl, blobId: null, cached: false };
  return { url: origUrl, blobId: await saveBlob(blob, '', { label, made: true }), cached: true };
}

