// Builds the request of every image, video and audio model, for every option value and attachment, and
//   1. reports requests that crash, hold undefined / NaN / empty values, or can never pass the model's own rules
//   2. compares them with requests.json, so a change shows exactly which models now send something else.
// After an intended change: node model-check.mjs --update
// This does not ask Kie whether a request is valid; it only shows what the app sends.
import vm from 'node:vm';
import path from 'node:path';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { TOOLS, ROOT, read, report } from './load.mjs';

const SAVED = path.join(TOOLS, 'requests.json');
const part = (file, from, to) => {
  const text = read(file), start = text.indexOf(from), end = to ? text.indexOf(to) : text.length;
  if (start < 0 || end < 0) throw new Error(`${file}: the marker "${start < 0 ? from : to}" is missing`);
  return text.slice(start, end);
};
// the catalogs and the engine must work without a page, so they run here on their own
const site = vm.createContext({});
vm.runInContext(part('js/02-image-models.js', 'const CATEGORIES = ['), site, { filename: '02-image-models.js' });
vm.runInContext(part('js/11-video-models.js', 'const VIDEO_CATEGORIES'), site, { filename: '11-video-models.js' });
vm.runInContext(part('js/12-model-engine.js', 'const pick', '/* ===== END MODEL ENGINE'), site, { filename: '12-model-engine.js' });
const E = vm.runInContext('({ CATEGORIES, MODELS, VIDEO_CATEGORIES, VIDEO_MODELS, resolveImage, resolveVideo, buildImageRequest, buildVideoRequest, imageWarnings, videoWarnings, subjectsOn, pick })', site);

const problems = [], now = { image: {}, video: {} };
let requests = 0;
const PROMPT = 'A calm lake at sunrise, slow camera move. She says "Good morning."';   // Seed Audio wants spoken words in quotes
const shots = [{ duration: 3, prompt: 'Shot one, a wide view.' }, { duration: 3, prompt: 'Shot two, a close view.' }];
const elements = () => ['Asha', 'Ravi'].map(name => ({ name, desc: 'a person', tag: 'character', images: [`https://f/${name}1.png`, `https://f/${name}2.png`], video: '', audio: '', start: '', end: '' }));

