'use strict';
/* =========================
   DRAFTS: what is typed, chosen and attached in both studios comes back after a reload or a closed
   browser. The files themselves are in the blobs store already; a draft only names them. API keys
   are not part of it.
   ========================= */
const DRAFT_KEY = 'kie_draft';
// sessionStorage belongs to one tab, so two open tabs do not mix; localStorage outlives the browser
const DRAFT_PLACES = ['sessionStorage', 'localStorage'];
const DRAFT_LINK_MS = 14 * 24 * 60 * 60 * 1000;   // Kie deletes results after 14 days
const DRAFT_FILE_OPTIONS = ['mask_url', 'markup', 'marked_image_url'];   // options that hold a file of one picture
let draftLoaded = null;     // the draft this page started with
let draftReady = false;     // nothing is saved before the old draft is back in place
let draftSaved = '';
let draftTimer = 0;
let draftAgentTag = null;   // the plan step that was filled into the composer: 18e starts with it

/* ---------- saving ---------- */
// something worth keeping: an empty list of files for every model is not
const draftFilled = v => v && typeof v === 'object' ? Object.values(v).some(x => typeof x !== 'object' || draftFilled(x)) : v != null;
const draftOnlyFilled = map => Object.fromEntries(Object.entries(map).filter(([, v]) => draftFilled(v)));

function draftNow() {
  let agentTag = draftAgentTag;
  try { agentTag = agentNextTag; } catch {}   // its script may still be loading
  return {
    image: {
      modelKey: state.modelKey, category: state.category, mode: state.mode,
      chosen: draftOnlyFilled(state.chosenByModel), subjects: draftOnlyFilled(state.subjectsByModel), refs: state.refs,
      maskLinks: state.maskLinks,
      activeCharId: state.activeCharId, scene: [...state.selectedSceneChars], filmShot: state.filmShot,
      many: state.charMany, sheetBox: sheetBoxKind ? { kind: sheetBoxKind, text: $('sheetBoxText').value } : null,
      charText: charTextUnsaved() ? { name: $('charName').value, desc: $('charDesc').value } : null,
      prompt: $('prompt').value, endPrompt: $('endPrompt').value, variations: $('varCount').value,
      customId: $('customId').value, customRefField: $('customRefField').value, extra: $('extra').value
    },
    video: {
      modelKey: vidState.modelKey, category: vidState.category, vidMode: vidState.vidMode,
      chosen: draftOnlyFilled(vidState.chosenByModel), subjects: draftOnlyFilled(vidState.subjectsByModel),
      voices: draftOnlyFilled(vidState.voicesByModel), omni: draftOnlyFilled(vidState.omniByModel),
      slots: draftOnlyFilled({ ...vidState.slotsByModel, [vidState.modelKey]: vidState.slots }),
      shots: vidState.shots, prompt: $('vidPrompt').value, variations: $('vidVarCount').value,
      customId: $('vidCustomId').value, extra: $('vidExtra').value,
      taskId: $('vidTaskIdInput').value, callbackUrl: $('vidCallbackUrl').value
    },
    agentTag
  };
}

function draftSave() {
  clearTimeout(draftTimer);
  draftTimer = 0;
  if (!draftReady) return;
  const text = JSON.stringify(draftNow());
  if (text === draftSaved) return;
  draftSaved = text;
  for (const place of DRAFT_PLACES) try { window[place].setItem(DRAFT_KEY, text); } catch {}
}

// also called by validateLive and validateVidLive, for changes that come later than a click (an upload)
function draftSoon() {
  if (draftReady) draftTimer ||= setTimeout(draftSave, 400);
}

for (const type of ['input', 'change', 'click']) document.addEventListener(type, draftSoon, true);
window.addEventListener('pagehide', draftSave);
document.addEventListener('visibilitychange', () => { if (document.hidden) draftSave(); });

/* ---------- bringing it back ---------- */
function draftRead() {
  for (const place of DRAFT_PLACES) {
    try {
      const draft = JSON.parse(window[place].getItem(DRAFT_KEY));
      if (draft?.image && draft.video) return draft;
    } catch {}
  }
  return null;
}

