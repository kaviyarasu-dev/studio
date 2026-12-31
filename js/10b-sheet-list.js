'use strict';
/* =========================
   MANY CHARACTERS: a list of characters, and one press for all their pictures.
   The list is kept in localStorage, because it has to be written before a request leaves.
   Every picture has a tag, list/row/pose/try, that goes with its task into history. Whether it is
   made, waiting or not known is read from there, so "Continue" only sends what was never sent.
   The screen is in 10c.
   ========================= */
const SHEET_KEY = 'kie_sheet_list';
const SHEET_LOCK = 'kie-sheet';      // held by the tab that makes the pictures
const SHEET_MAX_ROWS = 30;
const SHEET_MAX_POSES = 10;
const SHEET_AT_ONCE = 6;             // tasks
const SHEET_GAP_MS = 600;            // Kie takes 20 requests in 10 seconds
const SHEET_PAUSE_CODES = [401, 402, 403, 429, 433, 455];   // key, credits, limits, maintenance: the next one would be refused too
const SHEET_POSES = [
  { id: 'front', name: 'Front', text: 'Character reference picture, front view, head and shoulders, neutral face, looking at the camera. Plain light grey background, soft even light. No text.' },
  { id: 'side', name: 'Three-quarter', text: 'The same character, three-quarter view turned to their left, waist up, same clothes and hair. Plain light grey background, soft even light. No text.' },
  { id: 'full', name: 'Full body', text: 'The same character, full body, standing, arms relaxed, same clothes and hair. Plain light grey background, soft even light. No text.' }
];

const sheetNewRow = given => ({ id: uid('row'), name: '', notes: '', photos: [], charId: '', approved: false, pics: {}, ...given });
const sheetNew = given => ({
  id: uid('sheet'), running: false, why: '', stopAfterFirst: false,
  poses: SHEET_POSES.map(p => ({ ...p, on: true })),
  settings: null,   // a copy of the composer, taken at the first press
  rows: [sheetNewRow()], ...given
});

function sheetLoad() {
  try {
    const saved = JSON.parse(localStorage.getItem(SHEET_KEY));
    if (saved?.id && Array.isArray(saved.rows) && Array.isArray(saved.poses)) return saved;
  } catch {}
  return sheetNew();
}
// true when it is really written
function sheetSave() {
  const text = JSON.stringify(sheet);
  try {
    localStorage.setItem(SHEET_KEY, text);
    return localStorage.getItem(SHEET_KEY) === text;
  } catch { return false; }
}

let sheet = sheetLoad();
let sheetRunner = null;       // { stop, scope, … } while this tab makes the pictures
let sheetElsewhere = false;   // another tab is making them
let sheetWatching = false;

const sheetOn = () => state.mode === 'character' && state.charMany;
const sheetBusy = () => !!sheetRunner || sheetElsewhere;
const sheetRow = id => sheet.rows.find(r => r.id === id);
const sheetUsed = row => !!(row.name.trim() || row.notes.trim() || row.photos.length);
const sheetUsedRows = () => sheet.rows.filter(sheetUsed);
const sheetPoses = () => sheet.poses.filter(p => p.on);
// A row with `film` (31) is a picture for a film card, not a character: it has one picture of its own
// (`poses`), its notes are the whole text of it, and its references are its photos.
const sheetPosesOf = row => row.poses || sheetPoses();
const sheetFirst = row => sheetPosesOf(row)[0];   // its picture sets the face
const sheetSame = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const sheetTag = (row, pose, tries) => `${sheet.id}/${row.id}/${pose.id}/${tries}`;
const sheetFiles = () => [...sheet.rows.flatMap(r => r.photos), ...(sheet.settings ? [...sheet.settings.refs, ...subjectFiles(sheet.settings.subjects)] : [])];

