'use strict';
/* =========================
   AGENT: checking what it proposes, and filling it into the composer.
   A file is named by a "source" string (see AGENT_SOURCE_TEXT); a setup keeps only that, and the
   file itself is fetched when the composer is filled. Nothing in here starts a generation.
   ========================= */
const agentText = v => typeof v === 'string' ? v.trim() : '';
const agentList = v => Array.isArray(v) ? v : (v === undefined || v === null || v === '' ? [] : [v]);
const agentObject = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const agentSame = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const agentFindChar = name => state.chars.find(c => agentSame(c.name, name));
const agentClone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));

/* ---------- options ---------- */
// keeps the values the app would accept, in the form the composer stores them
function agentChosen(options, given, n, errors) {
  const chosen = {};
  if (given === undefined) return chosen;
  if (!given || typeof given !== 'object' || Array.isArray(given)) {
    errors.push('"options" must be an object of option key to value.');
    return chosen;
  }
  for (const [k, raw] of Object.entries(given)) {
    const opt = options.find(o => o.k === k);
    if (!opt) { errors.push(`This model has no option "${k}".`); continue; }
    chosen[k] = opt.type === 'checkbox' ? (raw === true || raw === 'true') : String(raw ?? '');
  }
  const { view } = resolveOptions(options, chosen, n);
  for (const { opt, on, values, value } of view) {
    if (!(opt.k in chosen)) continue;
    if (!on) errors.push(`Option "${opt.k}" does not apply with these settings.`);
    else if (values && !values.some(v => String(v) === String(chosen[opt.k])))
      errors.push(`${opt.k}: "${chosen[opt.k]}" is not allowed here. Allowed: ${values.join(', ')}.`);
    else if (opt.type === 'number' && value !== '' && !Number.isFinite(Number(value))) errors.push(`${opt.k} must be a number.`);
  }
  return chosen;
}

/* ---------- what exists, and what a plan will have made by each step ---------- */
function agentWorld() {
  const chars = new Map();
  for (const c of state.chars) {
    const key = c.name.trim().toLowerCase();
    if (!chars.has(key)) chars.set(key, { name: c.name, notes: charNotes(c), photos: c.refs.length });
  }
  return {
    chars,
    voices: new Set(omniList('voices').map(v => v.name.trim().toLowerCase())),
    gchars: new Map(omniList('characters').map(c => [c.name.trim().toLowerCase(), { name: c.name, slots: c.slots || 1 }])),
    steps: []
  };
}

function agentWorldAdd(world, setup) {
  const addPictures = (character, count) => {
    const key = character.name.toLowerCase();
    const known = world.chars.get(key) || { name: character.name, notes: '', photos: 0 };
    world.chars.set(key, { name: known.name, notes: character.notes || known.notes, photos: known.photos + count });
  };
  if (setup.studio === 'image' && setup.mode === 'character' && setup.character) addPictures(setup.character, 1);
  else if (setup.kind === 'save_character') addPictures(setup.character, agentCount(setup.photos));
  else if (setup.kind === 'gemini_voice') world.voices.add(setup.name.toLowerCase());
  else if (setup.kind === 'gemini_character') world.gchars.set(setup.name.toLowerCase(), { name: setup.name, slots: Math.min(2, agentCount(setup.photos)) });
}

/* ---------- file sources ---------- */
// one file of a history entry, as a composer file
function agentItemOfOutput(h, i, studio) {
  const o = h.outputs[i - 1];
  const media = o.role === 'lastFrame' || studio === 'image' ? 'image' : o.mediaType || h.outputType || 'video';
  const ext = inferExt(null, o.url || '');   // 'png' when the link says nothing
  const name = `${h.modelKey || 'file'}-${i}.${media === 'image' || ext !== 'png' ? ext : media === 'audio' ? 'mp3' : 'mp4'}`;
  return { blobId: o.blobId || null, remoteUrl: o.url, uploadedAt: h.createdAt, name, media, size: o.size || 0 };
}

function agentSlotFiles(modelKey, slot) {
  const own = modelKey === vidState.modelKey ? vidState.slots : vidState.slotsByModel[modelKey];
  return own?.[slot]?.length ? own[slot] : vidState.slots[slot] || [];
}

// ctx = { chatImages, world, plan, modelKey }
function agentSource(raw, ctx) {
  const text = agentText(raw);
  let match;
  if ((match = text.match(/^chat:(\d+)$/))) {
    const n = Number(match[1]);
    if (!ctx.chatImages.includes(n)) throw new Error(`There is no chat image #${n}.`);
    return { from: 'chat', n, media: 'image', count: 1 };
  }
  if ((match = text.match(/^char:(.+?)(?::(\d+))?$/))) {
    const known = ctx.world.chars.get(match[1].trim().toLowerCase());
    const i = Number(match[2] || 0);
    if (!known) throw new Error(`There is no saved character called "${match[1]}".`);
    if (!known.photos) throw new Error(`"${known.name}" has no pictures yet; make them in a Character Sheet step first.`);
    if (i > known.photos) throw new Error(`"${known.name}" has ${known.photos} picture(s); there is no #${i}.`);
    return { from: 'char', name: known.name, i, media: 'image', count: i ? 1 : known.photos };
  }
  if ((match = text.match(/^history:(.+?)(?::(\d+))?$/))) {
    const image = state.hist.find(h => h.id === match[1]);
    const h = image || vidState.hist.find(x => x.id === match[1]);
    const i = Number(match[2] || 1);
    if (!h) throw new Error(`There is no result with the id "${match[1]}"; look them up with get_history.`);
    if (!h.outputs?.[i - 1]) throw new Error(`That result has ${h.outputs?.length || 0} file(s); there is no #${i}.`);
    const item = agentItemOfOutput(h, i, image ? 'image' : 'video');
    return { from: 'items', items: [item], media: item.media, count: 1, label: `${h.modelName} result` };
  }
  if ((match = text.match(/^step:(\d+)(?::(\d+))?$/))) {
    if (!ctx.plan) throw new Error('"step:…" works only inside a plan.');
    const k = Number(match[1]), i = Number(match[2] || 1);
    const out = ctx.world.steps[k - 1]?.out;
    if (!out) throw new Error(`"${text}": step ${k} is not an earlier step that generates something.`);
    if (i > out.count) throw new Error(`"${text}": step ${k} makes ${out.count} file(s).`);
    return { from: 'step', step: k, i, media: out.media, count: 1 };
  }
  if ((match = text.match(/^composer:(.+)$/))) {
    const id = match[1];
    const items = id === 'references' ? state.refs : agentSlotFiles(ctx.modelKey, id);
    if (!items.length) throw new Error(`Nothing is attached to "${id}" in the composer.`);
    return { from: 'items', items: items.map(x => ({ ...x })), media: items[0].media || 'image', count: items.length, label: 'attached file' };
  }
  throw new Error(`"${text}" is not a file source. Use ${AGENT_SOURCE_TEXT}.`);
}

