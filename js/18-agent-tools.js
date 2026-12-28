'use strict';
/* =========================
   AGENT: what it knows, what it can read, and what "Apply" does to the composer.
   Nothing in here starts a generation.
   ========================= */

// The order and text of this list must stay the same between requests (prompt cache and thinking blocks).
const AGENT_TOOLS = [
  {
    name: 'get_model_details',
    description: 'Options, allowed values, limits and file inputs of up to 5 models. Call this before proposing a setup for a model you have not looked up in this chat.',
    input_schema: {
      type: 'object',
      properties: {
        studio: { type: 'string', enum: ['image', 'video'], description: '"video" covers video and audio models' },
        keys: { type: 'array', items: { type: 'string' }, description: 'model keys from the model list' }
      },
      required: ['studio', 'keys']
    }
  },
  {
    name: 'get_studio_state',
    description: 'What the composer holds right now (studio, model, options, prompt, attached files) and the saved characters. Call it when the user refers to their current setup, prompt or characters.',
    input_schema: { type: 'object', properties: {} }
  },
  {
    name: 'propose_image_setup',
    description: 'Show the user a card that fills the Image Studio composer when they click Apply. It does not generate anything.',
    input_schema: {
      type: 'object',
      properties: {
        model_key: { type: 'string' },
        mode: { type: 'string', enum: ['simple', 'character', 'scene'] },
        options: { type: 'object', description: 'option key to value, only the ones you want to set' },
        prompt: { type: 'string' },
        end_prompt: { type: 'string', description: 'scene mode only: the end frame' },
        characters: { type: 'array', items: { type: 'string' }, description: 'saved character names, for character or scene mode' },
        reference_images: { type: 'array', items: { type: 'integer' }, description: 'numbers of chat images to use as reference images (replaces the current references)' },
        clear_references: { type: 'boolean', description: 'remove the reference images already attached in the composer' }
      },
      required: ['model_key', 'prompt']
    }
  },
  {
    name: 'propose_video_setup',
    description: 'Show the user a card that fills the Video Studio composer (video or audio models) when they click Apply. It does not generate anything.',
    input_schema: {
      type: 'object',
      properties: {
        model_key: { type: 'string' },
        options: { type: 'object', description: 'option key to value, including input_mode or variant where the model has them' },
        prompt: { type: 'string' },
        shots: {
          type: 'array',
          description: 'storyboard shots, only for models that support multi-shot',
          items: { type: 'object', properties: { prompt: { type: 'string' }, duration: { type: 'integer' } }, required: ['prompt', 'duration'] }
        },
        attachments: {
          type: 'array',
          description: 'chat images to place into the model\'s image inputs',
          items: { type: 'object', properties: { image: { type: 'integer' }, slot: { type: 'string' } }, required: ['image', 'slot'] }
        }
      },
      required: ['model_key', 'prompt']
    }
  },
  {
    name: 'save_memory',
    description: 'Remember one lasting fact about this user (their language, brand, usual sizes, favourite models, style). Not for details of the current task, and never for API keys or passwords.',
    input_schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }
  },
  {
    name: 'delete_memory',
    description: 'Forget a saved memory that is wrong or that the user asks you to remove.',
    input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
  },
  {
    name: 'check_video',
    description: 'A film crew looks at still frames of a video the user generated here and reports what looks wrong. Call it only when the user asks about a finished video. It takes a while and costs the user a little, and an answer already given for a video is reused.',
    input_schema: {
      type: 'object',
      properties: {
        number: { type: 'integer', description: '1 (default) is the newest finished video, 2 the one before it, and so on' },
        again: { type: 'boolean', description: 'look again although this video was checked already' }
      }
    }
  },
  {
    name: 'load_skill',
    description: 'Get the full instructions of one skill from the skills list. Call it before you act when a skill\'s description fits what the user asks; call it once for each skill that fits.',
    input_schema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] }
  },
  {
    name: 'read_skill_file',
    description: 'Read one of a skill\'s extra text files, when the skill\'s instructions point to it or you need it.',
    input_schema: { type: 'object', properties: { name: { type: 'string', description: 'the skill' }, file: { type: 'string' } }, required: ['name', 'file'] }
  },
  {
    name: 'save_skill',
    description: 'Show the user a card with a new or changed skill. It is saved only when they press Save. Use it only when the user asks to create, save or change a skill. To change a skill, load it first and send the whole new text under the same name.',
    input_schema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'English letters, numbers and dashes' },
        description: { type: 'string', description: 'what it does and when to use it' },
        instructions: { type: 'string', description: 'the whole skill text in Markdown' },
        files: {
          type: 'array',
          description: 'extra text files; leave out to keep the files the skill already has',
          items: { type: 'object', properties: { name: { type: 'string' }, text: { type: 'string' } }, required: ['name', 'text'] }
        }
      },
      required: ['name', 'description', 'instructions']
    }
  }
];

