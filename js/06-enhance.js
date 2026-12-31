'use strict';
/* =========================
   ENHANCE: Claude rewrites the text in a prompt box, knowing the model, its settings and the attached
   pictures. What rewriting cannot fix comes back as notes under the box.
   ========================= */
const ENHANCE_PICTURE_SIDE = 1568;   // longest side of the copy sent to Claude
const ENHANCE_MAX_PICTURES = 6;
const ENHANCE_SOUND_OPTS = ['sound', 'audio', 'generate_audio', 'generate_audio_switch', 'enable_audio'];
// the settings a note may offer to change
const ENHANCE_FIXABLE = { duration: 'duration', extend_times: 'extension', aspect_ratio: 'aspect ratio', ratio: 'aspect ratio', image_size: 'picture size' };

const ENHANCE_NOTE_SCHEMA = {
  type: 'object',
  properties: { text: { type: 'string' }, setting: { type: 'string' }, value: { type: 'string' } },
  required: ['text', 'setting', 'value'], additionalProperties: false
};
const enhanceSchema = (name, value, more = {}) => ({
  type: 'object',
  properties: { [name]: value, ...more, notes: { type: 'array', items: ENHANCE_NOTE_SCHEMA } },
  required: [name, ...Object.keys(more), 'notes'], additionalProperties: false
});

/* ---------- pictures ---------- */
// the bytes behind an attached file, or null when they cannot be read
async function enhanceBlob(item) {
  if (item.blobId) {
    const blob = await getBlobRecord(item.blobId).catch(() => null);
    if (blob) return blob;
  }
  if (!item.remoteUrl) return null;
  try {
    const r = await fetch(item.remoteUrl);
    return r.ok ? await r.blob() : null;
  } catch { return null; }
}

// a small JPEG copy, as base64
async function enhanceJpeg(blob) {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, ENHANCE_PICTURE_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
}

async function enhanceSameFile(a, b) {
  if (a.blobId && a.blobId === b.blobId) return true;
  const [x, y] = await Promise.all([enhanceBlob(a), enhanceBlob(b)]);
  if (!x || !y) return !!a.remoteUrl && a.remoteUrl === b.remoteUrl;
  if (x.size !== y.size) return false;
  const [p, q] = (await Promise.all([x.arrayBuffer(), y.arrayBuffer()])).map(buffer => new Uint8Array(buffer));
  for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return false;
  return true;
}

// The same picture as first and last frame: Claude gets one copy, and the user is told.
// Returns { pictures, line: for Claude, note: for the user }
async function enhanceSameFrames(pictures) {
  const first = pictures.find(p => p.slot === 'firstFrame'), last = pictures.find(p => p.slot === 'lastFrame');
  if (!first || !last || !await enhanceSameFile(first.item, last.item)) return { pictures };
  return {
    pictures: pictures.filter(p => p !== last),
    line: 'The Last Frame is the same picture as the First Frame. The app has already told the user, so write no note about it; write motion that can end where it starts.',
    note: 'First Frame and Last Frame are the same picture, so the video has to end the way it began. Remove the Last Frame if the change should stay.'
  };
}

// pictures = [{ label, item }] -> the content blocks Claude reads, and what it could not be shown
async function enhancePictureBlocks(pictures, max = ENHANCE_MAX_PICTURES) {
  const blocks = [], missing = [];
  for (const { label, item } of pictures.slice(0, max)) {
    let data = null;
    try {
      const blob = await enhanceBlob(item);
      if (blob) data = await enhanceJpeg(blob);
    } catch {}
    if (data) blocks.push({ type: 'text', text: 'Picture: ' + label }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } });
    else missing.push(`${label}: attached, but it could not be opened, so you have not seen it`);
  }
  if (pictures.length > max) missing.push(`${pictures.length - max} more attached picture(s) were not shown to you`);
  return { blocks, missing };
}

