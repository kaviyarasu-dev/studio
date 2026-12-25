'use strict';
/* =========================
   6. ANTHROPIC PROMPT ENHANCER (exact v5 spec)
   ========================= */
async function enhancePromptWithClaude(rawText, fieldType) {
  const apiKey = getAnthropicKey();
  if (!apiKey) throw new Error('Save your Anthropic API key first.');
  const trimmed = (rawText || '').trim();
  if (!trimmed) throw new Error('Enter a prompt first before enhancing.');

  const isVideoField = fieldType === 'video_main' || fieldType === 'video_negative';
  const m = isVideoField ? getVidModel() : getModel();
  const limitNote = m.maxPrompt ? `Keep the result strictly under ${m.maxPrompt} characters.` : 'Keep the result concise and vivid.';

  const roleGuides = {
    main: `Enhance this image generation/edit prompt for the model "${m.name}" (${m.desc}) in "${state.mode}" mode. Preserve the user's exact subject, intent, text, and constraints while elevating composition, lighting, camera framing, material textures, and visual clarity. ${limitNote}`,
    end_frame: `Enhance this scene End Frame prompt for "${m.name}". It describes how the shot evolves from the Start Frame while preserving scene, lighting, and character continuity. ${limitNote}`,
    appearance: `Refine these character appearance notes into a crisp, consistent visual reference description (face, hair, build, outfit, key distinguishing details, style) optimized for multi-scene character consistency. Keep it compact (1–3 sentences).`,
    negative: `Refine and strengthen this negative prompt for "${m.name}" into a clean, comma-separated list of unwanted visual artifacts and traits, keeping everything the user asked to avoid and adding only high-value complementary terms.`,
    video_main: `Enhance this AI video/audio generation prompt for "${m.name}" (${m.desc}). Elevate cinematic camera movement (dolly, tracking, pan, lens focal length), subject motion choreography, temporal pacing, lighting continuity, and synchronized sound/dialogue/SFX cues. CRITICAL: preserve every reference tag verbatim (such as @image_1, @video_1, @audio_1, @Video1, @Image1, or [Shot X] timestamps) if present. ${limitNote}`,
    video_negative: `Refine this video negative prompt for "${m.name}" into a crisp comma-separated list targeting temporal flicker, morphing, distorted faces/hands, jitter, and artifacts while keeping everything the user asked to avoid.`
  };

  const system = [
    isVideoField ? 'You are an expert AI film director and video prompt engineer.' : 'You are an expert AI image prompt engineer.',
    roleGuides[fieldType] || roleGuides.main,
    'Return ONLY the final enhanced prompt text. Do not include explanations, labels, markdown formatting, code fences, or surrounding quotes.'
  ].join(' ');

  let userMsg = trimmed;
  if (fieldType === 'end_frame') {
    const startFrame = $('prompt').value.trim();
    if (startFrame) {
      userMsg = 'Start Frame context (for continuity only, do not repeat verbatim):\n' + startFrame + '\n\nEnd Frame prompt to enhance:\n' + trimmed;
    }
  }

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      model: ANTHROPIC_MODEL,
      max_tokens: 4096,
      thinking: { type: 'adaptive' },
      output_config: { effort: ANTHROPIC_EFFORT },
      system,
      messages: [{ role: 'user', content: userMsg }]
    })
  });

  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(j.error?.message || j.message || `Anthropic API error (${res.status})`);
  }
  const text = (j.content || [])
    .filter(b => b && b.type === 'text')
    .map(b => b.text)
    .join('\n')
    .trim()
    .replace(/^```[a-z]*\n?/i, '')
    .replace(/\n?```$/i, '')
    .replace(/^["']([\s\S]*)["']$/, '$1')
    .trim();

  if (!text) {
    throw new Error(j.stop_reason === 'max_tokens'
      ? 'Anthropic hit max_tokens before returning text. Try a shorter prompt.'
      : 'Anthropic returned an empty response.');
  }
  return text;
}

function attachEnhanceControls(inputEl, aiBtn, undoBtn, fieldType) {
  let prevValue = null;
  aiBtn.onclick = async () => {
    const current = inputEl.value.trim();
    if (!current) {
      toast('Enter text in this prompt box first before enhancing.', 'err');
      inputEl.focus();
      return;
    }
    if (!getAnthropicKey()) {
      toast('Save your Anthropic API key first.', 'err');
      openSettingsModal('anthropicKey');
      return;
    }
    const origLabel = aiBtn.textContent;
    aiBtn.disabled = true;
    aiBtn.textContent = 'Enhancing…';
    try {
      const enhanced = await enhancePromptWithClaude(current, fieldType);
      prevValue = inputEl.value;
      inputEl.value = enhanced;
      undoBtn.hidden = false;
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      toast(`Prompt enhanced with ${ANTHROPIC_MODEL}. Click Undo to revert.`, 'ok');
    } catch (err) {
      toast('Enhance error: ' + err.message, 'err', 5500);
    } finally {
      aiBtn.disabled = false;
      aiBtn.textContent = origLabel;
    }
  };
  undoBtn.onclick = () => {
    if (prevValue === null) return;
    inputEl.value = prevValue;
    prevValue = null;
    undoBtn.hidden = true;
    inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    toast('Reverted to previous prompt.');
  };
}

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

