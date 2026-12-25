'use strict';
/* =========================
   MODEL ENGINE (no DOM): which options and inputs a model has right now, what is allowed, what is sent
   ========================= */
const pick = (v, c) => typeof v === 'function' ? v(c) : v;

// `chosen` holds only what the user picked, `n` how many files are attached.
// A choice that the current combination does not allow falls back to the default,
// and comes back by itself once it is allowed again.
function resolveOptions(options, chosen, n) {
  const o = {};
  let view = [];
  // a few passes, because one option's list can depend on another option's value
  for (let pass = 0; pass < 3; pass++) {
    view = options.map(opt => {
      const c = { o, n };
      const values = opt.type === 'select' ? pick(opt.values, c) : null;
      const allowed = v => v !== undefined && v !== null && (!values || values.some(x => String(x) === String(v)));
      let value = chosen[opt.k];
      if (!allowed(value)) value = pick(opt.def, c);
      if (values && !allowed(value)) value = values[0];
      value = opt.type === 'checkbox' ? (value === true || value === 'true') : String(value ?? '');
      o[opt.k] = value;
      return { opt, values, value };
    });
  }
  for (const v of view) v.on = !v.opt.showIf || !!v.opt.showIf({ o, n });
  return { view, all: o };
}

// values of the options that are on screen; blank ones are left out
function shownValues(view) {
  const out = {};
  for (const { opt, on, value } of view) {
    if (!on) continue;
    const v = typeof value === 'string' ? value.trim() : value;
    if (v !== '') out[opt.k] = v;
  }
  return out;
}

// the part of the request `input` that comes from the options
function optionInput(view) {
  const input = {}, shown = shownValues(view);
  for (const { opt } of view) {
    if (opt.ui || !(opt.k in shown)) continue;
    let v = shown[opt.k];
    if (opt.type === 'number' || opt.int || opt.num) {
      v = Number(v);
      if (!Number.isFinite(v)) continue;
      if (opt.int) v = Math.round(v);
    }
    input[opt.field || opt.k] = v;
  }
  return input;
}

const rangeWarnings = view => view
  .filter(v => v.on && v.opt.type === 'number' && v.value !== '' && (Number(v.value) < v.opt.min || Number(v.value) > v.opt.max))
  .map(v => `${v.opt.label}: allowed ${v.opt.min} to ${v.opt.max}.`);

function promptWarnings(name, prompt, min, max) {
  const out = [];
  if (max && prompt.length > max) out.push(`Prompt (${prompt.length} chars) exceeds ${name}'s limit (${max}).`);
  if (min && prompt.length && prompt.length < min) out.push(`${name} needs a prompt of at least ${min} characters.`);
  return out;
}

function fileProblem(file, types, maxMB) {
  if (!file) return '';
  if (types && /^(image|video|audio)\//.test(file.type) && !types.includes(file.type)) {
    const short = { mpeg: 'mp3', 'x-wav': 'wav', wave: 'wav', quicktime: 'mov', 'x-matroska': 'mkv' };
    const names = [...new Set(types.map(t => { const s = t.split('/')[1]; return short[s] || s; }))];
    return `${file.type} is not accepted (use ${names.join(', ')})`;
  }
  if (maxMB && file.size > maxMB * 1048576) return `${(file.size / 1048576).toFixed(1)} MB is over the ${maxMB} MB limit`;
  return '';
}

/* --- elements (things a prompt calls by @name) and standalone voices --- */
const SUBJECT_NAME = /^[\u4e00-\u9fa5A-Za-z0-9_]{1,20}$/;
const RESERVED_NAME = /^((image|video|keyframe|object|audio)_\d+|first_frame|last_frame)$/i;

const subjectsOn = (m, o) => !!m.subjects && (!m.subjects.when || m.subjects.when({ o, n: {} }));
const omniOn = (m, o) => !!m.omni && (!m.omni.when || m.omni.when({ o, n: {} }));

// `a.subjects` = [{ name, desc, tag, images: [], video, audio, start, end }], `a.voices` = [{ name, audio }]
function addSubjects(m, o, input, a) {
  if (!subjectsOn(m, o)) return;
  if (a.subjects?.length) input[m.subjects.field] = a.subjects.map(m.subjects.toApi);
  if (m.voices && a.voices?.length) input[m.voices.field] = a.voices.map(v => ({ name: v.name.trim(), audio_url: v.audio }));
}