/* ---------- what the pictures are made with ---------- */
// the composer as it is now, without what belongs to one single picture (mask, markup)
function sheetComposer() {
  const chosen = { ...chosenOf() };
  for (const k of DRAFT_FILE_OPTIONS) delete chosen[k];
  return {
    modelKey: getModel().key, category: state.category, chosen,
    prompt: $('prompt').value.trim(), variations: Number($('varCount').value) || 1,
    customId: $('customId').value.trim(), customRefField: $('customRefField').value.trim(), extraJson: $('extra').value.trim(),
    refs: state.refs.map(r => ({ ...r })), subjects: imageSubjects().map(s => ({ ...s, images: s.images.map(i => ({ ...i })) }))
  };
}
const sheetSettings = () => sheet.settings || sheetComposer();
const sheetModel = s => MODELS.find(m => m.key === s.modelKey);
const sheetSorted = o => Object.entries(o).sort(([a], [b]) => a < b ? -1 : 1);

// two sets of settings are the same when they make the same request
const sheetSettingsKey = s => JSON.stringify([
  s.modelKey, sheetSorted(resolveImage(sheetModel(s) || MODELS[0], s.chosen, 1).shown), s.prompt, s.variations, s.customId, s.customRefField, s.extraJson,
  s.refs.map(itemKey), s.subjects.map(x => [x.name, x.desc, x.tag, x.images.map(itemKey)])
]);

const sheetPlan = (s, m) => ({
  model: m, modelName: m.name, category: s.category, mode: 'character', chosen: s.chosen,
  extra: parseExtra(s.extraJson), extraJson: s.extraJson, customId: s.customId, customRefField: s.customRefField, endPrompt: ''
});

/* ---------- one row ---------- */
const sheetChar = row => row.film ? null : state.chars.find(c => c.id === row.charId) || (row.name.trim() && state.chars.find(c => sheetSame(c.name, row.name))) || null;

// what the character had before this list made pictures, and what was added in the row
function sheetPhotos(row) {
  const mine = `${sheet.id}/${row.id}/`;
  const out = (sheetChar(row)?.refs || []).filter(r => !r.sheet?.startsWith(mine));
  for (const p of row.photos) if (!out.some(r => itemKey(r) === itemKey(p))) out.push(p);
  return out;
}

function sheetPrompt(row, pose, s, notes) {
  return [notes && (row.film ? notes : `Keep this character identical (${row.name.trim()}: ${notes}).`), pose.text.trim(), s.prompt].filter(Boolean).join(' ');
}
// the most the app writes in front of the text for every picture
const sheetLongestText = () => Math.max(0, ...sheetUsedRows().flatMap(row => sheetPosesOf(row).map(pose => sheetPrompt(row, pose, { prompt: '' }, sheetNotes(row)).length + 1)));
const sheetNotes = row => row.notes.trim() || (sheetChar(row) ? charNotes(sheetChar(row)) : '');

/* ---------- how far every picture is ---------- */
// one look at history and at the pending jobs, for all pictures
function sheetLook() {
  const made = new Map(), jobs = new Map(), mine = sheet.id + '/';
  for (const h of state.hist) if (h.sheet?.startsWith(mine)) made.set(h.sheet, h);
  for (const j of loadJobs()) if (j.entry?.sheet?.startsWith(mine)) jobs.set(j.entry.sheet, j);
  return { made, jobs };
}

/* todo     never sent, or the user wants it again
   waiting  Kie has it, this page collects it
   idle     Kie has it, nobody collects it now
   unknown  sent, and no clear answer came: it may exist, so it is never sent again by itself
   failed   sent, and there is no result
   done     made */
function sheetPic(row, pose, look) {
  const pic = row.pics[pose.id];
  if (!pic?.tries) return { state: 'todo' };
  const tag = sheetTag(row, pose, pic.tries), entry = look.made.get(tag), job = look.jobs.get(tag);
  const at = state => ({ state, entry, job });
  if (pic.again) return at('todo');
  if (entry || pic.done) return at('done');
  if (!db || (job && (sheetElsewhere || activeJobs.has(job.id)))) return at('waiting');
  if (!job) return at('failed');
  return at(job.taskIds.length || job.ready.length ? 'idle' : 'unknown');
}

// the picture itself: from the character, or else from history. While a new one is made, the old one.
function sheetMade(row, pose, look) {
  const pic = row.pics[pose.id];
  if (!pic?.tries) return null;
  const tag = sheetTag(row, pose, pic.tries);
  const refs = (sheetChar(row)?.refs || []).filter(r => r.sheet?.startsWith(`${sheet.id}/${row.id}/${pose.id}/`));
  const ref = refs.find(r => r.sheet === tag);
  if (ref) return ref;
  const entry = look.made.get(tag), o = entry?.outputs?.[pic.pick || 0];
  return o ? { blobId: o.blobId, remoteUrl: o.url, uploadedAt: entry.createdAt, name: 'char-gen.png' } : refs[0] || null;
}

