'use strict';
/* =========================
   18. VIDEO & AUDIO STUDIO CATALOG (36 ACTIVE KIE.AI MODEL FAMILIES)
   ========================= */
const VIDEO_CATEGORIES = [
  { id: 'flagship',   label: 'Flagship & Multi-Modal' },
  { id: 'cinematic',  label: 'Cinematic & Stylized' },
  { id: 'v2v_motion', label: 'V2V, Motion & Extend' },
  { id: 'avatar',     label: 'Avatar & Lip-Sync' },
  { id: 'upscale',    label: 'Video Upscale' },
  { id: 'audio',      label: 'Voice, music & audio' }
];

const PIX_RATIOS = ['16:9','4:3','3:2','21:9','1:1','9:16','3:4','2:3'];
const SEEDANCE_RATIOS = ['16:9','9:16','1:1','4:3','3:4','21:9','adaptive'];
const DUB_LANGS = ['en','zh','hi','es-ES','es-MX','fr','de','ja','ko','pt-BR','pt-PT','ar','ru','it','nl','pl','tr','sv','fi','da','no','cs','hu','el','ro','th','id','vi','ms','fil'];
const DUB_LABELS = { en:'English', zh:'Chinese', hi:'Hindi', 'es-ES':'Spanish (Spain)', 'es-MX':'Spanish (Mexico)', fr:'French', de:'German', ja:'Japanese', ko:'Korean', 'pt-BR':'Portuguese (Brazil)', 'pt-PT':'Portuguese (Portugal)', ar:'Arabic', ru:'Russian', it:'Italian', nl:'Dutch', pl:'Polish', tr:'Turkish', sv:'Swedish', fi:'Finnish', da:'Danish', no:'Norwegian', cs:'Czech', hu:'Hungarian', el:'Greek', ro:'Romanian', th:'Thai', id:'Indonesian', vi:'Vietnamese', ms:'Malay', fil:'Filipino' };

const IMG_JPG_PNG = ['image/jpeg','image/png'];
const IMG_WEB = ['image/jpeg','image/png','image/webp'];
const AUD_MP3_WAV = ['audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/wave'];
const AUD_MP3 = ['audio/mpeg','audio/mp3'];
const VID_MP4_MOV = ['video/mp4','video/quicktime'];
const VID_MP4_MOV_MKV = ['video/mp4','video/quicktime','video/x-matroska','video/mkv'];

// Kling 4.5: English text may be 52,000 characters long, other languages 20,000, mixed text in proportion
function kling45PromptShare(text) {
  const english = (text.match(/[A-Za-z]/g) || []).length;
  const other = (text.match(/[^\x00-\x7F]/g) || []).length;
  const share = other ? other / (english + other) : 0;
  return text.length * ((1 - share) / 52000 + share / 20000);
}

const slotDef = (id, label, media, max, field, extra = {}) => ({
  ...extra, id, label, media, max, field,
  single: max === 1 && !extra.asArray,
  required: !!extra.required,
  hint: extra.hint || '',
  unitCost: extra.unitCost ?? (media === 'video' ? 2 : 1)
});

const secs = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));
// UI-only switch between input groups that a model cannot combine
const inputMode = labels => optSelect('input_mode', 'Input Type', Object.keys(labels), Object.keys(labels)[0], { ui: true, labels });
const inMode = name => c => c.o.input_mode === name;
const FRAMES_OR_REFS = () => inputMode({ frames: 'Text, or First / Last Frame', reference: 'Reference files' });
const has = (c, ...ids) => ids.some(id => c.n[id] > 0);
const seedOpt = () => optNum('seed','Seed (optional)',0,2147483647,'',1,{ int: true });
const lastNeedsFirst = c => (c.n.lastFrame && !c.n.firstFrame) ? 'A Last Frame needs a First Frame too.' : null;
const videoAge = (h, days) => Date.now() - (h.createdAt || 0) < days * 86400000;

const VEO_KEYS = ['veo31_gen','veo31_extend'];

// --- ElevenLabs v4 voices: name -> voice id, which also names the free preview file
const ELEVEN_VOICES = {
  Adam: 'pNInz6obpgDQGcFmaJgB', Alice: 'Xb7hH8MSUJpSbSDYk0k2', Bill: 'pqHfZKP75CvOlQylNhV4', Brian: 'nPczCjzI2devNBz1zQrb', Callum: 'N2lVS1w4EtoT3dr4eOWO',
  Charlie: 'IKne3meq5aSn9XLyUdCD', Chris: 'iP95p4xoKVk53GoZ742B', Daniel: 'onwK4e9ZLuTAKqWW03F9', Eric: 'cjVigY5qzO86Huf0OWal', George: 'JBFqnCBsd6RMkjVDRZzb',
  Harry: 'SOYHLrjzK2X1ezoPC6cr', Jessica: 'cgSgspJ2msm6clMCkdW9', Laura: 'FGY2WhTYpPnrIDTdsKH5', Liam: 'TX3LPaxmHKxFdv7VOQHJ', Lily: 'pFZP5JQG7iQjIQuC4Bku',
  Matilda: 'XrExE9yKIg1WjnnlVkGX', River: 'SAz9YHcvj6GT2YYXdXww', Roger: 'CwhRBWXzGAHq8TQ4Fs17', Sarah: 'EXAVITQu4vr4xnSDxMaL', Will: 'bIHbv24MWmeRgasZH58o'
};
const ELEVEN_PREVIEW = id => `https://static.aiquickdraw.com/elevenlabs/voice/${id}.mp3`;
const ELEVEN_LANGUAGES = { ta: 'Tamil', en: 'English', hi: 'Hindi', te: 'Telugu', ml: 'Malayalam', kn: 'Kannada', mr: 'Marathi', bn: 'Bengali', ur: 'Urdu', zh: 'Chinese', ja: 'Japanese', ko: 'Korean', es: 'Spanish', de: 'German', pt: 'Portuguese', fr: 'French', ar: 'Arabic', id: 'Indonesian', it: 'Italian', th: 'Thai', vi: 'Vietnamese', ru: 'Russian', tr: 'Turkish', fa: 'Persian', ms: 'Malay', pl: 'Polish', nl: 'Dutch', sv: 'Swedish', el: 'Greek', fil: 'Filipino' };
const ELEVEN_FILTERS = { phone: 'A phone', bright_phone: 'A bright phone', low_quality_phone: 'A bad phone line', old_radio: 'An old radio', cheap_microphone: 'A cheap microphone', robot: 'A robot' };
const SUNO_VERSIONS = ['V6', 'V6_MINI', 'V6_WILD', 'V6_1', 'V6_1_WILD'];

// --- Seedance (ByteDance). Not in Kie's live model list, so there is no official schema to check against.
const seedanceSlots = (img, vid, aud) => [
  slotDef('firstFrame', 'First Frame', 'image', 1, 'first_frame_url', { showIf: inMode('frames'), maxMB: 30 }),
  slotDef('lastFrame',  'Last Frame', 'image', 1, 'last_frame_url', { showIf: inMode('frames'), maxMB: 30 }),
  slotDef('imageRefs',  `Reference Images (up to ${img})`, 'image', img, 'reference_image_urls', { asArray: true, showIf: inMode('reference'), maxMB: 30 }),
  slotDef('videoRefs',  `Reference Videos (up to ${vid})`, 'video', vid, 'reference_video_urls', { asArray: true, showIf: inMode('reference') }),
  slotDef('audioRefs',  `Reference Audio (up to ${aud})`, 'audio', aud, 'reference_audio_urls', { asArray: true, showIf: inMode('reference'), maxMB: 15 })
];
const seedanceTask = c => c.o.input_mode === 'reference' ? c.o.omni_reference_task_type : '';
const seedanceRatio = (extra = {}) => optSelect('aspect_ratio','Aspect Ratio',SEEDANCE_RATIOS, c => ['edit','extend'].includes(seedanceTask(c)) ? 'adaptive' : '16:9', extra);
const seedanceDuration = (max, auto) => optSelect('duration','Duration (sec)', c => [...(auto(c) ? ['-1'] : []), ...secs(4, max)], c => seedanceTask(c) === 'edit' ? '-1' : '5', { int: true, labels: { '-1': 'Auto' } });
const seedanceTaskType = () => optSelect('omni_reference_task_type','Reference Task',['auto','reference','edit','extend'],'auto',
  { showIf: c => c.o.input_mode === 'reference' && has(c,'imageRefs','videoRefs','audioRefs') });
const seedancePromptRequired = c => !has(c,'firstFrame','imageRefs','videoRefs','audioRefs');
const seedanceCheck = c => {
  if (lastNeedsFirst(c)) return lastNeedsFirst(c);
  const t = c.o.omni_reference_task_type;
  if (t === 'edit' || t === 'extend') {
    if (!c.n.videoRefs) return `"${t}" needs a reference video.`;
    if (c.o.aspect_ratio !== 'adaptive') return `"${t}" needs Aspect Ratio = adaptive.`;
    if (t === 'edit' && String(c.o.duration) !== '-1') return '"edit" needs Duration = Auto.';
  }
  return null;
};
const SEEDANCE_NOTE = 'Seedance is not in Kie\'s live model list, so these settings could not be checked against Kie. They follow a third-party schema.';

// --- Kling elements (@name in the prompt) ---
const KLING_30_ELEMENTS = {
  field: 'kling_elements', max: 3, descRequired: true, imageTypes: IMG_JPG_PNG, imageMB: 10,
  video: { types: VID_MP4_MOV, trim: true }, audio: {},
  toApi: s => ({
    name: s.name.trim(),
    description: s.desc.trim(),
    element_input_urls: s.video ? [s.video] : s.images,
    ...(s.audio ? { element_input_audio_urls: [s.audio] } : {}),
    ...(s.video && s.end !== '' ? { start_time: Math.round(Number(s.start || 0) * 1000), end_time: Math.round(Number(s.end) * 1000) } : {})
  })
};
const KLING_40_ELEMENTS = {
  field: 'elements', max: 7, tag: true, descMax: 100, video: { max: 3 }, audio: { characterOnly: true },
  check: (list, voices, n) => {
    const videos = (n.videoRefs || 0) + list.filter(s => s.video).length;
    const total = (n.imageRefs || 0) + (n.videoRefs || 0) + list.length + voices.length;
    if (videos > 5) return `Reference videos and video elements together: at most 5 (now ${videos}).`;
    return total > 15 ? `Images, videos, elements and voices together: at most 15 (now ${total}).` : null;
  },
  toApi: klingElement
};
const KLING_40_FLASH_ELEMENTS = {
  ...KLING_40_ELEMENTS,
  when: inMode('reference'),
  toApi: s => ({ type: s.video ? 'video' : 'image', ...klingElement(s) })
};