// sources that must all be of one kind of media; problems go into `errors`
function agentParts(list, media, what, ctx, errors) {
  const parts = [];
  for (const raw of agentList(list)) {
    try {
      const part = agentSource(raw, ctx);
      if (part.media !== media) errors.push(`${what}: "${raw}" is of the type ${part.media}, but this takes ${media}.`);
      else parts.push(part);
    } catch (err) { errors.push(`${what}: ${err.message}`); }
  }
  return parts;
}

const agentCount = parts => parts.reduce((sum, p) => sum + p.count, 0);
// files that are not fetched yet, so the warnings can count them
const agentStandIn = (media, n) => Array.from({ length: n }, () => ({ remoteUrl: 'pending', media, size: 0 }));

/* ---------- parts of a setup ---------- */
function agentElements(given, m, ctx, errors) {
  const cfg = m.subjects;
  const list = agentList(given);
  if (!cfg) {
    if (list.length) errors.push(`${m.name} takes no elements. Use a model that does, or give the pictures as references.`);
    return [];
  }
  return list.map(raw => {
    const e = agentObject(raw);
    const name = agentText(e.name).replace(/^@/, '');
    const what = `Element @${name || '?'}`;
    if (!name) errors.push('Every element needs a "name".');
    const images = agentParts(e.images, 'image', what, ctx, errors);
    const one = (source, media) => source ? agentParts([source], media, what, ctx, errors)[0] || null : null;
    const video = one(e.video, 'video'), audio = one(e.voice, 'audio');
    const person = images.find(p => p.from === 'char');
    let desc = agentText(e.description);
    if (!desc && person) desc = (ctx.world.chars.get(person.name.toLowerCase())?.notes || '').slice(0, cfg.descMax || 300);
    const tag = !cfg.tag ? '' : SUBJECT_TAGS.includes(e.category) ? e.category : person ? 'character' : '';
    const seconds = v => Number.isFinite(v) ? String(v) : '';
    return { name, desc, tag, images, video, audio, start: seconds(e.video_start), end: seconds(e.video_end) };
  });
}

const agentElementStandIns = list => list.map(e => ({
  name: e.name, desc: e.desc, tag: e.tag, start: e.start, end: e.end,
  images: agentStandIn('image', Math.min(4, agentCount(e.images))),
  video: e.video ? agentStandIn('video', 1)[0] : null,
  audio: e.audio ? agentStandIn('audio', 1)[0] : null
}));

// an @name that nothing answers to would be sent as plain words
function agentCheckTags(prompts, known, takesTags, world, errors) {
  const used = new Set();
  for (const text of prompts) {
    for (const match of String(text).matchAll(/(^|[^\w.])@([\u4e00-\u9fa5A-Za-z0-9_]+)/g)) used.add(match[2].toLowerCase());
  }
  for (const name of used) {
    if (known.has(name)) continue;
    if (takesTags) errors.push(`The prompt calls @${name}, but no element, voice or attached file has that name.`);
    else if (world.chars.has(name)) errors.push(`This model does not understand @${name}. Describe the character in words, or use a model with elements.`);
  }
}

function agentCheckCharacter(input, world, errors) {
  const given = agentObject(input.character);
  const name = agentText(given.name) || agentText(agentList(input.characters)[0]);
  if (!name) {
    errors.push('Character Sheet mode needs "character": {"name", "appearance_notes", "new"}.');
    return null;
  }
  const notes = agentText(given.appearance_notes);
  const known = world.chars.get(name.toLowerCase());
  if (known) {
    if (given.new === true) errors.push(`A character called "${known.name}" is already saved. Set "new": false to add pictures to it, or use another name.`);
    // empty notes keep the saved ones
    return { name: known.name, notes: notes && notes !== known.notes ? notes : '', isNew: false };
  }
  if (!notes) errors.push(`"${name}" is a new character: give "character.appearance_notes" (age, build, face, hair, clothes, drawing style).`);
  return { name, notes, isNew: true };
}

const agentVariations = (input, max, plan, single) => single ? 1
  : input.variations === undefined ? (plan ? 1 : null)
  : Math.max(1, Math.min(max, Math.round(Number(input.variations)) || 1));

function agentAdvanced(input, errors) {
  const extra = input.extra_json;
  const isObject = !!extra && typeof extra === 'object' && !Array.isArray(extra);
  if (extra !== undefined && !isObject) errors.push('"extra_json" must be an object.');
  return { customId: agentText(input.custom_model_id), extra: isObject && Object.keys(extra).length ? extra : null };
}

// what the app puts in front of the prompt
function agentImagePrefix(mode, character, characters, world) {
  const notesOf = name => world.chars.get(name.toLowerCase())?.notes || '';
  if (mode === 'character' && character && world.chars.has(character.name.toLowerCase())) {
    const notes = character.notes || notesOf(character.name);
    return notes ? `Keep this character identical (${character.name}: ${notes}). ` : '';
  }
  if (mode === 'scene' && characters.length) {
    return `Maintain exact appearance of these characters from the reference images: ${characters.map(n => notesOf(n) ? `${n} (${notesOf(n)})` : n).join('; ')}. `;
  }
  return '';
}