/* ---------- saved characters ---------- */
// how a character looks now: the current look if one was saved, else their notes
const charNotes = c => c.look || c.desc || '';
const charShortName = c => c.name.replace(/\s*\([^)]*\)/g, '').trim();
// saved characters the text calls by name
const enhanceNamedChars = text => state.chars.filter(c => {
  const name = charShortName(c).toLowerCase();
  return name.length >= 3 && String(text).toLowerCase().includes(name);
});

/* ---------- what the composer holds ---------- */
const enhanceSettings = shown => Object.entries(shown)
  .filter(([k]) => k !== 'negative_prompt' && k !== 'mask_url')
  .map(([k, v]) => `${k}=${v}`).join(', ');

const enhanceFixable = view => view
  .filter(v => v.on && ENHANCE_FIXABLE[v.opt.k])
  .map(({ opt, values, value }) => ({ k: opt.k, name: ENHANCE_FIXABLE[opt.k], value, values, min: opt.min, max: opt.max, labels: opt.labels }));

const enhanceFixableLine = list => list.length
  ? 'Changeable settings: ' + list.map(f => `${f.k} (now ${f.value || 'not set'}; ${f.values ? 'allowed ' + f.values.join(', ') : `a number from ${f.min} to ${f.max}`})`).join('; ')
  : 'Changeable settings: none';

function enhanceImageContext(kind, text = '') {
  const m = getModel();
  const customId = $('customId').value.trim();
  const st = resolveImage(m, chosenOf(), getCombinedRefCount());
  const many = sheetOn();   // the text belongs to a whole list of characters, not to one
  const chars = many ? [] : state.mode === 'character' ? state.chars.filter(c => c.id === state.activeCharId)
    : state.mode === 'scene' ? state.chars.filter(c => state.selectedSceneChars.has(c.id)) : [];
  const pictures = [];
  if (m.maxRefs > 0 || customId) {
    for (const ch of chars) if (ch.refs.length) pictures.push({ label: `saved character "${ch.name}"`, item: ch.refs[0] });
    state.refs.forEach((item, i) => pictures.push({ label: `reference picture ${i + 1}`, item }));
  }
  const fixable = enhanceFixable(st.view);
  const mode = { simple: 'Simple', character: many ? 'Character Sheet for a list of characters' : 'Character Sheet (the result becomes the reference of this character)', scene: 'Scene Frames' }[state.mode];
  const lines = [
    `Studio: Image. Mode: ${mode}`,
    `Model: ${m.name}. ${m.desc}`,
    `Settings: ${enhanceSettings(st.shown) || 'none'}`,
    enhanceFixableLine(fixable)
  ];
  if (many) {
    lines.push(sheet.film ? 'This text is added to every picture of a list made for a film. The app already writes, in front of it, what each picture shows.'
      : `This text is added to every picture of ${sheetUsedRows().length || 'several'} different characters. The app already writes, in front of it, how each one looks and what each picture shows: ${sheetPoses().map(p => `${p.name} (${p.text.trim()})`).join('; ')}`);
    lines.push('So write only what all these pictures share: style, medium, light, colour, background. No person, age, face, hair, clothes, pose, framing or camera angle.');
  }
  if (chars.some(charNotes)) {
    lines.push(`The app puts these character notes in front of the prompt when it generates, so do not repeat them: ${chars.map(c => charNotes(c) ? `${c.name} (${charNotes(c)})` : c.name).join('; ')}`);
  }
  const named = many ? [] : enhanceNamedChars(text).filter(c => !chars.includes(c) && charNotes(c));
  if (named.length) lines.push(`Saved characters named in the text, and how they look now: ${named.map(c => `${c.name} (${charNotes(c)})`).join('; ')}`);
  if (!m.maxRefs && !customId) lines.push('This model is text only: it gets no reference pictures.');
  if (m.maxPrompt) {
    const notes = many ? sheetLongestText() : chars.reduce((n, c) => n + c.name.length + charNotes(c).length + 4, chars.length ? 100 : 0);
    lines.push(`Length limit: under ${Math.max(200, m.maxPrompt - notes)} characters`);
  }
  if (kind === 'end_frame' && $('prompt').value.trim()) lines.push(`Start frame prompt (for continuity, do not repeat it): ${$('prompt').value.trim()}`);
  return { model: m, family: promptFamily(m, 'image'), lines, pictures, fixable, chars: [...chars, ...named] };
}