const VIDEO_MODELS = [
  // --- 1. FLAGSHIP & MULTI-MODAL ---
  {
    key: 'veo31_gen',
    name: 'Google Veo 3.1 (Generate)',
    categories: ['flagship'],
    apiType: 'jobs',
    outputType: 'video',
    extendTarget: 'veo31_extend',
    upscaleTarget: 'veo31_upscale',
    desc: 'Veo 3.1 Lite with synced audio (Kie retired Fast and Quality on 2026-12-09). Text, first/last frame, or up to 3 reference images; 720p–4K.',
    t2v: 'veo-3-1',
    maxPrompt: 0,
    promptRequired: true,
    supportsMultiShot: true,
    slots: [
      slotDef('firstFrame', 'First Frame', 'image', 1, 'image_urls', { asArray: true, showIf: inMode('frames') }),
      slotDef('lastFrame',  'Last Frame (optional)', 'image', 1, 'image_urls', { asArray: true, showIf: inMode('frames') }),
      slotDef('imageRefs',  'Reference Images (1–3)', 'image', 3, 'image_urls', { asArray: true, showIf: inMode('reference') })
    ],
    options: [
      inputMode({ frames: 'Text, or First / Last Frame', reference: 'Reference Images' }),
      optSelect('model','Veo Tier',['veo3_lite'],'veo3_lite'),
      optSelect('aspect_ratio','Aspect Ratio',['16:9','9:16','Auto'],'16:9'),
      optSelect('resolution','Resolution',['720p','1080p','4k'],'720p'),
      optSelect('duration','Duration (sec)', c => c.o.input_mode === 'reference' ? ['8'] : ['4','6','8'], '8', { int: true }),
      optCheck('enable_translation','Auto-Translate Prompt to English',true),
      optText('watermark','Watermark Text (optional)','')
    ],
    validate(c) {
      if (c.o.input_mode === 'reference' && !c.n.imageRefs) return 'Attach 1–3 reference images, or change Input Type.';
      if (c.n.lastFrame && !c.n.firstFrame) return 'Attach a First Frame too: a Last Frame on its own would be used as the first frame.';
      return null;
    },
    finish(input, c) {
      input.generation_type = c.o.input_mode === 'reference' && c.n.imageRefs ? 'REFERENCE_2_VIDEO'
        : (input.image_urls ? 'FIRST_AND_LAST_FRAMES_2_VIDEO' : 'TEXT_2_VIDEO');
    }
  },
  {
    key: 'gemini_omni_12',
    name: 'Gemini Omni Flash 1.2',
    categories: ['flagship'],
    apiType: 'jobs',
    outputType: 'video',
    extendTarget: 'gemini_omni_extend',
    upscaleTarget: 'topaz_video_upscale',
    quotaLimit: 7,
    desc: 'Video with native audio from text, references, saved characters, first/last frames, or by editing a video. 360p–4K, 3–15 s. Extend works on 360p / 720p results.',
    t2v: 'google/gemini-omni-flash-1-2',
    omni: { characters: 2, when: c => c.o.input_mode !== 'frames' },
    maxPrompt: 20000,
    promptRequired: true,
    supportsMultiShot: true,
    slots: [
      slotDef('firstFrame', 'First Frame', 'image', 1, 'first_frame_url', { showIf: inMode('frames'), maxMB: 20 }),
      slotDef('lastFrame',  'Last Frame (optional)', 'image', 1, 'last_frame_url', { showIf: inMode('frames'), maxMB: 20 }),
      slotDef('videoRefs',  'Video to Edit (2 units, max 15 s)', 'video', 1, 'video_list', { asArray: true, unitCost: 2, showIf: inMode('edit') }),
      slotDef('imageRefs',  'Reference Images (1 unit each, up to 6)', 'image', 6, 'image_urls', { asArray: true, maxMB: 20, showIf: c => c.o.input_mode !== 'frames' })
    ],
    options: [
      inputMode({ refs: 'Text / Reference Images', frames: 'First / Last Frame', edit: 'Edit a Video' }),
      optSelect('aspect_ratio','Aspect Ratio',['auto','16:9','9:16'],'16:9'),
      optSelect('resolution','Resolution',['360p','720p','1080p','4k'],'1080p'),
      optSelect('duration','Duration (sec)', c => c.o.input_mode === 'frames' && c.n.lastFrame ? secs(3,10) : secs(3,15), '6',
        { int: true, showIf: c => c.o.input_mode !== 'edit' }),
      optNum('seeds','Seed (10000–99999)',10000,99999,'',1,{ int: true })
    ],
    validate(c) {
      if (lastNeedsFirst(c)) return lastNeedsFirst(c);
      if (c.o.input_mode === 'frames' && !c.n.firstFrame) return 'Attach a First Frame, or change Input Type.';
      if (c.o.input_mode === 'edit' && !c.n.videoRefs) return 'Attach the video to edit, or change Input Type.';
      return null;
    }
  },
  {
    key: 'gemini_omni_video',
    name: 'Gemini Omni Video',
    categories: ['flagship'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    quotaLimit: 7,
    desc: 'Video from text, up to 7 reference images, 1 trimmed video clip, and your own Gemini voices and characters; 720p–4K, 4–10 s.',
    t2v: 'gemini-omni-video',
    omni: { voices: 3, characters: 3, charactersUseQuota: true },
    maxPrompt: 20000,
    promptRequired: true,
    supportsMultiShot: true,
    slots: [
      slotDef('imageRefs',  'Reference Images (1 unit each, up to 7)', 'image', 7, 'image_urls', { asArray: true, maxMB: 20 }),
      slotDef('videoRefs',  'Reference Video (2 units, max 30 s)', 'video', 1, 'video_list', { asArray: true, unitCost: 2, maxMB: 100 })
    ],
    options: [
      optSelect('aspect_ratio','Aspect Ratio',['16:9','9:16'],'16:9'),
      optSelect('resolution','Resolution',['720p','1080p','4k'],'1080p'),
      optSelect('duration','Duration (sec, ignored with a video)',['4','6','8','10'],'8'),
      optNum('video_start','Video Clip Start (sec)',0,30,0,0.1,{ ui: true, showIf: c => c.n.videoRefs > 0 }),
      optNum('video_end','Video Clip End (sec, max 10 s after start)',0,30,8,0.1,{ ui: true, showIf: c => c.n.videoRefs > 0 }),
      seedOpt()
    ],
    validate(c) {
      if (!c.n.videoRefs) return null;
      const a = Number(c.o.video_start || 0), b = Number(c.o.video_end || 0);
      if (!(b > a)) return 'Video Clip End must be greater than Start.';
      if (b - a > 10) return 'The video clip can be at most 10 seconds long.';
      return null;
    },
    finish(input, c) {
      if (input.video_list) input.video_list = input.video_list.map(url => ({ url, start: Number(c.o.video_start || 0), ends: Number(c.o.video_end || 0) }));
    }
  },
  {
    key: 'kling_45_preview',
    name: 'Kling 4.5 Preview (T2V & I2V)',
    categories: ['flagship'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: '480p / 1080p, 3–45 s, native audio. Attach a First Frame for image-to-video. A Draft can be upgraded to 1080p later.',
    t2v: 'kling-4.5-preview/text-to-video',
    i2v: 'kling-4.5-preview/image-to-video',
    id: c => c.n.firstFrame ? 'kling-4.5-preview/image-to-video' : 'kling-4.5-preview/text-to-video',
    maxPrompt: 52000,
    promptRequired: c => !c.n.firstFrame,
    supportsMultiShot: true,
    slots: [
      slotDef('firstFrame', 'First Frame (image-to-video)', 'image', 1, 'first_frame_url', { types: IMG_JPG_PNG, maxMB: 30 }),
      slotDef('lastFrame',  'Last Frame (optional)', 'image', 1, 'last_frame_url', { types: IMG_JPG_PNG, maxMB: 30 })
    ],
    options: [
      optCheck('draft','Draft (cheaper 480p preview)',false),
      optSelect('resolution','Resolution', c => c.o.draft ? ['480p'] : ['480p','1080p'], '1080p'),
      optNum('duration','Duration (3–45 sec)',3,45,5,1,{ int: true }),
      optSelect('aspect_ratio','Aspect Ratio',['auto','21:9','16:9','4:3','1:1','3:4','9:16'],'auto',{ showIf: c => !c.n.firstFrame })
    ],
    validate(c) {
      if (lastNeedsFirst(c)) return lastNeedsFirst(c);
      const share = kling45PromptShare(c.prompt);
      return share > 1 ? `Kling 4.5: the prompt is ${Math.ceil((share - 1) * 100)}% too long. All English it may have 52,000 characters, without English 20,000, and mixed text something in between.` : null;
    }
  },
  {
    key: 'kling_45_ref',
    refTags: { imageRefs: '@image_' },
    name: 'Kling 4.5 Preview (Reference-to-Video)',
    categories: ['flagship'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: 'Up to 9 pictures of people, places and things as references (@image_1 … @image_9), 480p / 1080p, 3–45 s, native audio. The clip may open with the reference pictures for a few frames. A Draft can be upgraded to 1080p later.',
    t2v: 'kling-4.5-preview/reference-to-video',
    maxPrompt: 20000,
    promptRequired: true,
    supportsMultiShot: true,
    slots: [
      slotDef('imageRefs', 'Reference Images (@image_1…, up to 9)', 'image', 9, 'image_urls', { asArray: true, required: true, types: IMG_JPG_PNG, maxMB: 30 })
    ],
    options: [
      optCheck('draft','Draft (cheaper 480p preview)',false),
      optSelect('resolution','Resolution', c => c.o.draft ? ['480p'] : ['480p','1080p'], '1080p'),
      optNum('duration','Duration (3–45 sec)',3,45,5,1,{ int: true }),
      optSelect('aspect_ratio','Aspect Ratio',['16:9','9:16','1:1','21:9','4:3','3:4'],'16:9')
    ],
    validate(c) {
      if (!c.o.draft) return null;
      const unnamed = Array.from({ length: c.n.imageRefs || 0 }, (_, i) => `@image_${i + 1}`).filter(tag => !new RegExp(tag + '(?!\\d)').test(c.prompt));
      return unnamed.length ? `Kling 4.5 Draft: every reference picture has to be named in the prompt. Missing: ${unnamed.join(', ')}.` : null;
    }
  },
  {
    key: 'kling_45_draft',
    name: 'Kling 4.5 Preview — Draft to Video',
    categories: ['flagship'],
    apiType: 'jobs',
    outputType: 'video',
    needsTaskId: true,
    taskIdField: 'draft_task_id',
    sources: h => ['kling_45_preview', 'kling_45_ref'].includes(h.modelKey) && h.options?.draft === true && videoAge(h, 14),
    upscaleTarget: 'topaz_video_upscale',
    desc: 'Turns a Kling 4.5 Draft result (made in the last 14 days) into a 1080p video.',
    t2v: 'kling-4.5-preview/draft-to-video',
    maxPrompt: 0,
    promptRequired: false,
    noPrompt: true,
    slots: [],
    options: []
  },
  {
    key: 'kling_40_keyframe',
    refTags: { firstFrame: '@first_frame', imageRefs: '@keyframe_', lastFrame: '@last_frame' },
    name: 'Kling 4.0 Keyframe-to-Video',
    categories: ['flagship'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: 'First frame, up to 8 middle keyframes and a last frame (@first_frame, @keyframe_1, @last_frame). 3–30 s, 720p–4K, SDR/HDR.',
    t2v: 'kling-4.0/keyframe-to-video',
    maxPrompt: 8000,
    promptRequired: true,
    supportsMultiShot: true,
    slots: [
      slotDef('firstFrame', 'First Frame (@first_frame)', 'image', 1, 'first_frame_url'),
      slotDef('imageRefs',  'Middle Keyframes (@keyframe_1…, up to 8)', 'image', 8, 'keyframe_urls', { asArray: true }),
      slotDef('lastFrame',  'Last Frame (@last_frame)', 'image', 1, 'last_frame_url')
    ],
    options: [
      optSelect('duration','Duration (sec)',secs(3,30),'5',{ int: true }),
      optSelect('resolution','Resolution',['720p','1080p','4k'],'1080p'),
      optSelect('dynamic_range','Dynamic Range',['sdr','hdr'],'sdr',{ showIf: c => c.o.resolution !== '720p' }),
      optSelect('aspect_ratio','Aspect Ratio',['16:9','9:16','1:1','21:9','4:3','3:4','auto'],'16:9',{ showIf: c => !has(c,'firstFrame','imageRefs','lastFrame') })
    ],
    validate(c) {
      const d = Number(c.o.duration), cap = d >= 9 ? 10 : d + 1;
      const total = (c.n.firstFrame || 0) + (c.n.imageRefs || 0) + (c.n.lastFrame || 0);
      return total > cap ? `Kling 4.0: ${d} s allows at most ${cap} frames in total (you attached ${total}).` : null;
    }
  },
  {
    key: 'kling_40_ref',
    refTags: { imageRefs: '@image_', videoRefs: '@video_' },
    name: 'Kling 4.0 Reference-to-Video',
    categories: ['flagship'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: 'Images and videos as references (@image_1, @video_1), up to 7 named elements and 3 voices (@name). 3–30 s, 720p–4K, SDR/HDR.',
    t2v: 'kling-4.0/reference-to-video',
    subjects: KLING_40_ELEMENTS,
    voices: { field: 'voices', max: 3 },
    maxPrompt: 8000,
    promptRequired: true,
    supportsMultiShot: true,
    slots: [
      slotDef('imageRefs', 'Reference Images (up to 10)', 'image', 10, 'image_urls', { asArray: true }),
      slotDef('videoRefs', 'Reference Videos (up to 5)', 'video', 5, 'video_urls', { asArray: true })
    ],
    options: [
      optSelect('duration','Duration (sec)',secs(3,30),'5',{ int: true }),
      optSelect('resolution','Resolution',['720p','1080p','4k'],'1080p'),
      optSelect('dynamic_range','Dynamic Range',['sdr','hdr'],'sdr',{ showIf: c => c.o.resolution !== '720p' }),
      optSelect('aspect_ratio','Aspect Ratio',['auto','16:9','9:16','1:1','21:9','4:3','3:4'], c => has(c,'imageRefs','videoRefs','subjects') ? 'auto' : '16:9'),
      optCheck('keep_original_sound','Keep Original Video Sound',false,{ showIf: c => c.n.videoRefs > 0 })
    ]
  },
  {
    key: 'kling_40_flash_kf',
    refTags: { firstFrame: '@first_frame', imageRefs: '@image_', videoRefs: '@video_' },
    name: 'Kling 4.0 Flash (Keyframe / Reference)',
    categories: ['flagship'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'kie_video_upscale',
    desc: 'Fast 720p Kling 4.0, 3–20 s. Either a first frame, or reference images / videos / named elements. No last frame on Flash.',
    t2v: 'kling-4.0/flash-keyframe-to-video',
    subjects: KLING_40_FLASH_ELEMENTS,
    id: c => c.o.input_mode === 'reference' ? 'kling-4.0/flash-reference-to-video' : 'kling-4.0/flash-keyframe-to-video',
    maxPrompt: 8000,
    promptRequired: true,
    slots: [
      slotDef('firstFrame', 'First Frame (optional)', 'image', 1, 'first_frame_url', { showIf: inMode('frames') }),
      slotDef('imageRefs',  'Reference Images (up to 10)', 'image', 10, 'image_urls', { asArray: true, showIf: inMode('reference') }),
      slotDef('videoRefs',  'Reference Videos (up to 5)', 'video', 5, 'video_urls', { asArray: true, showIf: inMode('reference') })
    ],
    options: [
      inputMode({ frames: 'Text, or First Frame', reference: 'Reference files' }),
      optSelect('duration','Duration (sec)',secs(3,20),'5',{ int: true }),
      optSelect('resolution','Resolution',['720p'],'720p'),
      optSelect('aspect_ratio','Aspect Ratio',
        c => c.o.input_mode === 'reference' ? ['auto','16:9','9:16','1:1','21:9','4:3','3:4'] : ['16:9','9:16','1:1','21:9','4:3','3:4'],
        c => c.o.input_mode === 'reference' && has(c,'imageRefs','videoRefs','subjects') ? 'auto' : '16:9',
        { showIf: c => !c.n.firstFrame }),
      optCheck('keep_original_sound','Keep Original Video Sound',false,{ showIf: c => c.n.videoRefs > 0 })
    ]
  },
  {
    key: 'kling_30',
    name: 'Kling 3.0 Video (std / pro / 4K)',
    categories: ['flagship'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: 'std / pro / 4K, 3–15 s, first & last frame, multi-shot storyboard (up to 5 shots) and up to 3 named elements (@name).',
    t2v: 'kling-3.0/video',
    subjects: KLING_30_ELEMENTS,
    maxPrompt: 2500,
    promptRequired: c => !c.o.multi_shots,
    supportsMultiShot: true,
    klingMultiPrompt: true,
    slots: [
      slotDef('firstFrame', 'First Frame', 'image', 1, 'image_urls', { asArray: true }),
      slotDef('lastFrame',  'Last Frame', 'image', 1, 'image_urls', { asArray: true, showIf: c => !c.o.multi_shots })
    ],
    options: [
      optSelect('mode','Quality Mode',['std','pro','4K'],'pro'),
      optSelect('duration','Duration (sec)',secs(3,15),'5',{ showIf: c => !c.o.multi_shots }),
      optSelect('aspect_ratio','Aspect Ratio',['16:9','9:16','1:1'],'16:9',{ showIf: c => !c.n.firstFrame }),
      optCheck('sound','Generate Native Sound',true),
      optCheck('multi_shots','Enable Multi-Shot (uses the Storyboard shots)',false)
    ],
    validate(c) {
      if (lastNeedsFirst(c)) return lastNeedsFirst(c);
      if (c.o.multi_shots) {
        const shots = c.shots, total = shots.reduce((a, s) => a + s.duration, 0);
        if (!shots.length) return 'Write a prompt in the storyboard shots (Multi-shot takes 1–5).';
        if (shots.length > 5) return 'Multi-shot takes at most 5 shots.';
        if (shots.some(s => !s.prompt || s.prompt.length > 500)) return 'Every shot needs a prompt of at most 500 characters.';
        if (shots.some(s => !(s.duration >= 1 && s.duration <= 12))) return 'Each shot lasts 1–12 seconds.';
        if (total < 3 || total > 15) return `Shots must add up to 3–15 seconds (now ${total}).`;
      }
      return null;
    },
    finish(input, c) {
      if (input.multi_shots) {
        input.multi_prompt = c.shots.map(s => ({ prompt: s.prompt, duration: s.duration }));
        input.duration = String(c.shots.reduce((a, s) => a + s.duration, 0));
      }
    }
  },
  {
    key: 'seedance_26',
    name: 'Bytedance Seedance 2.6',
    categories: ['flagship'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    unverified: true,
    unverifiedNote: SEEDANCE_NOTE,
    desc: 'First/last frame or image, video & audio references. 720p–4K, 4–30 s, native audio.',
    t2v: 'bytedance/seedance-2-6',
    maxPrompt: 20480,
    promptRequired: seedancePromptRequired,
    supportsMultiShot: true,
    slots: seedanceSlots(30, 10, 10),
    options: [
      FRAMES_OR_REFS(),
      optSelect('resolution','Resolution',['720p','1080p','4k'],'720p'),
      seedanceRatio(),
      seedanceDuration(30, () => true),
      optCheck('generate_audio','Generate Native Audio',true),
      seedanceTaskType(),
      optSelect('output_format','File Format',['mp4','mov'],'mp4'),
      optCheck('web_search','Enable Web Search',false),
      optCheck('nsfw_checker','NSFW Checker',false)
    ],
    validate: seedanceCheck
  },
  {
    key: 'seedance_26_flash',
    name: 'Bytedance Seedance 2.6 Flash',
    categories: ['flagship'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'kie_video_upscale',
    unverified: true,
    unverifiedNote: SEEDANCE_NOTE,
    desc: 'Faster Seedance 2.6. 720p / 1080p, 4–30 s.',
    t2v: 'bytedance/seedance-2-6-flash',
    maxPrompt: 20480,
    promptRequired: seedancePromptRequired,
    supportsMultiShot: true,
    slots: seedanceSlots(10, 5, 5),
    options: [
      FRAMES_OR_REFS(),
      optSelect('resolution','Resolution',['720p','1080p'],'720p'),
      seedanceRatio(),
      seedanceDuration(30, () => true),
      optCheck('generate_audio','Generate Native Audio',true),
      seedanceTaskType(),
      optSelect('output_format','File Format',['mp4','mov'],'mp4'),
      optCheck('web_search','Enable Web Search',false),
      optCheck('nsfw_checker','NSFW Checker',false)
    ],
    validate: seedanceCheck
  },
  {
    key: 'seedance_25',
    name: 'Bytedance Seedance 2.5 / 2.5 Flash',
    categories: ['flagship'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    unverified: true,
    unverifiedNote: SEEDANCE_NOTE,
    desc: 'First/last frame or references, 4–30 s. Standard: 480p–4K with draft mode. Flash: 480p / 720p.',
    t2v: 'bytedance/seedance-2-5',
    id: c => c.o.variant === 'flash' ? 'bytedance/seedance-2-5-flash' : 'bytedance/seedance-2-5',
    maxPrompt: c => c.o.variant === 'flash' ? 20480 : 30000,
    promptRequired: seedancePromptRequired,
    slots: seedanceSlots(30, 10, 10),
    options: [
      optSelect('variant','Seedance 2.5 Variant',['standard','flash'],'standard',{ ui: true }),
      FRAMES_OR_REFS(),
      optCheck('draft','Draft (cheaper 480p preview)',false,{ showIf: c => c.o.variant !== 'flash' }),
      optSelect('resolution','Resolution', c => c.o.variant === 'flash' ? ['480p','720p'] : (c.o.draft ? ['480p'] : ['480p','720p','1080p','4k']), '720p'),
      // with a first or last frame the model only accepts "adaptive", which is also its default
      seedanceRatio({ showIf: c => !has(c,'firstFrame','lastFrame') }),
      seedanceDuration(30, () => true),
      optCheck('generate_audio','Generate Native Audio',true),
      seedanceTaskType(),
      optSelect('output_format','File Format',['mp4','mov'],'mp4'),
      optCheck('web_search','Enable Web Search',false),
      optCheck('nsfw_checker','NSFW Checker',false)
    ],
    validate(c) {
      if (c.o.variant === 'flash' && ((c.n.imageRefs || 0) > 10 || (c.n.videoRefs || 0) > 5 || (c.n.audioRefs || 0) > 5))
        return 'Seedance 2.5 Flash accepts at most 10 images, 5 videos and 5 audio files.';
      const t = c.o.omni_reference_task_type;
      if ((t === 'edit' || t === 'extend') && has(c,'firstFrame','lastFrame')) return `"${t}" cannot be used with frames.`;
      return seedanceCheck(c);
    }
  },
  {
    key: 'seedance_25_draft',
    name: 'Bytedance Seedance 2.5 Draft Upgrade',
    categories: ['flagship'],
    apiType: 'jobs',
    outputType: 'video',
    needsTaskId: true,
    taskIdField: 'draft_task_id',
    sources: h => h.modelKey === 'seedance_25' && h.options?.draft === true && videoAge(h, 7),
    upscaleTarget: 'topaz_video_upscale',
    unverified: true,
    unverifiedNote: SEEDANCE_NOTE,
    desc: 'Renders a Seedance 2.5 Draft result (made in the last 7 days) at 1080p.',
    t2v: 'bytedance/seedance-2-5-draft',
    maxPrompt: 0,
    promptRequired: false,
    noPrompt: true,
    slots: [],
    options: [
      optSelect('resolution','Resolution',['1080p'],'1080p'),
      optSelect('output_format','File Format',['mp4','mov'],'mp4'),
      optCheck('nsfw_checker','NSFW Checker',false)
    ]
  },
  {
    key: 'seedance_20',
    name: 'Bytedance Seedance 2 (Standard / Fast / Mini)',
    categories: ['flagship'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'kie_video_upscale',
    unverified: true,
    unverifiedNote: SEEDANCE_NOTE,
    desc: 'First/last frame or references, 4–15 s. Standard: up to 4K. Fast and Mini: 480p / 720p.',
    t2v: 'bytedance/seedance-2',
    id: c => c.o.variant === 'fast' ? 'bytedance/seedance-2-fast' : c.o.variant === 'mini' ? 'bytedance/seedance-2-mini' : 'bytedance/seedance-2',
    maxPrompt: c => c.o.variant === 'fast' ? 2500 : 20000,
    promptRequired: true,
    slots: seedanceSlots(9, 3, 3),
    options: [
      optSelect('variant','Seedance 2 Variant',['standard','fast','mini'],'standard',{ ui: true }),
      FRAMES_OR_REFS(),
      optSelect('resolution','Resolution', c => (c.o.variant || 'standard') === 'standard' ? ['480p','720p','1080p','4k'] : ['480p','720p'], '720p'),
      optSelect('aspect_ratio','Aspect Ratio',SEEDANCE_RATIOS,'16:9'),
      seedanceDuration(15, c => c.o.variant === 'mini'),
      optCheck('generate_audio','Generate Native Audio',true),
      optCheck('web_search','Enable Web Search',false),
      optCheck('nsfw_checker','NSFW Checker',false)
    ],
    validate: lastNeedsFirst
  },

  // --- 2. CINEMATIC & STYLIZED ---
  {
    key: 'pixverse_v7',
    name: 'PixVerse V7 (T2V & I2V)',
    categories: ['cinematic'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: '480p–2K, 3–60 s, with audio. Attach one image for image-to-video.',
    t2v: 'pixverse-v7/text-to-video',
    i2v: 'pixverse-v7/image-to-video',
    id: c => c.n.firstFrame ? 'pixverse-v7/image-to-video' : 'pixverse-v7/text-to-video',
    maxPrompt: 20000,
    promptRequired: c => !c.n.firstFrame,
    slots: [
      slotDef('firstFrame', 'Image (image-to-video)', 'image', 1, 'image_urls', { asArray: true, types: IMG_WEB, maxMB: 20 })
    ],
    options: [
      optSelect('quality','Resolution',['480p','720p','1080p','2k'],'720p'),
      optNum('duration','Duration (3–60 sec)',3,60,5,1,{ int: true }),
      optSelect('aspect_ratio','Aspect Ratio',PIX_RATIOS,'16:9',{ showIf: c => !c.n.firstFrame }),
      optCheck('generate_audio_switch','Generate Audio',true)
    ]
  },
  {
    key: 'pixverse_v7_ref',
    refTags: { imageRefs: '@image', videoRefs: '@video', audioRefs: '@audio' },
    name: 'PixVerse V7 Reference-to-Video',
    categories: ['cinematic'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: 'Up to 30 images, 5 videos and 5 audio clips. Call them in the prompt as @image1, @video1, @audio1 (followed by a space).',
    t2v: 'pixverse-v7/reference-to-video',
    maxPrompt: 20000,
    promptRequired: true,
    slots: [
      slotDef('imageRefs', 'Reference Images (up to 30)', 'image', 30, 'image_references', { asArray: true, types: IMG_WEB, maxMB: 10 }),
      slotDef('videoRefs', 'Reference Videos (up to 5)', 'video', 5, 'video_references', { asArray: true, types: VID_MP4_MOV, maxMB: 50 }),
      slotDef('audioRefs', 'Reference Audio (up to 5)', 'audio', 5, 'audio_references', { asArray: true, maxMB: 15 })
    ],
    options: [
      optSelect('quality','Resolution',['480p','720p','1080p','2k'],'720p'),
      optNum('duration','Duration (3–60 sec)',3,60,5,1,{ int: true }),
      optSelect('aspect_ratio','Aspect Ratio',['auto',...PIX_RATIOS],'16:9'),
      optCheck('generate_audio_switch','Generate Audio',true)
    ],
    validate: c => has(c,'imageRefs','videoRefs') ? null : 'Attach at least one reference image or video.',
    finish(input) {
      if (input.image_references) input.image_references = input.image_references.map((image_url, i) => ({ image_url, ref_name: 'image' + (i + 1) }));
      if (input.video_references) input.video_references = input.video_references.map((video_url, i) => ({ video_url, ref_name: 'video' + (i + 1) }));
      if (input.audio_references) input.audio_references = input.audio_references.map((audio_url, i) => ({ audio_url, ref_name: 'audio' + (i + 1) }));
    }
  },
  {
    key: 'pixverse_v6_max',
    name: 'PixVerse V6 Max (T2V & I2V)',
    categories: ['cinematic'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: '360p–1080p, 1–15 s. Attach one image for image-to-video.',
    t2v: 'pixverse-v6-max/text-to-video',
    i2v: 'pixverse-v6-max/image-to-video',
    id: c => c.n.firstFrame ? 'pixverse-v6-max/image-to-video' : 'pixverse-v6-max/text-to-video',
    maxPrompt: 5000,
    promptRequired: true,
    slots: [
      slotDef('firstFrame', 'First Frame', 'image', 1, 'image_urls', { asArray: true, types: IMG_WEB })
    ],
    options: [
      optSelect('quality','Resolution',['360p','540p','720p','1080p'],'720p'),
      optSelect('duration','Duration (sec)',secs(1,15),'5',{ int: true }),
      optSelect('aspect_ratio','Aspect Ratio',['16:9','4:3','1:1','3:4','9:16','2:3','3:2','21:9'],'16:9',{ showIf: c => !c.n.firstFrame }),
      optCheck('generate_audio_switch','Generate Audio',false),
      seedOpt()
    ]
  },
  {
    key: 'pixverse_v6_transition',
    name: 'PixVerse V6 Transition (Start → End)',
    categories: ['cinematic'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: 'Morphs a start frame into an end frame. 360p–1080p, 1–15 s.',
    t2v: 'pixverse-v6/transition',
    minPrompt: 3,
    maxPrompt: 5000,
    promptRequired: true,
    slots: [
      slotDef('firstFrame', 'First Frame (required)', 'image', 1, 'first_frame_image_url', { required: true, types: IMG_WEB, maxMB: 20 }),
      slotDef('lastFrame',  'Last Frame (required)', 'image', 1, 'last_frame_image_url', { required: true, types: IMG_WEB, maxMB: 20 })
    ],
    options: [
      optSelect('quality','Resolution',['360p','540p','720p','1080p'],'720p'),
      optSelect('duration','Duration (sec)',secs(1,15),'5',{ int: true }),
      optCheck('generate_audio_switch','Generate Audio',false),
      seedOpt()
    ]
  },
  {
    key: 'grok_video',
    refTags: { firstFrame: '@image' },
    name: 'Grok Imagine Video',
    categories: ['cinematic'],
    apiType: 'jobs',
    outputType: 'video',
    extendTarget: 'grok_extend',
    upscaleTarget: 'grok_upscale',
    desc: 'Text, or up to 7 reference images (@image1…). 6–30 s. Spicy mode is for text-to-video only.',
    t2v: 'grok-imagine/text-to-video',
    i2v: 'grok-imagine/image-to-video',
    id: c => c.n.firstFrame ? 'grok-imagine/image-to-video' : 'grok-imagine/text-to-video',
    maxPrompt: 5000,
    promptRequired: c => !c.n.firstFrame,
    slots: [
      slotDef('firstFrame', 'Images (optional, up to 7)', 'image', 7, 'image_urls', { asArray: true, types: IMG_WEB, maxMB: 10 })
    ],
    options: [
      optSelect('mode','Creative Mode', c => c.n.firstFrame ? ['normal','fun'] : ['normal','fun','spicy'], 'normal'),
      optSelect('aspect_ratio','Aspect Ratio',['16:9','9:16','1:1','3:2','2:3'],'16:9',{ showIf: c => (c.n.firstFrame || 0) !== 1 }),
      optSelect('duration','Duration (sec)',secs(6,30),'6',{ int: true }),
      optSelect('resolution','Resolution', c => c.n.firstFrame > 1 ? ['480p','720p'] : ['480p','720p','1080p'], '720p'),
      optCheck('nsfw_checker','NSFW Checker',false)
    ],
    // the two endpoints document different types for duration
    finish(input, c) { if (c.n.firstFrame) input.duration = String(input.duration); }
  },
  {
    key: 'grok_video_15_preview',
    refTags: { firstFrame: '@image' },
    name: 'Grok Imagine Video 1.5 Preview',
    categories: ['cinematic'],
    apiType: 'jobs',
    outputType: 'video',
    desc: 'Animates a source image (required), with optional first, last, loop and mid-video keyframes. 1–15 s, up to 1080p.',
    t2v: 'grok-imagine-video-1-5-preview',
    maxPrompt: 4096,
    promptRequired: false,
    slots: [
      slotDef('firstFrame', 'Source Image (required, @image1)', 'image', 1, 'image_urls', { asArray: true, required: true, types: IMG_WEB, maxMB: 20 }),
      slotDef('startFrame', 'First Frame (optional)', 'image', 1, 'first_frame_url', { types: IMG_WEB, maxMB: 20 }),
      slotDef('lastFrame',  'Last Frame (optional)', 'image', 1, 'last_frame_url', { types: IMG_WEB, maxMB: 20 }),
      slotDef('loopFrame',  'Loop Image (starts and ends on it)', 'image', 1, 'loop_url', { types: IMG_WEB, maxMB: 20 }),
      slotDef('keyframes',  'Mid-video Keyframes (up to 4)', 'image', 4, 'keyframes', { asArray: true, timed: true, types: IMG_WEB, maxMB: 20 })
    ],
    options: [
      optSelect('aspect_ratio','Aspect Ratio',['auto','1:1','16:9','9:16','4:3','3:4','3:2','2:3'],'auto'),
      optSelect('resolution','Resolution',['480p','720p','1080p'],'720p'),
      optSelect('duration','Duration (sec)',secs(1,15),'8',{ int: true }),
      optCheck('enable_audio','Generate Audio',true),
      optCheck('nsfw_checker','NSFW Checker',false)
    ],
    validate(c) {
      if (c.n.loopFrame && (c.n.startFrame || c.n.lastFrame)) return 'Use a Loop Image, or First / Last Frame, not both.';
      if (!c.n.keyframes) return null;
      const length = Number(c.o.duration), times = (c.times.keyframes || []).map(Number);
      if (times.some(t => !Number.isInteger(t) || t <= 0 || t >= length)) return `Keyframe times must be whole seconds, above 0 and below the duration (${length} s).`;
      return new Set(times).size !== times.length ? 'Two keyframes cannot be at the same second.' : null;
    },
    finish(input, c) {
      if (input.keyframes) input.keyframes = input.keyframes.map((url, i) => ({ url, timestamp_s: Number(c.times.keyframes[i]) }));
    }
  },
  {
    key: 'vidu_q4_i2v',
    name: 'Vidu Q4 Image-to-Video',
    categories: ['cinematic'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: 'Animates a first frame (required). 540p–4K, 3–16 s. No end frame on this model.',
    t2v: 'vidu-q4/image-to-video',
    maxPrompt: 20000,
    promptRequired: false,
    slots: [
      slotDef('firstFrame', 'First Frame (required)', 'image', 1, 'image_url', { required: true, types: IMG_WEB, maxMB: 50 })
    ],
    options: [
      optSelect('resolution','Resolution',['540p','720p','1080p','2k','4k'],'1080p'),
      optSelect('duration','Duration (sec)',secs(3,16),'5',{ int: true }),
      optCheck('audio','Generate Native Audio',true)
    ]
  },
  {
    key: 'vidu_q4_ref',
    name: 'Vidu Q4 Reference-to-Video',
    categories: ['cinematic'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: 'Up to 15 reference images and 3 MP3 voice clips. 540p–4K, 3–16 s.',
    t2v: 'vidu-q4/reference-to-video',
    maxPrompt: 20000,
    promptRequired: true,
    slots: [
      slotDef('imageRefs', 'Reference Images (1–15 required)', 'image', 15, 'reference_image_urls', { asArray: true, required: true, types: IMG_WEB }),
      slotDef('audioRefs', 'Reference Audio (MP3, up to 3)', 'audio', 3, 'reference_audio_urls', { asArray: true, types: AUD_MP3, maxMB: 50 })
    ],
    options: [
      optSelect('resolution','Resolution',['540p','720p','1080p','2k','4k'],'1080p'),
      optSelect('duration','Duration (sec)',secs(3,16),'5',{ int: true }),
      optSelect('aspect_ratio','Aspect Ratio',['16:9','9:16','1:1','4:3','3:4'],'16:9'),
      optCheck('audio','Generate Native Audio',true)
    ]
  },
  {
    key: 'ltx_25_fast',
    name: 'LTX 2.5 Fast (T2V, I2V & Audio-to-Video)',
    categories: ['cinematic'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: 'Text, image or audio driven. 720p–1440p, up to 20 s (10 s at 1440p or 48/50 fps).',
    t2v: 'ltx/2-5-fast-text-to-video',
    id: c => c.n.audioRefs ? 'ltx/2-5-fast-audio-to-video' : c.n.firstFrame ? 'ltx/2-5-fast-image-to-video' : 'ltx/2-5-fast-text-to-video',
    maxPrompt: 5000,
    promptRequired: true,
    slots: [
      slotDef('firstFrame', 'First Frame (image-to-video)', 'image', 1, 'image_url', { types: IMG_WEB, maxMB: 10 }),
      slotDef('audioRefs',  'Driving Audio (audio-to-video)', 'audio', 1, 'audio_url', { maxMB: 50 })
    ],
    options: [
      optSelect('resolution','Resolution',['720p','1080p','1440p'],'1080p'),
      optSelect('fps','Frame Rate (FPS)',['24','25','48','50'],'24',{ int: true }),
      optSelect('duration','Duration (sec)', c => (c.o.resolution === '1440p' || Number(c.o.fps) >= 48) ? ['6','8','10'] : ['6','8','10','12','14','16','18','20'], '8',
        { int: true, showIf: c => !c.n.audioRefs }),
      optNum('audio_duration','Duration (sec, blank = audio length)',2,20,'',0.1,{ num: true, field: 'duration', showIf: c => c.n.audioRefs > 0 }),
      optSelect('aspect_ratio','Aspect Ratio',['16:9','9:16','1:1','3:2','2:3'],'16:9',{ showIf: c => !has(c,'firstFrame','audioRefs') }),
      seedOpt()
    ],
    validate(c) {
      const d = Number(c.o.audio_duration || 0);
      if (d && (c.o.resolution === '1440p' || Number(c.o.fps) >= 48) && d > 10) return 'At 1440p or 48/50 fps the video can be at most 10 s.';
      return null;
    }
  },
  {
    key: 'ltx_25_pro',
    name: 'LTX 2.5 Pro (T2V & I2V)',
    categories: ['cinematic'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: 'Higher fidelity LTX. 720p / 1080p, 6 / 8 / 10 s.',
    t2v: 'ltx/2-5-pro-text-to-video',
    i2v: 'ltx/2-5-pro-image-to-video',
    id: c => c.n.firstFrame ? 'ltx/2-5-pro-image-to-video' : 'ltx/2-5-pro-text-to-video',
    maxPrompt: 5000,
    promptRequired: true,
    slots: [
      slotDef('firstFrame', 'First Frame (image-to-video)', 'image', 1, 'image_url', { types: IMG_WEB, maxMB: 10 })
    ],
    options: [
      optSelect('resolution','Resolution',['720p','1080p'],'1080p'),
      optSelect('duration','Duration (sec)',['6','8','10'],'6',{ int: true }),
      optSelect('fps','Frame Rate (FPS)',['24','25','48','50'],'24',{ int: true }),
      optSelect('aspect_ratio','Aspect Ratio',['16:9','9:16','1:1','3:2','2:3'],'16:9',{ showIf: c => !c.n.firstFrame }),
      seedOpt()
    ]
  },
  {
    key: 'minimax_h3_vid',
    name: 'MiniMax H3 Video (T2V / I2V / Ref2V)',
    categories: ['cinematic'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: '768P or 2K, 4–15 s, native audio. First/last frame, or image/video/audio references.',
    t2v: 'minimax-h3/text-to-video',
    id: c => c.o.input_mode === 'reference' ? 'minimax-h3/reference-to-video'
      : has(c,'firstFrame','lastFrame') ? 'minimax-h3/image-to-video' : 'minimax-h3/text-to-video',
    maxPrompt: 7000,
    promptRequired: true,
    slots: [
      slotDef('firstFrame', 'First Frame', 'image', 1, 'first_frame_url', { showIf: inMode('frames') }),
      slotDef('lastFrame',  'Last Frame', 'image', 1, 'last_frame_url', { showIf: inMode('frames') }),
      slotDef('imageRefs',  'Reference Images (up to 9)', 'image', 9, 'reference_image_urls', { asArray: true, showIf: inMode('reference') }),
      slotDef('videoRefs',  'Reference Videos (up to 3)', 'video', 3, 'reference_video_urls', { asArray: true, types: VID_MP4_MOV, maxMB: 50, showIf: inMode('reference') }),
      slotDef('audioRefs',  'Reference Audio (up to 3)', 'audio', 3, 'reference_audio_urls', { asArray: true, types: AUD_MP3_WAV, maxMB: 15, showIf: inMode('reference') })
    ],
    options: [
      FRAMES_OR_REFS(),
      optSelect('resolution','Resolution',['768P','2K'],'2K'),
      optSelect('duration','Duration (sec)',secs(4,15),'6',{ int: true }),
      optSelect('aspect_ratio','Aspect Ratio',
        c => c.o.input_mode === 'reference' ? ['adaptive','21:9','16:9','4:3','1:1','3:4','9:16'] : ['21:9','16:9','4:3','1:1','3:4','9:16'],
        c => c.o.input_mode === 'reference' ? 'adaptive' : '16:9',
        { showIf: c => !has(c,'firstFrame','lastFrame') })
    ],
    validate: c => (c.o.input_mode === 'reference' && !has(c,'imageRefs','videoRefs')) ? 'Reference mode needs at least one image or video.' : null
  },
  {
    key: 'hailuo_23',
    name: 'Hailuo 2.3 / 02 Image-to-Video',
    categories: ['cinematic'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: '2.3 Pro / Standard: 768P–1080P. 02 Standard: 512P / 768P with an optional end frame.',
    t2v: 'hailuo/2-3-image-to-video-pro',
    id: c => c.o.variant === '2.3-standard' ? 'hailuo/2-3-image-to-video-standard'
      : c.o.variant === '02-standard' ? 'hailuo/02-image-to-video-standard' : 'hailuo/2-3-image-to-video-pro',
    maxPrompt: c => c.o.variant === '02-standard' ? 1500 : 3000,
    promptRequired: true,
    slots: [
      slotDef('firstFrame', 'Start Image (required)', 'image', 1, 'image_url', { required: true, types: IMG_WEB, maxMB: 10 }),
      slotDef('lastFrame',  'End Image (02 only, optional)', 'image', 1, 'end_image_url', { types: IMG_WEB, maxMB: 10, showIf: c => c.o.variant === '02-standard' })
    ],
    options: [
      optSelect('variant','Hailuo Model',['2.3-pro','2.3-standard','02-standard'],'2.3-pro',{ ui: true }),
      optSelect('resolution','Resolution', c => c.o.variant === '02-standard' ? ['512P','768P'] : ['768P','1080P'], '768P'),
      optSelect('duration','Duration (sec)', c => c.o.resolution === '1080P' ? ['6'] : ['6','10'], '6'),
      optCheck('prompt_optimizer','Prompt Optimizer',true,{ showIf: c => c.o.variant === '02-standard' }),
      optCheck('nsfw_checker','NSFW Checker',false)
    ]
  },
  {
    key: 'wan_26_gen',
    name: 'Wan 2.6 (T2V / I2V / Flash I2V)',
    categories: ['cinematic'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: '720p / 1080p, 5–15 s, multi-shot. Attach an image for image-to-video (Flash tier can be silent).',
    t2v: 'wan/2-6-text-to-video',
    id: c => !c.n.firstFrame ? 'wan/2-6-text-to-video' : c.o.variant === 'flash' ? 'wan/2-6-flash-image-to-video' : 'wan/2-6-image-to-video',
    maxPrompt: c => c.n.firstFrame && c.o.variant === 'flash' ? 1500 : 5000,
    promptRequired: true,
    supportsMultiShot: true,
    slots: [
      slotDef('firstFrame', 'First Frame (image-to-video)', 'image', 1, 'image_urls', { asArray: true, types: IMG_WEB, maxMB: 10 })
    ],
    options: [
      optSelect('variant','Image-to-Video Tier',['standard','flash'],'standard',{ ui: true, showIf: c => c.n.firstFrame > 0 }),
      optSelect('resolution','Resolution',['720p','1080p'],'1080p'),
      optSelect('duration','Duration (sec)',['5','10','15'],'5'),
      optCheck('multi_shots','Multi-Shot Narrative',false),
      optCheck('audio','Generate Audio',true,{ showIf: c => c.n.firstFrame > 0 && c.o.variant === 'flash' }),
      optCheck('nsfw_checker','NSFW Checker',false)
    ]
  },
  {
    key: 'happywan_vid',
    refTags: { imageRefs: 'Image', videoRefs: 'Video', audioRefs: 'Audio' },
    name: 'HappyWan Video / Prime',
    categories: ['cinematic'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: 'First/last frame, or up to 50 images, 10 videos, 10 audio clips (Image1, Video1, Audio1 in the prompt). Prime adds 4K & HDR.',
    t2v: 'happywan/video',
    id: c => c.o.variant === 'prime' ? 'happywan/video-prime' : 'happywan/video',
    maxPrompt: 20000,
    promptRequired: c => !has(c,'firstFrame','lastFrame','imageRefs','videoRefs','audioRefs'),
    slots: [
      slotDef('firstFrame', 'First Frame', 'image', 1, 'first_frame_url', { maxMB: 30, showIf: inMode('frames') }),
      slotDef('lastFrame',  'Last Frame', 'image', 1, 'last_frame_url', { maxMB: 30, showIf: inMode('frames') }),
      slotDef('imageRefs',  'Reference Images (up to 50)', 'image', 50, 'reference_image_urls', { asArray: true, maxMB: 30, showIf: inMode('reference') }),
      slotDef('videoRefs',  'Reference Videos (up to 10)', 'video', 10, 'reference_video_urls', { asArray: true, types: VID_MP4_MOV, maxMB: 100, showIf: inMode('reference') }),
      slotDef('audioRefs',  'Reference Audio (up to 10)', 'audio', 10, 'reference_audio_urls', { asArray: true, types: AUD_MP3_WAV, maxMB: 15, showIf: inMode('reference') })
    ],
    options: [
      optSelect('variant','HappyWan Tier',['standard','prime'],'standard',{ ui: true }),
      FRAMES_OR_REFS(),
      optSelect('reference_task_type','Reference Task',['auto','reference','edit','extend'],'auto',{ showIf: c => c.o.input_mode === 'reference' }),
      optSelect('resolution','Resolution', c => c.o.variant === 'prime' ? ['480P','720P','1080P','4K'] : ['480P','720P','1080P'], '720P'),
      optSelect('dynamic_range','Dynamic Range',['sdr','hdr'],'sdr',{ showIf: c => c.o.variant === 'prime' && c.o.resolution === '4K' }),
      optCheck('return_last_frame','Also save the Last Frame (to continue from)',false),
      optSelect('aspect_ratio','Aspect Ratio',
        c => ['edit','extend'].includes(c.o.reference_task_type) && c.o.input_mode === 'reference' ? ['adaptive']
          : ['adaptive','16:9','9:16','1:1','4:3','3:4','21:9', ...(c.o.variant === 'prime' ? ['UHD','DCI'] : [])],
        'adaptive'),
      optNum('duration','Duration (2–45 sec, blank = auto)',2,45,'',1,{ int: true, showIf: c => !(c.o.input_mode === 'reference' && c.o.reference_task_type === 'edit') }),
      optCheck('audio','Sound',true),
      optSelect('output_format','File Format', c => c.o.variant === 'prime' && c.o.resolution === '4K' ? ['mp4'] : ['mp4','mov'], 'mp4'),
      optCheck('nsfw_checker','NSFW Checker',false)
    ],
    validate(c) {
      if (c.o.input_mode !== 'reference') return null;
      if (['edit','extend'].includes(c.o.reference_task_type) && !c.n.videoRefs) return `"${c.o.reference_task_type}" needs a reference video.`;
      return null;
    }
  },
  {
    key: 'muse_20',
    refTags: { imageRefs: '@Image', videoRefs: '@Video', audioRefs: '@Audio' },
    name: 'Muse Video 2.0',
    categories: ['cinematic'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: '720p with sound, 4–30 s. Up to 20 images, 5 videos, 5 audio clips (@Image1, @Video1, @Audio1), or continue a previous shot. For image-to-video write "use @Image1 as the first frame".',
    t2v: 'muse/video-2-0',
    maxPrompt: 32000,
    promptRequired: true,
    slots: [
      slotDef('imageRefs', 'Reference Images (up to 20)', 'image', 20, 'reference_images', { asArray: true }),
      slotDef('videoRefs', 'Reference Videos (up to 5)', 'video', 5, 'reference_videos', { asArray: true, types: VID_MP4_MOV }),
      slotDef('audioRefs', 'Reference Audio (up to 5)', 'audio', 5, 'reference_audios', { asArray: true }),
      slotDef('prevVideo', 'Previous Shot to Continue (describe only what happens next)', 'video', 1, 'previous_video', { types: VID_MP4_MOV })
    ],
    options: [
      optSelect('ratio','Aspect Ratio',['16:9','9:16','1:1','4:3','3:4','21:9','auto'],'16:9'),
      optSelect('resolution','Resolution',['720p'],'720p'),
      optSelect('duration','Duration (sec)',['-1', ...secs(4,30)],'10',{ int: true, labels: { '-1': 'Auto' } }),
      optCheck('nsfw_checker','NSFW Checker',false)
    ]
  },
  {
    key: 'magi_2',
    name: 'MAGI-2 Video',
    categories: ['cinematic'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: '1080p, 4–30 s. First/last frame, or image, video & audio references.',
    t2v: 'magi-2/text-to-video',
    id: c => c.o.input_mode === 'reference' ? 'magi-2/reference-to-video' : c.n.firstFrame ? 'magi-2/image-to-video' : 'magi-2/text-to-video',
    maxPrompt: 15000,
    promptRequired: true,
    slots: [
      slotDef('firstFrame', 'First Frame (image-to-video)', 'image', 1, 'first_frame_url', { types: IMG_WEB, showIf: inMode('frames') }),
      slotDef('lastFrame',  'Last Frame (optional)', 'image', 1, 'last_frame_url', { types: IMG_WEB, showIf: inMode('frames') }),
      slotDef('imageRefs',  'Reference Images (up to 10)', 'image', 10, 'reference_image_urls', { asArray: true, types: IMG_WEB, showIf: inMode('reference') }),
      slotDef('videoRefs',  'Reference Videos (up to 5)', 'video', 5, 'reference_video_urls', { asArray: true, types: VID_MP4_MOV, showIf: inMode('reference') }),
      slotDef('audioRefs',  'Reference Audio (up to 5)', 'audio', 5, 'reference_audio_urls', { asArray: true, types: AUD_MP3_WAV, showIf: inMode('reference') })
    ],
    options: [
      FRAMES_OR_REFS(),
      optNum('duration','Duration (4–30 sec)',4,30,5,1,{ int: true }),
      optSelect('aspect_ratio','Aspect Ratio',['21:9','16:9','4:3','1:1','3:4','9:16'],'16:9',{ showIf: c => !c.n.firstFrame }),
      optSelect('resolution','Resolution',['1080p'],'1080p'),
      optCheck('generate_audio','Generate Sound',true),
      seedOpt()
    ],
    validate(c) {
      if (lastNeedsFirst(c)) return lastNeedsFirst(c);
      if (c.o.input_mode === 'reference' && !has(c,'imageRefs','videoRefs','audioRefs')) return 'Reference mode needs at least one reference file.';
      return null;
    }
  },

  // --- 3. V2V, MOTION & EXTEND ---
  {
    key: 'kling_30_motion',
    name: 'Kling 3.0 Motion Control',
    categories: ['v2v_motion'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: 'Moves a character image with the motion of a reference video.',
    t2v: 'kling-3.0/motion-control',
    maxPrompt: 2500,
    promptRequired: false,
    slots: [
      slotDef('firstFrame', 'Character / Subject Image (required)', 'image', 1, 'input_urls', { asArray: true, required: true }),
      slotDef('videoRefs',  'Motion Reference Video (required)', 'video', 1, 'video_urls', { asArray: true, required: true })
    ],
    options: [
      optSelect('mode','Resolution',['720p','1080p'],'720p'),
      optSelect('character_orientation','Character Orientation',['video','image'],'video')
    ]
  },
  {
    key: 'wan_26_v2v',
    name: 'Wan 2.6 Video-to-Video',
    categories: ['v2v_motion'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: 'Restyle or remix up to 3 videos (10 MB each). 720p / 1080p, 5 or 10 s.',
    t2v: 'wan/2-6-video-to-video',
    id: c => c.o.variant === 'flash' ? 'wan/2-6-flash-video-to-video' : 'wan/2-6-video-to-video',
    maxPrompt: c => c.o.variant === 'flash' ? 1500 : 5000,
    promptRequired: true,
    slots: [
      slotDef('videoRefs', 'Source Videos (1–3 required)', 'video', 3, 'video_urls', { asArray: true, required: true, types: VID_MP4_MOV_MKV, maxMB: 10 })
    ],
    options: [
      optSelect('variant','Speed Tier',['standard','flash'],'standard',{ ui: true }),
      optSelect('resolution','Resolution',['720p','1080p'],'1080p'),
      optSelect('duration','Duration (sec)',['5','10'],'5'),
      optCheck('multi_shots','Multi-Shot',false),
      optCheck('audio','Generate Audio',true,{ showIf: c => c.o.variant === 'flash' }),
      optCheck('nsfw_checker','NSFW Checker',false)
    ]
  },
  {
    key: 'veo31_extend',
    name: 'Google Veo 3.1 Extend',
    categories: ['v2v_motion'],
    apiType: 'jobs',
    outputType: 'video',
    needsTaskId: true,
    taskIdField: 'task_id',
    sources: h => VEO_KEYS.includes(h.modelKey),
    extendTarget: 'veo31_extend',
    upscaleTarget: 'veo31_upscale',
    desc: 'Creates the next 720p clip from the last frame of a Veo 3.1 result (Lite tier).',
    t2v: 'veo/extend',
    maxPrompt: 0,
    promptRequired: true,
    slots: [],
    options: [
      optSelect('model','Extend Tier',['lite'],'lite'),
      optNum('seeds','Seed (10000–99999)',10000,99999,'',1,{ int: true }),
      optText('watermark','Watermark (optional)','')
    ]
  },
  {
    key: 'gemini_omni_extend',
    name: 'Gemini Omni Flash 1.2 Extend',
    categories: ['v2v_motion'],
    apiType: 'jobs',
    outputType: 'video',
    needsTaskId: true,
    taskIdField: 'task_id',
    // the source must be 360p or 720p, at most 15 s
    sources: h => h.modelKey === 'gemini_omni_extend' || (h.modelKey === 'gemini_omni_12' && ['360p','720p'].includes(h.options?.resolution)),
    extendTarget: 'gemini_omni_extend',
    upscaleTarget: 'topaz_video_upscale',
    desc: 'Continues a Gemini Omni Flash 1.2 result (360p / 720p, up to 15 s) by 3–10 s.',
    t2v: 'google/gemini-omni-flash-1-2-extend',
    maxPrompt: 20000,
    promptRequired: true,
    slots: [
      slotDef('imageRefs', 'Reference Images (optional, up to 3)', 'image', 3, 'image_urls', { asArray: true, types: IMG_WEB, maxMB: 20 })
    ],
    options: [
      optSelect('duration','Extension (sec)',secs(3,10),'6',{ int: true })
    ]
  },
  {
    key: 'grok_extend',
    name: 'Grok Imagine Extend',
    categories: ['v2v_motion'],
    apiType: 'jobs',
    outputType: 'video',
    needsTaskId: true,
    taskIdField: 'task_id',
    sources: h => h.modelKey === 'grok_video',
    desc: 'Extends a Grok Imagine Video result by 6 or 10 s from the time you choose.',
    t2v: 'grok-imagine/extend',
    maxPrompt: 5000,
    promptRequired: true,
    slots: [],
    options: [
      optNum('extend_at','Extend from (sec in source video, min 2)',2,30,2,1,{ num: true }),
      optSelect('extend_times','Extension (sec)',['6','10'],'6')
    ],
    validate: c => c.o.extend_at === undefined ? 'Enter the second to extend from (at least 2).' : null
  },

  // --- 4. AVATAR & LIP-SYNC ---
  {
    key: 'omnihuman_20',
    name: 'OmniHuman 2.0 (Avatar)',
    categories: ['avatar'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: 'Talking / singing avatar from one photo and 4–300 s of MP3/WAV audio.',
    t2v: 'omnihuman-2-0',
    maxPrompt: 300,
    promptRequired: false,
    slots: [
      slotDef('firstFrame', 'Subject Photo (required)', 'image', 1, 'image_urls', { asArray: true, required: true }),
      slotDef('audioRefs',  'Driving Audio (required, MP3/WAV)', 'audio', 1, 'audio_url', { required: true, types: AUD_MP3_WAV, maxMB: 15 })
    ],
    options: [
      optCheck('enable_watermark','Add Watermark',true)
    ]
  },
  {
    key: 'omnihuman_15',
    name: 'OmniHuman 1.5 (Avatar)',
    categories: ['avatar'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: 'Classic talking avatar from one photo and audio under 60 s. With several people in the photo, "Detect speakers" (free) lets you pick who talks.',
    t2v: 'omnihuman-1-5',
    maxPrompt: 300,
    promptRequired: false,
    slots: [
      slotDef('firstFrame', 'Portrait Photo (required)', 'image', 1, 'image_url', { required: true, types: IMG_WEB, maxMB: 10 }),
      slotDef('audioRefs',  'Driving Audio (required, under 60 s)', 'audio', 1, 'audio_url', { required: true }),
      slotDef('masks',      'Speaker Masks (optional: who talks)', 'image', 5, 'mask_url', { asArray: true, detect: true, types: IMG_WEB, maxMB: 10 })
    ],
    options: [
      optSelect('output_resolution','Resolution',['720','1080'],'1080',{ labels: { '720': '720p', '1080': '1080p' } }),
      optCheck('pe_fast_mode','Fast Mode (lower quality)',false),
      optNum('seed','Seed (optional)',-1,2147483647,'',1,{ int: true })
    ]
  },
  {
    key: 'kling_avatar',
    name: 'Kling AI Avatar (Pro / Standard)',
    categories: ['avatar'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: 'Lip-sync from one image and audio. A prompt describing expression and camera is required.',
    t2v: 'kling/ai-avatar-pro',
    id: c => c.o.variant === 'standard' ? 'kling/ai-avatar-standard' : 'kling/ai-avatar-pro',
    maxPrompt: 5000,
    promptRequired: true,
    slots: [
      slotDef('firstFrame', 'Portrait Image (required, JPG/PNG)', 'image', 1, 'image_url', { required: true, types: IMG_JPG_PNG, maxMB: 10 }),
      slotDef('audioRefs',  'Speech / Singing Audio (required)', 'audio', 1, 'audio_url', { required: true, maxMB: 10 })
    ],
    options: [
      optSelect('variant','Avatar Tier',['pro','standard'],'pro',{ ui: true, labels: { pro: 'Pro (1080p)', standard: 'Standard (720p)' } })
    ]
  },
  {
    key: 'longcat_avatar',
    name: 'LongCat Avatar 1.6',
    categories: ['avatar'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: 'Long talking avatar: the video is as long as the audio (1–180 s).',
    t2v: 'longcat/avatar-1-6',
    maxPrompt: 2000,
    promptRequired: false,
    slots: [
      slotDef('firstFrame', 'Portrait Image (required)', 'image', 1, 'image_url', { required: true, types: IMG_WEB, maxMB: 20 }),
      slotDef('audioRefs',  'Driving Audio (required)', 'audio', 1, 'audio_url', { required: true, maxMB: 50 })
    ],
    options: [
      optSelect('resolution','Resolution',['480p','720p'],'720p'),
      seedOpt()
    ]
  },
  {
    key: 'infinitalk',
    name: 'Infinitalk Avatar',
    categories: ['avatar'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: 'Tight lip-sync avatar from a portrait and audio. A prompt is required.',
    t2v: 'infinitalk/from-audio',
    maxPrompt: 5000,
    promptRequired: true,
    slots: [
      slotDef('firstFrame', 'Portrait Image (required)', 'image', 1, 'image_url', { required: true, types: IMG_WEB, maxMB: 10 }),
      slotDef('audioRefs',  'Speech Audio (required)', 'audio', 1, 'audio_url', { required: true, maxMB: 10 })
    ],
    options: [
      optSelect('resolution','Resolution',['480p','720p'],'720p'),
      optNum('seed','Seed (10000–1000000)',10000,1000000,'',1,{ int: true })
    ]
  },
  {
    key: 'volcengine_lipsync',
    name: 'Volcengine Video-to-Video Lip Sync',
    categories: ['avatar'],
    apiType: 'jobs',
    outputType: 'video',
    upscaleTarget: 'topaz_video_upscale',
    desc: 'Re-syncs the mouth of an existing video to new speech audio.',
    t2v: 'volcengine/video-to-video-lip-sync',
    maxPrompt: 0,
    promptRequired: false,
    noPrompt: true,
    slots: [
      slotDef('videoRefs', 'Target Video (required)', 'video', 1, 'video_url', { required: true }),
      slotDef('audioRefs', 'New Speech Audio (required)', 'audio', 1, 'audio_url', { required: true })
    ],
    options: [
      optSelect('mode','Mode',['lite','basic'],'lite',{ labels: { lite: 'Lite (one person, facing front)', basic: 'Basic (complex scenes)' } }),
      optCheck('separate_vocal','Remove Background Noise',false),
      optCheck('open_scenedet','Scene & Speaker Detection',false,{ showIf: c => c.o.mode === 'basic' }),
      optCheck('align_audio','Loop Video if Audio is Longer',true,{ showIf: c => c.o.mode === 'lite' }),
      optCheck('align_audio_reverse','Loop Backwards',false,{ showIf: c => c.o.mode === 'lite' && c.o.align_audio }),
      optNum('templ_start_seconds','Start at (sec in video)',0,3600,'',0.1,{ num: true, showIf: c => c.o.mode === 'lite' })
    ]
  },

  // --- 5. VIDEO UPSCALE ---
  {
    key: 'veo31_upscale',
    name: 'Google Veo 3.1 1080p / 4K Upscale',
    categories: ['upscale'],
    apiType: 'jobs',
    outputType: 'video',
    needsTaskId: true,
    sources: h => VEO_KEYS.includes(h.modelKey),
    desc: 'Gets the 1080p or 4K version of a Veo 3.1 result.',
    t2v: 'veo/get-1080p-video',
    id: c => c.o.target_quality === '4k' ? 'veo/get-4k-video' : 'veo/get-1080p-video',
    maxPrompt: 0,
    promptRequired: false,
    noPrompt: true,
    slots: [],
    options: [
      optSelect('target_quality','Target Resolution',['1080p','4k'],'1080p',{ ui: true }),
      optNum('index','Video Index (default 0)',0,3,0,1,{ int: true })
    ],
    input(c) {
      const index = Number(c.o.index || 0);
      return c.o.target_quality === '4k' ? { task_id: c.taskId, index } : { taskId: c.taskId, index: String(index) };
    }
  },
  {
    key: 'topaz_video_upscale',
    name: 'Topaz Video Upscale',
    categories: ['upscale'],
    apiType: 'jobs',
    outputType: 'video',
    desc: 'Topaz upscaling (1x / 2x / 4x) for a video up to 50 MB.',
    t2v: 'topaz/video-upscale',
    maxPrompt: 0,
    promptRequired: false,
    noPrompt: true,
    slots: [
      slotDef('videoRefs', 'Source Video (required)', 'video', 1, 'video_url', { required: true, types: VID_MP4_MOV_MKV, maxMB: 50 })
    ],
    options: [
      optSelect('upscale_factor','Upscale Factor',['1','2','4'],'2')
    ]
  },
  {
    key: 'grok_upscale',
    name: 'Grok Video Upscale',
    categories: ['upscale'],
    apiType: 'jobs',
    outputType: 'video',
    needsTaskId: true,
    taskIdField: 'task_id',
    sources: h => h.modelKey === 'grok_video',
    desc: 'Upscales a Grok Imagine Video result, picked by its task ID (files cannot be uploaded).',
    t2v: 'grok-imagine/upscale',
    maxPrompt: 0,
    promptRequired: false,
    noPrompt: true,
    slots: [],
    options: [
      optSelect('resolution','Resolution',['720p','1080p'],'720p')
    ]
  },
  {
    key: 'kie_video_upscale',
    name: 'Kie Video Upscale',
    categories: ['upscale'],
    apiType: 'jobs',
    outputType: 'video',
    desc: 'Low-cost upscaler for a video up to 50 MB and 60 s.',
    t2v: 'video/upscale',
    maxPrompt: 0,
    promptRequired: false,
    noPrompt: true,
    slots: [
      slotDef('videoRefs', 'Source Video (required)', 'video', 1, 'video_url', { required: true, types: VID_MP4_MOV_MKV, maxMB: 50 })
    ],
    options: [
      optSelect('resolution','Target Resolution',['1080P','2K','4K'],'2K')
    ]
  },

  // --- 6. SEED AUDIO 1.5 ---
  {
    key: 'seed_audio_v2a',
    name: 'Seed Audio 1.5 — Video Soundtrack',
    categories: ['audio'],
    apiType: 'jobs',
    outputType: 'audio',
    desc: 'Speech with sound effects for a video (4–360 s). The prompt must contain the exact words to be spoken, in "quotes".',
    t2v: 'bytedance/seed-audio-1-5-video-to-audio',
    maxPrompt: 10000,
    promptRequired: true,
    slots: [
      slotDef('videoRefs', 'Source Video (required)', 'video', 1, 'video_url', { required: true, types: VID_MP4_MOV, maxMB: 200 }),
      slotDef('audioRefs', 'Reference Voices (optional, up to 6)', 'audio', 6, 'reference_audio_urls', { asArray: true, types: AUD_MP3_WAV, maxMB: 15 })
    ],
    options: [
      optSelect('output_format','Audio Format',['mp3','wav'],'mp3')
    ],
    validate: c => /["“”«»「」『』]/.test(c.prompt) ? null : 'Put the exact words to be spoken in "quotes" (music-only or effects-only prompts are rejected).'
  },
  {
    key: 'seed_audio_dub',
    name: 'Seed Audio 1.5 — Video Dubbing',
    categories: ['audio'],
    apiType: 'jobs',
    outputType: 'audio',
    desc: 'Translates the speech of a Chinese or English video into another language (returns audio). Tamil is not offered by this model.',
    t2v: 'bytedance/seed-audio-1-5-video-dubbing',
    maxPrompt: 0,
    promptRequired: false,
    noPrompt: true,
    slots: [
      slotDef('videoRefs', 'Source Video (required)', 'video', 1, 'video_url', { required: true, types: VID_MP4_MOV, maxMB: 200 })
    ],
    options: [
      optSelect('target_language','Target Language',DUB_LANGS,'hi',{ labels: DUB_LABELS }),
      optSelect('output_format','Audio Format',['mp3','wav'],'mp3')
    ]
  },
  {
    key: 'seed_audio_sep',
    name: 'Seed Audio 1.5 — Audio Separation',
    categories: ['audio'],
    apiType: 'jobs',
    outputType: 'audio',
    desc: 'Splits audio into voice, effects and music (or the tracks you describe).',
    t2v: 'bytedance/seed-audio-1-5-audio-separation',
    maxPrompt: 10000,
    promptRequired: false,
    slots: [
      slotDef('audioRefs', 'Source Audio (required, MP3/WAV)', 'audio', 1, 'audio_url', { required: true, types: AUD_MP3_WAV, maxMB: 90 })
    ],
    options: [
      optSelect('output_format','Audio Format',['mp3','wav'],'mp3')
    ]
  },
  {
    key: 'seed_audio_t2a',
    name: 'Seed Audio 1.5 — Text-to-Audio',
    categories: ['audio'],
    apiType: 'jobs',
    outputType: 'audio',
    desc: 'Speech scenes from text. The prompt must contain the exact words to be spoken, in "quotes".',
    t2v: 'bytedance/seed-audio-1-5-text-to-audio',
    maxPrompt: 10000,
    promptRequired: true,
    slots: [
      slotDef('audioRefs', 'Reference Voices (optional, up to 6)', 'audio', 6, 'reference_audio_urls', { asArray: true, types: AUD_MP3_WAV, maxMB: 15 }),
      slotDef('imageRefs', 'Scene Image (optional, not with voices)', 'image', 1, 'reference_image_url', { maxMB: 10 })
    ],
    options: [
      optSelect('output_format','Audio Format',['mp3','wav'],'mp3')
    ],
    validate(c) {
      if (has(c,'audioRefs') && has(c,'imageRefs')) return 'Use reference voices or a scene image, not both.';
      if (!/["“”«»「」『』]/.test(c.prompt)) return 'Put the exact words to be spoken in "quotes" (music-only or effects-only prompts are rejected).';
      return null;
    }
  },

  // --- 7. VOICE, MUSIC, SOUND EFFECTS ---
  {
    key: 'eleven_v4',
    name: 'ElevenLabs v4 — Voice',
    categories: ['audio'],
    apiType: 'jobs',
    outputType: 'audio',
    desc: 'Reads your words aloud in one of 20 voices; Tamil is among its languages. Tags such as [whispers] or [sighs] work. About 11.2 credits per 1,000 characters.',
    t2v: 'elevenlabs/text-to-speech-v4',
    maxPrompt: 10000,
    promptRequired: true,
    slots: [],
    options: [
      optSelect('voice','Voice',Object.keys(ELEVEN_VOICES),'Sarah'),
      optSelect('language_code','Language',['', ...Object.keys(ELEVEN_LANGUAGES)],'',{ labels: { '': 'Automatic', ...ELEVEN_LANGUAGES } }),
      optNum('stability','Stability (0 to 1)',0,1,0.5,0.05,{ num: true }),
      optNum('similarity_boost','Similarity (0 to 1)',0,1,0.75,0.05,{ num: true }),
      optSelect('filter','Sounds through',['', ...Object.keys(ELEVEN_FILTERS)],'',{ ui: true, labels: { '': 'Nothing', ...ELEVEN_FILTERS } }),
      optSelect('noise','Background noise',['','call_center','cafe','city','keyboard'],'',{ ui: true, labels: { '': 'None' } }),
      optSelect('room','Room or place',['','small_room','big_room','hall','tunnel','street','valley','forest'],'',{ ui: true, labels: { '': 'None' } })
    ],
    finish(input, c) {
      if (input.prompt) input.text = input.prompt;
      delete input.prompt;
      const { filter, noise, room } = c.o;
      if (filter || noise || room) input.audio_effects = { ...(filter && { filter_preset_id: filter }), ...(noise && { background_noise_id: noise }), ...(room && { environment_id: room }) };
    }
  },
  {
    key: 'music_v6',
    name: 'Suno V6 — Music',
    categories: ['audio'],
    apiType: 'jobs',
    outputType: 'audio',
    desc: 'Music from a description: genre, instruments, tempo, mood. One press gives more than one version. 12 credits, 24 with Max.',
    t2v: 'ai-music-api/generate',
    maxPrompt: 1000,
    promptRequired: true,
    slots: [],
    options: [
      optSelect('model','Version',SUNO_VERSIONS,'V6'),
      optCheck('instrumental','No singing (instrumental)',true),
      optText('title','Title (optional)',''),
      optNum('duration','Length in seconds (a wish, not a promise)',10,360,'',1,{ int: true }),
      optText('negative_tags','Leave out (optional)',''),
      optCheck('max_mode','Max quality (twice the credits)',false)
    ],
    finish(input, c) {
      input.custom_mode = true;
      if (input.prompt) input.style = input.prompt;
      delete input.prompt;
      input.title = (input.title || c.prompt).slice(0, 80) || 'Music';
    }
  },
  {
    key: 'sound_v6',
    name: 'Suno V6 — Sound effect',
    categories: ['audio'],
    apiType: 'jobs',
    outputType: 'audio',
    desc: 'One sound effect or a room tone from a description. About 2.5 credits.',
    t2v: 'ai-music-api/sounds',
    maxPrompt: 500,
    promptRequired: true,
    slots: [],
    options: [
      optSelect('model','Version',SUNO_VERSIONS,'V6'),
      optCheck('sound_loop','Loops without a seam',false),
      optNum('sound_tempo','Tempo in BPM (optional)',1,300,'',1,{ int: true })
    ]
  }
];