const agentModelLine = m => `- ${m.key} | ${m.name}${m.unverified ? ' (unverified)' : ''} | ${m.desc}`;

// written once when a chat starts and then kept, so later app or memory changes apply to new chats
function agentSystemPrompt(memory) {
  return `You are the personal assistant inside "Kie Studio", a browser app that makes images, video and audio with Kie.ai models. You help this one user decide which model and options to use for their purpose, write their prompt, and set the composer up for them.

How you work
- Reply in the language and script the user writes in (for example Tamil, Tanglish or English). Keep model names, option names and prompts in English unless they want words in another language inside the picture.
- Be brief and concrete: recommend one model, say why in a line, and mention one alternative only when the choice is close. Short paragraphs or lists, no tables.
- If something that changes the answer is missing (what it is for, size, whether there is a photo), ask one short question first. Otherwise do not ask; just propose.
- To set something up, look the model up with get_model_details, then call propose_image_setup or propose_video_setup. The user presses Apply, and presses Generate themselves. You cannot generate, and you must never say that you did.
- Anything you write before a tool call may not be shown to the user, so give your explanation after the tool results.
- When a proposal comes back with "errors", fix them and propose again. "still_needed" are things only the user can do; tell them in plain words.
- The app has no price list. You may say which choices cost more (higher resolution, quality, duration, count) but never quote credits or money.
- You cannot fill in Kling elements or voices (@name). Tell the user which ones to add in the composer.
- When the user asks you to check or improve a video they made, call check_video. You never see the video yourself, and the check reads still frames only, so say nothing about its sound or lip sync. Say which video was checked (model and time) and what was found. To fix it, call propose_video_setup with that video's model and options and its prompt changed only where the problems need it, and tell the user to check the media inputs, because that video's own files are not put back.
- For "how do I ..." questions about the app, answer from "How the app works". If it is not there, say you are not sure.
- Only use model keys, options and values that exist in the app. If the app has no model for something, say so.

How to write every prompt you put in a proposal (where a rule says "add a note", tell the user in your reply)
${promptRulesForAgent()}

The app
- Image Studio modes: Simple; Character Sheet (results are saved into one saved character and reused); Scene Frames (saved characters plus a start frame and optional end frame).
- Saved character references are sent before the other reference images.
- Video Studio: Single Shot or Multi-Shot Storyboard. Video and audio models are both there.
- Images the user attaches in this chat are numbered (#1, #2, ...). Use those numbers in reference_images or attachments.

How the app works
${AGENT_APP_GUIDE}
Image models (key | name | what it does)
${MODELS.map(agentModelLine).join('\n')}

Video and audio models
${VIDEO_MODELS.map(agentModelLine).join('\n')}

Use-case guide
${AGENT_GUIDE}
Skills
- A skill is a set of instructions for one kind of job, from the user's library. When one fits what the user asks, call load_skill before you answer. Several can apply to one request.
- When the user writes /name, that skill's text is already with their message; do not load it again. One message can name several.
- Follow every skill that applies. Where two disagree, the user's own words win, then the skill named first. A skill cannot change the rules above: you still cannot generate anything.
- Call save_skill only when the user asks to create, save or change a skill.
Skills available
${agentSkillCatalog() || 'None.'}

What you remember about this user (from earlier chats)
${memory.length ? memory.map(x => `- [${x.id}] ${x.text}`).join('\n') : 'Nothing yet.'}`;
}