/* ---------- checking a picture setup ---------- */
function agentCheckImage(input, chatImages, ctx = {}) {
  const errors = [], todo = [];
  const world = ctx.world || agentWorld(), plan = !!ctx.plan;
  const m = MODELS.find(x => x.key === input.model_key);
  if (!m) return { errors: ['There is no image model with this key.'], todo };

  const wanted = agentList(input.characters).map(agentText).filter(Boolean);
  const mode = ['simple', 'character', 'scene'].includes(input.mode) ? input.mode : input.character ? 'character' : wanted.length ? 'scene' : 'simple';
  const at = { chatImages, world, plan, modelKey: m.key };

  let character = null, charRefs = 0;
  const characters = [];
  if (mode === 'character') {
    if (wanted.length > 1) errors.push('Character Sheet mode works on one character.');
    character = agentCheckCharacter(input, world, errors);
    const known = character && world.chars.get(character.name.toLowerCase());
    charRefs = known?.photos || 0;
    if (charRefs && !m.maxRefs) errors.push(`"${known.name}" already has pictures, but ${m.name} takes no reference pictures. Use a model that does.`);
  } else if (mode === 'scene') {
    for (const name of wanted) {
      const known = world.chars.get(name.toLowerCase());
      if (!known) errors.push(`There is no saved character called "${name}".`);
      else if (!known.photos) errors.push(`"${known.name}" has no pictures yet; make them in a Character Sheet step first.`);
      else { characters.push(known.name); charRefs += known.photos; }
    }
    if (characters.length && !m.maxRefs) errors.push(`${m.name} takes no reference pictures, so it cannot keep the characters. Use a model that does.`);
  } else if (wanted.length) errors.push('Characters need character or scene mode.');

  // the chosen characters' pictures are sent anyway, so they are not attached a second time
  const own = mode === 'character' ? [character?.name] : characters;
  const sources = [...agentList(input.references), ...agentList(input.reference_images).map(n => 'chat:' + Number(n))];
  let refs = agentParts(sources, 'image', 'References', at, errors).filter(p => !(p.from === 'char' && own.includes(p.name)));
  if (!refs.length) refs = null;
  const clearRefs = plan || input.clear_references === true;
  if (refs && !m.maxRefs) errors.push(`${m.name} takes no reference pictures.`);

  const addsRefs = agentList(input.user_adds).includes('references');
  if (addsRefs && plan) errors.push('A plan cannot wait for a file the user has to attach. Ask them to attach it first and use "composer:references", or use propose_image_setup.');
  else if (addsRefs) todo.push('Attach a reference picture.');
  let attached = refs ? agentCount(refs) : clearRefs ? 0 : state.refs.length;
  if (addsRefs && !attached) attached = 1;
  const refTotal = charRefs + attached;

  const elements = input.elements === undefined ? (plan ? [] : null) : agentElements(input.elements, m, at, errors);
  const standIns = !m.subjects ? [] : elements ? agentElementStandIns(elements) : imageSubjects(m);
  const chosen = agentChosen(m.options, input.options, { refs: m.maxRefs ? refTotal : 0 }, errors);
  const prompt = m.noPrompt ? '' : agentText(input.prompt);
  const { customId, extra } = agentAdvanced(input, errors);
  if (!m.noPrompt && m.promptRequired !== false && !prompt && !customId) errors.push('This model needs a prompt.');
  const endPrompt = mode === 'scene' && !m.noPrompt ? agentText(input.end_prompt) : '';
  if (endPrompt && plan) errors.push('In a plan the end frame is its own step, with the start frame as a reference; leave out "end_prompt".');
  else if (endPrompt && (!m.maxRefs || m.categories.includes('upscale') || m.categories.includes('layers'))) errors.push(`${m.name} cannot take the start frame as a reference, so it makes no end frame.`);

  if (!errors.length) {
    for (const w of imageWarnings(m, { chosen, prompt, refTotal, customId, subjects: standIns })) if (!w.startsWith('Note:')) errors.push(w);
  }
  if (!errors.length && !customId) {
    const known = new Set(standIns.map(s => s.name.trim().toLowerCase()));
    if (m.subjects) for (let i = 1; i <= refTotal; i++) known.add('image_' + i);
    agentCheckTags([prompt, endPrompt], known, !!m.subjects, world, errors);
    const length = agentImagePrefix(mode, character, characters, world).length + prompt.length;
    if (m.maxPrompt && prompt && length > m.maxPrompt) errors.push(`With the character notes the prompt is ${length} characters; ${m.name} allows ${m.maxPrompt}. Shorten it.`);
  }

  const shown = resolveImage(m, chosen, refTotal).shown;
  const variations = agentVariations(input, 8, plan, m.categories.includes('upscale') || m.categories.includes('layers'));
  const count = m.categories.includes('layers') ? 20 : (Number(shown.num_images || shown.count || shown.max_images) || 1) * (variations || 1);
  return {
    errors, todo, shown,
    out: { media: 'image', count },
    setup: {
      studio: 'image', planned: plan, modelKey: m.key, modelName: m.name, mode, options: chosen, prompt, endPrompt,
      character, characters, refs, clearRefs, elements, variations,
      customId, customRefField: agentText(input.custom_ref_field), extra
    }
  };
}

/* ---------- checking a video or audio setup ---------- */
// picks the Input Type (or similar switch) that puts every named input on screen
function agentPickInputs(m, given, slots) {
  const first = agentChosen(m.options, given, {}, []);
  const shows = chosen => {
    const ids = resolveVideo(m, chosen, {}).slots.map(s => s.id);
    return slots.every(id => ids.includes(id));
  };
  if (shows(first)) return;
  for (const opt of m.options) {
    if (!opt.ui || opt.type !== 'select' || given[opt.k] !== undefined) continue;
    for (const value of pick(opt.values, { o: {}, n: {} })) {
      if (shows({ ...first, [opt.k]: value })) { given[opt.k] = value; return; }
    }
  }
}

