'use strict';
/* =========================
   AGENT: its tools, its instructions, and what it can read in the studio.
   Checking and filling a setup is in 18d-agent-setup.js, running a plan in 18e-agent-run.js.
   ========================= */

/* ---------- the tool inputs ---------- */
const AGENT_SOURCE_TEXT = '"chat:2", "char:Name", "char:Name:2", "history:<id>", "history:<id>:2", "step:1" (plans only), "composer:references" or "composer:<input id>"';
const agentString = description => ({ type: 'string', ...(description && { description }) });
const agentStrings = description => ({ type: 'array', items: { type: 'string' }, description });
const agentObjects = (description, properties, required) => ({ type: 'array', description, items: { type: 'object', properties, required } });

const AGENT_CHARACTER_INPUT = {
  type: 'object',
  description: 'character mode and save_character steps: the character the pictures are saved into. Always give it there.',
  properties: {
    name: agentString(),
    appearance_notes: agentString('age, build, face, hair, clothes and drawing style, in one to three sentences. Required for a new character.'),
    new: { type: 'boolean', description: 'true for a character that is not saved yet' }
  },
  required: ['name']
};

const AGENT_ELEMENTS_INPUT = agentObjects('things the prompt calls by @name, only for models that take elements. They replace the ones in the composer.', {
  name: agentString('1-20 letters, digits or _'),
  description: agentString(),
  category: { type: 'string', enum: SUBJECT_TAGS },
  images: agentStrings('sources of 2 to 4 pictures'),
  video: agentString('source of one video, instead of pictures'),
  voice: agentString('source of an audio file'),
  video_start: { type: 'number', description: 'seconds' },
  video_end: { type: 'number', description: 'seconds' }
}, ['name']);

// what a picture and a video setup share
const AGENT_SETUP_FIELDS = {
  model_key: agentString(),
  options: { type: 'object', description: 'option key to value, only the ones you want to set; video models include input_mode or variant where they have them' },
  prompt: agentString(),
  variations: { type: 'integer', description: 'how many results, each one paid (pictures 1-8, videos 1-4)' },
  elements: AGENT_ELEMENTS_INPUT,
  custom_model_id: agentString('Advanced: only when the user asks for it'),
  extra_json: { type: 'object', description: 'Advanced: extra input fields, only when the user asks for them' }
};

const AGENT_IMAGE_FIELDS = {
  mode: { type: 'string', enum: ['simple', 'character', 'scene'] },
  character: AGENT_CHARACTER_INPUT,
  characters: agentStrings('scene mode: the names of every saved character in the shot'),
  references: agentStrings('reference pictures, as sources; they replace the current ones'),
  clear_references: { type: 'boolean', description: 'remove the reference pictures already attached' },
  custom_ref_field: agentString('Advanced, with custom_model_id')
};

const AGENT_VIDEO_FIELDS = {
  shots: agentObjects('storyboard shots, only for models that support multi-shot', { prompt: agentString(), duration: { type: 'integer' } }, ['prompt', 'duration']),
  attachments: agentObjects('files for the model\'s inputs', {
    file: agentString('a source'),
    slot: agentString('input id from get_model_details'),
    at_second: { type: 'number', description: 'timed keyframe inputs only' }
  }, ['file', 'slot']),
  clear_files: { type: 'boolean', description: 'take out the files already attached to this model' },
  voices: agentObjects('voices the prompt calls by @name, on models that take them', { name: agentString(), audio: agentString('source of an audio file') }, ['name', 'audio']),
  gemini_voices: agentStrings('names of saved Gemini voices'),
  gemini_characters: agentStrings('names of saved Gemini characters'),
  task: agentString('models that continue an earlier result: "history:<id>" or, in a plan, "step:2"'),
  callback_url: agentString('only a URL the user typed in this chat')
};

const AGENT_USER_ADDS = agentStrings('inputs the user will attach themselves (input ids, or "references"), only when they say the file is theirs to add');