// Runs before the storage is open, so the texts are there at once and nobody types over them.
// The files are put in place too, and draftCheckFiles looks at them later.
function draftRestore() {
  draftLoaded = draftRead();
  if (!draftLoaded) return;
  try {
    draftRestoreImage(draftLoaded.image);
    draftRestoreVideo(draftLoaded.video);
    draftAgentTag = draftLoaded.agentTag || null;
  } catch (err) {
    toast(`Not everything from last time could be brought back (${err.message}).`, 'warn', 6000);
  }
}

const draftModelGone = () => toast('The model you used last time is not in the app any more. Your prompt is kept.', 'warn', 7000);

function draftRestoreImage(d) {
  const known = MODELS.some(m => m.key === d.modelKey);
  state.activeCharId = d.activeCharId || '';
  state.selectedSceneChars = new Set(d.scene);
  state.charMany = !!d.many;
  if (d.sheetBox?.text) sheetShowBox(d.sheetBox.kind, d.sheetBox.text);
  setMode(['simple', 'character', 'scene'].includes(d.mode) ? d.mode : 'simple');
  setFilmShot(d.filmShot);
  state.maskLinks = d.maskLinks || {};
  // after setMode, which writes the options of the model that is still selected
  state.chosenByModel = d.chosen || {};
  if (CATEGORIES.some(c => c.id === d.category)) state.category = d.category;
  selectModel(known ? d.modelKey : state.modelKey);
  $('prompt').value = d.prompt || '';
  $('endPrompt').value = d.endPrompt || '';
  if (known) {
    $('customId').value = d.customId || '';
    $('customRefField').value = d.customRefField || '';
    $('extra').value = d.extra || '';
  } else draftModelGone();
  setVariationCount(d.variations);
  if (d.charText) {
    $('charName').value = d.charText.name;
    $('charDesc').value = d.charText.desc;
    charShown = { id: state.activeCharId, name: null, desc: null };   // not saved yet, so later redraws leave it
  }
  // after the drawing above: the pictures cannot be read yet
  state.refs = d.refs || [];
  state.subjectsByModel = d.subjects || {};
  validateLive();
}

function draftRestoreVideo(d) {
  const known = VIDEO_MODELS.some(m => m.key === d.modelKey);
  vidState.chosenByModel = d.chosen || {};
  vidState.omniByModel = d.omni || {};
  if (VIDEO_CATEGORIES.some(c => c.id === d.category)) vidState.category = d.category;
  selectVidModel(known ? d.modelKey : vidState.modelKey);
  if (d.shots?.length) vidState.shots = d.shots;
  setVidMode(d.vidMode);
  $('vidPrompt').value = d.prompt || '';
  $('vidCallbackUrl').value = d.callbackUrl || '';
  if (known) {
    $('vidCustomId').value = d.customId || '';
    $('vidExtra').value = d.extra || '';
    $('vidTaskIdInput').value = d.taskId || '';
  } else draftModelGone();
  setVidVariationCount(d.variations);
  vidState.subjectsByModel = d.subjects || {};
  vidState.voicesByModel = d.voices || {};
  vidState.slotsByModel = Object.fromEntries(Object.entries(d.slots || {}).map(([key, bag]) => [key, { ...emptySlots(), ...bag }]));
  vidState.slots = (vidState.slotsByModel[vidState.modelKey] ||= emptySlots());
  validateVidLive();
}

// is the file still on this device, or behind a link that Kie has not deleted yet?
async function draftFileHere(item) {
  if (item.expiresAt && Date.now() > item.expiresAt) return false;
  const age = Date.now() - (item.uploadedAt || 0);
  if (!item.blobId) return !!item.remoteUrl && (!item.uploadedAt || age < DRAFT_LINK_MS);
  const rec = db && await dbGet('blobs', item.blobId);
  // a file in the save folder cannot be looked at before access is given
  if (rec && (rec.blob || !folderState.ready || await getBlobRecord(item.blobId))) return true;
  if (!item.remoteUrl || age > REF_TTL_MS) return false;
  if (!db) item.blobId = null;
  return true;
}