// The face comes from the first picture. Photos of the character show it too, so with photos only a
// Front made here counts, and without a Front nothing has to wait.
const sheetNeedsFirst = (row, pose) => {
  const first = sheetFirst(row);
  return !!first && pose.id !== first.id && (first.id === 'front' || !sheetPhotos(row).length);
};
function sheetFace(row, pose, look) {
  const photos = sheetPhotos(row).length > 0, all = row.poses || sheet.poses;
  for (const p of all.slice(0, all.indexOf(pose))) {
    const made = (!photos || p.id === 'front') && sheetMade(row, p, look);
    if (made) return made;
  }
  return null;
}

// what a picture waits for: '' (it can be sent), 'good' (the user's yes to the first one) or 'first'
function sheetWaits(row, pose, look) {
  const first = sheetFirst(row);
  if (!first || pose.id === first.id) return '';
  if (sheet.stopAfterFirst && !row.approved && !row.pics[pose.id]?.again) return 'good';
  if (!sheetNeedsFirst(row, pose)) return '';
  return sheetPic(row, first, look).state === 'done' && sheetFace(row, pose, look) ? '' : 'first';
}

// made with a first picture that is not the current one any more
function sheetOutdated(row, pose, look) {
  const from = row.pics[pose.id]?.from;
  const face = from && sheetFace(row, pose, look);
  return !!face && itemKey(face) !== from;
}

const sheetTakesRefs = (m, s) => m.maxRefs > 0 || !!s.customId;
const sheetTakesOne = (m, s) => !s.customId && (!!m.singleRef || m.maxRefs === 1);
// how many reference pictures a request will have
function sheetRefTotal(row, pose, s, m, look) {
  const all = sheetPhotos(row).length + (sheetNeedsFirst(row, pose) || sheetFace(row, pose, look) ? 1 : 0) + s.refs.length;
  return sheetTakesOne(m, s) ? Math.min(1, all) : all;
}
// for the options of the composer: the picture with the most references
function sheetMostRefs() {
  const s = sheetComposer(), m = getModel(), look = sheetLook();
  const totals = sheetUsedRows().flatMap(row => sheetPosesOf(row).map(pose => sheetRefTotal(row, pose, s, m, look)));
  return totals.length ? Math.max(...totals) : s.refs.length + (sheetPoses().length > 1 ? 1 : 0);
}

// The pictures one press makes: first those that set a face, then the others.
function sheetTodo(look = sheetLook()) {
  const out = [];
  for (const row of sheetUsedRows()) {
    const first = sheetFirst(row);
    for (const pose of sheetPosesOf(row)) {
      if (sheetPic(row, pose, look).state !== 'todo') continue;
      const waits = sheetWaits(row, pose, look);
      if (waits === 'good') continue;
      if (waits === 'first' && !['todo', 'waiting', 'idle'].includes(sheetPic(row, first, look).state)) continue;
      out.push({ row, pose, key: `${row.id}/${pose.id}` });
    }
  }
  return out.sort((a, b) => (a.pose !== sheetFirst(a.row)) - (b.pose !== sheetFirst(b.row)));
}