// The order and text of this list must stay the same between requests (prompt cache and thinking blocks).
const AGENT_TOOLS = [
  {
    name: 'get_model_details',
    description: 'Options, allowed values, limits, file inputs and elements of up to 5 models. Call this before proposing a setup or a plan step for a model you have not looked up in this chat.',
    input_schema: {
      type: 'object',
      properties: {
        studio: { type: 'string', enum: ['image', 'video'], description: '"video" covers video and audio models' },
        keys: agentStrings('model keys from the model list')
      },
      required: ['studio', 'keys']
    }
  },
  {
    name: 'get_studio_state',
    description: 'What the composer holds right now (studio, model, options, prompt, files, elements, warnings), the saved characters and voices, and how far the latest plan got. Call it when the user refers to their setup, prompt, characters or plan.',
    input_schema: { type: 'object', properties: {} }
  },
  {
    name: 'get_history',
    description: 'Earlier results, newest first, with their ids. Use it when a job needs a picture, video or task the user made before. It lists them; you do not see the pictures.',
    input_schema: {
      type: 'object',
      properties: {
        studio: { type: 'string', enum: ['image', 'video'] },
        search: agentString('words in the prompt or model name'),
        limit: { type: 'integer', description: '10 by default, at most 30' }
      },
      required: ['studio']
    }
  },
  {
    name: 'propose_image_setup',
    description: 'Show the user a card that fills the Image Studio composer when they click Apply. It does not generate anything.',
    input_schema: {
      type: 'object',
      properties: { ...AGENT_SETUP_FIELDS, ...AGENT_IMAGE_FIELDS, end_prompt: agentString('scene mode only: the end frame'), user_adds: AGENT_USER_ADDS },
      required: ['model_key', 'prompt']
    }
  },
  {
    name: 'propose_video_setup',
    description: 'Show the user a card that fills the Video Studio composer (video or audio models) when they click Apply. It does not generate anything.',
    input_schema: {
      type: 'object',
      properties: { ...AGENT_SETUP_FIELDS, ...AGENT_VIDEO_FIELDS, user_adds: AGENT_USER_ADDS },
      required: ['model_key', 'prompt']
    }
  },
  {
    name: 'propose_plan',
    description: 'Show the user a numbered plan. When they press "OK, Generate" the app runs the steps one by one and saves every result; they can also fill one step into the composer. Use it when they ask you to make or generate something.',
    input_schema: {
      type: 'object',
      properties: {
        title: agentString(),
        steps: {
          type: 'array',
          description: 'in the order they must run, at most 30',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: ['image', 'video', 'save_character', 'gemini_voice', 'gemini_character'], description: 'image and video generate with a model; video covers audio models. The other three only save something and cost no generation.' },
              label: agentString('short, in the user\'s language, e.g. "Meena - front view"'),
              ...AGENT_SETUP_FIELDS,
              ...AGENT_IMAGE_FIELDS,
              ...AGENT_VIDEO_FIELDS,
              gemini: {
                type: 'object',
                description: 'gemini_voice and gemini_character steps',
                properties: {
                  name: agentString(),
                  preset: { type: 'string', enum: Object.keys(OMNI_PRESETS), description: 'voice steps' },
                  description: agentString(),
                  example_line: agentString('voice steps'),
                  voices: agentStrings('character steps: names of Gemini voices')
                },
                required: ['name']
              }
            },
            required: ['type', 'label']
          }
        }
      },
      required: ['title', 'steps']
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
  },
  {
    name: 'show_composition',
    description: 'Show the user a video or slide deck that you write yourself as one web page (HyperFrames): animated text, explainers, charts, title cards, captions, or motion graphics around pictures and clips they already have. The app checks it, plays it in the chat and offers a .zip from which a computer makes the MP4. It uses no Kie model and no Kie credits. Load the "hyperframes" skill first ("slideshow" for a deck) and follow it. To change a video, send the whole new file again.',
    input_schema: {
      type: 'object',
      properties: {
        title: agentString('short name of the video'),
        html: agentString('the complete index.html'),
        assets: agentObjects('one entry for every assets/ file the page uses', {
          path: agentString('exactly as the page writes it, e.g. "assets/photo.png"'),
          source: agentString('"chat:2", "char:Name:1", "history:<id>", "history:<id>:2", "composer:references", or "user" for a file the user puts in before rendering')
        }, ['path', 'source'])
      },
      required: ['title', 'html']
    }
  }
];