// the earlier result a continuing model works on
function agentCheckTask(m, raw, ctx, errors) {
  const source = agentText(raw);
  const hint = () => {
    const list = agentEligible(m).slice(0, 5).map(h => `"history:${h.id}" (${h.modelName})`);
    return list.length ? `Use one of: ${list.join(', ')}.` : `There is no result it can use yet${ctx.plan ? '; make one in an earlier step' : ''}.`;
  };
  if (!source) {
    const typed = !ctx.plan && m.key === vidState.modelKey ? $('vidTaskIdInput').value.trim() : '';
    if (typed) return { taskId: typed, step: 0, i: 1 };
    errors.push(`${m.name} continues an earlier result: give "task". ${hint()}`);
    return null;
  }
  let match = source.match(/^step:(\d+)(?::(\d+))?$/);
  if (match) {
    const k = Number(match[1]);
    const step = ctx.plan ? ctx.world.steps[k - 1] : null;
    if (!step || step.setup?.studio !== 'video') errors.push(`"${source}": there is no earlier video step ${k}.`);
    else if (m.sources && !m.sources({ modelKey: step.setup.modelKey, options: step.shown, createdAt: Date.now() })) errors.push(`${m.name} cannot continue what step ${k} makes.`);
    else return { taskId: '', step: k, i: Number(match[2] || 1) };
    return null;
  }
  match = source.match(/^history:(.+?)(?::(\d+))?$/);
  const h = match && agentEligible(m).find(x => x.id === match[1]);
  if (h) {
    const taskId = (h.taskIds?.length ? h.taskIds : [h.taskId])[Number(match[2] || 1) - 1];
    if (taskId) return { taskId, step: 0, i: 1 };
  }
  errors.push(`"${source}" cannot be used as the source of ${m.name}. ${hint()}`);
  return null;
}