/* ---------- checks before anything is sent ---------- */
// Lines starting with "Note:" do not block. `only` = "row/pose" checks one picture.
function sheetWarnings(only = '') {
  const s = sheetSettings(), m = sheetModel(s);
  if (!m) return ['The model of this list is not in the app any more. Press "Use what is in the composer now".'];
  if (!s.customId && (m.noPrompt || promptFamily(m, 'image') === 'utility')) return [`${m.name} only changes an existing picture. Choose another model to make characters.`];
  try { parseExtra(s.extraJson); } catch (e) { return ['Extra input JSON: ' + e.message]; }
  const rows = sheetUsedRows(), look = sheetLook();
  if (!rows.length) return [];
  if (rows.some(row => !sheetPosesOf(row).length)) return ['Tick at least one picture to make.'];
  const wordless = rows.flatMap(row => row.film ? [] : sheetPosesOf(row)).find(p => !p.text.trim());
  if (wordless) return [`Write what the picture "${wordless.name}" shows.`];
  if (!sheetTakesRefs(m, s) && rows.some(row => sheetPosesOf(row).length > 1)) return [`${m.name} takes no reference pictures, so it cannot keep a face. Tick only one picture, or choose another model.`];

  const out = [], notes = new Set();
  if (sheetTakesOne(m, s) && s.refs.length) notes.add(`Note: ${m.name} takes one reference picture. A character's own photo or first picture is used, and the shared one only where there is none.`);
  for (const row of rows) {
    if (only && !only.startsWith(row.id + '/')) continue;
    const name = row.name.trim(), ch = sheetChar(row);
    if (!name) { out.push('A character in the list has no name.'); continue; }
    if (rows.some(r => r !== row && sheetSame(r.name, name))) { out.push(`${name} is in the list twice.`); continue; }
    if (!row.film && state.chars.some(c => c !== ch && sheetSame(c.name, name))) { out.push(`Another saved character is called ${name} too.`); continue; }
    if (row.film && !row.notes.trim()) { out.push(`${name}: write what its picture shows.`); continue; }
    if (row.film && row.photos.length && !sheetTakesRefs(m, s)) { out.push(`${name}: ${m.name} takes no reference pictures, so it cannot keep it the same. Choose another model.`); continue; }
    if (!sheetNotes(row) && !sheetPhotos(row).length) { out.push(`${name}: write how they look, or add a photo.`); continue; }
    for (const pose of sheetPosesOf(row)) {
      if (only ? only !== `${row.id}/${pose.id}` : sheetPic(row, pose, look).state !== 'todo') continue;
      const warns = imageWarnings(m, { chosen: s.chosen, prompt: sheetPrompt(row, pose, s, sheetNotes(row)), refTotal: sheetRefTotal(row, pose, s, m, look), customId: s.customId, subjects: s.subjects });
      warns.filter(w => w.startsWith('Note:')).forEach(w => notes.add(w));
      const bad = warns.find(w => !w.startsWith('Note:'));
      if (bad) { out.push(`${name}: ${bad}`); break; }
    }
  }
  const unique = [...new Set(out)];
  return [...unique.slice(0, 3), ...(unique.length > 3 ? [`${unique.length - 3} more like this.`] : []), ...notes];
}

// the request of the first picture, for "Preview API Payload"
function sheetPreview() {
  const s = sheetSettings(), m = sheetModel(s), look = sheetLook();
  if (!m) throw new Error('The model of this list is not in the app any more.');
  const [row] = sheetUsedRows(), next = sheetTodo(look)[0] || (row && sheetFirst(row) && { row, pose: sheetFirst(row) });
  if (!next) throw new Error('Add a character first.');
  return buildImageRequest(m, {
    ...sheetPlan(s, m), prompt: sheetPrompt(next.row, next.pose, s, sheetNotes(next.row)),
    urls: Array.from({ length: sheetRefTotal(next.row, next.pose, s, m, look) }, (_, i) => `<ref_url_${i + 1}>`),
    subjects: subjectPlaceholders(s.subjects)
  });
}

// What the same model with the same options cost the last time: { total, each } or null when not known.
function sheetPrice(todo, s, m, look) {
  const keyOf = (modelKey, customId, options, extraJson) => JSON.stringify([modelKey, customId, sheetSorted(options || {}), extraJson || '']);
  const known = new Map();
  for (const h of state.hist) {
    if (h.modelKey !== m.key || typeof h.credits !== 'number') continue;
    const key = keyOf(h.modelKey, [m.t2i, m.i2i].includes(h.modelId) ? '' : h.modelId, h.options, h.extraJson);
    if (!known.has(key)) known.set(key, h.credits / (new Set((h.outputs || []).map(o => o.taskId)).size || 1));
  }
  const prices = todo.map(({ row, pose }) => known.get(keyOf(m.key, s.customId, resolveImage(m, s.chosen, sheetRefTotal(row, pose, s, m, look)).shown, s.extraJson)));
  if (!prices.length || prices.includes(undefined)) return null;
  return { total: prices.reduce((sum, p) => sum + p, 0) * s.variations, each: new Set(prices).size === 1 ? prices[0] : 0 };
}

