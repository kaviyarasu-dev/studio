'use strict';
/* =========================
   1. CATEGORIES & MODEL CATALOG (100% v5 parity)
   ========================= */
const CATEGORIES = [
  { id: 'generate',  label: 'Text to Image / General' },
  { id: 'character', label: 'Character Consistency' },
  { id: 'edit',      label: 'Image Edit & Remix' },
  { id: 'upscale',   label: 'Upscale & Remove BG' },
  { id: 'layers',    label: 'Layers & Segment' }
];

const R_PRO = ['auto','1:1','16:9','9:16','4:3','3:4','3:2','2:3','4:5','5:4','21:9'];
const R_NB2 = ['auto','1:1','16:9','9:16','4:3','3:4','3:2','2:3','4:5','5:4','21:9','1:4','4:1','1:8','8:1'];
const optSelect = (k, label, values, def, x = {}) => ({ k, label, type: 'select', values, def: def ?? values[0], ...x });
const optCheck  = (k, label, def=false, x = {}) => ({ k, label, type: 'checkbox', def, ...x });
const optNum    = (k, label, min, max, def, step=1, x = {}) => ({ k, label, type: 'number', min, max, def, step, ...x });
const optText   = (k, label, placeholder='', x = {}) => ({ k, label, type: 'text', placeholder, ...x });

const JPG_PNG = ['image/jpeg','image/png'];
const JPG_PNG_WEBP = ['image/jpeg','image/png','image/webp'];

// Kling "element": a character or object the prompt calls by @name (used by the image and video models)
const klingElement = s => ({
  name: s.name.trim(),
  ...(s.video ? { video_url: s.video } : { image_urls: s.images }),
  ...(s.tag && !s.video ? { tag: s.tag } : {}),
  ...(s.desc.trim() ? { description: s.desc.trim() } : {}),
  ...(s.audio ? { voice_url: s.audio } : {})
});

const SD_RATIOS = ['1:1','4:3','3:4','16:9','9:16','2:3','3:2','21:9'];
const FLUX3_RATIOS = ['1:1','4:3','3:4','3:2','2:3','16:9','9:16','21:9','9:21'];
const FLUX2_RATIOS = ['1:1','4:3','3:4','16:9','9:16','3:2','2:3'];
const GPT_RATIOS = ['auto','1:1','3:2','2:3','4:3','3:4','5:4','4:5','16:9','9:16','2:1','1:2','21:9','9:21','3:1','1:3'];
const H3_RATIOS = ['auto','1:1','5:4','4:3','3:2','16:9','21:9','4:5','3:4','2:3','9:16'];
const NSFW = () => optCheck('nsfw_checker','NSFW Checker',true);

const refCount = c => c.n.refs || 0;
const autoWithRefs = list => c => refCount(c) ? ['auto', ...list] : list;
const autoDefault = d => c => refCount(c) ? 'auto' : d;

// width + height must be sent together, and then replace aspect_ratio / resolution
const sizePair = (min, max) => [
  optNum('width','Custom Width (optional)',min,max,'',1,{ int: true }),
  optNum('height','Custom Height (optional)',min,max,'',1,{ int: true })
];
const sizePairCheck = c => (!c.o.width !== !c.o.height) ? 'Set both Custom Width and Custom Height, or neither.' : null;
const sizePairFinish = input => { if (input.width && input.height) { delete input.aspect_ratio; delete input.resolution; } };