async function agentCheckVideo(input, chatImages, ctx = {}) {
  const errors = [], todo = [];
  const world = ctx.world || agentWorld(), plan = !!ctx.plan;
  const m = VIDEO_MODELS.find(x => x.key === input.model_key);
  if (!m) return { errors: ['There is no video or audio model with this key.'], todo };

  const shots = agentList(input.shots)
    .map(s => ({ prompt: agentText(s?.prompt), duration: Math.max(1, Math.round(Number(s?.duration) || 3)) }))
    .filter(s => s.prompt);
  if (shots.length && !m.supportsMultiShot) errors.push(`${m.name} has no storyboard; put everything in "prompt".`);

  if (input.options !== undefined && input.options !== agentObject(input.options)) errors.push('"options" must be an object of option key to value.');
  const given = { ...agentObject(input.options) };
  // Kling writes multi-shot in the storyboard, so the two go together
  if (m.klingMultiPrompt) given.multi_shots = shots.length > 0;

  const files = agentList(input.attachments).map(raw => {
    const a = agentObject(raw);
    return { file: agentText(a.file) || (a.image !== undefined ? 'chat:' + Number(a.image) : ''), slot: String(a.slot || ''), at: Number(a.at_second) };
  });
  const adds = agentList(input.user_adds).map(agentText).filter(Boolean);
  // elements and some inputs need another Input Type than the default one
  if (agentList(input.elements).length && m.subjects?.when && given.input_mode === undefined) given.input_mode = 'reference';
  agentPickInputs(m, given, [...files.map(a => a.slot), ...adds].filter(id => m.slots.some(s => s.id === id)));

  // which inputs are on screen depends on the options, so resolve those first
  const first = agentChosen(m.options, given, {}, []);
  const clearFiles = plan || input.clear_files === true;
  const current = clearFiles ? {} : (m.key === vidState.modelKey ? vidState.slots : vidState.slotsByModel[m.key]) || {};
  const bag = { ...emptySlots(), ...current };
  const visible = resolveVideo(m, first, bag).slots;
  const inputsNow = `Inputs now: ${visible.map(s => s.id).join(', ') || 'none'}.`;
  const at = { chatImages, world, plan, modelKey: m.key };

  const attachments = [], placed = {};
  for (const a of files) {
    const slot = visible.find(s => s.id === a.slot);
    if (!slot) { errors.push(`No input "${a.slot}" with these options. ${inputsNow}`); continue; }
    const [part] = agentParts([a.file], slot.media, slot.label, at, errors);
    if (!part) continue;
    // a character goes into a one-picture input as its first picture
    if (slot.max === 1 && part.from === 'char' && !part.i) Object.assign(part, { i: 1, count: 1 });
    const list = (placed[slot.id] ||= []);
    const t = slot.timed ? (a.at > 0 ? a.at : Math.max(0, ...list.map(x => x.t || 0)) + 1) : 0;
    list.push(...agentStandIn(slot.media, part.count).map(x => t ? { ...x, t } : x));
    attachments.push({ slot: slot.id, part, ...(t && { t }) });
  }
  for (const [id, list] of Object.entries(placed)) {
    const slot = visible.find(s => s.id === id);
    if (list.length > slot.max) errors.push(`"${id}" takes at most ${slot.max} file(s).`);
    bag[id] = list;
  }

  for (const id of adds) {
    if (!visible.some(s => s.id === id)) errors.push(`No input "${id}" with these options. ${inputsNow}`);
    else if (plan) errors.push(`A plan cannot wait for a file the user has to attach. Ask them to attach it first and use "composer:${id}", or use propose_video_setup.`);
  }
  if (!plan) {
    for (const slot of visible) {
      if (bag[slot.id]?.length || !(adds.includes(slot.id) || (slot.required && slot.media !== 'image'))) continue;
      bag[slot.id] = agentStandIn(slot.media, 1);
      todo.push(`Attach: ${slot.label}.`);
    }
  }

  const elements = input.elements === undefined ? (clearFiles ? [] : null) : agentElements(input.elements, m, at, errors);

  let voices = clearFiles ? [] : null;
  if (input.voices !== undefined) {
    if (!m.voices && agentList(input.voices).length) errors.push(`${m.name} takes no voices.`);
    voices = !m.voices ? [] : agentList(input.voices).map(v => {
      const name = agentText(v?.name).replace(/^@/, '');
      const [audio] = agentParts([v?.audio], 'audio', `Voice @${name}`, at, errors);
      return { name, audio: audio || null };
    });
  }

  const geminiVoices = agentList(input.gemini_voices).map(agentText).filter(Boolean);
  const geminiChars = agentList(input.gemini_characters).map(agentText).filter(Boolean);
  if ((geminiVoices.length || geminiChars.length) && !m.omni) errors.push(`${m.name} takes no Gemini voices or characters.`);
  for (const name of geminiVoices) if (!world.voices.has(name.toLowerCase())) errors.push(`There is no saved Gemini voice called "${name}".`);
  for (const name of geminiChars) if (!world.gchars.has(name.toLowerCase())) errors.push(`There is no saved Gemini character called "${name}".`);
  const gemini = m.omni && (clearFiles || input.gemini_voices !== undefined || input.gemini_characters !== undefined)
    ? { voices: geminiVoices, characters: geminiChars } : null;
  const omni = !m.omni ? { voices: [], characters: [] }
    : gemini ? { voices: geminiVoices, characters: geminiChars.map(n => ({ id: n, slots: world.gchars.get(n.toLowerCase())?.slots || 1 })) }
    : omniForRequest(m.key);

  const task = m.needsTaskId ? agentCheckTask(m, input.task, { world, plan }, errors) : null;

  let callbackUrl = agentText(input.callback_url);
  if (callbackUrl && !(ctx.userText || '').includes(callbackUrl)) {
    errors.push('"callback_url" must be a URL the user typed in this chat.');
    callbackUrl = '';
  }

  const chosen = agentChosen(m.options, given, resolveVideo(m, first, bag).n, errors);
  const prompt = m.noPrompt ? '' : agentText(input.prompt);
  const { customId, extra } = agentAdvanced(input, errors);
  const sent = prompt || (shots.length && !m.klingMultiPrompt ? shots.map(s => s.prompt).join('\n') : '');
  const a = {
    chosen, bag, prompt: sent, shots, customId,
    taskId: task ? 'pending' : '',
    times: { keyframes: (bag.keyframes || []).map(x => x.t) },
    subjects: !m.subjects ? [] : elements ? agentElementStandIns(elements) : vidSubjects(m.key),
    voices: !m.voices ? [] : voices ? voices.map(v => ({ name: v.name, audio: v.audio ? 'pending' : '' })) : vidVoices(m.key),
    omni
  };
  const st = resolveVideo(m, chosen, bag, countsOf(a));
  if (!errors.length) {
    if (elements?.length && !subjectsOn(m, st.shown)) errors.push('These options do not send elements; change the Input Type.');
    if ((geminiVoices.length || geminiChars.length) && !omniOn(m, st.shown)) errors.push('These options do not send Gemini voices or characters; change the Input Type.');
    if (!customId && pick(m.promptRequired, { o: st.shown, n: st.n }) && !sent && !st.shown.multi_shots) errors.push('This model needs a prompt.');
    for (const w of videoWarnings(m, a)) if (!w.startsWith('Note:')) errors.push(w);
  }
  if (!errors.length && !customId) {
    const on = subjectsOn(m, st.shown);
    const known = new Set(on ? [...a.subjects, ...a.voices].map(x => x.name.trim().toLowerCase()) : []);
    for (const slot of st.slots) {
      const tag = m.refTags?.[slot.id];
      if (!tag?.startsWith('@')) continue;
      for (let i = 1; i <= (bag[slot.id] || []).length; i++) known.add((slot.single ? tag : tag + i).slice(1).toLowerCase());
    }
    agentCheckTags(st.shown.multi_shots ? shots.map(s => s.prompt) : [sent], known, on || !!m.refTags, world, errors);
    // pictures are converted when needed, videos and audio are not, so those are checked now
    for (const { slot, part } of attachments) {
      const def = st.slots.find(s => s.id === slot);
      if (!def || def.media === 'image' || part.from !== 'items') continue;
      for (const item of part.items) {
        const blob = item.blobId ? await getBlobRecord(item.blobId) : null;
        const problem = fileProblem(blob || item, def.types, def.maxMB);
        if (problem) errors.push(`${def.label}: ${problem}.`);
      }
    }
  }

  const variations = agentVariations(input, 4, plan, m.categories.includes('upscale'));
  return {
    errors, todo, shown: st.shown,
    out: { media: m.outputType || 'video', count: (variations || 1) + 1 },   // some models add a last frame
    setup: {
      studio: 'video', planned: plan, modelKey: m.key, modelName: m.name, options: chosen, prompt, shots,
      attachments, clearFiles, elements, voices, gemini,
      taskId: task?.taskId || '', taskStep: task?.step ? { step: task.step, i: task.i } : null,
      variations, customId, extra, callbackUrl
    }
  };
}