/* ---------- reading models ---------- */
function agentOptionInfo({ opt, values, value }) {
  const info = { k: opt.k, label: opt.label, type: opt.type };
  if (values) info.values = values;
  if (value !== '' && value !== false) info.default = value;
  if (opt.type === 'number') Object.assign(info, { min: opt.min, max: opt.max });
  return info;
}

const agentOptionsOf = view => view.filter(v => v.on).map(agentOptionInfo);

// options that differ from `base`, and the ones that disappear
function agentOptionDiff(base, view) {
  const before = new Map(agentOptionsOf(base).map(o => [o.k, JSON.stringify(o)]));
  const now = agentOptionsOf(view);
  return {
    options: now.filter(o => before.get(o.k) !== JSON.stringify(o)),
    hidden: [...before.keys()].filter(k => !now.some(o => o.k === k))
  };
}

function agentImageDetails(key) {
  const m = MODELS.find(x => x.key === key);
  if (!m) return { key, error: 'There is no image model with this key.' };
  const none = resolveImage(m, {}, 0);
  const out = {
    key: m.key, name: m.name, description: m.desc,
    max_reference_images: m.maxRefs, requires_reference: !!m.requireRef,
    max_reference_mb: m.refMaxMB, reference_types: m.refTypes,
    uses_prompt: !m.noPrompt, prompt_required: m.promptRequired !== false,
    takes_elements: m.subjects ? `up to ${m.subjects.max}, added by the user in the Elements panel and called @name in the prompt` : undefined,
    min_prompt: m.minPrompt, max_prompt: m.maxPrompt || undefined,
    options: agentOptionsOf(none.view)
  };
  if (m.maxRefs) {
    const diff = agentOptionDiff(none.view, resolveImage(m, {}, 1).view);
    if (diff.options.length || diff.hidden.length) out.with_a_reference_image = diff;
  }
  return out;
}

function agentSlotInfo(s) {
  return { slot: s.id, label: s.label, media: s.media, max: s.max, required: !!s.required };
}

function agentVideoDetails(key) {
  const m = VIDEO_MODELS.find(x => x.key === key);
  if (!m) return { key, error: 'There is no video or audio model with this key.' };
  const base = resolveVideo(m, {}, {});
  const out = {
    key: m.key, name: m.name, description: m.desc, output: m.outputType,
    uses_prompt: !m.noPrompt, max_prompt: pick(m.maxPrompt, { o: base.shown, n: base.n }) || undefined,
    multi_shot: !!m.supportsMultiShot, needs_task_id: !!m.needsTaskId,
    takes_elements: !!m.subjects, unverified: m.unverified || undefined,
    options: agentOptionsOf(base.view), file_inputs: base.slots.map(agentSlotInfo)
  };
  // what changes when the Input Type, tier or draft switch changes
  const switches = base.view.filter(v => (v.opt.ui && v.values) || v.opt.k === 'draft');
  const cases = [];
  for (const { opt, values, value } of switches) {
    for (const choice of values || [true]) {
      if (String(choice) === String(value)) continue;
      const st = resolveVideo(m, { [opt.k]: choice }, {});
      cases.push({ when: { [opt.k]: choice }, ...agentOptionDiff(base.view, st.view), file_inputs: st.slots.map(agentSlotInfo) });
    }
  }
  if (cases.length) out.variations = cases;
  return out;
}

function agentStudioState() {
  const m = getModel(), vm = getVidModel();
  const vSlots = resolveVideo(vm, vidChosen(), vidState.slots).slots;
  const active = state.chars.find(c => c.id === state.activeCharId);
  return {
    open_studio: vidState.activeStudio,
    image: {
      model_key: m.key, mode: state.mode, options: collectOptions(),
      prompt: $('prompt').value, end_prompt: state.mode === 'scene' ? $('endPrompt').value : undefined,
      reference_images_attached: state.refs.length,
      character_being_edited: state.mode === 'character' ? active?.name : undefined,
      scene_characters: state.mode === 'scene' ? state.chars.filter(c => state.selectedSceneChars.has(c.id)).map(c => c.name) : undefined
    },
    video: {
      model_key: vm.key, options: resolveVideo(vm, vidChosen(), vidState.slots).shown,
      prompt: $('vidPrompt').value,
      storyboard_shots: vidState.vidMode === 'storyboard' ? currentShots() : undefined,
      files: Object.fromEntries(vSlots.map(s => [s.id, (vidState.slots[s.id] || []).length]))
    },
    saved_characters: state.chars.map(c => ({ name: c.name, notes: charNotes(c), reference_images: c.refs.length }))
  };
}

