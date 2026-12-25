'use strict';
/* =========================
   ELEMENTS & VOICES: things a Kling prompt calls by @name (used by both studios)
   ========================= */
const SUBJECT_TAGS = ['character','animal','prop','costume','scene','effect','others'];
const newSubject = name => ({ name, desc: '', tag: '', images: [], video: null, audio: null, start: '', end: '' });
const subjectFiles = list => list.flatMap(s => [...(s.images || []), s.video, s.audio]).filter(Boolean);

// a name the prompt can use, not taken yet
function safeSubjectName(raw, taken) {
  let base = String(raw || '').replace(/[^\u4e00-\u9fa5A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 17) || 'element';
  if (RESERVED_NAME.test(base)) base = 'my_' + base.slice(0, 14);
  const used = new Set(taken.map(x => x.name.trim().toLowerCase()));
  let name = base;
  for (let i = 2; used.has(name.toLowerCase()); i++) name = base + i;
  return name;
}

// the next free "element1", "voice1" …
function numberedName(prefix, taken) {
  const used = new Set(taken.map(x => x.name.trim().toLowerCase()));
  let i = 1;
  while (used.has(prefix + i)) i++;
  return prefix + i;
}

// Keeps a picked file on this device and sends a copy to Kie. Returns null when the file cannot be used.
async function makeUploadItem(file, media, { types, maxMB, uploadPath = 'studio' } = {}) {
  const problem = file.type && !file.type.startsWith(media + '/') ? `not a ${media} file` : fileProblem(file, types, maxMB);
  if (problem) {
    toast(`${file.name}: ${problem}.`, 'err', 6000);
    return null;
  }
  const blobId = await saveBlob(file, media, { label: file.name });
  let remoteUrl = '', uploadedAt = 0;
  if (getKey()) {
    toast(`Uploading ${file.name} (${formatBytes(file.size)})…`, '', 2400);
    try {
      remoteUrl = await uploadBlobToKie(file, file.name, uploadPath);
      uploadedAt = Date.now();
    } catch (err) {
      toast(`${file.name}: upload failed (${err.message}). It stays attached and is uploaded again when you generate.`, 'warn', 6000);
    }
  }
  const extension = media === 'video' ? 'mp4' : media === 'audio' ? 'mp3' : 'png';
  return { blobId, remoteUrl, uploadedAt, name: file.name || `${media}.${extension}`, media, size: file.size || 0 };
}

/* --- the panel --- */
// `changed(redraw)` is called after every edit; typing does not redraw, so the cursor stays where it is
function renderSubjectsPanel(host, { cfg, voicesCfg, list, voices, changed }) {
  host.hidden = !cfg;
  host.replaceChildren();
  if (!cfg) return;

  const head = document.createElement('div');
  const characters = state.chars.filter(c => c.refs?.length);
  head.className = 'block-label';
  head.innerHTML = `
    <span class="block-title">Elements <span class="pill mono">${list.length}/${cfg.max}</span></span>
    <span class="row" style="gap:4px">
      ${characters.length ? '<select class="subject-from"><option value="">+ From character…</option></select>' : ''}
      <button type="button" class="btn-soft btn-xs subject-add">+ New</button>
    </span>`;
  const note = document.createElement('div');
  note.className = 'muted subject-note';
  note.textContent = `Call each one in the prompt as @name. ${cfg.video ? '2–4 photos of the same subject, or one video.' : '2–4 photos of the same subject.'}`;
  host.append(head, note);

  const full = () => {
    if (list.length < cfg.max) return false;
    toast(`This model takes at most ${cfg.max} elements.`, 'warn');
    return true;
  };
  head.querySelector('.subject-add').onclick = () => {
    if (full()) return;
    list.push(newSubject(numberedName('element', [...list, ...voices])));
    changed(true);
  };
  const from = head.querySelector('.subject-from');
  if (from) {
    for (const c of characters) from.add(new Option(`${c.name} (${c.refs.length} photos)`, c.id));
    from.onchange = () => {
      const c = state.chars.find(x => x.id === from.value);
      if (!c || full()) return changed(true);
      const s = newSubject(safeSubjectName(c.name, [...list, ...voices]));
      s.desc = (c.desc || '').slice(0, cfg.descMax);
      if (cfg.tag) s.tag = 'character';
      s.images = c.refs.slice(0, 4).map(r => ({ blobId: r.blobId, remoteUrl: r.remoteUrl, uploadedAt: r.uploadedAt, name: r.name || 'ref.png', media: 'image' }));
      list.push(s);
      changed(true);
      if (s.images.length < 2) toast(`"${c.name}" has 1 photo. An element needs 2–4: add one more.`, 'warn', 5000);
    };
  }

  list.forEach((s, i) => host.append(subjectCard(cfg, s, () => { list.splice(i, 1); changed(true); }, changed)));

  if (!voicesCfg) return;
  const vhead = document.createElement('div');
  vhead.className = 'block-label';
  vhead.innerHTML = `
    <span class="block-title">Voices <span class="pill mono">${voices.length}/${voicesCfg.max}</span></span>
    <button type="button" class="btn-soft btn-xs">+ Voice</button>`;
  vhead.querySelector('button').onclick = () => {
    if (voices.length >= voicesCfg.max) return toast(`At most ${voicesCfg.max} voices.`, 'warn');
    voices.push({ name: numberedName('voice', [...list, ...voices]), audio: null });
    changed(true);
  };
  host.append(vhead);
  voices.forEach((v, i) => {
    const card = document.createElement('div');
    card.className = 'subject-card';
    card.innerHTML = `
      <div class="input-group">
        <input type="text" class="s-name" maxlength="20" placeholder="name (used as @name)" value="${esc(v.name)}">
        <button type="button" class="btn-danger btn-xs s-del" title="Remove">×</button>
      </div>`;
    card.querySelector('.s-name').oninput = e => { v.name = e.target.value; changed(false); };
    card.querySelector('.s-del').onclick = () => { voices.splice(i, 1); changed(true); };
    card.append(fileRow({ item: v.audio, media: 'audio', label: '+ Audio', set: item => { v.audio = item; }, changed }));
    host.append(card);
  });
}

function subjectCard(cfg, s, remove, changed) {
  const card = document.createElement('div');
  card.className = 'subject-card';
  card.innerHTML = `
    <div class="input-group">
      <input type="text" class="s-name" maxlength="20" placeholder="name (used as @name)" value="${esc(s.name)}">
      ${cfg.tag && !s.video ? `<select class="s-tag" aria-label="Category"><option value="">auto</option>${SUBJECT_TAGS.map(t => `<option value="${t}">${t}</option>`).join('')}</select>` : ''}
      <button type="button" class="btn-danger btn-xs s-del" title="Remove">×</button>
    </div>
    <input type="text" class="s-desc" ${cfg.descMax ? `maxlength="${cfg.descMax}"` : ''} placeholder="Description ${cfg.descRequired ? '(required)' : '(optional)'}" value="${esc(s.desc)}">
    <div class="vid-slot-strip" ${s.images.length ? '' : 'hidden'}></div>`;
  card.querySelector('.s-name').oninput = e => { s.name = e.target.value; changed(false); };
  card.querySelector('.s-desc').oninput = e => { s.desc = e.target.value; changed(false); };
  card.querySelector('.s-del').onclick = remove;
  const tag = card.querySelector('.s-tag');
  if (tag) {
    tag.value = s.tag;
    tag.onchange = () => { s.tag = tag.value; changed(false); };
  }

  const strip = card.querySelector('.vid-slot-strip');
  s.images.forEach((it, i) => {
    const box = document.createElement('div');
    box.className = 'vid-slot-item is-img';
    box.innerHTML = '<img alt=""><button type="button" class="thumb-btn del s-x" title="Remove">×</button>';
    lazyImage(box.querySelector('img'), it.blobId, it.remoteUrl);
    box.querySelector('.s-x').onclick = () => { s.images.splice(i, 1); changed(true); };
    strip.append(box);
  });

  const addPhoto = item => {
    if (s.images.length >= 4) return toast('An element takes at most 4 photos.', 'warn');
    s.images.push(item);
    changed(true);
  };
  const buttons = document.createElement('div');
  buttons.className = 'row subject-actions';
  buttons.innerHTML = `
    <label class="btn-xs file-btn">+ Photos<input type="file" accept="${(cfg.imageTypes || ['image/png','image/jpeg','image/webp']).join(',')}" multiple hidden></label>
    <button type="button" class="btn-soft btn-xs s-pick">From Studio</button>`;
  buttons.querySelector('input').onchange = async e => {
    const files = [...e.target.files];
    e.target.value = '';
    await whileUploading(async () => {
      for (const file of files) {
        if (s.images.length >= 4) { toast('An element takes at most 4 photos.', 'warn'); break; }
        const item = await makeUploadItem(file, 'image', { types: cfg.imageTypes, maxMB: cfg.imageMB }).catch(err => toast(err.message, 'err'));
        if (item) s.images.push(item);
      }
    });
    changed(true);
  };
  buttons.querySelector('.s-pick').onclick = () => openAssetPicker(null, 'image', { label: '@' + s.name, multi: true, add: addPhoto });
  card.append(buttons);

  if (cfg.video) {
    card.append(fileRow({ item: s.video, media: 'video', label: '+ Video (instead of photos)', types: cfg.video.types, set: item => { s.video = item; }, changed }));
    if (s.video && cfg.video.trim) {
      const trim = document.createElement('div');
      trim.className = 'row subject-trim';
      trim.innerHTML = `
        <label>Use from (sec) <input type="number" class="s-start" min="0" step="0.1" value="${esc(s.start)}"></label>
        <label>to <input type="number" class="s-end" min="0" step="0.1" value="${esc(s.end)}"></label>
        <span class="muted">blank = Kie decides; else 3–8 s</span>`;
      trim.querySelector('.s-start').oninput = e => { s.start = e.target.value; changed(false); };
      trim.querySelector('.s-end').oninput = e => { s.end = e.target.value; changed(false); };
      card.append(trim);
    }
  }
  if (cfg.audio) card.append(fileRow({ item: s.audio, media: 'audio', label: '+ Voice audio (optional)', set: item => { s.audio = item; }, changed }));
  return card;
}

// one optional file: an upload button, or the player with a remove button
function fileRow({ item, media, label, types, set, changed }) {
  const row = document.createElement('div');
  row.className = 'row subject-file';
  if (!item) {
    row.innerHTML = `<label class="btn-xs file-btn">${esc(label)}<input type="file" accept="${media}/*" hidden></label>`;
    row.querySelector('input').onchange = async e => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      await whileUploading(async () => {
        const made = await makeUploadItem(file, media, { types }).catch(err => toast(err.message, 'err'));
        if (made) set(made);
      });
      changed(true);
    };
    return row;
  }
  row.innerHTML = `<${media} controls preload="metadata" ${media === 'video' ? 'muted' : ''}></${media}><button type="button" class="btn-danger btn-xs" title="Remove">×</button>`;
  const player = row.querySelector(media);
  whenVisible(row, async () => { const src = (await getBlobObjectUrl(item.blobId)) || item.remoteUrl; if (src) player.src = src; });
  row.querySelector('button').onclick = () => { set(null); changed(true); };
  return row;
}