/* ---------- characters ---------- */
async function sheetSaveChar(row) {
  if (row.film) return void (row.said = row.notes.trim());   // not a character: its text is kept as it was at the press
  const name = row.name.trim(), notes = row.notes.trim();
  let ch = sheetChar(row);
  if (!ch) {
    ch = { id: uid('char'), name, desc: notes, refs: [], createdAt: Date.now() };
    state.chars.unshift(ch);
  } else {
    if (row.charId === ch.id) ch.name = name;
    else row.name = ch.name;   // "meena" is the saved Meena
    if (notes && notes !== charNotes(ch)) {
      if (ch.look) ch.look = notes;
      else ch.desc = notes;
    }
  }
  for (const p of row.photos) {
    if (!ch.refs.some(r => itemKey(r) === itemKey(p))) ch.refs.push({ blobId: p.blobId, remoteUrl: p.remoteUrl, uploadedAt: p.uploadedAt, name: p.name });
  }
  await dbPut('characters', ch);
  row.photos = [];
  row.charId = ch.id;
  sheetSave();
}

// Puts a picture of the list into its character: in the place of the one it replaces, else in the
// order of the poses, whichever arrives first.
function sheetPlaceRef(ch, ref) {
  const [list, row, pose] = ref.sheet.split('/');
  const poseOf = r => r.sheet?.startsWith(`${list}/${row}/`) ? r.sheet.split('/')[2] : '';
  const old = ch.refs.findIndex(r => poseOf(r) === pose);
  if (old >= 0) return void ch.refs.splice(old, 1, ref);
  const order = list === sheet.id ? sheet.poses.map(p => p.id) : [];
  const later = ch.refs.findIndex(r => poseOf(r) && order.indexOf(poseOf(r)) > order.indexOf(pose));
  if (later < 0) ch.refs.push(ref);
  else ch.refs.splice(later, 0, ref);
}

// another variation of a picture becomes the one the character has
async function sheetUse(row, pose, pick) {
  const look = sheetLook(), tag = sheetTag(row, pose, row.pics[pose.id].tries);
  const entry = look.made.get(tag), o = entry?.outputs[pick], ch = sheetChar(row);
  if (row.film) {
    if (!o || !entry.filmPic) return;
    row.pics[pose.id].pick = pick;
    sheetSave();
    await filmPutPicture(entry, pick);
    return sheetPaint();
  }
  if (!o || !ch) return;
  sheetPlaceRef(ch, { blobId: o.blobId, remoteUrl: o.url, uploadedAt: entry.createdAt, name: 'char-gen.png', sheet: tag });
  row.pics[pose.id].pick = pick;
  sheetSave();
  await dbPut('characters', ch);
  await renderCharManagePanel({ keepText: true });
  sheetPaint();
}

/* ---------- news about a picture ---------- */
// the picture a tag belongs to, when it is still about its latest try
function sheetAt(tag) {
  const [list, rowId, poseId, tries] = tag.split('/');
  const pic = list === sheet.id && sheetRow(rowId)?.pics[poseId];
  return pic && pic.tries === Number(tries) ? pic : null;
}
function sheetOnResult(entry) {
  const pic = sheetAt(entry.sheet);
  if (!pic || pic.again) return;
  pic.done = true;
  delete pic.error;
  sheetSave();
}
function sheetOnFail(tag, message) {
  const pic = sheetAt(tag);
  if (!pic) return;
  pic.error = message;
  sheetSave();
}

/* ---------- making them ---------- */
const sheetPause = (run, why) => {
  run.stop = true;
  run.halt();
  if (run.list === sheet.id) sheet.why = why;   // not on a new list started since
};