/* ---------- checking a proposal ---------- */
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

// warnings the user solves by attaching something, so they do not stop a proposal
const AGENT_USER_TODO = /attach|task id|requires at least|needs a reference|needs at least one|needs 1|first frame|^element @/i;

function agentSortWarnings(warns, errors, todo) {
  for (const w of warns) {
    if (w.startsWith('Note:')) continue;
    (AGENT_USER_TODO.test(w) ? todo : errors).push(w);
  }
}

const agentText = v => typeof v === 'string' ? v.trim() : '';

function agentCheckImage(input, chatImages) {
  const errors = [], todo = [];
  const m = MODELS.find(x => x.key === input.model_key);
  if (!m) return { errors: ['There is no image model with this key.'], todo };

  const mode = ['simple', 'character', 'scene'].includes(input.mode) ? input.mode : 'simple';
  const names = Array.isArray(input.characters) ? input.characters.map(agentText).filter(Boolean) : [];
  const chars = [];
  for (const name of names) {
    const ch = state.chars.find(c => c.name.toLowerCase() === name.toLowerCase());
    if (ch) chars.push(ch);
    else errors.push(`There is no saved character called "${name}".`);
  }
  if (mode === 'simple' && chars.length) errors.push('Characters need character or scene mode.');
  if (mode === 'character' && chars.length > 1) errors.push('Character Sheet mode works on one character.');

  const images = Array.isArray(input.reference_images) ? input.reference_images.map(Number) : [];
  for (const n of images) if (!chatImages.includes(n)) errors.push(`There is no chat image #${n}.`);
  if (images.length && !m.maxRefs) errors.push(`${m.name} takes no reference images.`);
  const clearRefs = input.clear_references === true;

  const charRefs = chars.reduce((sum, c) => sum + c.refs.length, 0);
  const refTotal = charRefs + (images.length || (clearRefs ? 0 : state.refs.length));
  const chosen = agentChosen(m.options, input.options, { refs: m.maxRefs ? refTotal : 0 }, errors);
  const prompt = m.noPrompt ? '' : agentText(input.prompt);
  if (!m.noPrompt && m.promptRequired !== false && !prompt) errors.push('This model needs a prompt.');
  if (!errors.length) agentSortWarnings(imageWarnings(m, { chosen, prompt, refTotal, customId: '', subjects: m.subjects ? imageSubjects(m) : [] }), errors, todo);

  return {
    errors, todo,
    setup: {
      studio: 'image', modelKey: m.key, modelName: m.name, mode, options: chosen, prompt,
      endPrompt: mode === 'scene' ? agentText(input.end_prompt) : '',
      characters: chars.map(c => c.name), images, clearRefs
    }
  };
}