// Runs when the storage is open (or will not open): leaves out what is gone, draws the files, and
// from then on the draft is saved.
async function draftCheckFiles() {
  if (draftReady) return;
  let gone = 0;
  try {
    if (draftLoaded) {
      const check = async list => {
        for (const item of [...list]) {
          if (await draftFileHere(item)) continue;
          list.splice(list.indexOf(item), 1);
          gone++;
        }
      };
      const checkOne = async (owner, key) => {
        if (owner[key] && !await draftFileHere(owner[key])) { owner[key] = null; gone++; }
      };
      await check(state.refs);
      for (const bag of Object.values(vidState.slotsByModel)) for (const list of Object.values(bag)) await check(list);
      for (const s of [state.subjectsByModel, vidState.subjectsByModel].flatMap(map => Object.values(map).flat())) {
        await check(s.images);
        await checkOne(s, 'video');
        await checkOne(s, 'audio');
      }
      for (const v of Object.values(vidState.voicesByModel).flat()) await checkOne(v, 'audio');

      // a painted mask is only a link, and Kie deletes it after a day
      let masks = 0;
      for (const chosen of Object.values(state.chosenByModel)) {
        const made = state.maskLinks[chosen.mask_url];
        if (made && Date.now() - made > REF_TTL_MS) { delete chosen.mask_url; masks++; }
      }
      state.maskLinks = Object.fromEntries(Object.entries(state.maskLinks).filter(([link]) => Object.values(state.chosenByModel).some(c => c.mask_url === link)));

      // characters deleted in another tab
      if (state.activeCharId && !state.chars.some(c => c.id === state.activeCharId)) {
        state.activeCharId = charShown.id = '';
        await renderCharManagePanel({ keepText: true });
      }
      state.selectedSceneChars = new Set([...state.selectedSceneChars].filter(id => state.chars.some(c => c.id === id)));

      renderImageSubjects();
      renderVidSubjects();
      await renderRefs();
      await renderVidSlots();
      if (gone) toast(`${gone} attached file${gone > 1 ? 's are' : ' is'} no longer here and ${gone > 1 ? 'were' : 'was'} left out.`, 'warn', 7000);
      if (masks) toast('The painted mask from last time has expired at Kie. Paint it again if you need it.', 'warn', 7000);
    }
  } finally {
    draftReady = true;
    draftSoon();
  }
}

/* ---------- starting over ---------- */
// `ask` false: the caller has asked already (31)
function clearComposer(studio, ask = true) {
  if (ask && !confirm('Empty this composer?\n\nThe prompts, attached files, elements and the custom ID and extra JSON are removed. The model and its options stay. Characters, history and saved files are not touched.')) return;
  const video = studio === 'video';
  for (const chosen of Object.values((video ? vidState : state).chosenByModel)) for (const k of DRAFT_FILE_OPTIONS) delete chosen[k];
  if (video) {
    vidState.slots = emptySlots();
    vidState.slotsByModel = {};
    vidState.subjectsByModel = {};
    vidState.voicesByModel = {};
    vidState.omniByModel = {};
    vidState.shots = [{ duration: 3, prompt: '' }, { duration: 3, prompt: '' }];
    for (const id of ['vidPrompt', 'vidCustomId', 'vidExtra', 'vidTaskIdInput']) $(id).value = '';
    if (vidState.vidMode === 'storyboard') renderVidShots();
    refreshVidTaskIdPicker();
    renderVidSubjects();
    renderOmniBlock();
    renderVidSlots();
    validateVidLive();
  } else {
    state.refs = [];
    state.subjectsByModel = {};
    state.selectedSceneChars.clear();
    setFilmShot(null);
    $('prompt').value = '';
    $('endPrompt').value = '';
    clearImageOverrides();
    if (state.mode === 'scene') renderSceneCharPicker();
    renderImageSubjects();
    renderRefs();
    validateLive();
  }
  clearEnhanceNotes(studio);
}

function bindDraftEvents() {
  $('clearComposerBtn').onclick = () => clearComposer('image');
  $('vidClearComposerBtn').onclick = () => clearComposer('video');
}