function enhanceVideoContext(text = '') {
  const m = getVidModel();
  const a = vidComposer();
  const st = resolveVideo(m, a.chosen, a.bag, countsOf(a));
  const o = st.shown;
  const seconds = o.multi_shots ? a.shots.reduce((sum, s) => sum + s.duration, 0) : Number(o.duration || o.extend_times || o.audio_duration);
  const sound = ENHANCE_SOUND_OPTS.find(k => k in o);
  const fixable = enhanceFixable(st.view);

  const pictures = [], files = [];
  for (const slot of st.slots) {
    if (slot.id === 'masks') continue;
    const items = a.bag[slot.id] || [];
    items.forEach((item, i) => {
      const tag = m.refTags?.[slot.id];
      const label = slot.label.split(' (')[0] + (items.length > 1 ? ` ${i + 1}` : '') + (tag ? `, called ${slot.single ? tag : tag + (i + 1)} in the prompt` : '');
      if (slot.media === 'image') pictures.push({ label, item, slot: slot.id });
      else files.push(`${label}: a ${slot.media} file you cannot see or hear`);
    });
  }
  if (subjectsOn(m, o)) {
    for (const s of a.subjects) {
      const name = s.name.trim();
      if (!name) continue;
      files.push(`Element @${name}: ${s.desc.trim() || 'no description'}`);
      if (s.images?.[0]) pictures.push({ label: `element @${name}`, item: s.images[0] });
    }
    for (const v of a.voices) if (v.name.trim()) files.push(`Voice @${v.name.trim()}`);
  }
  if (omniOn(m, o)) {
    for (const picked of a.omni.characters) {
      const saved = omniList('characters').find(x => x.id === picked.id);
      if (!saved) continue;
      files.push(`Saved character: ${saved.name}`);
      pictures.push({ label: `saved character "${saved.name}"`, item: { blobId: saved.blobId, remoteUrl: saved.url } });
    }
  }

  const lines = [
    `Studio: Video. Output: ${m.outputType || 'video'}`,
    `Model: ${m.name}. ${m.desc}`,
    seconds > 0 ? `Clip length: ${seconds} seconds` : 'Clip length: set by the model or by the attached audio',
    sound ? `Sound: ${o[sound] ? 'on' : 'off'}` : 'Sound: no switch, go by the model description',
    `Settings: ${enhanceSettings(o) || 'none'}`,
    enhanceFixableLine(fixable),
    ...files
  ];
  const max = pick(m.maxPrompt, { o, n: st.n });
  if (max) lines.push(`Length limit: under ${max} characters`);
  const chars = enhanceNamedChars(text).filter(charNotes);
  if (chars.length) lines.push(`Saved characters named in the text, and how they look now: ${chars.map(c => `${c.name} (${charNotes(c)})`).join('; ')}`);
  return { model: m, family: promptFamily(m, 'video'), lines, pictures, fixable, shown: o, chars };
}

// the character notes box belongs to a character, not to a model
function enhanceCharacterContext() {
  const ch = state.chars.find(c => c.id === state.activeCharId);
  return {
    family: 'picture', fixable: [],
    lines: [`Character name: ${$('charName').value.trim() || ch?.name || 'not given'}`],
    pictures: (ch?.refs || []).slice(0, 3).map((item, i) => ({ label: `reference ${i + 1} of this character`, item }))
  };
}