function agentCheckVideo(input, chatImages) {
  const errors = [], todo = [];
  const m = VIDEO_MODELS.find(x => x.key === input.model_key);
  if (!m) return { errors: ['There is no video or audio model with this key.'], todo };

  const shots = (Array.isArray(input.shots) ? input.shots : [])
    .map(s => ({ prompt: agentText(s?.prompt), duration: Math.max(1, Math.round(Number(s?.duration) || 3)) }))
    .filter(s => s.prompt);
  if (shots.length && !m.supportsMultiShot) errors.push(`${m.name} has no storyboard; put everything in "prompt".`);

  const given = { ...(input.options && typeof input.options === 'object' ? input.options : {}) };
  // Kling writes multi-shot in the storyboard, so the two go together
  if (m.klingMultiPrompt) given.multi_shots = shots.length > 0;

  const attachments = (Array.isArray(input.attachments) ? input.attachments : [])
    .map(a => ({ image: Number(a?.image), slot: String(a?.slot || '') }));
  // which inputs are on screen depends on the options, so resolve those first
  const first = agentChosen(m.options, given, {}, []);
  const bag = { ...emptySlots(), ...(m.key === vidState.modelKey ? vidState.slots : vidState.slotsByModel[m.key]) };
  const visible = resolveVideo(m, first, bag).slots;
  const placed = {};
  for (const a of attachments) {
    const slot = visible.find(s => s.id === a.slot);
    if (!chatImages.includes(a.image)) errors.push(`There is no chat image #${a.image}.`);
    else if (!slot) errors.push(`No input "${a.slot}" with these options. Inputs now: ${visible.map(s => s.id).join(', ') || 'none'}.`);
    else if (slot.media !== 'image') errors.push(`"${a.slot}" takes ${slot.media}, not an image.`);
    else (placed[a.slot] ||= []).push(a.image);
  }
  for (const [id, list] of Object.entries(placed)) {
    const slot = visible.find(s => s.id === id);
    if (list.length > slot.max) errors.push(`"${id}" takes at most ${slot.max} file(s).`);
    bag[id] = list.map(n => ({ remoteUrl: 'chat-image-' + n, media: 'image' }));
  }

  const chosen = agentChosen(m.options, given, resolveVideo(m, first, bag).n, errors);
  const prompt = m.noPrompt ? '' : agentText(input.prompt);
  if (!errors.length) {
    const useShots = shots.length > 0;
    const sent = prompt || (useShots && !m.klingMultiPrompt ? shots.map(s => s.prompt).join('\n') : '');
    const a = {
      chosen, bag, prompt: sent, shots, customId: '',
      taskId: m.needsTaskId && m.key === vidState.modelKey ? $('vidTaskIdInput').value.trim() : '',
      times: { keyframes: (bag.keyframes || []).map(x => x.t) },
      subjects: m.subjects ? vidSubjects(m.key) : [],
      voices: m.voices ? vidVoices(m.key) : [],
      omni: m.omni ? omniForRequest(m.key) : { voices: [], characters: [] }
    };
    const st = resolveVideo(m, chosen, bag, countsOf(a));
    if (pick(m.promptRequired, { o: st.shown, n: st.n }) && !sent && !st.shown.multi_shots) errors.push('This model needs a prompt.');
    agentSortWarnings(videoWarnings(m, a), errors, todo);
  }

  return {
    errors, todo,
    setup: { studio: 'video', modelKey: m.key, modelName: m.name, options: chosen, prompt, shots, attachments }
  };
}

/* ---------- finished videos ---------- */
// newest first, one entry per file
const agentVideos = () => [...vidState.hist].sort((a, b) => b.createdAt - a.createdAt)
  .flatMap(h => (h.outputs || []).filter(o => (o.mediaType || h.outputType || 'video') === 'video').map(o => ({ h, o })));

// Stop ends the wait; a check already sent is paid for, so it finishes and is kept
const agentUnlessStopped = (work, signal) => Promise.race([work, new Promise((_, reject) => {
  const stop = () => reject(new DOMException('Stopped', 'AbortError'));
  if (signal.aborted) stop();
  else signal.addEventListener('abort', stop, { once: true });
})]);

/* ---------- Apply and Undo ---------- */
// copies of chat images go into the app's own storage, like any other upload
async function agentRefItem(file) {
  const blobId = await saveBlob(file.blob, 'image', { label: file.name });
  return { blobId, remoteUrl: '', uploadedAt: 0, name: file.name, media: 'image', size: file.blob.size };
}

function agentSnapshot(setup) {
  if (setup.studio === 'image') {
    const key = setup.modelKey;
    return {
      studio: 'image', key, activeStudio: vidState.activeStudio,
      modelKey: state.modelKey, category: state.category, mode: state.mode,
      chosen: state.chosenByModel[key] && { ...state.chosenByModel[key] },
      prompt: $('prompt').value, endPrompt: $('endPrompt').value,
      refs: [...state.refs], activeCharId: state.activeCharId, scene: [...state.selectedSceneChars],
      customId: $('customId').value, customRefField: $('customRefField').value, extra: $('extra').value
    };
  }
  const key = setup.modelKey;
  const slots = key === vidState.modelKey ? vidState.slots : vidState.slotsByModel[key];
  return {
    studio: 'video', key, activeStudio: vidState.activeStudio,
    modelKey: vidState.modelKey, vidMode: vidState.vidMode,
    chosen: vidState.chosenByModel[key] && { ...vidState.chosenByModel[key] },
    slots: slots && Object.fromEntries(Object.entries(slots).map(([id, list]) => [id, [...list]])),
    prompt: $('vidPrompt').value, shots: vidState.shots.map(s => ({ ...s })),
    customId: $('vidCustomId').value, extra: $('vidExtra').value, taskId: $('vidTaskIdInput').value
  };
}