// `only` = "row/pose": exactly this picture, once more. Without it: everything that was never sent.
async function sheetRun(only = '') {
  if (sheetElsewhere) return toast('This list is running in another tab.', 'warn');
  if (sheetRunner) return only && sheetJoin(only);
  if (!getKey()) {
    toast('Save your Kie.ai API key first.', 'err');
    openSettingsModal('key');
    return;
  }
  if (!db) return toast('This page cannot save anything here, so the list cannot run.', 'err', 6000);
  if (uploadsInFlight) return toast('A file is still being uploaded.', 'warn');
  const warning = sheetWarnings(only).find(w => !w.startsWith('Note:'));
  if (warning) return toast(warning, 'err', 6000);
  if (!only && !sheetTodo().length && !sheetIdleJobs().length) return toast(sheetNothingToDo(), 'warn', 6000);
  if (!sheetSave()) return toast('This browser does not let the page remember the list. Without that a refresh could cost twice, so it does not start.', 'err', 9000);

  const run = sheetRunner = { list: sheet.id, stop: false, scope: null };   // set at once: a second click finds it
  run.halted = new Promise(resolve => { run.halt = resolve; });
  syncGoButtons();
  sheetPaint();
  try {
    if (folderState.handle && !folderState.ready) await allowFolder();   // the browser only asks right after a tap
    const work = async () => {
      sheet = sheetLoad();   // another tab may have changed it
      await sheetWork(run, only);
      return true;
    };
    const ran = navigator.locks ? await navigator.locks.request(SHEET_LOCK, { ifAvailable: true }, lock => lock ? work() : false) : await work();
    if (!ran) toast('This list is running in another tab.', 'warn');
  } catch (err) {
    sheet.why = err.message;
  } finally {
    sheetRunner = null;
    sheet.running = false;
    sheetSave();
    agentCredits = null;   // the balance is asked for again
    syncGoButtons();
    sheetRender();
  }
  if (run.scope) sheetReport(run);
}

const sheetIdleJobs = () => [...sheetLook().jobs.values()].filter(j => (j.taskIds.length || j.ready.length) && !activeJobs.has(j.id));

const sheetWaitsForGood = look => sheetUsedRows().some(row => sheetFirst(row) && sheetPic(row, sheetFirst(row), look).state === 'done' && sheetPosesOf(row).some(pose => sheetPic(row, pose, look).state === 'todo' && sheetWaits(row, pose, look) === 'good'));

function sheetNothingToDo() {
  if (!sheetUsedRows().length) return 'Add a character first: type one, paste a list, or take them from a story.';
  return sheetWaitsForGood(sheetLook()) ? 'Press "Good" on the faces you like. The other pictures are made for those.' : 'There is nothing left to make. Press "Again" on a picture you do not like, or start a new list.';
}

async function sheetWork(run, only) {
  if (only) sheetMarkAgain(only);
  const s = sheet.settings ||= sheetComposer(), m = sheetModel(s);
  Object.assign(run, { settings: s, model: m, plan: sheetPlan(s, m), scope: new Set(only ? [only] : sheetTodo().map(x => x.key)) });
  sheet.running = true;
  sheet.why = '';
  for (const row of sheetUsedRows()) if ([...run.scope].some(key => key.startsWith(row.id + '/'))) await sheetSaveChar(row);   // every task then knows its character
  if (!sheetSave()) throw new Error('The list could not be saved, so nothing was sent.');
  await renderCharManagePanel({ keepText: true });
  sheetRender();

  for (const job of sheetIdleJobs()) resumeJob(job);   // Kie has these already
  // shared files once, before the first picture, so they are not uploaded by every one
  run.shared = await prepareImageFiles({ ...run.plan, subjects: s.subjects }, sheetTakesRefs(m, s) ? s.refs.map(ref => ({ ref, onPersist: null })) : []);
  sheetSave();

  while (!run.stop) {
    const look = sheetLook();
    const busy = [...look.jobs.values()].filter(j => activeJobs.has(j.id)).reduce((sum, j) => sum + Math.max(1, j.taskIds.length + j.ready.length + (j.sending || 0)), 0);
    const next = sheetNext(run, look);
    if (!next && !busy) break;
    if (next && (!busy || busy + s.variations <= SHEET_AT_ONCE)) {
      await sheetSend(run, next, look);
      sheetPaint();
      await sleep(SHEET_GAP_MS);
    } else await sleep(500);
  }
}

function sheetNext(run, look) {
  for (const key of run.scope) {
    const [rowId, poseId] = key.split('/'), row = sheetRow(rowId), pose = row && sheetPosesOf(row).find(p => p.id === poseId);
    if (!pose || !row.film && !state.chars.some(c => c.id === row.charId)) continue;   // removed meanwhile
    if (sheetPic(row, pose, look).state === 'todo' && !sheetWaits(row, pose, look)) return { row, pose, key };
  }
  return null;
}