/* ---------- the request ---------- */
// reads a streamed reply into { content, stopReason, usage, badInputs }; `onTool` hears that a tool call has started
async function claudeReadStream(res, onText = () => {}, onTool = () => {}) {
  const reply = { content: [], stopReason: '', usage: {}, badInputs: new Set() };
  const partial = {};
  let finished = false;
  const addUsage = usage => {
    for (const [k, v] of Object.entries(usage || {})) if (typeof v === 'number') reply.usage[k] = v;
  };
  const handle = ev => {
    if (ev.type === 'error') throw new Error(ev.error?.message || 'Anthropic stream error');
    if (ev.type === 'message_start') addUsage(ev.message?.usage);
    else if (ev.type === 'content_block_start') {
      reply.content[ev.index] = { ...ev.content_block };
      if (ev.content_block.type === 'tool_use') onTool(ev.content_block.name);
    }
    else if (ev.type === 'content_block_delta') {
      const block = reply.content[ev.index], d = ev.delta;
      if (d.type === 'text_delta') { block.text += d.text; onText(d.text); }
      else if (d.type === 'input_json_delta') partial[ev.index] = (partial[ev.index] || '') + d.partial_json;
      else if (d.type === 'thinking_delta') block.thinking = (block.thinking || '') + d.thinking;
      else if (d.type === 'signature_delta') block.signature = d.signature;
    } else if (ev.type === 'content_block_stop') {
      const block = reply.content[ev.index];
      if (block.type !== 'tool_use' || !partial[ev.index]) return;
      try { block.input = JSON.parse(partial[ev.index]); }
      catch { block.input = {}; reply.badInputs.add(block.id); }
    } else if (ev.type === 'message_delta') {
      reply.stopReason = ev.delta?.stop_reason || reply.stopReason;
      addUsage(ev.usage);
    } else if (ev.type === 'message_stop') finished = true;
  };

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    buffer += done ? '\n\n' : decoder.decode(value, { stream: true });
    const events = buffer.split(/\r?\n\r?\n/);
    buffer = events.pop();
    for (const event of events) {
      const data = event.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5)).join('');
      if (data.trim()) handle(JSON.parse(data));
    }
    if (done) break;
  }
  if (!finished) throw new Error('The connection dropped before the reply was complete.');
  reply.content = reply.content.filter(Boolean);
  return reply;
}

// `use`: whose choice of model and effort. The Film tab asks for long answers, so these are always streamed;
// it can stop them (`signal`), and sees the text while it comes (`onText`).
async function enhanceAsk(system, content, schema, onUsage, { use = 'enhance', effort = claudeChoice(use).effort, signal, onText } = {}) {
  const { model } = claudeChoice(use), film = use === 'film';
  // the higher efforts think for long, so the reply is streamed and given more room
  const stream = film || !['low', 'medium'].includes(effort);
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal,
    headers: {
      'x-api-key': getAnthropicKey(),
      'anthropic-version': '2023-06-01',
      'anthropic-beta': 'server-side-fallback-2026-07-01',
      'anthropic-dangerous-direct-browser-access': 'true',
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      model: model.id,
      max_tokens: film ? 128000 : stream ? 64000 : 16000,
      ...(stream && { stream: true }),
      thinking: { type: 'adaptive' },
      output_config: { effort, format: { type: 'json_schema', schema } },
      // if this model declines a harmless request, the API retries it on another one
      ...(model.fallback && { fallbacks: 'default' }),
      system,
      messages: [{ role: 'user', content }]
    })
  });

  let j;
  if (stream && res.ok) {
    const reply = await claudeReadStream(res, onText);
    j = { content: reply.content, stop_reason: reply.stopReason, usage: reply.usage };
  } else j = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw Object.assign(new Error(j.error?.message || j.message || `Anthropic API error (${res.status})`),
      { status: res.status, wait: Number(res.headers.get('retry-after')) || 0 });
  }
  onUsage?.(j.usage || {}, model);
  if (j.stop_reason === 'refusal') throw new Error('Claude declined to work on this text.');
  if (j.stop_reason === 'max_tokens') throw new Error('The reply was cut off. Try a shorter text.');
  if (j.stop_reason === 'schema_enforcement_failed') throw new Error('Claude returned a broken reply. Try again.');

  const blocks = j.content || [];
  const last = blocks.slice(blocks.map(b => b.type).lastIndexOf('fallback') + 1).filter(b => b.type === 'text').pop();
  if (!last?.text?.trim()) throw new Error('Anthropic returned an empty response.');
  try { return JSON.parse(last.text); }
  catch { throw new Error('Claude returned a reply the app could not read. Try again.'); }
}

