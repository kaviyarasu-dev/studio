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

/* --- image models --- */
function resolveImage(m, chosen, refTotal) {
  const n = { refs: m.maxRefs ? refTotal : 0 };
  const { view, all } = resolveOptions(m.options, chosen, n);
  return { view, all, n, shown: shownValues(view) };
}

// a: { chosen, prompt, urls, extra, customId, customRefField }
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
  Object.assign(input, a.extra);
  return { model: a.customId || (urls.length && m.i2i ? m.i2i : m.t2i), input };
}

// a: { chosen, prompt, refTotal, customId }. Lines starting with "Note:" do not block Generate.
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
  return warns;
}

/* --- video & audio models --- */
// `bag` = { slotId: [files or urls] }
function resolveVideo(m, chosen, bag) {
  const first = resolveOptions(m.options, chosen, {});
  const slots = m.slots.filter(s => !s.showIf || s.showIf({ o: first.all, n: {} }));
  const n = {};
  for (const s of slots) n[s.id] = (bag[s.id] || []).length;
  const { view, all } = resolveOptions(m.options, chosen, n);
  return { view, all, n, slots, shown: shownValues(view) };
}

// a: { chosen, bag (urls), prompt, shots, taskId, extra, customId, callbackUrl }
function buildVideoRequest(m, a) {
  const st = resolveVideo(m, a.chosen, a.bag);
  const c = { o: st.shown, n: st.n, prompt: a.prompt, shots: a.shots, taskId: a.taskId };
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
  Object.assign(input, a.extra);
  const modelId = a.customId || (m.id ? m.id(c) : m.t2v);
  const body = { model: modelId, input };
  if (a.callbackUrl) body.callBackUrl = a.callbackUrl;
  return { modelId, body };
}

function videoQuota(m, st) {
  const used = { total: 0, image: 0, video: 0, audio: 0 };
  for (const s of st.slots) {
    const units = st.n[s.id] * (s.unitCost || 1);
    used.total += units;
    used[s.media] += units;
  }
  return used;
}

// a: { chosen, bag, prompt, shots, taskId, customId }. Lines starting with "Note:" do not block Generate.
function videoWarnings(m, a) {
  const st = resolveVideo(m, a.chosen, a.bag);
  const c = { o: st.shown, n: st.n, prompt: a.prompt, shots: a.shots };
  const warns = rangeWarnings(st.view);
  if (a.customId) return warns;
  if (m.needsTaskId && !a.taskId) warns.push(`${m.name} needs a Source Task ID (pick one from history, or paste it).`);
  if (m.quotaLimit) {
    const q = videoQuota(m, st);
    if (q.total > m.quotaLimit) warns.push(`${m.name}: the attached files use ${q.total} units, the limit is ${m.quotaLimit}.`);
  }
  for (const s of st.slots) if (s.required && !st.n[s.id]) warns.push(`Attach: ${s.label}.`);
  const own = m.validate?.(c);
  if (own) warns.push(own);
  if (!m.noPrompt) warns.push(...promptWarnings(m.name, a.prompt, m.minPrompt, pick(m.maxPrompt, c)));
  if (m.slots.some(s => !st.slots.includes(s) && (a.bag[s.id] || []).length))
    warns.push('Note: files attached for the other Input Type are kept here but not sent.');
  if (m.unverified) warns.push('Note: ' + m.unverifiedNote);
  return warns;
}

/* ===== END MODEL ENGINE ===== */