// Returns when Kie has answered the request, so nothing follows one that was refused or got lost.
// Waiting for the picture goes on beside the list.
async function sheetSend(run, { row, pose, key }, look) {
  const { settings: s, model: m, plan } = run;
  const ch = state.chars.find(c => c.id === row.charId);
  let payload, prompt, options, face;
  try {
    face = sheetTakesRefs(m, s) ? sheetFace(row, pose, look) : null;
    const own = sheetTakesRefs(m, s) ? [...sheetPhotos(row), ...(face ? [face] : [])] : [];
    const files = await prepareImageFiles(plan, (sheetTakesOne(m, s) ? own.slice(0, 1) : own).map(ref => ({ ref, onPersist: ch ? () => dbPut('characters', ch) : null })));
    if (run.stop) return;
    if (sheetRow(row.id) !== row || sheetPic(row, pose, sheetLook()).state !== 'todo') return;   // changed while the files were uploading
    const urls = [...files.urls, ...run.shared.urls].slice(0, sheetTakesOne(m, s) ? 1 : undefined);
    prompt = sheetPrompt(ch || row, pose, s, ch ? charNotes(ch) : row.said || row.notes.trim());   // as saved at the press, not as it is being typed now
    const warning = imageWarnings(m, { chosen: s.chosen, prompt, refTotal: urls.length, customId: s.customId, subjects: s.subjects }).find(w => !w.startsWith('Note:'));
    if (warning) throw new Error(warning);
    options = resolveImage(m, s.chosen, urls.length).shown;
    payload = buildImageRequest(m, { ...plan, prompt, urls, subjects: run.shared.subjects });
  } catch (err) {   // nothing was sent
    run.scope.delete(key);
    (row.pics[pose.id] ||= {}).error = err.message;
    if (err instanceof TypeError || SHEET_PAUSE_CODES.includes(err.code)) sheetPause(run, err.message);   // no connection, or the key
    sheetSave();
    return;
  }

  const before = row.pics[pose.id], tries = (before?.tries || 0) + 1, tag = sheetTag(row, pose, tries);
  let answered;
  const taken = new Promise(resolve => { answered = resolve; });
  const job = imageJob({ ...plan, options, charId: ch?.id || '', sheet: tag, filmPic: row.film && { ...row.film, tag } }, prompt, payload.model, s.variations);
  let marked = false;
  const work = runJob(job, {
    body: payload, count: s.variations, strict: true, stopped: () => run.stop, onSent: answered,
    onSend: () => {
      row.pics[pose.id] = { tries, from: face ? itemKey(face) : '' };
      if (!sheetSave()) {
        row.pics[pose.id] = before;
        throw new Error('The list could not be saved, so nothing more was sent.');
      }
      marked = true;
    }
  }).catch(err => {
    if (!marked) sheetPause(run, err.message);
    else if (err.unsure) sheetPause(run, `Kie gave no clear answer (${err.message}). That picture may exist, so it is marked "?" and not sent again.`);
    else if (err.refused && SHEET_PAUSE_CODES.includes(err.code)) {   // nothing was made, so it is still to do
      if (sheetAt(tag)) sheetRow(row.id).pics[pose.id] = { ...before, tries, again: true };
      sheetPause(run, err.message);
    } else if (!loadJobs().some(j => j.id === job.id)) sheetOnFail(tag, err.message);
    sheetSave();
  }).finally(() => sheetPaint());
  await Promise.race([taken, work, run.halted]);
}

function sheetMarkAgain(key) {
  const [rowId, poseId] = key.split('/'), row = sheetRow(rowId);
  if (!row) return;
  (row.pics[poseId] ||= {}).again = true;
  if (sheetFirst(row)?.id === poseId) row.approved = false;   // a new face needs a new yes
  sheetSave();
}

// "Again" while the list is running: this picture is made too
async function sheetJoin(key) {
  const row = sheetRow(key.split('/')[0]);
  if (!row || !sheetRunner.scope) return;
  const warning = sheetWarnings(key).find(w => !w.startsWith('Note:'));
  if (warning) return toast(warning, 'err', 6000);
  await sheetSaveChar(row);
  if (!sheetRunner) return;
  sheetMarkAgain(key);
  sheetRunner.scope.add(key);
  sheetPaint();
}