function subjectWarnings(m, a, n) {
  const cfg = m.subjects, list = a.subjects || [], voices = m.voices ? a.voices || [] : [];
  if (!list.length && !voices.length) return [];
  const names = [...list, ...voices].map(x => x.name.trim());
  const bad = names.find(name => !SUBJECT_NAME.test(name));
  if (bad !== undefined) return [`Element / voice name "${bad}": use 1–20 letters, digits or _ (no spaces).`];
  const reserved = names.find(name => RESERVED_NAME.test(name));
  if (reserved) return [`"${reserved}" is a reserved name.`];
  if (new Set(names.map(x => x.toLowerCase())).size !== names.length) return ['Every element and voice needs its own name.'];
  if (list.length > cfg.max) return [`${m.name} takes at most ${cfg.max} elements.`];
  for (const s of list) {
    const label = 'Element @' + s.name.trim();
    if (s.video) {
      if (!cfg.video) return [`${label}: ${m.name} takes images only.`];
      if (s.images.length) return [`${label}: use images or one video, not both.`];
    } else if (s.images.length < 2 || s.images.length > 4) {
      return [`${label} needs 2–4 images${cfg.video ? ', or one video' : ''} (it has ${s.images.length}).`];
    }
    if (cfg.descRequired && !s.desc.trim()) return [`${label} needs a description.`];
    if (cfg.descMax && s.desc.trim().length > cfg.descMax) return [`${label}: the description can be at most ${cfg.descMax} characters (now ${s.desc.trim().length}).`];
    if (s.audio && cfg.audio?.characterOnly && !s.video && s.tag && s.tag !== 'character') return [`${label}: only a character can have a voice.`];
    if (s.video && cfg.video.trim && (s.start !== '' || s.end !== '')) {
      const span = Number(s.end) - Number(s.start || 0);
      if (s.end === '' || !(span >= 3 && span <= 8)) return [`${label}: the used part of the video must be 3–8 seconds long.`];
    }
  }
  if (cfg.video?.max && list.filter(s => s.video).length > cfg.video.max) return [`At most ${cfg.video.max} video elements.`];
  if (m.voices && voices.length > m.voices.max) return [`At most ${m.voices.max} voices.`];
  const silent = voices.find(v => !v.audio);
  if (silent) return [`Voice @${silent.name.trim()} needs an audio file.`];
  const own = cfg.check?.(list, voices, n);
  return own ? [own] : [];
}

function unmentionedNotes(a, prompts) {
  const text = prompts.join(' ').toLowerCase();
  if (!text.trim()) return [];
  const missing = [...(a.subjects || []), ...(a.voices || [])]
    .map(x => x.name.trim()).filter(name => name && !text.includes('@' + name.toLowerCase()));
  return missing.length ? [`Note: ${missing.map(x => '@' + x).join(', ')} is not mentioned in the prompt.`] : [];
}

/* --- image models --- */
function resolveImage(m, chosen, refTotal) {
  const n = { refs: m.maxRefs ? refTotal : 0 };
  const { view, all } = resolveOptions(m.options, chosen, n);
  return { view, all, n, shown: shownValues(view) };
}

// a: { chosen, prompt, urls, extra, customId, customRefField, subjects }
function buildImageRequest(m, a) {
  const urls = (m.maxRefs || a.customId) ? a.urls : [];
  const st = resolveImage(m, a.chosen, urls.length);
  const input = optionInput(st.view);
  if (a.prompt && (!m.noPrompt || a.customId)) input.prompt = a.prompt;
  if (urls.length) {
    if (a.customRefField) input[a.customRefField] = urls;
    else input[m.refField || 'image_input'] = m.singleRef ? urls[0] : urls;
  }
  if (m.finish) m.finish(input, { o: st.shown, n: st.n, prompt: a.prompt }, a.customRefField ? [] : urls);
  addSubjects(m, st.shown, input, a);
  Object.assign(input, a.extra);
  return { model: a.customId || (urls.length && m.i2i ? m.i2i : m.t2i), input };
}

// a: { chosen, prompt, refTotal, customId, subjects }. Lines starting with "Note:" do not block Generate.
function imageWarnings(m, a) {
  const st = resolveImage(m, a.chosen, a.refTotal);
  const warns = rangeWarnings(st.view);
  if (a.customId) return warns;
  if (m.maxRefs === 0 && a.refTotal) warns.push(`Note: ${m.name} is text-only, so the attached reference images are not sent.`);
  else if (a.refTotal > m.maxRefs) warns.push(`Total references (${a.refTotal}) exceed ${m.name}'s limit (${m.maxRefs}).`);
  if (m.requireRef && !a.refTotal) warns.push(`${m.name} requires at least 1 reference image.`);
  const own = m.validate?.({ o: st.shown, n: st.n, prompt: a.prompt });
  if (own) warns.push(own);
  if (!m.noPrompt) warns.push(...promptWarnings(m.name, a.prompt, m.minPrompt, m.maxPrompt));
  if (subjectsOn(m, st.shown)) warns.push(...subjectWarnings(m, a, st.n), ...unmentionedNotes(a, [a.prompt]));
  return warns;
}