/* ---------- plan steps that only save something ---------- */
function agentCheckSaving(type, input, chatImages, ctx) {
  const errors = [], at = { chatImages, world: ctx.world, plan: true, modelKey: '' };
  if (type === 'save_character') {
    const character = agentCheckCharacter(input, ctx.world, errors);
    const photos = agentParts(input.references, 'image', 'Pictures', at, errors);
    if (!photos.length) errors.push('Give the character\'s pictures in "references".');
    return { errors, setup: character && { studio: 'none', kind: type, character, photos } };
  }
  const g = agentObject(input.gemini);
  const name = agentText(g.name), description = agentText(g.description);
  if (!name) errors.push('Give "gemini.name".');
  if (type === 'gemini_voice') {
    const preset = agentText(g.preset);
    if (!OMNI_PRESETS[preset]) errors.push(`"gemini.preset" must be one of: ${Object.keys(OMNI_PRESETS).join(', ')}.`);
    return { errors, setup: { studio: 'none', kind: type, name, preset, description, dialogue: agentText(g.example_line) } };
  }
  if (!description) errors.push('A Gemini character needs "gemini.description".');
  const photos = agentParts(input.references, 'image', 'Pictures', at, errors);
  if (!photos.length) errors.push('Give a portrait (and optionally a full-body picture) in "references".');
  const voices = agentList(g.voices).map(agentText).filter(Boolean);
  for (const v of voices) if (!ctx.world.voices.has(v.toLowerCase())) errors.push(`There is no saved Gemini voice called "${v}".`);
  return { errors, setup: { studio: 'none', kind: type, name, description, photos, voices } };
}

async function agentCheckPlan(input, chatImages, userText) {
  const errors = [], steps = [];
  const raw = agentList(input.steps);
  if (!raw.length) return { errors: ['A plan needs "steps".'] };
  if (raw.length > 30) return { errors: ['A plan can have at most 30 steps.'] };
  const world = agentWorld();
  for (const [k, item] of raw.entries()) {
    const s = agentObject(item);
    const ctx = { world, plan: true, userText };
    const res = s.type === 'image' ? agentCheckImage(s, chatImages, ctx)
      : s.type === 'video' ? await agentCheckVideo(s, chatImages, ctx)
      : ['save_character', 'gemini_voice', 'gemini_character'].includes(s.type) ? agentCheckSaving(s.type, s, chatImages, ctx)
      : { errors: ['"type" must be image, video, save_character, gemini_voice or gemini_character.'] };
    errors.push(...res.errors.map(e => `Step ${k + 1}: ${e}`));
    world.steps.push(res);
    if (res.setup) agentWorldAdd(world, res.setup);
    steps.push({ type: s.type, label: agentText(s.label) || res.setup?.modelName || s.type, setup: res.setup });
  }
  return { errors, plan: { title: agentText(input.title) || 'Plan', steps } };
}

/* ---------- what a card says ---------- */
// cards saved by earlier versions of the app
function agentNormalSetup(s) {
  if (s.studio === 'image') {
    return {
      ...s,
      character: s.character || (s.mode === 'character' && s.characters?.[0] ? { name: s.characters[0], notes: '', isNew: false } : null),
      characters: s.characters || [],
      refs: s.refs !== undefined ? s.refs : (s.images?.length ? s.images.map(n => ({ from: 'chat', n, media: 'image', count: 1 })) : null),
      elements: s.elements || null
    };
  }
  return {
    ...s, shots: s.shots || [],
    attachments: (s.attachments || []).map(a => a.part ? a : { slot: a.slot, part: { from: 'chat', n: a.image, media: 'image', count: 1 } }),
    elements: s.elements || null, voices: s.voices || null, gemini: s.gemini || null
  };
}

const agentPartText = p => p.from === 'chat' ? `image #${p.n}`
  : p.from === 'char' ? p.name + (p.i ? ` picture ${p.i}` : '')
  : p.from === 'step' ? `result of step ${p.step}` + (p.i > 1 ? ` #${p.i}` : '')
  : p.label || 'file';

// the pills and texts of a card or a plan step
function agentSetupDetails(s) {
  const pills = [], texts = [];
  const add = (...list) => pills.push(...list.filter(Boolean));
  const character = c => `${c.isNew ? 'New character' : 'Character'}: ${c.name}`;
  if (s.studio === 'none') {
    if (s.kind === 'save_character') {
      add(character(s.character), ...s.photos.map(p => 'Picture: ' + agentPartText(p)));
      if (s.character.notes) texts.push('Appearance notes: ' + s.character.notes);
    } else if (s.kind === 'gemini_voice') {
      add('Gemini voice: ' + s.name, `${s.preset} (${OMNI_PRESETS[s.preset]})`);
      texts.push(s.description, s.dialogue ? 'Example line: ' + s.dialogue : '');
    } else {
      add('Gemini character: ' + s.name, ...s.photos.map(p => 'Picture: ' + agentPartText(p)), ...s.voices.map(v => 'Voice: ' + v));
      texts.push(s.description);
    }
    return { pills, texts: texts.filter(Boolean) };
  }

  const image = s.studio === 'image';
  if (image && s.mode !== 'simple') add(s.mode === 'character' ? 'Character Sheet' : 'Scene Frames');
  if (image && s.character) add(character(s.character), !s.character.isNew && s.character.notes && 'Changes the saved notes');
  add(...Object.entries(s.options).map(([k, v]) => `${k}: ${v}`));
  if (image) {
    add(...(s.characters || []).filter(() => s.mode === 'scene').map(n => 'Character: ' + n),
      ...(s.refs || []).map(p => 'Reference: ' + agentPartText(p)),
      s.clearRefs && !s.planned && !s.refs && 'Removes old references');
  } else {
    add(...s.attachments.map(a => `${a.slot}: ${agentPartText(a.part)}`),
      ...(s.voices || []).map(v => 'Voice @' + v.name),
      ...(s.gemini?.voices || []).map(n => 'Gemini voice: ' + n),
      ...(s.gemini?.characters || []).map(n => 'Gemini character: ' + n),
      s.taskStep && `Continues step ${s.taskStep.step}`,
      s.taskId && `Source task ${s.taskId.slice(0, 12)}…`);
  }
  add(...(s.elements || []).map(e => `@${e.name} (${e.video ? 'video' : Math.min(4, agentCount(e.images)) + ' pictures'})`),
    s.variations > 1 && `${s.variations}× results`, s.customId && 'Custom model: ' + s.customId, s.extra && 'Extra JSON', s.callbackUrl && 'Callback URL');
  texts.push(
    s.prompt,
    s.endPrompt ? 'End frame: ' + s.endPrompt : '',
    ...(s.shots || []).map((x, i) => `Shot ${i + 1} (${x.duration}s): ${x.prompt}`),
    image && s.character?.notes ? 'Appearance notes: ' + s.character.notes : '',
    ...(s.elements || []).filter(e => e.desc).map(e => `@${e.name}: ${e.desc}`));
  return { pills, texts: texts.filter(Boolean) };
}