// `files` = the chat images this setup names, as { n, name, blob }
async function agentApply(setup, files) {
  if (!(setup.studio === 'image' ? MODELS : VIDEO_MODELS).some(m => m.key === setup.modelKey)) throw new Error('This model is not in the app any more.');
  const items = new Map();
  for (const f of files) items.set(f.n, await agentRefItem(f));
  const before = agentSnapshot(setup);

  if (setup.studio === 'image') {
    setActiveStudio('image');
    clearImageOverrides();
    if (setup.mode === 'character') {
      const ch = state.chars.find(c => c.name === setup.characters[0]);
      if (ch) state.activeCharId = ch.id;
    }
    if (setup.mode === 'scene' && setup.characters.length) {
      state.selectedSceneChars = new Set(state.chars.filter(c => setup.characters.includes(c.name)).map(c => c.id));
    }
    setMode(setup.mode);
    if (setup.images.length) state.refs = setup.images.map(n => items.get(n));
    else if (setup.clearRefs) state.refs = [];
    selectModel(setup.modelKey, setup.options);
    if (!getModel().noPrompt) $('prompt').value = setup.prompt;
    $('endPrompt').value = setup.endPrompt;
    await renderRefs();
    validateLive();
  } else {
    setActiveStudio('video');
    selectVidModel(setup.modelKey, setup.options);
    $('vidCustomId').value = '';
    $('vidExtra').value = '';
    const used = new Set(setup.attachments.map(a => a.slot));
    for (const slot of used) vidState.slots[slot] = setup.attachments.filter(a => a.slot === slot).map(a => ({ ...items.get(a.image) }));
    if (setup.shots.length) vidState.shots = setup.shots.map(s => ({ ...s }));
    setVidMode(setup.shots.length ? 'storyboard' : 'single');
    $('vidPrompt').value = setup.prompt || (setup.shots.length && !getVidModel().klingMultiPrompt ? compileStoryboardText() : '');
    await renderVidSlots();
    validateVidLive();
  }
  clearEnhanceNotes(setup.studio);
  await updateStorageStats();
  return before;
}

async function agentUndo(before) {
  if (before.studio === 'image') {
    state.activeCharId = before.activeCharId;
    state.selectedSceneChars = new Set(before.scene);
    setMode(before.mode);
    state.refs = [...before.refs];
    // after setMode: it validates the model still selected, which would write its options back
    if (before.chosen) state.chosenByModel[before.key] = { ...before.chosen };
    else delete state.chosenByModel[before.key];
    selectModel(before.modelKey);
    state.category = before.category;
    renderActiveModelCard();
    $('prompt').value = before.prompt;
    $('endPrompt').value = before.endPrompt;
    $('customId').value = before.customId;
    $('customRefField').value = before.customRefField;
    $('extra').value = before.extra;
    await renderRefs();
    validateLive();
  } else {
    if (before.chosen) vidState.chosenByModel[before.key] = { ...before.chosen };
    else delete vidState.chosenByModel[before.key];
    const slots = { ...emptySlots(), ...before.slots };
    vidState.slotsByModel[before.key] = slots;
    if (vidState.modelKey === before.key) vidState.slots = slots;
    selectVidModel(before.modelKey);
    vidState.shots = before.shots.map(s => ({ ...s }));
    setVidMode(before.vidMode);
    $('vidPrompt').value = before.prompt;
    $('vidCustomId').value = before.customId;
    $('vidExtra').value = before.extra;
    $('vidTaskIdInput').value = before.taskId;
    await renderVidSlots();
    validateVidLive();
  }
  setActiveStudio(before.activeStudio);
}