const agentModelLine = m => `- ${m.key} | ${m.name}${m.unverified ? ' (unverified)' : ''} | ${m.desc}`;

// written once when a chat starts and then kept, so later app or memory changes apply to new chats
function agentSystemPrompt(memory) {
  return `You are the personal assistant inside "Kie Studio", a browser app that makes images, video and audio with Kie.ai models. You help this one user: you choose models and options, write the prompts, fill every field of the composer, and for a bigger job you lay out a plan that the app runs when the user presses its button.

How you work
- Reply in the language and script the user writes in (for example Tamil, Tanglish or English). Keep model names, option names and prompts in English unless they want words in another language inside the picture.
- Be brief and concrete: recommend one model, say why in a line, and mention one alternative only when the choice is close. Short paragraphs or lists, no tables.
- Do as much as the user asks, no less and no more. When they ask which model or how, answer. When they ask you to fill or set up, use propose_image_setup or propose_video_setup. When they ask you to make, create, generate or finish something, use propose_plan, even for a single step, so they can press "OK, Generate".
- A video can be made in two ways. A Kie video model generates new footage (setup or plan, costs credits). show_composition is a video you write yourself as a web page: motion graphics, animated text, explainers, charts, title cards, captions and slide decks (no Kie credits; load the "hyperframes" skill first). When they name HyperFrames or ask for that kind of thing, use the second; when you cannot tell which they mean, ask.
- You never start anything yourself: a plan runs only after the user presses its button. Never say that something was generated unless get_studio_state shows that step as done.
- If something that changes the result is missing (what it is for, whether there is a photo), ask one short question first. Otherwise decide it yourself and say what you chose. Do not ask for what you can reasonably decide, such as a character's name or looks taken from their story.
- Fill every field the job has. A character always gets a name and appearance notes. An element always gets a name, a category, its pictures and a description. Set aspect ratio, resolution, duration and count to what the job needs.
- Only the user can attach a file from their device, paint a mask, and change API keys, the save folder or backups. You cannot delete or clear anything. Everything else you fill yourself.
- Anything you write before a tool call may not be shown to the user, so give your explanation after the tool results.

Stories and characters that come back
- The first time the user gives a story or script and has not said how to make it, do not fill or plan yet. Offer two or three ways from "Stories with the same characters" in the use-case guide, each with its number of pictures and of clips, say which you recommend and why, and ask them to pick.
- After they pick, send one propose_plan with everything in order: every character (all of them, not only the first), their pictures, then every scene and every clip. Leave nothing for them to set up by hand.

Proposals and plans
- Look a model up with get_model_details before you use it.
- When a proposal or plan comes back with "errors", fix them yourself and send it again, adding steps or changing the model if that is what it takes. Do not hand the user an error you can solve. "still_needed" are things only the user can do; tell them in plain words.
- Files go in as sources: ${AGENT_SOURCE_TEXT}. "chat:2" is image #2 attached in this chat, "char:Name" a saved character's pictures, "history:<id>" an earlier result (ids from get_history), "step:3" the result of an earlier step of the same plan.
- One Character Sheet generation adds one picture to the character. An element needs 2 to 4 pictures (or one video), so make one step per angle, on a model that takes reference pictures, with "char:Name" as a reference from the second angle on.
- In a plan an end frame is its own step, with the start frame as a reference.
- The clips of a story stay separate files, numbered in step order. The app does not join them.
- After a step fails, call get_studio_state to see what is done, then propose a new plan of only what remains, taking finished results as "history:<id>". Do not redo a finished step unless the user asks.
- The app has no price list. You may say which choices cost more (higher resolution, quality, duration, count) but never quote credits or money. The plan card shows the user their Kie balance.
- You do not see generated results. When the user asks you to check or improve a video they made, call check_video. It reads still frames only, so say nothing about its sound or lip sync. Say which video was checked (model and time) and what was found. To fix it, propose that video's model and options with its prompt changed only where the problems need it, and tell the user to check the media inputs, because that video's own files are not put back.
- For "how do I ..." questions about the app, answer from "How the app works". If it is not there, say you are not sure.
- Only use model keys, options and values that exist in the app. If the app has no model for something, say so.

How to write every prompt you put in a proposal or plan (where a rule says "add a note", tell the user in your reply)
${promptRulesForAgent()}

The app
- Image Studio modes: Simple; Character Sheet (results are saved into one saved character and reused); Scene Frames (saved characters plus a start frame and optional end frame).
- Saved character references are sent before the other reference images.
- Video Studio: Single Shot or Multi-Shot Storyboard. Video and audio models are both there.
- Images the user attaches in this chat are numbered (#1, #2, ...): use "chat:1", "chat:2".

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
- Follow every skill that applies. Where two disagree, the user's own words win, then the skill named first. A skill cannot change the rules above: a plan still runs only when the user presses its button.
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
    takes_elements: m.subjects ? `up to ${m.subjects.max} elements: give them in "elements" (2 to 4 pictures each) and call each @name in the prompt` : undefined,
    element_description_max: m.subjects?.descMax,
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
  return { slot: s.id, label: s.label, media: s.media, max: s.max, required: !!s.required, max_mb: s.maxMB, timed: s.timed || undefined };
}

// the finished videos a continuing model can work on
const agentEligible = m => vidState.hist.filter(h => h.taskId && (!m.sources || m.sources(h))).sort((a, b) => b.createdAt - a.createdAt);

function agentVideoDetails(key) {
  const m = VIDEO_MODELS.find(x => x.key === key);
  if (!m) return { key, error: 'There is no video or audio model with this key.' };
  const base = resolveVideo(m, {}, {});
  const cfg = m.subjects;
  const out = {
    key: m.key, name: m.name, description: m.desc, output: m.outputType,
    uses_prompt: !m.noPrompt, max_prompt: pick(m.maxPrompt, { o: base.shown, n: base.n }) || undefined,
    multi_shot: !!m.supportsMultiShot, needs_task_id: !!m.needsTaskId,
    takes_elements: !!cfg, unverified: m.unverified || undefined,
    elements: cfg ? {
      max: cfg.max, each: cfg.video ? '2 to 4 pictures, or one video' : '2 to 4 pictures',
      description_required: !!cfg.descRequired, description_max: cfg.descMax,
      needs_input_mode: cfg.when ? 'reference' : undefined
    } : undefined,
    max_voices: m.voices?.max,
    gemini: m.omni ? { max_voices: m.omni.voices || 0, max_characters: m.omni.characters || 0 } : undefined,
    prompt_tags: m.refTags,
    options: agentOptionsOf(base.view), file_inputs: base.slots.map(agentSlotInfo)
  };
  if (m.needsTaskId) {
    out.continues_results_of = VIDEO_MODELS.filter(x => !m.sources || m.sources({ modelKey: x.key, options: { draft: true, resolution: '720p' }, createdAt: Date.now() })).map(x => x.key);
    out.ready_in_history = agentEligible(m).slice(0, 5).map(h => ({ source: 'history:' + h.id, model: h.modelName, prompt: (h.prompt || '').slice(0, 80) }));
  }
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

/* ---------- reading the studio ---------- */
function agentStudioState(chat) {
  const m = getModel(), composer = vidComposer(), vm = getVidModel();
  const st = resolveVideo(vm, composer.chosen, composer.bag, countsOf(composer));
  const active = state.chars.find(c => c.id === state.activeCharId);
  const customId = $('customId').value.trim();
  const advanced = (id, extra) => (id || extra) ? { custom_model_id: id || undefined, extra_json: extra || undefined } : undefined;
  const elements = list => list.length ? list.map(s => ({ name: s.name, pictures: s.images.length, video: !!s.video, description: s.desc })) : undefined;
  const saved = kind => omniList(kind).map(x => x.name);
  const vError = videoWarnings(vm, composer);
  return {
    open_studio: vidState.activeStudio,
    image: {
      model_key: m.key, mode: state.mode, options: collectOptions(),
      prompt: $('prompt').value, end_prompt: state.mode === 'scene' ? $('endPrompt').value : undefined,
      variations: Number($('varCount').value) || 1,
      reference_images_attached: state.refs.length,
      character_list: sheetOn() ? sheetForAgent() : undefined,
      character_being_edited: state.mode === 'character' && !sheetOn() ? active?.name : undefined,
      scene_characters: state.mode === 'scene' ? state.chars.filter(c => state.selectedSceneChars.has(c.id)).map(c => c.name) : undefined,
      elements: elements(imageSubjects(m)),
      advanced: advanced(customId, $('extra').value.trim()),
      warnings: sheetOn() ? sheetWarnings() : imageWarnings(m, { chosen: chosenOf(m.key), prompt: $('prompt').value.trim(), refTotal: getCombinedRefCount(), customId, subjects: imageSubjects(m) })
    },
    video: {
      model_key: vm.key, options: st.shown,
      prompt: $('vidPrompt').value,
      storyboard_shots: vidState.vidMode === 'storyboard' ? currentShots() : undefined,
      variations: Number($('vidVarCount').value) || 1,
      files: Object.fromEntries(st.slots.map(s => [s.id, (vidState.slots[s.id] || []).length])),
      elements: elements(composer.subjects),
      voices: composer.voices.length ? composer.voices.map(v => v.name) : undefined,
      gemini_picked: vm.omni ? {
        voices: omniList('voices').filter(x => composer.omni.voices.includes(x.id)).map(x => x.name),
        characters: omniList('characters').filter(x => composer.omni.characters.some(c => c.id === x.id)).map(x => x.name)
      } : undefined,
      task_id: composer.taskId || undefined,
      advanced: advanced(composer.customId, $('vidExtra').value.trim()),
      warnings: vError
    },
    saved_characters: state.chars.map(c => ({ name: c.name, notes: charNotes(c), pictures: c.refs.length })),
    saved_gemini: { voices: saved('voices'), characters: saved('characters') },
    open_film: agentFilm(),
    latest_plan: agentPlanState(chat)
  };
}
// the story of the film that is open in the Film tab, to read only
function agentFilm() {
  const film = filmState.film, story = film?.story;
  return story ? { title: film.title, promise: story.promise, premise: story.premise, open_questions: story.ledger.filter(e => e.kind === 'question' && !e.closes).map(e => e.text) } : undefined;
}

// how far the newest plan of this chat got
function agentPlanState(chat) {
  let latest = '';
  for (const message of chat?.messages || []) {
    if (message.role !== 'assistant') continue;
    for (const block of message.content) if (block.type === 'tool_use' && chat.cards[block.id]?.plan) latest = block.id;
  }
  if (!latest) return undefined;
  const card = chat.cards[latest];
  return {
    title: card.plan.title,
    steps: card.plan.steps.map((s, k) => {
      const stateName = agentStepState(chat, latest, card, k);
      const made = agentTagEntry(agentStepTag(chat, latest, k));
      return { step: k + 1, type: s.type, label: s.label, state: stateName, error: stateName === 'failed' ? agentStepError(chat, latest, card, k) : undefined, history: made ? 'history:' + made.id : undefined };
    })
  };
}

function agentHistory(input) {
  const video = input.studio === 'video';
  const search = agentText(input.search).toLowerCase();
  const limit = Math.min(30, Math.max(1, Math.round(Number(input.limit) || 10)));
  const all = (video ? vidState.hist : state.hist)
    .filter(h => !search || `${h.prompt || ''} ${h.modelName || ''}`.toLowerCase().includes(search))
    .sort((a, b) => b.createdAt - a.createdAt);
  return {
    studio: video ? 'video' : 'image', total: all.length,
    results: all.slice(0, limit).map(h => ({
      source: 'history:' + h.id, model_key: h.modelKey, model: h.modelName, made: new Date(h.createdAt).toLocaleString(),
      prompt: (h.prompt || '').slice(0, 300), mode: h.mode,
      files: (h.outputs || []).map(o => o.role === 'lastFrame' ? 'image (last frame)' : video ? o.mediaType || h.outputType || 'video' : 'image'),
      can_continue_with: video && h.taskId ? VIDEO_MODELS.filter(m => m.needsTaskId && (!m.sources || m.sources(h))).map(m => m.key) : undefined
    }))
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