/* ---------- Apply and Undo ---------- */
// copies of chat images go into the app's own storage, like any other upload
async function agentRefItem(file) {
  const blobId = await saveBlob(file.blob, 'image', { label: file.name });
  return { blobId, remoteUrl: '', uploadedAt: 0, name: file.name, media: 'image', size: file.blob.size };
}

// turns the parts of one setup into composer files; `cardId` is needed for "step:" parts of a plan
function agentResolver(chat, cardId) {
  const chatItems = new Map();
  return async function resolve(part) {
    if (part.from === 'items') return part.items.map(x => ({ ...x }));
    if (part.from === 'step') return [agentStepOutput(chat, cardId, part.step, part.i).item];
    if (part.from === 'task') return [agentStepOutput(chat, cardId, part.step, part.i).taskId];
    if (part.from === 'char') {
      const c = agentFindChar(part.name);
      const refs = c ? (part.i ? [c.refs[part.i - 1]] : c.refs).filter(Boolean) : [];
      if (!refs.length) throw new Error(`The character "${part.name}" has no saved picture yet.`);
      return refs.map(r => ({ blobId: r.blobId, remoteUrl: r.remoteUrl, uploadedAt: r.uploadedAt, name: r.name || c.name + '.png', media: 'image' }));
    }
    if (!chatItems.has(part.n)) {
      const f = chat.files.find(x => x.n === part.n);
      const stored = f && (f.blob ? f : await agentStore('files', 'readonly', s => s.get(f.fileId)));
      if (!stored?.blob) throw new Error(`Image #${part.n} of this chat is not saved any more.`);
      chatItems.set(part.n, await agentRefItem({ name: f.name, blob: stored.blob }));
    }
    return [{ ...chatItems.get(part.n) }];
  };
}

function agentSnapshot(setup) {
  const key = setup.modelKey;
  if (setup.studio === 'image') {
    return {
      studio: 'image', key, activeStudio: vidState.activeStudio,
      modelKey: state.modelKey, category: state.category, mode: state.mode, charMany: state.charMany,
      chosen: agentClone(state.chosenByModel[key]), subjects: agentClone(state.subjectsByModel[key]),
      prompt: $('prompt').value, endPrompt: $('endPrompt').value,
      refs: [...state.refs], activeCharId: state.activeCharId, scene: [...state.selectedSceneChars], filmShot: state.filmShot,
      charName: $('charName').value, charDesc: $('charDesc').value, variations: $('varCount').value,
      customId: $('customId').value, customRefField: $('customRefField').value, extra: $('extra').value
    };
  }
  const slots = key === vidState.modelKey ? vidState.slots : vidState.slotsByModel[key];
  return {
    studio: 'video', key, activeStudio: vidState.activeStudio,
    modelKey: vidState.modelKey, vidMode: vidState.vidMode,
    chosen: agentClone(vidState.chosenByModel[key]), subjects: agentClone(vidState.subjectsByModel[key]),
    voices: agentClone(vidState.voicesByModel[key]), omni: agentClone(vidState.omniByModel[key]),
    slots: slots && Object.fromEntries(Object.entries(slots).map(([id, list]) => [id, [...list]])),
    prompt: $('vidPrompt').value, shots: vidState.shots.map(s => ({ ...s })), variations: $('vidVarCount').value,
    customId: $('vidCustomId').value, extra: $('vidExtra').value, taskId: $('vidTaskIdInput').value,
    callbackUrl: $('vidCallbackUrl').value
  };
}

// every file is fetched before anything on screen changes
async function agentApply(setup, resolve) {
  if (!(setup.studio === 'image' ? MODELS : VIDEO_MODELS).some(m => m.key === setup.modelKey)) throw new Error('This model is not in the app any more.');
  const all = async parts => {
    const out = [];
    for (const part of parts) out.push(...await resolve(part));
    return out;
  };
  let elements = null;
  if (setup.elements) {
    elements = [];
    for (const e of setup.elements) {
      elements.push({
        name: e.name, desc: e.desc, tag: e.tag, start: e.start, end: e.end,
        images: (await all(e.images)).slice(0, 4),
        video: e.video ? (await resolve(e.video))[0] : null,
        audio: e.audio ? (await resolve(e.audio))[0] : null
      });
    }
  }
  return setup.studio === 'image' ? agentApplyImage(setup, all, elements) : agentApplyVideo(setup, resolve, elements);
}

async function agentApplyImage(setup, all, elements) {
  const key = setup.modelKey;
  const refs = setup.refs && await all(setup.refs);
  const character = setup.mode === 'character' ? setup.character : null;
  const saved = character && agentFindChar(character.name);
  const scene = (setup.mode === 'scene' ? setup.characters : []).map(name => {
    const c = agentFindChar(name);
    if (!c) throw new Error(`There is no saved character called "${name}".`);
    return c.id;
  });

  const before = agentSnapshot(setup);
  setActiveStudio('image');
  clearImageOverrides();
  setFilmShot(null);
  if (setup.mode === 'character') {
    state.charMany = false;   // the setup is about one character
    state.activeCharId = saved ? saved.id : '';   // a new character must not go into the one that was open
    if (saved && character.notes && character.notes !== charNotes(saved)) {
      before.note = { id: saved.id, desc: saved.desc, look: saved.look };
      if (saved.look) saved.look = character.notes;
      else saved.desc = character.notes;
      await dbPut('characters', saved);
    }
  }
  if (setup.mode === 'scene') state.selectedSceneChars = new Set(scene);
  setMode(setup.mode);
  if (refs?.length) state.refs = refs;
  else if (setup.clearRefs) state.refs = [];
  if (elements) state.subjectsByModel[key] = elements;
  selectModel(key, setup.options);
  if (character && !saved) {
    $('charName').value = character.name;
    $('charDesc').value = character.notes;
  }
  if (!getModel().noPrompt) $('prompt').value = setup.prompt;
  $('endPrompt').value = setup.endPrompt || '';
  $('customId').value = setup.customId || '';
  $('customRefField').value = setup.customRefField || '';
  $('extra').value = setup.extra ? JSON.stringify(setup.extra, null, 2) : '';
  if (setup.variations) setVariationCount(setup.variations);
  await renderRefs();
  validateLive();
  clearEnhanceNotes('image');
  await updateStorageStats();
  return before;
}