/* ---------- checking the reply ---------- */
// keeps a change-this-setting offer only when the model allows that value
function enhanceReadNotes(raw, fixable) {
  return (Array.isArray(raw) ? raw : []).slice(0, 4).map(n => {
    const text = String(n?.text || '').trim();
    if (!text) return null;
    const f = fixable.find(x => x.k === n.setting);
    if (!f) return { text };
    let value = String(n.value ?? '').trim();
    if (f.name === 'duration' || f.name === 'extension') value = value.replace(/\s*(s|secs?|seconds?)$/i, '');
    const ok = value !== '' && value !== String(f.value)
      && (f.values ? f.values.some(v => String(v) === value) : Number(value) >= f.min && Number(value) <= f.max);
    if (!ok) return { text };
    const shown = f.labels?.[value] ?? (f.name === 'duration' || f.name === 'extension' ? value + ' s' : value);
    return { text, fix: { setting: f.k, value, label: `Set ${f.name} to ${shown}` } };
  }).filter(Boolean);
}

// quoted lines and reference tags the new text no longer has
function enhanceLost(before, after) {
  const tags = before.match(/@[A-Za-z0-9_]+|\b(?:Image|Video|Audio)\d+\b/g) || [];
  const quotes = [...before.matchAll(/["“]([^"“”]{2,})["”]/g)].map(m => m[1].trim()).filter(Boolean);
  return [...new Set([...tags.filter(t => !after.includes(t)), ...quotes.filter(q => !after.includes(q)).map(q => `"${q}"`)])];
}

const enhanceLostNote = lost => lost.length ? [{ text: `Not in the new text: ${lost.join(', ')}. Press Undo if you need it.` }] : [];

// the ticked crew problems, as Claude reads them
const enhanceFixesText = fixes => '\n<fixes>\n' + fixes.map(f => `- ${f.shot ? `Shot ${f.shot}, ` : ''}${f.role}: ${f.suggestion}${f.problem ? ` (problem: ${f.problem})` : ''}`).join('\n') + '\n</fixes>';
// what a request adds when saved characters are involved
const enhanceLooksSchema = { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, look: { type: 'string' } }, required: ['name', 'look'], additionalProperties: false } };

/* ---------- one prompt box ---------- */
// kind: main, end_frame, appearance, negative, video_main, video_negative. `fixes`: only these crew problems
// `given`: what Claude is told about the box, when it is not one of the composer
async function enhancePromptWithClaude(rawText, kind, fixes = null, given = null) {
  if (!getAnthropicKey()) throw new Error('Save your Anthropic API key first.');
  const trimmed = (rawText || '').trim();
  if (!trimmed) throw new Error('Enter a prompt first before enhancing.');

  // everything on screen is read now, before the first await
  const ctx = given || (kind === 'appearance' ? enhanceCharacterContext()
    : kind.startsWith('video') ? enhanceVideoContext(trimmed) : enhanceImageContext(kind, trimmed));
  const same = await enhanceSameFrames(ctx.pictures);
  const pictures = same.pictures;
  const appNotes = same.note ? [{ text: same.note }] : [];
  if (same.line) ctx.lines.push(same.line);

  const negative = kind === 'negative' || kind === 'video_negative';
  const { blocks, missing } = await enhancePictureBlocks(pictures, negative ? 1 : ENHANCE_MAX_PICTURES);
  const looks = !negative && kind !== 'appearance' && ctx.chars?.length;
  const system = [promptSystem(kind, ctx.family, blocks.length > 0), looks ? PROMPT_RULES.looks : '', fixes ? PROMPT_RULES.fixOnly : ''].filter(Boolean).join('\n\n');
  const text = `<settings>\n${[...ctx.lines, ...missing].join('\n')}\n</settings>\n<prompt>\n${trimmed}\n</prompt>${fixes ? enhanceFixesText(fixes) : ''}`;
  const out = await enhanceAsk(system, [...blocks, { type: 'text', text }],
    enhanceSchema('prompt', { type: 'string' }, looks ? { looks: enhanceLooksSchema } : {}));

  const prompt = String(out.prompt || '').trim();
  if (!prompt) throw new Error('Anthropic returned an empty response.');
  const lost = negative || kind === 'appearance' ? [] : enhanceLost(trimmed, prompt);
  return { prompt, notes: [...appNotes, ...enhanceLostNote(lost), ...enhanceReadNotes(out.notes, ctx.fixable)], looks: looks ? enhanceReadLooks(out.looks, ctx.chars) : [] };
}