/* --- video & audio models --- */
// `bag` = { slotId: [files or urls] }, `counts` = numbers besides the slots that options depend on
function resolveVideo(m, chosen, bag, counts = {}) {
  const first = resolveOptions(m.options, chosen, {});
  const slots = m.slots.filter(s => !s.showIf || s.showIf({ o: first.all, n: {} }));
  const n = { ...counts };
  for (const s of slots) n[s.id] = (bag[s.id] || []).length;
  const { view, all } = resolveOptions(m.options, chosen, n);
  return { view, all, n, slots, shown: shownValues(view) };
}

const countsOf = a => ({ subjects: (a.subjects || []).length });

// a: { chosen, bag (urls), prompt, shots, taskId, extra, customId, callbackUrl, times, subjects, voices, omni }
function buildVideoRequest(m, a) {
  const st = resolveVideo(m, a.chosen, a.bag, countsOf(a));
  const c = { o: st.shown, n: st.n, prompt: a.prompt, shots: a.shots, taskId: a.taskId, times: a.times || {} };
  let input;
  if (m.input) input = m.input(c);
  else {
    input = optionInput(st.view);
    if (a.prompt && (!m.noPrompt || a.customId)) input.prompt = a.prompt;
    if (m.needsTaskId && a.taskId) input[m.taskIdField || 'task_id'] = a.taskId;
    for (const s of st.slots) {
      const urls = a.bag[s.id] || [];
      if (!urls.length) continue;
      if (s.single) input[s.field] = urls[0];
      else input[s.field] = [...(input[s.field] || []), ...urls];
    }
    if (m.finish) m.finish(input, c);
  }
  addSubjects(m, st.shown, input, a);
  if (omniOn(m, st.shown)) {
    if (m.omni.voices && a.omni?.voices.length) input.audio_ids = [...a.omni.voices];
    if (a.omni?.characters.length) input.character_ids = a.omni.characters.map(x => x.id);
  }
  Object.assign(input, a.extra);
  const modelId = a.customId || (m.id ? m.id(c) : m.t2v);
  const body = { model: modelId, input };
  if (a.callbackUrl) body.callBackUrl = a.callbackUrl;
  return { modelId, body };
}

function videoQuota(m, st, a = {}) {
  const used = { total: 0, image: 0, video: 0, audio: 0, character: 0 };
  for (const s of st.slots) {
    const units = st.n[s.id] * (s.unitCost || 1);
    used.total += units;
    used[s.media] += units;
  }
  if (m.omni?.charactersUseQuota && omniOn(m, st.shown)) {
    used.character = (a.omni?.characters || []).reduce((sum, x) => sum + (x.slots || 1), 0);
    used.total += used.character;
  }
  return used;
}

// a: { chosen, bag, prompt, shots, taskId, customId, times, subjects, voices, omni }.
// Lines starting with "Note:" do not block Generate.
function videoWarnings(m, a) {
  const st = resolveVideo(m, a.chosen, a.bag, countsOf(a));
  const c = { o: st.shown, n: st.n, prompt: a.prompt, shots: a.shots, times: a.times || {} };
  const warns = rangeWarnings(st.view);
  if (a.customId) return warns;
  if (m.needsTaskId && !a.taskId) warns.push(`${m.name} needs a Source Task ID (pick one from history, or paste it).`);
  if (m.quotaLimit) {
    const q = videoQuota(m, st, a);
    if (q.total > m.quotaLimit) warns.push(`${m.name}: the attached files use ${q.total} units, the limit is ${m.quotaLimit}.`);
  }
  for (const s of st.slots) if (s.required && !st.n[s.id]) warns.push(`Attach: ${s.label}.`);
  const own = m.validate?.(c);
  if (own) warns.push(own);
  if (!m.noPrompt) warns.push(...promptWarnings(m.name, a.prompt, m.minPrompt, pick(m.maxPrompt, c)));
  if (subjectsOn(m, st.shown)) {
    const prompts = c.o.multi_shots ? (a.shots || []).map(s => s.prompt) : [a.prompt];
    warns.push(...subjectWarnings(m, a, st.n), ...unmentionedNotes(a, prompts));
  }
  if (omniOn(m, st.shown)) {
    if (m.omni.voices && (a.omni?.voices.length || 0) > m.omni.voices) warns.push(`At most ${m.omni.voices} voices.`);
    if ((a.omni?.characters.length || 0) > m.omni.characters) warns.push(`At most ${m.omni.characters} characters.`);
  }
  if (m.slots.some(s => !st.slots.includes(s) && (a.bag[s.id] || []).length))
    warns.push('Note: files attached for the other Input Type are kept here but not sent.');
  if (m.unverified) warns.push('Note: ' + m.unverifiedNote);
  return warns;
}

/* ===== END MODEL ENGINE ===== */