/* --- what goes into the request --- */
async function checkSubjectFiles(cfg, list, modelName) {
  for (const s of list) {
    await checkFiles(s.images, cfg.imageTypes, cfg.imageMB, `@${s.name} photo`, modelName);
    if (s.video) await checkFiles([s.video], cfg.video?.types, undefined, `@${s.name} video`, modelName);
  }
}

async function subjectUrls(list) {
  const urlOf = async item => item ? ensureFreshRemoteUrl(item) : '';
  const out = [];
  for (const s of list) {
    const images = [];
    for (const item of s.images) images.push(await ensureFreshRemoteUrl(item));
    out.push({ ...s, images, video: await urlOf(s.video), audio: await urlOf(s.audio) });
  }
  return out;
}

async function voiceUrls(list) {
  const out = [];
  for (const v of list) out.push({ name: v.name, audio: v.audio ? await ensureFreshRemoteUrl(v.audio) : '' });
  return out;
}

// stand-ins for "Preview API Payload", which uploads nothing
const subjectPlaceholders = list => list.map(s => ({
  ...s,
  images: s.images.map((_, i) => `<${s.name}_photo_${i + 1}>`),
  video: s.video ? `<${s.name}_video>` : '',
  audio: s.audio ? `<${s.name}_audio>` : ''
}));
const voicePlaceholders = list => list.map(v => ({ name: v.name, audio: v.audio ? `<${v.name}_audio>` : '' }));