// a new look is kept only for a character that was really in this request
function enhanceReadLooks(raw, chars) {
  return (Array.isArray(raw) ? raw : []).map(x => {
    const name = String(x?.name || '').trim().toLowerCase(), look = String(x?.look || '').trim();
    const ch = chars.find(c => c.name.toLowerCase() === name || charShortName(c).toLowerCase() === name);
    return ch && look && look !== charNotes(ch) ? { id: ch.id, name: ch.name, look } : null;
  }).filter(Boolean);
}

/* ---------- notes under a box ---------- */
const enhanceAnchor = inputEl => inputEl.closest('.prompt-box') || inputEl;

// the box of one kind under this field (the crew list and the notes can both be there)
function enhanceBoxAt(anchor, kind) {
  for (let el = anchor.nextElementSibling; el && (el.classList.contains('enhance-notes') || el.classList.contains('crew-box')); el = el.nextElementSibling) {
    if (el.classList.contains(kind)) return el;
  }
  return null;
}
const removeEnhanceNotes = anchor => enhanceBoxAt(anchor, 'enhance-notes')?.remove();

// all notes and crew lists of one studio, or of both
function clearEnhanceNotes(studio) {
  document.querySelectorAll('.enhance-notes, .crew-box').forEach(box => { if (!studio || box.dataset.studio === studio) box.remove(); });
}

function enhanceFixButton(studio, modelKey, fix) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn-soft btn-xs enhance-fix';
  button.textContent = fix.label;
  let before = null;   // what was chosen before, while the change is in place
  button.onclick = () => {
    if ((studio === 'video' ? vidState.modelKey : state.modelKey) !== modelKey) return toast('That note was written for another model.', 'warn');
    const chosen = studio === 'video' ? vidChosen(modelKey) : chosenOf(modelKey);
    if (!before) {
      before = { had: fix.setting in chosen, value: chosen[fix.setting] };
      chosen[fix.setting] = fix.value;
    } else {
      if (before.had) chosen[fix.setting] = before.value;
      else delete chosen[fix.setting];
      before = null;
    }
    button.textContent = before ? 'Undo this change' : fix.label;
    if (studio === 'video') validateVidLive();
    else validateLive();
  };
  return button;
}

function showEnhanceNotes(anchor, studio, modelKey, notes, looks = []) {
  removeEnhanceNotes(anchor);
  if (!notes.length && !looks.length) return null;
  const box = document.createElement('div');
  box.className = 'enhance-notes';
  box.dataset.studio = studio;
  box.innerHTML = '<div class="enhance-notes-head"><b>Check before generating</b><button type="button" class="btn-ghost btn-xs" aria-label="Dismiss notes">×</button></div><ul></ul>';
  box.querySelector('button').onclick = () => box.remove();
  for (const note of notes) {
    const li = document.createElement('li');
    li.append(Object.assign(document.createElement('span'), { textContent: note.text }));
    if (note.fix) li.append(enhanceFixButton(studio, modelKey, note.fix));
    box.querySelector('ul').append(li);
  }
  for (const item of looks) box.append(enhanceLookButton(item));
  anchor.after(box);
  return box;
}

// the notes about one character must not stay under another one
function dropOtherCharacterNotes() {
  const box = enhanceBoxAt($('charDesc'), 'enhance-notes');
  if (box && box.dataset.owner !== state.activeCharId) box.remove();
}