const badValue = (v, where = '') => {
  if (v === undefined || (typeof v === 'number' && !Number.isFinite(v)) || v === '' || (typeof v === 'string' && /undefined|\[object/.test(v))) return where || 'the request';
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { const b = badValue(x, where ? `${where}.${k}` : k); if (b) return b; }
  return '';
};
const difference = (from, to) => {
  const out = {};
  for (const k of new Set([...Object.keys(from.input), ...Object.keys(to.input)]))
    if (JSON.stringify(from.input[k]) !== JSON.stringify(to.input[k])) out[k] = k in to.input ? to.input[k] : null;
  if (from.model !== to.model) out['(model)'] = to.model;
  return out;
};
const tries = (opt, values) => opt.type === 'select' ? values : opt.type === 'checkbox' ? [true, false]
  : opt.type === 'number' ? [...new Set([opt.min, opt.max])] : ['https://f/value.png'];

function checkModel(kind, m, states, resolve, build, warnings) {
  const saved = now[kind][m.key] = {};
  let usable = false;
  for (const [stateName, state] of Object.entries(states)) {
    const make = (chosen, label) => {
      const args = { ...state, chosen };
      try {
        const body = JSON.parse(JSON.stringify(build(m, args), (k, v) => v === undefined ? 'undefined' : Number.isNaN(v) ? 'undefined NaN' : v));
        requests++;
        const blocked = warnings(m, args).some(w => !w.startsWith('Note:'));
        if (!blocked) usable = true;
        const bad = badValue(body);
        if (bad && !blocked) problems.push(`${kind} ${m.key} [${label}]: ${bad} is empty or undefined`);
        if (!body.model) problems.push(`${kind} ${m.key} [${label}]: no model id`);
        return { body, blocked };
      } catch (e) { problems.push(`${kind} ${m.key} [${label}] crashes: ${e.message}`); return null; }
    };
    const base = make({}, stateName);
    if (!base) continue;
    saved[stateName] = { ...(base.blocked && { blocked: true }), ...base.body };
    const seen = new Set();
    for (const { opt, values, on } of resolve(m, {}, state).view) {
      const list = tries(opt, values || []);
      if (opt.type === 'select' && (!list.length || new Set(list.map(String)).size !== list.length)) problems.push(`${kind} ${m.key}: "${opt.label}" has no choices, or the same one twice`);
      if (seen.has(opt.k)) problems.push(`${kind} ${m.key}: two options are called ${opt.k}`);
      seen.add(opt.k);
      if (!on) continue;
      for (const v of list) {
        const got = make({ [opt.k]: v }, `${stateName}, ${opt.k}=${v}`);
        if (!got) continue;
        const d = difference(base.body, got.body);
        if (Object.keys(d).length || got.blocked !== base.blocked) (saved[stateName].options ||= {})[`${opt.k}=${v}`] = got.blocked ? 'blocked' : d;
      }
    }
  }
  if (!usable) problems.push(`${kind} ${m.key}: no combination passes the model's own rules, so Generate can never run`);
}

const links = (name, n) => Array.from({ length: n }, (_, i) => `https://f/${name}${i + 1}`);
for (const m of E.MODELS) {
  const states = {};
  for (const n of new Set([0, 1, m.singleRef ? 1 : m.maxRefs || 0])) states[`${n} pictures`] = { urls: links('ref', n), refTotal: n, prompt: PROMPT, subjects: [] };
  if (m.subjects) states.elements = { urls: [], refTotal: 0, prompt: PROMPT + ' @Asha and @Ravi walk.', subjects: elements() };
  checkModel('image', m, states, (m, chosen, s) => E.resolveImage(m, chosen, s.refTotal), E.buildImageRequest, E.imageWarnings);
}
for (const m of E.VIDEO_MODELS) {
  const states = {};
  const inputs = m.options.find(o => o.k === 'input_mode');
  const base = { prompt: PROMPT, shots, taskId: m.needsTaskId ? 'task-1' : '', times: {}, subjects: [], voices: [], omni: { voices: [], characters: [] } };
  const bagOf = pairs => Object.fromEntries(m.slots.map(s => [s.id, links(s.id, pairs[s.id] || 0)]));
  states.nothing = { ...base, bag: bagOf({}) };
  for (const s of m.slots) states[s.id] = { ...base, bag: bagOf({ [s.id]: 1 }) };
  if (m.slots.length > 1) states['one of each'] = { ...base, bag: bagOf(Object.fromEntries(m.slots.map(s => [s.id, 1]))) };
  if (m.slots.some(s => s.max > 1)) states.full = { ...base, bag: bagOf(Object.fromEntries(m.slots.map(s => [s.id, s.max]))) };
  if (m.subjects) states.elements = { ...base, prompt: PROMPT + ' @Asha and @Ravi walk.', subjects: elements(), bag: bagOf({ firstFrame: 1 }) };
  for (const s of Object.values(states)) s.times = { keyframes: s.bag.keyframes?.map((_, i) => i * 2) };
  // with an Input Type switch, each side is checked on its own
  const pick = inputs ? E.pick(inputs.values, { o: {}, n: {} }) : [''];
  const all = {};
  for (const mode of pick) for (const [name, s] of Object.entries(states)) all[mode ? `${mode}: ${name}` : name] = { ...s, mode };
  const withMode = (chosen, s) => s.mode ? { input_mode: s.mode, ...chosen } : chosen;
  checkModel('video', m, all,
    (m, chosen, s) => E.resolveVideo(m, withMode(chosen, s), s.bag, { subjects: s.subjects.length }),
    (m, a) => E.buildVideoRequest(m, { ...a, chosen: withMode(a.chosen, a) }).body,
    (m, a) => E.videoWarnings(m, { ...a, chosen: withMode(a.chosen, a) }));
}
for (const [kind, list, cats] of [['image', E.MODELS, E.CATEGORIES], ['video', E.VIDEO_MODELS, E.VIDEO_CATEGORIES]]) {
  const keys = list.map(m => m.key);
  for (const k of new Set(keys.filter((k, i) => keys.indexOf(k) !== i))) problems.push(`${kind}: two models have the key ${k}`);
  for (const m of list) for (const c of m.categories) if (!cats.some(x => x.id === c)) problems.push(`${kind} ${m.key}: unknown category ${c}`);
}

/* ---------- compare with the saved requests ---------- */
let compared = 'requests.json was written.';
if (existsSync(SAVED) && !process.argv.includes('--update')) {
  const old = JSON.parse(readFileSync(SAVED, 'utf8'));
  const changes = [];
  const walk = (a, b, where) => {
    if (JSON.stringify(a) === JSON.stringify(b)) return;
    const deep = x => x && typeof x === 'object' && !Array.isArray(x);
    if (deep(a) && deep(b)) for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) walk(a[k], b[k], [...where, k]);
    else changes.push(`${where.join(' > ')}: ${JSON.stringify(a)?.slice(0, 90) ?? '(not there)'} -> ${JSON.stringify(b)?.slice(0, 90) ?? '(gone)'}`);
  };
  walk(old, now, []);
  const models = new Set(changes.map(c => c.split(' > ').slice(0, 2).join(' ')));
  if (changes.length) {
    problems.push(`${changes.length} difference(s) from requests.json, in: ${[...models].join(', ')}`);
    for (const c of changes.slice(0, 25)) problems.push('  ' + c);
    if (changes.length > 25) problems.push(`  … and ${changes.length - 25} more`);
    problems.push('  If this is what you wanted: node model-check.mjs --update');
  }
  compared = changes.length ? 'The requests changed.' : 'Every request is the same as in requests.json.';
} else writeFileSync(SAVED, JSON.stringify(now, null, 1) + '\n');

report(problems, `Checked ${ROOT}: ${E.MODELS.length} image and ${E.VIDEO_MODELS.length} video/audio models, ${requests} requests. ${compared}`);