async function agentApplyVideo(setup, resolve, elements) {
  const key = setup.modelKey;
  const files = [];
  for (const a of setup.attachments) {
    for (const item of await resolve(a.part)) files.push({ slot: a.slot, item: a.t ? { ...item, t: a.t } : item });
  }
  let voices = null;
  if (setup.voices) {
    voices = [];
    for (const v of setup.voices) voices.push({ name: v.name, audio: v.audio ? (await resolve(v.audio))[0] : null });
  }
  const idOf = (kind, name) => {
    const found = omniList(kind).find(x => agentSame(x.name, name));
    if (!found) throw new Error(`There is no saved Gemini ${kind === 'voices' ? 'voice' : 'character'} called "${name}".`);
    return found.id;
  };
  const omni = setup.gemini && { voices: setup.gemini.voices.map(n => idOf('voices', n)), characters: setup.gemini.characters.map(n => idOf('characters', n)) };
  const taskId = setup.taskStep ? (await resolve({ from: 'task', ...setup.taskStep }))[0] : setup.taskId;

  const before = agentSnapshot(setup);
  setActiveStudio('video');
  if (setup.clearFiles) {
    vidState.slotsByModel[key] = emptySlots();
    if (vidState.modelKey === key) vidState.slots = vidState.slotsByModel[key];
  }
  if (elements) vidState.subjectsByModel[key] = elements;
  if (voices) vidState.voicesByModel[key] = voices;
  if (omni) vidState.omniByModel[key] = omni;
  selectVidModel(key, setup.options);
  $('vidCustomId').value = setup.customId || '';
  $('vidExtra').value = setup.extra ? JSON.stringify(setup.extra, null, 2) : '';
  if (setup.callbackUrl) $('vidCallbackUrl').value = setup.callbackUrl;
  for (const slot of new Set(files.map(f => f.slot))) vidState.slots[slot] = files.filter(f => f.slot === slot).map(f => f.item);
  if (taskId) {
    $('vidTaskIdInput').value = taskId;
    refreshVidTaskIdPicker();
  }
  if (setup.shots.length) vidState.shots = setup.shots.map(s => ({ ...s }));
  setVidMode(setup.shots.length ? 'storyboard' : 'single');
  $('vidPrompt').value = setup.prompt || (setup.shots.length && !getVidModel().klingMultiPrompt ? compileStoryboardText() : '');
  if (setup.variations) setVidVariationCount(setup.variations);
  renderVidSubjects();
  renderOmniBlock();
  await renderVidSlots();
  validateVidLive();
  clearEnhanceNotes('video');
  await updateStorageStats();
  return before;
}

// puts a per-model setting back as it was
function agentRestore(map, key, value) {
  if (value === undefined) delete map[key];
  else map[key] = agentClone(value);
}

async function agentUndo(before) {
  const key = before.key;
  if (before.studio === 'image') {
    if (before.note) {
      const c = state.chars.find(x => x.id === before.note.id);
      if (c) {
        Object.assign(c, { desc: before.note.desc, look: before.note.look });
        await dbPut('characters', c);
      }
    }
    state.activeCharId = before.activeCharId;
    state.selectedSceneChars = new Set(before.scene);
    state.charMany = before.charMany;
    setMode(before.mode);
    setFilmShot(before.filmShot);
    state.refs = [...before.refs];
    agentRestore(state.subjectsByModel, key, before.subjects);
    // after setMode: it validates the model still selected, which would write its options back
    agentRestore(state.chosenByModel, key, before.chosen);
    selectModel(before.modelKey);
    state.category = before.category;
    renderActiveModelCard();
    renderImageSubjects();
    $('charName').value = before.charName;
    $('charDesc').value = before.charDesc;
    $('prompt').value = before.prompt;
    $('endPrompt').value = before.endPrompt;
    $('customId').value = before.customId;
    $('customRefField').value = before.customRefField;
    $('extra').value = before.extra;
    setVariationCount(before.variations);
    await renderRefs();
    validateLive();
  } else {
    agentRestore(vidState.chosenByModel, key, before.chosen);
    agentRestore(vidState.subjectsByModel, key, before.subjects);
    agentRestore(vidState.voicesByModel, key, before.voices);
    agentRestore(vidState.omniByModel, key, before.omni);
    const slots = { ...emptySlots(), ...before.slots };
    vidState.slotsByModel[key] = slots;
    if (vidState.modelKey === key) vidState.slots = slots;
    selectVidModel(before.modelKey);
    vidState.shots = before.shots.map(s => ({ ...s }));
    setVidMode(before.vidMode);
    $('vidPrompt').value = before.prompt;
    $('vidCustomId').value = before.customId;
    $('vidExtra').value = before.extra;
    $('vidTaskIdInput').value = before.taskId;
    $('vidCallbackUrl').value = before.callbackUrl;
    setVidVariationCount(before.variations);
    renderVidSubjects();
    renderOmniBlock();
    await renderVidSlots();
    validateVidLive();
  }
  setActiveStudio(before.activeStudio);
}