const gptImage26 = (key, name, variant, quality, categories, desc) => ({
  key, name, categories, desc,
  t2i: `gpt-image-2-6/${variant}-text-to-image`,
  i2i: `gpt-image-2-6/${variant}-image-to-image`,
  refField: 'input_urls',
  maxRefs: 16,
  refTypes: JPG_PNG_WEBP,
  maxPrompt: 32000,
  promptRequired: true,
  options: [
    optSelect('aspect_ratio','Aspect Ratio',GPT_RATIOS,'auto'),
    optSelect('resolution','Resolution',['1K','2K','4K'],'1K',{ showIf: c => c.o.output_format !== 'gif' }),
    optSelect('quality','Quality',['low','medium','high','xhigh','max','auto'],quality),
    optSelect('background','Background',['auto','opaque','transparent'],'auto'),
    optSelect('output_format','Output Format',['png','jpeg','webp','gif','svg'],'png'),
    optSelect('complexity','Planning Complexity',['low','medium','high'],'high'),
    optSelect('moderation','Moderation',['auto','low'],'low'),
    optNum('output_compression','Compression 0–100 (jpeg / webp)',0,100,'',1,{ int: true, showIf: c => ['jpeg','webp'].includes(c.o.output_format) }),
    optText('size','GIF Frame Size (e.g. 512x512)','auto',{ showIf: c => c.o.output_format === 'gif' && !refCount(c) }),
    optNum('frame_count','GIF Frame Count (2–16)',2,16,'',1,{ int: true, showIf: c => c.o.output_format === 'gif' }),
    optNum('frame_duration_ms','GIF Frame ms (20–2000)',20,2000,'',10,{ int: true, showIf: c => c.o.output_format === 'gif' }),
    optSelect('svg_model','SVG Writer Model',['gpt-5.6-luna','gpt-6-sol','gpt-5.6-terra'],'gpt-5.6-luna',{ ui: true, showIf: c => c.o.output_format === 'svg' }),
    optText('mask_url','Mask PNG URL (optional)','Paint Mask or paste URL…',{ showIf: c => (refCount(c) > 0 || !!c.o.mask_url) && !['gif','svg'].includes(c.o.output_format) }),
    optText('markup','Markup PNG URL (optional)','Transparent PNG drawn over the first image',{ showIf: c => refCount(c) > 0 && !c.o.mask_url })
  ],
  validate(c) {
    if (c.o.background === 'transparent' && ['jpeg','svg'].includes(c.o.output_format))
      return 'Transparent background needs png, webp or gif output.';
    if (c.o.mask_url && !refCount(c)) return 'A mask needs the image you painted to be attached as the first reference.';
    return null;
  },
  finish(input, c) {
    if (c.o.output_format === 'svg') input.svg = { model: c.o.svg_model || 'gpt-5.6-luna' };
  }
});