/* ---------- current look ---------- */
// offers to keep a new costume or hair for the pictures and videos that follow
function enhanceLookButton({ id, name, look }) {
  const row = document.createElement('div');
  row.className = 'look-offer';
  const button = Object.assign(document.createElement('button'), { type: 'button', className: 'btn-soft btn-xs', textContent: `Save as ${name}'s current look` });
  row.append(Object.assign(document.createElement('span'), { textContent: `${name}: ${look}` }), button);
  let before = null;
  button.onclick = async () => {
    const ch = state.chars.find(c => c.id === id);
    if (!ch) return toast('That character is not saved any more.', 'warn');
    const undoing = before !== null;
    const old = ch.look || '';
    if (undoing) { if (before) ch.look = before; else delete ch.look; before = null; }
    else { before = old; ch.look = look; }
    await dbPut('characters', ch);
    button.textContent = undoing ? `Save as ${name}'s current look` : 'Undo this change';
    paintCharLook();
    validateLive();
    if (!undoing) toast(`${name} has a new current look. Pictures and Enhance use it from now on.`, 'ok', 5000);
  };
  return row;
}

// the line under Appearance Notes
function paintCharLook() {
  const ch = state.chars.find(c => c.id === state.activeCharId);
  $('charLookRow').hidden = !ch?.look;
  $('charLookText').textContent = ch?.look || '';
}

async function resetCharLook() {
  const ch = state.chars.find(c => c.id === state.activeCharId);
  if (!ch) return;
  delete ch.look;
  await dbPut('characters', ch);
  paintCharLook();
  validateLive();
  toast(`${ch.name} is back to the look in the notes.`, 'ok');
}

/* ---------- the buttons ---------- */
// `own` = { target, context } for a box that is not one of the composer
function attachEnhanceControls(inputEl, aiBtn, undoBtn, fieldType, own = null) {
  let prevValue = null;
  const studio = fieldType.startsWith('video') ? 'video' : 'image';
  // what the text was written for; if this changes while Claude works, the answer no longer fits
  const target = own ? own.target : () => fieldType === 'appearance' ? state.activeCharId : studio === 'video' ? vidState.modelKey : state.modelKey;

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
    const crew = enhanceBoxAt(enhanceAnchor(inputEl), 'crew-box');
    const fixes = crew ? crewTicked(crew) : null;
    if (crew && !fixes) return;
    const origLabel = aiBtn.textContent;
    aiBtn.disabled = true;
    aiBtn.textContent = 'Enhancing…';
    removeEnhanceNotes(enhanceAnchor(inputEl));
    const startedFor = target();
    try {
      const result = await enhancePromptWithClaude(current, fieldType, fixes, own?.context());
      if (target() !== startedFor) {
        toast('The model or character changed while Claude was working, so nothing was replaced.', 'warn', 6000);
        return;
      }
      prevValue = inputEl.value;
      inputEl.value = inputEl.tagName === 'INPUT' ? result.prompt.replace(/\s*\n\s*/g, ' ') : result.prompt;
      crew?.remove();
      undoBtn.hidden = false;
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      const box = showEnhanceNotes(enhanceAnchor(inputEl), studio, studio === 'video' ? vidState.modelKey : state.modelKey, result.notes, result.looks);
      if (box && fieldType === 'appearance' && !own) box.dataset.owner = startedFor;
      toast(`Prompt enhanced with ${claudeChoice('enhance').model.name}. ${result.notes.length ? 'Read the notes under the box. ' : ''}Click Undo to revert.`, 'ok');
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
    removeEnhanceNotes(enhanceAnchor(inputEl));
    inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    toast('Reverted to previous prompt.');
  };
}

/* ---------- the whole storyboard ---------- */
let shotsBeforeEnhance = null;   // { list: [{ shot, text }], prompt }