function sheetStop() {
  if (!sheetRunner) return;
  sheetPause(sheetRunner, 'Stopped.');
  toast('Nothing more is sent. The pictures Kie already has are still collected.', 'warn', 6000);
  sheetPaint();
}

// something would be lost for now if the page closed
function sheetUnsent() {
  if (!sheetRunner || sheetRunner.stop) return false;
  const look = sheetLook();
  return !sheetRunner.scope || [...look.jobs.values()].some(j => j.sending && activeJobs.has(j.id)) || [...sheetRunner.scope].some(key => {
    const [rowId, poseId] = key.split('/'), row = sheetRow(rowId), pose = row && sheetPosesOf(row).find(p => p.id === poseId);
    return pose && sheetPic(row, pose, look).state === 'todo';
  });
}

const sheetCount = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function sheetReport(run) {
  const look = sheetLook(), n = { done: 0, failed: 0, unknown: 0, todo: 0, waiting: 0, idle: 0 };
  for (const key of run.scope) {
    const [rowId, poseId] = key.split('/'), row = sheetRow(rowId), pose = (row?.poses || sheet.poses).find(p => p.id === poseId);
    if (row && pose) n[sheetPic(row, pose, look).state]++;
  }
  const parts = [`${sheetCount(n.done, 'picture')} made`];
  if (n.waiting + n.idle) parts.push(`${n.waiting + n.idle} still at Kie`);
  if (n.failed) parts.push(`${n.failed} failed`);
  if (n.unknown) parts.push(`${n.unknown} not known`);
  if (n.todo) parts.push(`${n.todo} not sent`);
  toast(`${parts.join(', ')}.${sheet.why && sheet.why !== 'Stopped.' ? ' ' + sheet.why : ''}`, parts.length > 1 || sheet.why ? 'warn' : 'ok', 7000);
}

// what the agent sees of the list
function sheetForAgent() {
  const look = sheetLook(), started = sheet.settings;
  return {
    running: sheetBusy(), why_it_stopped: sheet.why || undefined,
    started_with: started ? { model_key: started.modelKey, prompt: started.prompt } : undefined,
    pictures_of_each: sheetPoses().map(p => p.name), stop_after_first_picture: sheet.stopAfterFirst,
    characters: sheetUsedRows().map(row => ({
      name: row.name, notes: sheetNotes(row), own_photos: sheetPhotos(row).length, for_a_film_card: row.film ? true : undefined,
      pictures: Object.fromEntries(sheetPosesOf(row).map(p => [p.name, sheetPic(row, p, look).state]))
    }))
  };
}

/* ---------- other tabs, and coming back after a refresh ---------- */
// The tab that makes the pictures holds a lock. When the list says it is running and nobody holds
// the lock, that page is gone.
async function sheetWatch() {
  if (sheetWatching || sheetRunner) return;
  sheetWatching = true;
  try {
    if (navigator.locks) {
      sheetElsewhere = !await navigator.locks.request(SHEET_LOCK, { ifAvailable: true }, lock => !!lock);
      if (sheetElsewhere) {
        syncGoButtons();
        sheetRender();
        await navigator.locks.request(SHEET_LOCK, () => {});   // granted when the other tab is finished or closed
        sheetElsewhere = false;
        sheet = sheetLoad();
        if (db) {
          await reloadDataFromDB();   // the pictures the other tab saved
          resumePendingJobs();
        }
      }
    }
    if (sheet.running && !sheetRunner) {
      sheet.running = false;
      sheet.why = 'The page was closed or reloaded while the list was running. What Kie has is collected by itself.';
      sheetSave();
    }
  } finally {
    sheetWatching = false;
    syncGoButtons();
    sheetRender();
  }
}

window.addEventListener('storage', e => {
  if (e.key !== SHEET_KEY || sheetRunner) return;
  const made = () => sheet.rows.flatMap(r => Object.values(r.pics)).filter(p => p.done).length;
  const before = made();
  sheet = sheetLoad();
  if (sheet.running) sheetWatch();
  else if (db && made() !== before) reloadDataFromDB();
  sheetRender();
});