const MODELS = [
  // --- NANO BANANA SUITE ---
  {
    key: 'nb3',
    name: 'Nano Banana 3',
    categories: ['generate','character','edit'],
    desc: 'Flagship all-rounder: up to 14 refs, 1K–8K, transparent PNG/WebP, mask edit & video/YouTube reference.',
    t2i: 'nano-banana-3',
    refField: 'image_input',
    maxRefs: 14,
    refTypes: JPG_PNG_WEBP,
    refMaxMB: 50,
    maxPrompt: 20000,
    promptRequired: true,
    options: [
      optSelect('aspect_ratio','Aspect Ratio', c => c.o.mask_url ? ['auto'] : R_NB2, 'auto'),
      optSelect('resolution','Resolution',['1K','2K','4K','8K'],'2K'),
      optSelect('output_format','Output Format',['auto','png','jpeg','jpg','webp'],'png'),
      optSelect('background','Background', c => c.o.mask_url ? ['auto'] : ['auto','opaque','transparent'], 'auto'),
      optText('video_url','Video / YouTube Ref URL (optional)','https://youtube.com/...',{ showIf: c => !c.o.mask_url }),
      optText('mask_url','Mask PNG URL (optional)','Paint Mask or paste URL…',{ showIf: c => (refCount(c) > 0 || !!c.o.mask_url) && !c.o.video_url })
    ],
    validate(c) {
      if (c.o.mask_url && !refCount(c)) return 'A mask needs the image you painted to be attached as the first reference.';
      if (c.o.mask_url && refCount(c) > 13) return 'With a mask, Nano Banana 3 accepts at most 13 reference images.';
      if (c.o.background === 'transparent' && ['jpeg','jpg'].includes(c.o.output_format))
        return 'Transparent background needs png or webp output.';
      return null;
    }
  },
  {
    key: 'nb21',
    name: 'Nano Banana 2.1',
    categories: ['generate','character','edit'],
    desc: 'Upgraded fast generator with 10 refs, 4K output & improved prompt adherence.',
    t2i: 'nano-banana-2-1',
    refField: 'image_input',
    maxRefs: 10,
    refTypes: JPG_PNG_WEBP,
    refMaxMB: 30,
    maxPrompt: 20000,
    promptRequired: true,
    options: [
      optSelect('aspect_ratio','Aspect Ratio',R_NB2,'auto'),
      optSelect('resolution','Resolution',['1K','2K','4K'],'2K'),
      optSelect('output_format','Output Format',['png','jpg'],'png')
    ]
  },
  {
    key: 'nbpro',
    name: 'Nano Banana Pro',
    categories: ['generate','character'],
    desc: 'Reliable character consistency & fine detail up to 4K; max 8 reference images.',
    t2i: 'nano-banana-pro',
    refField: 'image_input',
    maxRefs: 8,
    refTypes: JPG_PNG_WEBP,
    refMaxMB: 30,
    maxPrompt: 20000,
    promptRequired: true,
    options: [
      optSelect('aspect_ratio','Aspect Ratio',R_PRO,'auto'),
      optSelect('resolution','Resolution',['1K','2K','4K'],'2K'),
      optSelect('output_format','Output Format',['png','jpg'],'png')
    ]
  },
  {
    key: 'nb2',
    name: 'Nano Banana 2',
    categories: ['generate'],
    desc: 'Faster, lower-cost drafts with wide aspect ratios (incl. 1:4, 1:8) and up to 10 refs.',
    t2i: 'nano-banana-2',
    refField: 'image_input',
    maxRefs: 10,
    refTypes: JPG_PNG_WEBP,
    refMaxMB: 30,
    maxPrompt: 20000,
    promptRequired: true,
    options: [
      optSelect('aspect_ratio','Aspect Ratio',R_NB2,'auto'),
      optSelect('resolution','Resolution',['1K','2K','4K'],'1K'),
      optSelect('output_format','Output Format',['png','jpg'],'png')
    ]
  },
  {
    key: 'nb2lite',
    name: 'Nano Banana 2 Lite',
    categories: ['generate'],
    desc: 'Lightweight, budget-friendly Nano Banana for quick drafts. Output is always JPEG at one size.',
    t2i: 'nano-banana-2-lite',
    refField: 'image_urls',
    maxRefs: 10,
    refTypes: JPG_PNG_WEBP,
    refMaxMB: 30,
    maxPrompt: 20000,
    promptRequired: true,
    options: [
      optSelect('aspect_ratio','Aspect Ratio',R_NB2,'auto')
    ]
  },
  {
    key: 'nbedit',
    name: 'Nano Banana Edit',
    categories: ['edit'],
    desc: 'Dedicated natural-language image editor; requires at least 1 reference image (max 10).',
    t2i: 'google/nano-banana-edit',
    refField: 'image_urls',
    requireRef: true,
    maxRefs: 10,
    refTypes: JPG_PNG_WEBP,
    refMaxMB: 10,
    maxPrompt: 20000,
    promptRequired: true,
    options: [
      optSelect('aspect_ratio','Aspect Ratio',R_PRO,'auto'),
      optSelect('output_format','Output Format',['png','jpeg'],'png')
    ]
  },

  // --- GPT IMAGE SUITE ---
  gptImage26('gpt26_sunburst','GPT Image 2.6 Sunburst','sunburst','high',['generate','character','edit'],
    'Top prompt/text fidelity: up to 16 refs, 1K–4K, transparent BG, mask edit, GIF & SVG output.'),
  gptImage26('gpt26_flare','GPT Image 2.6 Flare','flare','medium',['generate','edit'],
    'Faster GPT Image 2.6 variant with strong text & layout accuracy; up to 16 refs.'),
  {
    key: 'gpt26_economy',
    name: 'GPT Image 2.6 Economy',
    categories: ['generate','edit'],
    desc: 'Low-cost GPT 2.6 option for quick drafts. 1K only; GIF for text-to-image only.',
    t2i: 'gpt-image-2-6/economy-text-to-image',
    i2i: 'gpt-image-2-6/economy-image-to-image',
    refField: 'input_urls',
    maxRefs: 16,
    refTypes: JPG_PNG_WEBP,
    refMaxMB: 30,
    maxPrompt: 20000,
    promptRequired: true,
    options: [
      optSelect('aspect_ratio','Aspect Ratio',['auto','1:1','16:9','9:16','3:2','2:3','21:9','4:3'],'auto'),
      optSelect('background','Background',['auto','opaque','transparent'],'auto'),
      optSelect('output_format','Output Format', c => refCount(c) ? ['png'] : ['png','gif'], 'png'),
      optSelect('frame_count','GIF Frames',['auto','4','9','16','25','36','64'],'auto',{ showIf: c => c.o.output_format === 'gif' }),
      optNum('frame_duration_ms','GIF Frame ms (20–2000)',20,2000,'',10,{ int: true, showIf: c => c.o.output_format === 'gif' })
    ]
  },
  {
    key: 'gpt2',
    name: 'GPT Image 2',
    categories: ['generate','edit'],
    desc: 'Follows long instructions closely; strong with text; up to 16 refs and 4K.',
    t2i: 'gpt-image-2-text-to-image',
    i2i: 'gpt-image-2-image-to-image',
    refField: 'input_urls',
    maxRefs: 16,
    maxPrompt: 20000,
    promptRequired: true,
    options: [
      // 2K has no 5:4 / 4:5 / 3:1 / 1:3 / 9:21, 4K has no 3:1 / 1:3 / 9:21
      optSelect('aspect_ratio','Aspect Ratio', c => {
        const not = c.o.resolution === '2K' ? ['5:4','4:5','3:1','1:3','9:21'] : c.o.resolution === '4K' ? ['3:1','1:3','9:21'] : [];
        return GPT_RATIOS.filter(r => !not.includes(r));
      }, 'auto'),
      optSelect('resolution','Resolution',['1K','2K','4K'],'2K'),
      optSelect('background','Background (1K only)',['auto','opaque','transparent'],'auto',{ showIf: c => c.o.resolution === '1K' })
    ]
  },

  // --- SEEDREAM SUITE ---
  {
    key: 'seedream55',
    name: 'Seedream 5.5',
    categories: ['generate','character','edit'],
    desc: 'Latest Seedream: stable multi-turn edits, rich lighting, 1K–3K & native transparent PNG.',
    t2i: 'seedream/5-5-text-to-image',
    i2i: 'seedream/5-5-image-to-image',
    refField: 'image_urls',
    maxRefs: 10,
    refTypes: JPG_PNG_WEBP,
    refMaxMB: 10,
    minPrompt: 5,
    maxPrompt: 5000,
    promptRequired: true,
    options: [
      // "auto" exists for image input only, and not at 3K
      optSelect('aspect_ratio','Aspect Ratio', c => refCount(c) && c.o.size !== '3K' ? ['auto', ...SD_RATIOS] : SD_RATIOS, '1:1'),
      optSelect('size','Resolution',['1K','1.5K','2K','3K'],'2K'),
      optSelect('output_format','Output Format',['png','jpeg'],'png'),
      optSelect('background','Background', c => c.o.output_format === 'png' ? ['auto','opaque','transparent'] : ['auto','opaque'], 'auto'),
      NSFW()
    ]
  },
  {
    key: 'seedream5pro',
    name: 'Seedream 5 Pro',
    categories: ['generate','edit'],
    desc: 'Polished artwork & dramatic lighting; basic (1K) or high (2K) quality, up to 10 refs.',
    t2i: 'seedream/5-pro-text-to-image',
    i2i: 'seedream/5-pro-image-to-image',
    refField: 'image_urls',
    maxRefs: 10,
    refTypes: JPG_PNG_WEBP,
    refMaxMB: 30,
    minPrompt: 4,
    maxPrompt: 5000,
    promptRequired: true,
    options: [
      optSelect('aspect_ratio','Aspect Ratio',SD_RATIOS,'1:1'),
      optSelect('quality','Quality',['basic','high'],'high'),
      optSelect('output_format','Output Format',['png','jpeg'],'png'),
      NSFW()
    ]
  },
  {
    key: 'seedream5flash',
    name: 'Seedream 5.0 Flash',
    categories: ['generate','edit'],
    desc: 'Faster, lower-cost Seedream for rapid exploration; 1K–2K, up to 10 refs.',
    t2i: 'seedream/5-flash-text-to-image',
    i2i: 'seedream/5-flash-image-to-image',
    refField: 'image_urls',
    maxRefs: 10,
    refTypes: JPG_PNG_WEBP,
    refMaxMB: 30,
    minPrompt: 4,
    maxPrompt: 5000,
    promptRequired: true,
    options: [
      optSelect('aspect_ratio','Aspect Ratio',SD_RATIOS,'1:1'),
      optSelect('size','Resolution',['1K','1.5K','2K'],'1K'),
      optSelect('output_format','Output Format',['png','jpeg'],'png'),
      NSFW()
    ]
  },

  // --- FLUX SUITE ---
  {
    key: 'flux3klein',
    name: 'FLUX 3 Klein',
    categories: ['generate','edit'],
    desc: 'Next-gen FLUX: sharp realism, clean textures & instruction edits; 1K–4K, up to 4 images per run.',
    t2i: 'flux-3/klein-text-to-image',
    i2i: 'flux-3/klein-edit-image',
    refField: 'image_urls',
    maxRefs: 10,
    refTypes: JPG_PNG_WEBP,
    refMaxMB: 30,
    maxPrompt: 5000,
    promptRequired: true,
    options: [
      optSelect('aspect_ratio','Aspect Ratio', autoWithRefs(FLUX3_RATIOS), autoDefault('1:1')),
      optSelect('resolution','Resolution',['1K','2K','4K'],'2K'),
      optSelect('output_format','Output Format',['png','jpeg','webp'],'png'),
      optNum('num_images','Images per run (1–4)',1,4,1,1,{ int: true }),
      optNum('seed','Seed (optional)',0,2147483647,'',1,{ int: true }),
      optCheck('enhance_prompt','Enhance Prompt',true),
      NSFW(),
      ...sizePair(256,4096)
    ],
    validate: sizePairCheck,
    finish: sizePairFinish
  },
  {
    key: 'flux2pro',
    name: 'Flux-2 Pro',
    categories: ['generate','edit'],
    desc: 'Crisp photorealistic textures & clean edits; 1K or 2K, up to 8 refs.',
    t2i: 'flux-2/pro-text-to-image',
    i2i: 'flux-2/pro-image-to-image',
    refField: 'input_urls',
    maxRefs: 8,
    refTypes: JPG_PNG_WEBP,
    refMaxMB: 10,
    minPrompt: 3,
    maxPrompt: 5000,
    promptRequired: true,
    options: [
      optSelect('aspect_ratio','Aspect Ratio', autoWithRefs(FLUX2_RATIOS), autoDefault('1:1')),
      optSelect('resolution','Resolution',['1K','2K'],'1K'),
      NSFW()
    ]
  },

  // --- IDEOGRAM SUITE ---
  {
    key: 'ideo_char',
    name: 'Ideogram Character',
    categories: ['character'],
    desc: 'Consistent character identity across poses/scenes from exactly 1 reference image.',
    t2i: 'ideogram/character',
    refField: 'reference_image_urls',
    requireRef: true,
    maxRefs: 1,
    refTypes: JPG_PNG_WEBP,
    refMaxMB: 10,
    maxPrompt: 5000,
    promptRequired: true,
    options: [
      optSelect('rendering_speed','Rendering Speed',['TURBO','BALANCED','QUALITY'],'BALANCED'),
      optSelect('style','Style',['AUTO','REALISTIC','FICTION'],'AUTO'),
      optSelect('image_size','Image Size',['square','square_hd','portrait_4_3','portrait_16_9','landscape_4_3','landscape_16_9'],'square_hd'),
      optSelect('num_images','Images per run',['1','2','3','4'],'1'),
      optCheck('expand_prompt','Magic Prompt (expand)',true),
      optNum('seed','Seed (optional)',0,2147483647,'',1,{ int: true }),
      optText('negative_prompt','Negative Prompt (optional)','blurry, deformed hands, extra limbs')
    ]
  },
  {
    key: 'ideo_v3',
    name: 'Ideogram V3 (Gen / Remix)',
    categories: ['generate','edit'],
    desc: 'Top-tier typography, posters & graphic design; switches to Remix when a reference is attached.',
    t2i: 'ideogram/v3-text-to-image',
    i2i: 'ideogram/v3-remix',
    refField: 'image_url',
    singleRef: true,
    maxRefs: 1,
    refTypes: JPG_PNG_WEBP,
    refMaxMB: 10,
    maxPrompt: 5000,
    promptRequired: true,
    options: [
      optSelect('rendering_speed','Rendering Speed',['TURBO','BALANCED','QUALITY'],'BALANCED'),
      optSelect('style','Style',['AUTO','GENERAL','REALISTIC','DESIGN'],'AUTO'),
      optSelect('image_size','Image Size',['square','square_hd','portrait_4_3','portrait_16_9','landscape_4_3','landscape_16_9'],'square_hd'),
      optCheck('expand_prompt','Magic Prompt (expand)',true),
      optNum('seed','Seed (optional)',0,2147483647,'',1,{ int: true }),
      optText('negative_prompt','Negative Prompt (optional)','low quality, watermark'),
      optSelect('num_images','Remix: Images per run',['1','2','3','4'],'1',{ showIf: c => refCount(c) > 0 }),
      optNum('strength','Remix: Strength (0.01–1)',0.01,1,'',0.01,{ num: true, showIf: c => refCount(c) > 0 })
    ]
  },
  {
    key: 'ideo_46',
    name: 'Ideogram 4.6 Dev',
    categories: ['generate','edit'],
    desc: 'Sharp typography & layouts. With images attached: edits the 1st image, using up to 4 more as references.',
    t2i: 'ideogram/v4-6-dev-text-to-image',
    i2i: 'ideogram/v4-6-dev-edit',
    refField: 'image_url',
    maxRefs: 5,
    refTypes: JPG_PNG_WEBP,
    refMaxMB: 30,
    maxPrompt: 5000,
    promptRequired: true,
    options: [
      optSelect('image_size','Image Size', c => ['auto','square_hd','square','portrait_4_3','portrait_16_9','landscape_4_3','landscape_16_9'], 'auto'),
      optCheck('enable_prompt_expansion','Expand Prompt',true,{ showIf: c => !refCount(c) }),
      optNum('seed','Seed (optional)',0,2147483647,'',1,{ int: true })
    ],
    finish(input, c, urls) {
      if (!urls.length) return;
      input.image_url = urls[0];
      if (urls.length > 1) input.reference_image_urls = urls.slice(1);
    }
  },

  // --- OTHER GENERAL & EDIT MODELS ---
  {
    key: 'zimage',
    name: 'Z-Image',
    categories: ['generate'],
    desc: 'Ultra-fast, lowest-cost idea testing; text-only (no refs, 1,000-char limit).',
    t2i: 'z-image',
    refField: null,
    maxRefs: 0,
    maxPrompt: 1000,
    promptRequired: true,
    options: [
      optSelect('aspect_ratio','Aspect Ratio',['1:1','4:3','3:4','16:9','9:16'],'1:1'),
      NSFW()
    ]
  },
  {
    key: 'qwen21',
    name: 'Qwen 2.1 Image',
    categories: ['generate','edit'],
    desc: 'Strong multilingual text rendering; edits up to 10 images, with mask support.',
    t2i: 'qwen2-1/text-to-image',
    i2i: 'qwen2-1/image-to-image',
    refField: 'image_urls',
    maxRefs: 10,
    refTypes: JPG_PNG_WEBP,
    refMaxMB: 30,
    maxPrompt: 5000,
    promptRequired: true,
    options: [
      optSelect('aspect_ratio','Aspect Ratio', autoWithRefs(FLUX3_RATIOS), autoDefault('1:1')),
      optSelect('resolution','Resolution',['1K','2K'],'1K'),
      optSelect('background','Background',['opaque','transparent'],'opaque'),
      optSelect('output_format','Output Format', c => c.o.background === 'transparent' ? ['png','webp'] : ['png','webp','jpeg'], 'png'),
      optCheck('enhance_prompt','Enhance Prompt',true),
      optNum('seed','Seed (optional)',0,2147483647,'',1,{ int: true }),
      optCheck('nsfw_checker','NSFW Checker',false),
      optText('mask_url','Mask PNG URL (optional)','Paint Mask or paste URL…',{ showIf: c => refCount(c) > 0 || !!c.o.mask_url })
    ],
    validate(c) {
      if (c.o.mask_url && refCount(c) !== 1) return 'A Qwen mask needs exactly 1 reference image (the one you painted).';
      if (c.o.mask_url && c.o.background === 'transparent') return 'A mask cannot be combined with a transparent background.';
      return null;
    }
  },
  {
    key: 'minimax_h3',
    name: 'MiniMax H3 Image',
    categories: ['generate','edit'],
    desc: 'Stylized, cinematic artwork at 1K–4K; edits up to 16 images (<Picture 1>, <Picture 2>…).',
    t2i: 'minimax-h3/text-to-image',
    i2i: 'minimax-h3/image-edit',
    refField: 'image_urls',
    maxRefs: 16,
    refMaxMB: 20,
    maxPrompt: 5000,
    promptRequired: true,
    options: [
      optSelect('aspect_ratio','Aspect Ratio',H3_RATIOS,'1:1'),
      optSelect('resolution','Resolution',['1K','2K','4K'],'2K'),
      optSelect('output_format','Output Format',['png','jpeg'],'png'),
      optCheck('expand_prompt','Expand Prompt',true),
      optNum('seed','Seed (optional)',0,2147483647,'',1,{ int: true }),
      ...sizePair(1,8192)
    ],
    validate: sizePairCheck,
    finish: sizePairFinish
  },
  {
    key: 'kling40',
    name: 'Kling 4.0 Image',
    categories: ['generate','edit'],
    desc: 'Cinematic stills at 2K–8K; up to 10 refs (@image_1…), single images or a coherent series.',
    t2i: 'kling-4-0/image',
    refField: 'image_urls',
    maxRefs: 10,
    refTypes: JPG_PNG,
    refMaxMB: 20,
    maxPrompt: 20000,
    promptRequired: true,
    options: [
      optSelect('aspect_ratio','Aspect Ratio',['auto','9:16','2:3','3:4','1:1','4:3','3:2','16:9','21:9'],'16:9'),
      optSelect('resolution','Resolution',['2k','4k','8k'],'2k'),
      optSelect('mode','Mode',['default','series'],'default'),
      optNum('count','Images (default: 1–9 · series: 2–10)',1,10,1,1,{ int: true })
    ],
    subjects: {
      field: 'elements', max: 10, tag: true, descMax: 100, imageTypes: JPG_PNG, imageMB: 20,
      check: (list, voices, n) => n.refs + list.length > 10 ? `Reference images and elements together: at most 10 (now ${n.refs + list.length}).` : null,
      toApi: klingElement
    },
    validate(c) {
      const n = Number(c.o.count || 1);
      if (c.o.mode === 'series' && n < 2) return 'Series mode needs 2–10 images.';
      if (c.o.mode === 'default' && n > 9) return 'Default mode allows at most 9 images.';
      return null;
    }
  },
  {
    key: 'kling40_long',
    name: 'Kling 4.0 Long Image',
    categories: ['generate'],
    desc: 'Long product-detail page (1–3 product images) or web page design (1st image = style, 2nd = subject).',
    t2i: 'kling-4-0/long-image',
    refField: 'image_urls',
    maxRefs: 3,
    refTypes: JPG_PNG,
    refMaxMB: 20,
    maxPrompt: 20000,
    promptRequired: true,
    options: [
      optSelect('skill','Page Type',['ecommerce','webpage'],'ecommerce'),
      optSelect('length','Page Length',['short','medium','long'],'medium',{ showIf: c => c.o.skill === 'ecommerce' }),
      optSelect('resolution','Resolution',['1k','2k'],'2k')
    ],
    validate(c) {
      if (c.o.skill === 'ecommerce' && !refCount(c)) return 'Product page mode needs 1–3 product images.';
      if (c.o.skill === 'webpage' && refCount(c) > 2) return 'Web page mode takes at most 2 images (1st = style, 2nd = subject).';
      return null;
    },
    finish(input, c, urls) {
      if (input.skill !== 'webpage') return;
      delete input.image_urls;
      if (urls[0]) input.style_image = urls[0];
      if (urls[1]) input.subject_image = urls[1];
    }
  },

  // --- UPSCALE & REMOVE BG ---
  {
    key: 'nb3_upscale',
    name: 'Nano Banana 3 Upscale',
    categories: ['upscale'],
    desc: 'Promptless detail-preserving upscale to 2K, 4K, or 8K; attach 1 PNG/JPEG image.',
    t2i: 'nano-banana-3-upscale',
    refField: 'image_url',
    singleRef: true,
    requireRef: true,
    maxRefs: 1,
    refTypes: JPG_PNG,
    refMaxMB: 50,
    maxPrompt: 0,
    promptRequired: false,
    noPrompt: true,
    options: [
      optSelect('resolution','Target Resolution',['2K','4K','8K'],'4K'),
      optSelect('output_format','Output Format',['auto','png','jpeg','webp'],'png')
    ]
  },
  {
    key: 'topaz_upscale',
    name: 'Topaz Upscale',
    categories: ['upscale'],
    desc: 'Crisp photo & illustration upscaling (1x / 2x / 4x); attach 1 image up to 10 MB.',
    t2i: 'topaz/image-upscale',
    refField: 'image_url',
    singleRef: true,
    requireRef: true,
    maxRefs: 1,
    refTypes: JPG_PNG_WEBP,
    refMaxMB: 10,
    maxPrompt: 0,
    promptRequired: false,
    noPrompt: true,
    options: [
      optSelect('upscale_factor','Upscale Factor',['1','2','4'],'2')
    ]
  },
  {
    key: 'kie_upscale',
    name: 'Kie Image Upscale',
    categories: ['upscale'],
    desc: 'Fast, low-cost general upscaler (1x / 2x / 4x / 8x); attach 1 image up to 20 MB.',
    t2i: 'kie/image-upscale',
    refField: 'image_url',
    singleRef: true,
    requireRef: true,
    maxRefs: 1,
    refMaxMB: 20,
    maxPrompt: 0,
    promptRequired: false,
    noPrompt: true,
    options: [
      optSelect('upscale_factor','Upscale Factor',['1','2','4','8'],'2')
    ]
  },
  {
    key: 'recraft_rmbg',
    name: 'Recraft Remove Background',
    categories: ['upscale'],
    desc: 'Clean transparent PNG cutout; attach 1 image (max 5 MB, 4096 px).',
    t2i: 'recraft/remove-background',
    refField: 'image',
    singleRef: true,
    requireRef: true,
    maxRefs: 1,
    refTypes: JPG_PNG_WEBP,
    refMaxMB: 5,
    maxPrompt: 0,
    promptRequired: false,
    noPrompt: true,
    options: []
  },

  // --- LAYERS & SEGMENT ---
  {
    key: 'nb3_layers',
    name: 'Nano Banana 3 Layer Decomposition',
    categories: ['layers'],
    desc: 'Splits 1 image into background + 3–6 transparent PNG layers. Prompt (optional) says what to separate.',
    t2i: 'nano-banana-3-layer-decomposition',
    refField: 'image_url',
    singleRef: true,
    requireRef: true,
    maxRefs: 1,
    refTypes: JPG_PNG,
    refMaxMB: 50,
    maxPrompt: 2000,
    promptRequired: false,
    options: [
      optSelect('num_layers','Number of Layers',['auto','3','4','5','6'],'4',{ ui: true, showIf: c => !c.o.layer_prompts }),
      optSelect('resolution','Resolution',['1K','2K','4K','8K'],'1K'),
      optSelect('aspect_ratio','Aspect Ratio',R_NB2,'auto'),
      optText('layer_prompts','Describe each layer (optional: 3–6 lines, first line = background)','the plain background\nthe woman\nthe title text',{ multiline: true })
    ],
    validate(c) {
      if (!c.o.layer_prompts) return null;
      const lines = layerLines(c.o.layer_prompts);
      if (lines.length < 3 || lines.length > 6) return `Layer descriptions: write 3 to 6 lines, or leave it empty (now ${lines.length}).`;
      return lines.some(x => x.length > 500) ? 'Each layer description can be at most 500 characters.' : null;
    },
    finish(input, c) {
      if (input.layer_prompts) input.layer_prompts = layerLines(input.layer_prompts);
      else if (c.o.num_layers && c.o.num_layers !== 'auto') input.num_layers = Number(c.o.num_layers);
    }
  },
  {
    key: 'nb3_segment',
    name: 'Nano Banana 3 Segment',
    categories: ['layers'],
    desc: 'Cuts named objects out of 1 image. Type what to cut out, separated by commas (up to 6).',
    t2i: 'nano-banana-3-segment',
    refField: 'image_url',
    singleRef: true,
    requireRef: true,
    maxRefs: 1,
    refTypes: JPG_PNG,
    refMaxMB: 50,
    maxPrompt: 1200,
    promptRequired: false,
    promptLabel: 'Objects to cut out (comma separated, max 6)',
    options: [
      optSelect('placement','Placement',['original','centered'],'original'),
      optSelect('resolution','Resolution',['1K','2K','4K','8K'],'1K'),
      optText('note','Extra instructions (optional, max 500)','e.g. leave out the reflection',{ ui: true }),
      optText('marked_image_url','Marked copy URL (optional)','Copy of the image with the object marked')
    ],
    validate(c) {
      const items = splitObjects(c.prompt);
      if (!items.length && !c.o.marked_image_url) return 'Type what to cut out (e.g. "the dog, red chair"), or give a marked image URL.';
      if (items.length > 6) return 'At most 6 objects.';
      if (items.some(s => s.length > 200)) return 'Each object name can be at most 200 characters.';
      if ((c.o.note || '').length > 500) return 'Extra instructions can be at most 500 characters.';
      return null;
    },
    finish(input, c) {
      delete input.prompt;
      const items = splitObjects(c.prompt);
      if (items.length) input.objects = items;
      if (c.o.note) input.prompt = c.o.note;
    }
  },
  {
    key: 'seedream55_layers',
    name: 'Seedream 5.5 Layer Decomposition',
    categories: ['layers'],
    desc: 'High-granularity layer split (up to 100 images) with optional text recognition.',
    t2i: 'seedream/5-5-layer-decomposition',
    refField: 'image_url',
    singleRef: true,
    requireRef: true,
    maxRefs: 1,
    refTypes: JPG_PNG_WEBP,
    refMaxMB: 10,
    maxPrompt: 2000,
    promptRequired: false,
    options: [
      optNum('max_images','Max output images, incl. base (2–100)',2,100,6,1,{ int: true }),
      optSelect('size','Resolution',['auto','1K','1.5K','2K'],'auto'),
      optSelect('output_format','Base Image Format',['png','jpeg'],'png'),
      optCheck('text_recognition','Text Recognition',false),
      NSFW()
    ]
  },
  {
    key: 'seedream5pro_layers',
    name: 'Seedream 5 Pro Layer Decomposition',
    categories: ['layers'],
    desc: 'Splits 1 image into editable transparent PNG layers. Prompt (optional) says what to separate.',
    t2i: 'seedream/5-pro-layer-decomposition',
    refField: 'image_url',
    singleRef: true,
    requireRef: true,
    maxRefs: 1,
    refTypes: JPG_PNG,
    refMaxMB: 30,
    maxPrompt: 5000,
    promptRequired: false,
    options: [
      optSelect('size','Resolution',['auto','1K','1.5K','2K'],'auto'),
      optSelect('output_format','Base Image Format',['png','jpeg'],'png')
    ]
  }
];

function layerLines(text) {
  return String(text || '').split('\n').map(x => x.trim()).filter(Boolean);
}
function splitObjects(text) {
  return String(text || '').split(/[,\n]/).map(s => s.trim()).filter(Boolean);
}