async function enhanceShots() {
  const filled = vidState.shots.filter(s => s.prompt.trim());
  if (!filled.length) return toast('Write at least one shot first.', 'warn');
  if (!getAnthropicKey()) {
    toast('Save your Anthropic API key first.', 'err');
    openSettingsModal('anthropicKey');
    return;
  }
  const crew = enhanceBoxAt($('vidShotSummary'), 'crew-box');
  const fixes = crew ? crewTicked(crew) : null;
  if (crew && !fixes) return;
  const button = $('vidEnhanceShotsBtn');
  const origLabel = button.textContent;
  button.disabled = true;
  button.textContent = 'Enhancing…';
  removeEnhanceNotes($('vidShotSummary'));
  try {
    const m = getVidModel();
    const texts = filled.map(s => s.prompt);
    const ctx = enhanceVideoContext(texts.join('\n'));
    const looks = ctx.chars.length;
    const compiled = compileStoryboardText();
    const same = await enhanceSameFrames(ctx.pictures);
    const { blocks, missing } = await enhancePictureBlocks(same.pictures);
    if (same.line) ctx.lines.push(same.line);
    const limit = m.klingMultiPrompt ? ['Each shot must be under 500 characters.'] : [];
    const shots = filled.map((s, i) => `Shot ${i + 1} (${s.duration} s): ${texts[i].trim()}`).join('\n');
    const text = `<settings>\n${[...ctx.lines, ...missing, ...limit].join('\n')}\n</settings>\n<shots>\n${shots}\n</shots>${fixes ? enhanceFixesText(fixes) : ''}`;
    const system = [promptSystem('shots', ctx.family, blocks.length > 0), looks ? PROMPT_RULES.looks : '', fixes ? PROMPT_RULES.fixOnly : ''].filter(Boolean).join('\n\n');
    const out = await enhanceAsk(system, [...blocks, { type: 'text', text }],
      enhanceSchema('shots', { type: 'array', items: { type: 'string' } }, looks ? { looks: enhanceLooksSchema } : {}));

    if (vidState.modelKey !== m.key) return toast('The model changed while Claude was working, so nothing was replaced.', 'warn', 6000);
    const written = (out.shots || []).map(s => String(s).replace(/^Shot \d+[^:]*:\s*/i, '').trim());
    if (written.length !== filled.length || written.some(s => !s)) throw new Error('Claude returned a different number of shots. Try again.');

    crew?.remove();
    shotsBeforeEnhance = { list: filled.map((shot, i) => ({ shot, text: texts[i] })), prompt: null };
    filled.forEach((shot, i) => { shot.prompt = written[i]; });
    renderVidShots();

    const notes = [...(same.note ? [{ text: same.note }] : []), ...enhanceLostNote(enhanceLost(texts.join('\n'), written.join('\n'))), ...enhanceReadNotes(out.notes, ctx.fixable)];
    const box = $('vidPrompt');
    // a box filled by "Apply to Prompt" follows the shots; a prompt the user typed is left alone
    if (compiled && box.value.trim() === compiled.trim()) {
      shotsBeforeEnhance.prompt = box.value;
      box.value = compileStoryboardText();
    } else if (box.value.trim() && !m.klingMultiPrompt) {
      notes.unshift({ text: 'The Video Prompt box has its own text, and that is what gets sent, not these shots.' });
    }
    $('vidUndoShotsBtn').hidden = false;
    validateVidLive();
    showEnhanceNotes($('vidShotSummary'), 'video', m.key, notes, looks ? enhanceReadLooks(out.looks, ctx.chars) : []);
    toast(`${filled.length} shot(s) enhanced with ${claudeChoice('enhance').model.name}. Click Undo to revert.`, 'ok');
  } catch (err) {
    toast('Enhance error: ' + err.message, 'err', 5500);
  } finally {
    button.disabled = false;
    button.textContent = origLabel;
  }
}

function undoEnhanceShots() {
  if (!shotsBeforeEnhance) return;
  for (const { shot, text } of shotsBeforeEnhance.list) shot.prompt = text;
  if (shotsBeforeEnhance.prompt !== null) $('vidPrompt').value = shotsBeforeEnhance.prompt;
  shotsBeforeEnhance = null;
  $('vidUndoShotsBtn').hidden = true;
  removeEnhanceNotes($('vidShotSummary'));
  renderVidShots();
  validateVidLive();
  toast('Reverted to your own shots.');
}
