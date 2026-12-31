'use strict';
/* =========================
   FILM, the data: its shapes, its own database, and the copy in the save folder
   ========================= */

/* ===== FILM HELPERS (no page, no storage, no app state: tests/film-check.mjs runs this part on its own) ===== */
const FILM_CLIP_SECONDS = 45;    // the longest clip a model makes
const FILM_CLIP_ROOM = 1;        // a clip is made a second longer than its shots, to have room for cutting
const FILM_GROUP_SECONDS = 15;   // "Group this scene" starts with clips of this length
const FILM_MAP_SHOTS = 60;       // with more shots than this, the tension map shows one piece per scene
const FILM_SPEECH_RATE = 15;     // characters a second; more is hard to say

const FILM_LANGUAGES = ['Tamil', 'English', 'Hindi', 'Bengali', 'Urdu', 'Chinese', 'Japanese', 'Korean', 'Spanish', 'German', 'Portuguese', 'French', 'Arabic',
  'Indonesian', 'Italian', 'Thai', 'Vietnamese', 'Russian', 'Turkish', 'Persian', 'Malay', 'Polish', 'Dutch', 'Swedish', 'Greek', 'Filipino'];
const FILM_ASPECTS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'];
const FILM_RESOLUTIONS = ['480p', '720p', '1080p', '4k'];
const FILM_SIDES = [['wide', 'Wide, the whole place'], ['reverse', 'The opposite side'], ['left', 'Left side'], ['right', 'Right side'], ['detail', 'A detail']];
const FILM_FRAMINGS = ['Extreme wide', 'Wide', 'Full body', 'Medium', 'Medium close-up', 'Close-up', 'Extreme close-up', 'Over the shoulder', 'Two-shot', 'Point of view', 'Insert'];
const FILM_CAMERAS = ['Still', 'Slow push in', 'Slow pull back', 'Pan', 'Tilt', 'Track beside', 'Orbit', 'Crane up', 'Handheld, almost still'];
// What a shot does. `family` gives its colour on the map, `mark` tells the two of a family apart.
const FILM_JOBS = [
  { id: 'question', name: 'Opens a question', mark: '?', family: 'asks' },
  { id: 'clue', name: 'Plants a clue', mark: '+', family: 'asks' },
  { id: 'danger', name: 'Brings danger closer', mark: '!', family: 'hits' },
  { id: 'reveal', name: 'Reveals', mark: '★', family: 'hits' },
  { id: 'reaction', name: 'Shows a reaction', mark: '○', family: 'rests' },
  { id: 'breather', name: 'Lets the viewer breathe', mark: '~', family: 'rests' }
];
// how the story is told
const FILM_SPEECH = [['dialogue', 'People speak'], ['narrator', 'Only a narrator speaks'], ['none', 'Nobody speaks']];
const FILM_NO_JOB = { id: '', name: 'No job yet', mark: '–', family: 'none' };
const filmJob = id => FILM_JOBS.find(j => j.id === id) || FILM_NO_JOB;

/* ---- shapes ---- */
const filmNew = (title = '', kind = 'single') => ({
  id: uid('film'), rev: 0, createdAt: Date.now(), updatedAt: 0, title, logline: '', kind,
  language: 'Tamil', speech: 'dialogue', aspect: '16:9', resolution: '1080p', medium: 'photo', look: '',
  autoCheck: true, budget: { credits: 0 }, groupSeconds: FILM_GROUP_SECONDS,
  spent: 0, running: 6,   // credits of the clips so far; clips that are made at once
  wall: {},               // what Claude said about the wall of a person or a place
  voices: {},             // voices of speakers who are not in the cast, by their name (filmKey)
  cast: [], places: [], props: [], episodeIds: [], story: null, claudeCost: 0,
  themes: [],             // music that every episode uses (filmNewSound)
  // the edit package (30): the film's folder, the save folder on the editing computer, and every episode number
  // and media file name ever given, so that none is given twice
  folder: '', editPath: '', episodeCodes: [], mediaNames: [],
  twoRead: false   // asked once that two people read the script, before the first shots of a long film
});
// `voice`: { voice, stability, similarity, preset }, set when the person sounds different in this outfit (an age)
const filmNewOutfit = (name = '') => ({ id: uid('outfit'), name, desc: '', refs: [], voice: null });
// `aka`: how the script writes the name, with commas between; `sound`: how the person sounds, in words
const filmNewCast = (name = '', charId = '') => ({ id: uid('cast'), name, charId, aka: '', desc: '', sound: '', voice: null, outfits: [filmNewOutfit('Usual')] });
const filmNewView = (name = '', side = 'wide') => ({ id: uid('view'), name, side, light: '', refs: [] });
// `tone`: the sound of the room itself (filmNewSound), laid under every shot here
const filmNewPlace = (name = '') => ({ id: uid('place'), name, desc: '', layout: '', views: [], tone: null });
const filmNewProp = (name = '') => ({ id: uid('prop'), name, desc: '', refs: [] });
// `outline`: what Claude found in the script, until the user takes it; `advice`: what it says about the story;
// `claude`: what the shots of so many letters of script have cost
const filmNewEpisode = (filmId, title = '') => ({
  id: uid('ep'), filmId, rev: 0, updatedAt: 0, title, logline: '', targetSeconds: 0,
  script: { text: '', fileName: '' }, outline: null, advice: null, claude: { cost: 0, letters: 0 }, scenes: [], joins: {},
  audio: { music: [], effects: [] },   // the cues and the effects, which hang on shots
  soundIdeas: null,                    // what Claude proposed for them, until the user takes it
  // `code`: e01, given at the first edit package and kept; `codes`: scene and shot numbers ever given;
  // `exports`: what the last package of each scene, or of the episode, held
  code: '', codes: [], exports: {}
});
// `pages`: what Claude wrote for this scene, until the user takes it; `stale`: the text changed after the shots were written;
// `writtenFor`: what the scene was when its text was written; `readSeconds`: how long the text took to read aloud
const filmNewScene = (title = '') => ({
  id: uid('scene'), title, text: '', placeId: '', light: '', time: '', summary: '', turn: '', sides: '', outfitOf: {}, shots: [], takes: [],
  voices: [],   // the takes of its lines, each with its `lineId`; here and not on the line, so that new shots lose no paid file
  castIds: [], wants: '', learns: '', tension: 5, extraSeconds: 0, beatId: '', stale: false, pages: null, writtenFor: '', readSeconds: 0,
  played: false, code: ''
});
// what a page is written from, and whether that changed afterwards
const filmSceneAsked = s => JSON.stringify([s.summary, s.wants, s.turn, s.learns, s.placeId, s.time, [...s.castIds].sort()]);
const filmBehind = s => !!s.writtenFor && !!s.text.trim() && s.writtenFor !== filmSceneAsked(s);
// `extra`: Claude added it, the script does not have it; `ends`: where everybody is, and what they hold, at its end
const filmNewShot = () => ({
  id: uid('shot'), code: '', extra: false, seconds: 3, job: '', action: '', acting: '', ends: '', framing: '', camera: '', sound: '', dialogue: [],
  viewer: '', tension: 5, castIds: [], propIds: [], viewId: '', framePrompt: '', startFrame: null, endFrame: null,
  joinNext: false, modelKey: '', approvedTakeId: '', bored: false, odd: false,
  talkAt: FILM_TALK_ROOM   // the second of the shot at which our voice starts
});
// Something that is heard and is not a line: a theme, the tone of a room, and (with more fields) a cue of
// music or an effect. `seconds`: the length wanted of a theme, 0 = a minute.
const filmNewSound = (name = '', prompt = '') => ({ id: uid('sound'), name, prompt, seconds: 0, takes: [], approvedTakeId: '' });
// music from the start of shot `fromShotId` (and `offset` seconds) to the end of `toShotId`; a theme, else its own takes
const filmNewCue = () => ({ ...filmNewSound(), themeId: '', fromShotId: '', toShotId: '', offset: 0, fadeIn: 1, fadeOut: 2, gain: 0.35 });
const filmNewEffect = () => ({ ...filmNewSound(), shotId: '', offset: 0, gain: 0.8 });
// `lang`: only when it is not the language of the film; `original`: the words of the script, when `line` has others
// `spoken`: other words for the voice (tags, spelling), empty = the line; `way`: how a line with the mouth seen is
// said, '' until the user chooses, 'native' (the video model says it) or 'lipsync' (our voice)
const filmNewLine = () => ({ id: uid('line'), castId: '', speaker: '', line: '', lang: '', original: '', suggestion: '', delivery: '', onScreen: true, spoken: '', way: '', approvedTakeId: '' });

// Gives a record from storage, a backup or the folder every field it needs. What is there stays,
// also fields this version does not know.
function filmFill(empty, raw) {
  const out = { ...raw };
  for (const [key, value] of Object.entries(empty)) {
    const have = out[key];
    const right = value === null ? have !== undefined
      : Array.isArray(value) ? Array.isArray(have)
      : typeof have === typeof value && have !== null && !Array.isArray(have);
    if (!right) out[key] = value;
  }
  return out;
}
const filmFillAll = (list, make) => (Array.isArray(list) ? list : []).filter(x => x && typeof x === 'object' && !Array.isArray(x)).map(x => filmFill(make(), x));
const filmWholeSounds = (list, make) => filmFillAll(list, make).map(sound => ({ ...sound, takes: filmFillAll(sound.takes, filmNewVoiceTake) }));

function filmWhole(raw) {
  const film = filmFill(filmNew(), raw);
  film.cast = filmFillAll(film.cast, filmNewCast);
  for (const c of film.cast) c.outfits = c.outfits.length ? filmFillAll(c.outfits, filmNewOutfit) : [filmNewOutfit('Usual')];
  film.places = filmFillAll(film.places, filmNewPlace);
  for (const p of film.places) p.views = filmFillAll(p.views, filmNewView);
  film.props = filmFillAll(film.props, filmNewProp);
  for (const p of film.places) p.tone = p.tone && typeof p.tone === 'object' ? filmWholeSounds([p.tone], filmNewSound)[0] : null;
  film.themes = filmWholeSounds(film.themes, filmNewSound);
  film.story = film.story && typeof film.story === 'object' ? filmWholeStory(film.story) : null;
  return film;
}
function filmWholeEpisode(raw) {
  const episode = filmFill(filmNewEpisode(''), raw);
  episode.scenes = filmFillAll(episode.scenes, filmNewScene);
  episode.audio = { music: filmWholeSounds(episode.audio.music, filmNewCue), effects: filmWholeSounds(episode.audio.effects, filmNewEffect) };
  for (const scene of episode.scenes) {
    scene.takes = filmFillAll(scene.takes, filmNewTake);
    scene.voices = filmFillAll(scene.voices, filmNewVoiceTake);
    scene.shots = filmFillAll(scene.shots, filmNewShot);
    for (const shot of scene.shots) shot.dialogue = filmFillAll(shot.dialogue, filmNewLine);
    const p = scene.pages;
    scene.pages = typeof p?.text === 'string' ? { id: '', note: '', ...p, sent: Array.isArray(p.sent) ? p.sent : [], ledger: filmRows(p.ledger) } : null;
  }
  return episode;
}

// every file named anywhere in a record: blob id -> name
function filmFiles(value, found = new Map()) {
  if (value && typeof value === 'object') {
    if (typeof value.blobId === 'string' && value.blobId) found.set(value.blobId, value.name || '');
    for (const v of Object.values(value)) filmFiles(v, found);
  }
  return found;
}

/* ---- copies get ids of their own; what belongs to a made clip stays with the first one ---- */
const filmCopyShot = shot => ({
  ...structuredClone(shot), id: uid('shot'), code: '', joinNext: false, approvedTakeId: '', bored: false, odd: false,
  dialogue: shot.dialogue.map(d => ({ ...d, id: uid('line'), approvedTakeId: '' }))
});
const filmCopyScene = scene => ({
  ...structuredClone(scene), id: uid('scene'), code: '', takes: [], voices: [],
  shots: scene.shots.map(s => ({ ...filmCopyShot(s), joinNext: s.joinNext }))
});
const filmCopyEpisode = (episode, title) => ({
  ...structuredClone(episode), id: uid('ep'), rev: 0, title, joins: {}, audio: { music: [], effects: [] }, soundIdeas: null, advice: null, code: '', codes: [], exports: {}, scenes: episode.scenes.map(filmCopyScene)
});

/* ---- time ---- */
const filmShotSeconds = shot => Math.max(0, Number(shot.seconds) || 0);
const filmSeconds = shots => Math.round(shots.reduce((sum, s) => sum + filmShotSeconds(s), 0) * 10) / 10;
const filmEpisodeShots = episode => episode.scenes.flatMap(s => s.shots);
const filmSum = episode => ({
  id: episode.id, title: episode.title, targetSeconds: episode.targetSeconds,
  seconds: filmSeconds(filmEpisodeShots(episode)), scenes: episode.scenes.length, shots: filmEpisodeShots(episode).length
});
// 7.5 -> "7.5 s", 95 -> "1:35", 3700 -> "1:01:40"
function filmClock(seconds) {
  if (seconds < 60) return `${Math.round(seconds * 10) / 10} s`;
  const all = Math.round(seconds), two = n => String(n).padStart(2, '0');
  const h = Math.floor(all / 3600), m = Math.floor(all / 60) % 60, s = all % 60;
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}
// "1:30", "90", "90 s" or "1.5 min" -> 90
const filmParseClock = text => String(text).replace(/[^\d:.]/g, '').split(':').reduce((sum, part) => sum * 60 + (Number(part) || 0), 0)
  * (/^[\d.\s]+m/i.test(String(text).trim()) ? 60 : 1);

/* ---- groups: shots that are made in one clip ---- */
function filmGroups(scene) {
  const groups = [];
  scene.shots.forEach((shot, i) => {
    if (i && scene.shots[i - 1].joinNext) groups.at(-1).push(shot);
    else groups.push([shot]);
  });
  return groups;
}
function filmSetGroups(scene, groups) {
  scene.shots = groups.flat();
  for (const group of groups) group.forEach((shot, i) => { shot.joinNext = i < group.length - 1; });
}
const filmFitsClip = (shots, max = FILM_CLIP_SECONDS) => filmSeconds(shots) + FILM_CLIP_ROOM <= max;

// Undoes joins that cannot stay: after the last shot, or longer than one clip. True when it had to.
function filmRepairGroups(scene) {
  let changed = false, clip = [];
  scene.shots.forEach((shot, i) => {
    const next = scene.shots[i + 1];
    clip.push(shot);
    if (shot.joinNext && !(next && filmFitsClip([...clip, next]))) {
      shot.joinNext = false;
      changed = true;
    }
    if (!shot.joinNext) clip = [];
  });
  return changed;
}

function filmGroupScene(scene, max) {
  const groups = [];
  for (const shot of scene.shots) {
    if (groups.length && filmFitsClip([...groups.at(-1), shot], Math.min(max, FILM_CLIP_SECONDS))) groups.at(-1).push(shot);
    else groups.push([shot]);
  }
  filmSetGroups(scene, groups);
}

// One step up (-1) or down (1). Inside its clip a shot changes places with the next one; from the
// edge it leaves the clip and passes the neighbouring one as a whole.
function filmMoveShot(scene, id, step) {
  const groups = filmGroups(scene);
  const g = groups.findIndex(group => group.some(s => s.id === id)), group = groups[g];
  const at = group.findIndex(s => s.id === id);
  if (group[at + step]) [group[at], group[at + step]] = [group[at + step], group[at]];
  else if (groups[g + step]) groups.splice(step > 0 ? g + 2 : g - 1, 0, group.splice(at, 1));
  else return false;
  filmSetGroups(scene, groups.filter(x => x.length));
  return true;
}
function filmRemoveShot(scene, id) {
  filmSetGroups(scene, filmGroups(scene).map(group => group.filter(s => s.id !== id)).filter(x => x.length));
}
// `change` moves or removes shots. The music keeps lying between its two shots: an end whose shot is gone moves in
// to the next one of the cue that is left, and ends that changed places are turned round.
function filmKeepCues(episode, change) {
  const order = () => filmEpisodeShots(episode).map(s => s.id), before = order();
  const held = episode.audio.music.map(cue => {
    const a = before.indexOf(cue.fromShotId), b = before.indexOf(cue.toShotId);
    return a < 0 ? [] : before.slice(a, Math.max(a, b) + 1);
  });
  change();
  const after = order();
  episode.audio.music.forEach((cue, i) => {
    const left = held[i].filter(id => after.includes(id));
    if (!left.length) return;
    if (!after.includes(cue.fromShotId)) cue.fromShotId = left[0];
    if (!after.includes(cue.toShotId)) cue.toShotId = left.at(-1);
    if (held[i].length > 1 && after.indexOf(cue.fromShotId) > after.indexOf(cue.toShotId)) [cue.fromShotId, cue.toShotId] = [cue.toShotId, cue.fromShotId];
  });
}
// after the shot `afterId`, or at the end; between two shots of one clip it becomes part of that clip
function filmInsertShot(scene, shot, afterId = '') {
  const groups = filmGroups(scene);
  const g = groups.findIndex(group => group.some(s => s.id === afterId));
  const at = g < 0 ? -1 : groups[g].findIndex(s => s.id === afterId);
  if (g < 0) groups.push([shot]);
  else if (at < groups[g].length - 1) groups[g].splice(at + 1, 0, shot);
  else groups.splice(g + 1, 0, [shot]);
  filmSetGroups(scene, groups);
  filmRepairGroups(scene);
}

/* ---- who, where, with what ---- */
const filmOutfit = (member, scene) => member.outfits.find(o => o.id === scene.outfitOf[member.id]) || member.outfits[0];
const filmWords = text => new Set(String(text).toLowerCase().match(/[\p{L}\p{M}]+/gu) || []);
// the first view of the place whose light is the light of the scene
function filmFittingView(place, scene) {
  const want = filmWords(`${scene.light} ${scene.time}`);
  return want.size ? place.views.find(v => [...filmWords(v.light)].some(w => want.has(w))) : place.views[0];
}
// how often something of the library is used: in scenes for a place or an outfit, else in shots
function filmUses(episode, kind, id) {
  const shots = filmEpisodeShots(episode);
  if (kind === 'place') return episode.scenes.filter(s => s.placeId === id).length;
  if (kind === 'outfit') return episode.scenes.filter(s => Object.values(s.outfitOf).includes(id)).length;
  if (kind === 'view') return shots.filter(s => s.viewId === id).length;
  if (kind === 'prop') return shots.filter(s => s.propIds.includes(id)).length;
  if (kind === 'theme') return episode.audio.music.filter(c => c.themeId === id).length;
  return shots.filter(s => s.castIds.includes(id) || s.dialogue.some(d => d.castId === id)).length;
}

/* ---- names, as people and Claude write them ---- */
const filmTrim = text => String(text ?? '').trim();
const filmKey = name => filmTrim(name).toLowerCase().replace(/\s+/g, ' ');
const filmAka = item => filmTrim(item.aka).split(',').map(filmTrim).filter(Boolean);
// `loose`: "MEENA (V.O.)" is Meena too
function filmNamed(list, name, loose = false) {
  const key = filmKey(name), bare = filmKey(key.replace(/\([^)]*\)/g, ''));
  if (!key) return undefined;
  return list.find(x => filmKey(x.name) === key) || list.find(x => filmAka(x).some(a => filmKey(a) === key)) || (loose && bare !== key ? filmNamed(list, bare) : undefined);
}
const filmRows = list => (Array.isArray(list) ? list : []).filter(x => x && typeof x === 'object');

/* ---- a script ---- */
const FILM_LONG_LINE = 320;   // a longer line is cut after its sentences, because a scene can begin inside a paragraph
// the script as lines that can be counted; `glue` stands in front of a line when lines are put together again
const filmLines = script => script.replace(/\r\n?/g, '\n').split('\n').flatMap(line => (line.length <= FILM_LONG_LINE ? [line]
  : line.split(/(?<=[.!?…।]["'”’»)\]]*\s+)(?=\S)|(?<=[。！？][」』”]?)(?=[^」』”\s])/u)).map((text, i) => ({ text, glue: i ? '' : '\n' })));
const filmNumbered = (lines, from = 1) => lines.map((l, i) => l.text.trim() && `${from + i}| ${l.text.trimEnd()}`).filter(Boolean).join('\n');
const filmPart = (lines, from, to) => lines.slice(from - 1, to).map((l, i) => (i ? l.glue : '') + l.text).join('').replace(/^\s*\n|\s+$/g, '');
// where parts begin: `first_line` of each, in order, without those that cannot be
const filmStarts = (list, count) => [...new Map(filmRows(list).filter(x => Number.isInteger(x.first_line) && x.first_line >= 1 && x.first_line <= count).map(x => [x.first_line, x])).values()]
  .sort((a, b) => a.first_line - b.first_line);

// the headings of episodes in a script that names them
const FILM_EPISODE_HEAD = /^[\s#*_=-]*(?:(?:episode|ep|part|reel|chapter|எபிசோட்|எபிசோடு|பகுதி|பாகம்|அத்தியாயம்|ரீல்)[\s.:#-]*(?:\d+|[ivx]+|one|two|three|four|five|six|seven|eight|nine|ten)(?![\p{L}\p{M}\p{N}])|第\s*[\d一二三四五六七八九十]+\s*[話回部])[^\n]{0,80}$/iu;
const filmEpisodeHeads = lines => lines.map((l, i) => ({ title: l.text.replace(/^[\s#*_=-]+|[\s#*_=]+$/g, ''), first_line: i + 1 })).filter((x, i) => FILM_EPISODE_HEAD.test(lines[i].text));

// Text typed with a font from before Unicode (Bamini and others) looks like "vd;d Ntz;Lk;" to everybody else.
function filmOldFont(text) {
  const words = text.match(/\S+/g)?.length || 0, letters = text.match(/\p{L}/gu)?.length || 0;
  const cut = text.match(/[A-Za-z];(?=[A-Za-z\s.,?!"]|$)/g)?.length || 0, high = text.match(/[\u0080-\u00ff]/g)?.length || 0;
  return words >= 8 && (cut / words > 0.15 || high / (letters || 1) > 0.3);
}

/* ---- is every line of the script in the shots, word for word? ---- */
const filmBare = text => text.normalize('NFC').toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
// What people say in a text: "Meena: ...", or the name on a line of its own and the words below it.
// In prose without these, what stands in quotes.
function filmSpoken(text, names) {
  const known = new Set(names.map(filmKey)), lines = text.split('\n').map(filmTrim), found = [];
  const isName = s => known.has(filmKey(s.replace(/\([^)]*\)|[*_#]/g, '')));
  const cue = line => {
    const m = line.match(/^([^:：]{1,60})[:：]\s*(.*)$/);
    return m && isName(m[1]) ? { who: filmTrim(m[1]), said: m[2] } : line && isName(line) ? { who: line, said: '' } : null;
  };
  const spaced = lines.join('\n').trim().includes('\n\n');   // without empty lines nobody can say where the words end
  lines.forEach((line, i) => {
    const head = cue(line), said = head?.said ? [head.said] : [];
    if (!head) return;
    if (!head.said) for (let k = i + 1; lines[k] && !cue(lines[k]) && (spaced || !said.length); k++) if (!/^\([^)]*\)$/.test(lines[k])) said.push(lines[k]);
    if (said.length) found.push({ who: head.who, text: said.join(' ') });
  });
  return found.length ? found : [...text.matchAll(/[“"«「]([^“”"«»「」]{2,400})[”"»」]/g)].map(m => ({ who: '', text: m[1].trim() }));
}
const filmQuote = text => `“${text.length > 90 ? text.slice(0, 88).trimEnd() + '…' : text}”`;

function filmScriptCheck(film, scene) {
  const none = { missing: [], changed: new Set() };
  if (film.speech !== 'dialogue' || !scene.text.trim() || !scene.shots.length) return none;
  const lines = scene.shots.flatMap(s => s.dialogue).filter(d => d.line.trim()), script = filmBare(scene.text);
  const shown = filmBare(lines.map(d => d.original || d.line).join(' ')) + '|' + filmBare(scene.shots.map(s => s.action).join(' '));
  const names = film.cast.flatMap(m => [m.name, ...filmAka(m)]).concat(lines.map(d => d.speaker)).filter(filmTrim);
  return {
    missing: filmSpoken(scene.text, names).filter(x => x.text.split(/[.!?…।。！？]+/).some(part => !shown.includes(filmBare(part)))),
    changed: new Set(lines.filter(d => !script.includes(filmBare(d.original || d.line))))
  };
}

/* ---- hints: advice the app counts by itself ---- */
// pieces in a row that are alike, however many there are, are told once
function filmRuns(list, alike, least, tell) {
  for (let from = 0, i = 1; i <= list.length; i++) {
    if (i < list.length && alike(list[i - 1], list[i])) continue;
    if (i - from >= least) tell(list[from], list[i - 1], i - from);
    from = i;
  }
}

function filmHints(film, episode) {
  const hints = [];
  episode.scenes.forEach((scene, i) => {
    if (scene.stale && scene.shots.length) hints.push({ sceneId: scene.id, shotId: '', label: String(i + 1), kind: 'stale', text: 'The pages of this scene changed after its shots were written. “Write the shots again” makes them fit.' });
  });
  const all = episode.scenes.flatMap((scene, i) => scene.shots.map((shot, k) => ({ scene, shot, label: `${i + 1}.${k + 1}`, next: scene.shots[k + 1] })));
  const say = (x, kind, text) => hints.push({ sceneId: x.scene.id, shotId: x.shot.id, label: x.label, kind, text });

  for (const [i, x] of all.entries()) {
    const { shot, scene, next } = x;
    const spoken = shot.dialogue.reduce((n, d) => n + d.line.trim().length, 0), seconds = filmShotSeconds(shot);
    if (!shot.job) say(x, 'job', 'This shot has no job. Cut it, or say what it does.');
    if (shot.bored) say(x, 'bored', 'You got bored here while playing.');
    if (shot.odd) say(x, 'odd', 'You marked it on the wall: it does not fit the other shots.');
    if (!scene.takes.some(t => t.id === shot.approvedTakeId) && scene.takes.filter(t => t.kind === 'draft' && t.state === 'ready' && t.shotIds.includes(shot.id)).length >= FILM_DRAFTS_ENOUGH) {
      say(x, 'drafts', 'Change the shot, not only the words: a simpler action, two shorter shots, another angle, or hide the hard part.');
    }
    if (!shot.viewer.trim() && shot.job !== 'breather') say(x, 'question', 'What does the viewer ask here? No question is written.');
    if (shot.job === 'reveal' && all[i + 1] && !all[i + 1].shot.viewer.trim()) say(x, 'closed', `A question closes here, and ${all[i + 1].label} opens no new one.`);
    const measured = shot.dialogue.every(d => !d.line.trim() || filmUsesVoice(film, d) && filmLineTake(scene, d)?.seconds);
    if (filmShotNeeds(film, scene, shot)) say(x, 'talk', `The voice takes ${filmClock(filmShotTalk(film, scene, shot))} to say this, and the shot is ${filmClock(seconds)}.`);
    else if (!measured && seconds && spoken / seconds > FILM_SPEECH_RATE) say(x, 'talk', `Too much talk for ${filmClock(seconds)}: about ${filmClock(Math.ceil(spoken / FILM_SPEECH_RATE))} are needed.`);
    const moves = new Set([...shot.camera.toLowerCase().matchAll(/\b(push|pull|pan|tilt|track|orbit|zoom|crane)(?:e?s|n?ing|n?ed|d)?\b/g)].map(m => m[1]));
    if (moves.size > 1) say(x, 'camera', `Two camera moves (${[...moves].join(', ')}). One is steadier.`);
    if (!shot.viewId && film.places.find(p => p.id === scene.placeId)?.views.length) say(x, 'view', 'The place has views, but none is chosen for this shot.');
    const size = shot.framing.trim().toLowerCase();
    if (next && size && next.framing.trim().toLowerCase() === size && shot.castIds.some(id => next.castIds.includes(id))) {
      say(x, 'size', `The same person in the same size as in the next shot (${shot.framing.trim()}): the cut will look like a jump.`);
    }
  }
  if (film.speech !== 'dialogue') {
    for (const x of all) {
      if (film.speech === 'none' ? x.shot.dialogue.some(d => d.line.trim()) : x.shot.dialogue.some(d => d.onScreen && d.line.trim())) {
        say(x, 'speech', film.speech === 'none' ? 'Nobody speaks in this film, but this shot has a line.' : 'Only the narrator speaks in this film, but here we see somebody say a line.');
      }
    }
  }
  filmRuns(all, (a, b) => a.shot.tension === b.shot.tension, 3, (a, b, n) => say(a, 'flat', `${n} shots in a row have the tension ${a.shot.tension} (${a.label} to ${b.label}).`));
  filmRuns(all, (a, b) => a.shot.tension >= 8 && b.shot.tension >= 8, 4, (a, b, n) => say(a, 'rest', `${n} shots in a row at 8 or higher (${a.label} to ${b.label}). Let the viewer rest once.`));
  for (const [i, scene] of episode.scenes.entries()) {
    const speakers = new Set(scene.shots.flatMap(s => s.dialogue.filter(d => d.onScreen && d.line.trim()).map(d => d.castId || d.speaker.trim().toLowerCase())).filter(Boolean));
    if (speakers.size > 1 && !scene.shots.some(s => s.job === 'reaction')) {
      hints.push({ sceneId: scene.id, shotId: '', label: String(i + 1), kind: 'listen', text: 'Two people talk, and no shot shows the one who listens. Give the listener a reaction shot.' });
    }
    const { missing, changed } = filmScriptCheck(film, scene);
    for (const x of missing) hints.push({ sceneId: scene.id, shotId: '', label: String(i + 1), kind: 'missing', text: `In the script, but not in the shots: ${x.who ? x.who + ': ' : ''}${filmQuote(x.text)}` });
    scene.shots.forEach((shot, k) => {
      for (const d of shot.dialogue) if (changed.has(d)) hints.push({ sceneId: scene.id, shotId: shot.id, label: `${i + 1}.${k + 1}`, kind: 'changed', text: `The script does not have this line word for word: ${filmQuote(d.original || d.line)}` });
    });
  }
  return hints;
}

/* ---- what Claude finds in a script ---- */
// Its first answer -> the list the user looks at. The scenes get their details later, some at a time.
function filmOutline(lines, out) {
  const starts = filmStarts(out.scenes, lines.length);
  const once = list => filmRows(list).filter((x, i, all) => filmKey(x.name) && all.findIndex(y => filmKey(y.name) === filmKey(x.name)) === i);
  return {
    id: uid('outline'), title: filmTrim(out.title), logline: filmTrim(out.logline),
    before: starts.length ? filmPart(lines, 1, starts[0].first_line - 1) : '',
    // `use`: 'saved' or 'new', when a saved character has the same name; the user says which
    cast: once(out.cast).map(x => ({
      name: filmTrim(x.name), aka: [...new Set((Array.isArray(x.script_names) ? x.script_names : []).map(n => filmTrim(n).replace(/,/g, ' ')).filter(n => n && n !== filmTrim(x.name)))].join(', '),
      desc: filmTrim(x.who), looks: filmTrim(x.looks), invented: x.invented === true, sound: filmTrim(x.sound), use: '',
      outfits: once(x.outfits).map(o => ({ name: filmTrim(o.name), desc: filmTrim(o.description) }))
    })),
    places: once(out.places).map(x => ({ name: filmTrim(x.name), desc: filmTrim(x.description), layout: filmTrim(x.layout) })),
    props: once(out.props).map(x => ({ name: filmTrim(x.name), desc: filmTrim(x.description) })),
    scenes: starts.map((x, i) => ({
      title: filmTrim(x.title), text: filmPart(lines, x.first_line, i + 1 < starts.length ? starts[i + 1].first_line - 1 : lines.length),
      done: false, place: '', light: '', time: '', summary: '', turn: '', sides: '', cast: []
    }))
  };
}
// the details of some scenes; returns how many came
function filmOutlineAdd(outline, out) {
  let came = 0;
  for (const x of filmRows(out.scenes)) {
    const scene = outline.scenes[x.number - 1];
    if (!scene || scene.done) continue;
    scene.done = true;
    for (const key of ['place', 'light', 'time', 'summary', 'turn', 'sides']) scene[key] = filmTrim(x[key]);
    scene.cast = filmRows(x.cast).map(c => ({ name: filmTrim(c.name), outfit: filmTrim(c.outfit) }));
    came++;
  }
  return came;
}

// Puts an outline into the film: what the film has already is used and not changed.
// `chars`: name (as filmKey) -> id of the saved character. Returns what was added.
function filmUseOutline(film, episode, outline, chars = new Map()) {
  const added = { cast: [], outfits: [], places: [], props: [] };
  const put = (list, kind, item) => { list.push(item); added[kind].push(item.id); return item; };
  const people = new Map();
  for (const x of outline.cast) {
    const key = filmKey(x.name), charId = chars.get(key) || '';
    const member = filmNamed(film.cast, x.name) || charId && film.cast.find(m => m.charId === charId)
      || put(film.cast, 'cast', { ...filmNewCast(x.name, charId), desc: x.desc, sound: x.sound });
    member.aka = [...new Set([...filmAka(member), ...x.aka.split(',').map(filmTrim)])].filter(Boolean).join(', ');
    for (const o of x.outfits) if (!filmNamed(member.outfits, o.name)) put(member.outfits, 'outfits', { ...filmNewOutfit(o.name), desc: o.desc });
    people.set(key, member);
  }
  for (const x of outline.places) if (!filmNamed(film.places, x.name)) put(film.places, 'places', { ...filmNewPlace(x.name), desc: x.desc, layout: x.layout });
  for (const x of outline.props) if (!filmNamed(film.props, x.name)) put(film.props, 'props', { ...filmNewProp(x.name), desc: x.desc });
  episode.scenes = outline.scenes.map(x => {
    const scene = { ...filmNewScene(x.title), text: x.text, light: x.light, time: x.time, summary: x.summary, turn: x.turn, sides: x.sides };
    if (x.place) scene.placeId = (filmNamed(film.places, x.place) || put(film.places, 'places', filmNewPlace(x.place))).id;
    for (const c of x.cast) {
      const member = people.get(filmKey(c.name)) || filmNamed(film.cast, c.name, true), outfit = member && filmNamed(member.outfits, c.outfit);
      if (outfit && outfit !== member.outfits[0]) scene.outfitOf[member.id] = outfit.id;
    }
    return scene;
  });
  return added;
}

/* ---- Claude's shots ---- */
const filmSceneLight = scene => [scene.time, scene.light].map(filmTrim).filter(Boolean).join(', ');
// The view a shot names, in the light of the scene. A place that has none like it gets one; `made` lists those.
function filmViewFor(place, scene, name, side, made) {
  if (!place || !filmTrim(name)) return '';
  const light = filmSceneLight(scene), want = filmWords(light);
  const inside = (a, b) => [...a].every(w => b.has(w));
  const fits = v => { const has = filmWords(v.light); return inside(has, want) || inside(want, has); };
  let view = place.views.find(v => filmKey(v.name) === filmKey(name) && fits(v));
  if (!view) {
    view = { ...filmNewView(filmTrim(name), FILM_SIDES.some(([id]) => id === side) ? side : 'wide'), light };
    place.views.push(view);
    made.push([place.id, view.id]);
  }
  return view.id;
}

// One shot as Claude writes it -> a record, or the changed `shot`: its pictures and clips stay.
function filmShotFrom(film, scene, raw, made = [], shot = filmNewShot()) {
  const between = (value, low, high, step) => Math.min(high, Math.max(low, Math.round(Number(value) / step) * step));
  const ids = (list, names) => [...new Set((Array.isArray(names) ? names : []).map(n => filmNamed(list, n, true)?.id).filter(Boolean))];
  const before = [...shot.dialogue];   // a line that stays word for word stays the same record
  const dialogue = film.speech === 'none' ? [] : filmRows(raw.dialogue).filter(d => filmTrim(d.line)).map(d => {
    const at = before.findIndex(old => old.line === filmTrim(d.line)), old = at < 0 ? null : before.splice(at, 1)[0];
    const member = filmNamed(film.cast, d.speaker, true), line = filmTrim(d.line), original = filmTrim(d.original), other = filmTrim(d.suggestion);
    return {
      ...filmNewLine(), ...old, castId: member?.id || '', speaker: member ? '' : filmTrim(d.speaker), line, delivery: filmTrim(d.delivery),
      lang: filmKey(d.language) === filmKey(film.language) ? '' : filmTrim(d.language), original: original === line ? '' : original,
      suggestion: [line, original].includes(other) ? '' : other, onScreen: film.speech === 'dialogue' && d.on_screen === true
    };
  });
  const castIds = ids(film.cast, raw.cast);
  for (const d of dialogue) if (d.onScreen && d.castId && !castIds.includes(d.castId)) castIds.push(d.castId);
  return Object.assign(shot, {
    extra: raw.in_script === false, seconds: between(raw.seconds, 0.5, FILM_CLIP_SECONDS - FILM_CLIP_ROOM, 0.5) || 3, job: filmJob(raw.job).id,
    tension: Number.isFinite(Number(raw.tension)) ? between(raw.tension, 0, 10, 1) : 5, dialogue, castIds, propIds: ids(film.props, raw.props),
    viewId: filmViewFor(film.places.find(p => p.id === scene.placeId), scene, raw.view, raw.side, made),
    ...Object.fromEntries([['action', 'action'], ['acting', 'acting'], ['ends', 'ends'], ['framing', 'framing'], ['camera', 'camera'], ['sound', 'sound'], ['viewer', 'viewer_question'], ['framePrompt', 'frame_prompt']]
      .map(([ours, theirs]) => [ours, filmTrim(raw[theirs])]))
  });
}
// the other way: a shot as Claude writes it
function filmShotOut(film, scene, shot) {
  const names = (list, ids) => ids.map(id => list.find(x => x.id === id)?.name).filter(Boolean);
  const view = film.places.find(p => p.id === scene.placeId)?.views.find(v => v.id === shot.viewId);
  return {
    seconds: filmShotSeconds(shot), job: shot.job, in_script: !shot.extra, action: shot.action, acting: shot.acting, ends: shot.ends, framing: shot.framing, camera: shot.camera, sound: shot.sound,
    dialogue: shot.dialogue.map(d => ({
      speaker: names(film.cast, [d.castId])[0] || d.speaker, line: d.line, original: d.original || d.line, language: d.lang || film.language,
      delivery: d.delivery, on_screen: d.onScreen, suggestion: d.suggestion
    })),
    viewer_question: shot.viewer, tension: shot.tension, cast: names(film.cast, shot.castIds), props: names(film.props, shot.propIds),
    view: view?.name || '', side: view?.side || 'wide', frame_prompt: shot.framePrompt
  };
}

// Claude's changes to the shots of a scene. Its numbers are those of the shots as they are now.
function filmFixShots(film, scene, out, made = []) {
  const lines = scene.shots.flatMap(s => s.dialogue);
  const now = [...scene.shots], done = { changed: 0, added: 0, removed: 0 }, last = new Map();   // number -> the shot a new one goes after
  for (const x of filmRows(out.shots)) {
    const at = now[x.number - 1];
    if (x.place === 'replace') {
      if (at) { filmShotFrom(film, scene, x, made, at); done.changed++; }
    } else if (at || x.number === 0) {
      const shot = filmShotFrom(film, scene, x, made), after = last.get(x.number) || at;
      if (after) filmInsertShot(scene, shot, after.id);
      else scene.shots.unshift(shot);
      last.set(x.number, shot);
      done.added++;
    }
  }
  for (const n of new Set(Array.isArray(out.remove) ? out.remove : [])) {
    if (!now[n - 1] || scene.shots.length < 2) continue;
    filmRemoveShot(scene, now[n - 1].id);
    done.removed++;
  }
  filmCarryLines(scene, lines);
  filmRepairGroups(scene);
  return done;
}

// how many seconds of the planned length belong to a scene, by the length of its text; 0 when nothing is planned
const filmLetters = scene => (scene.text.trim() || scene.summary).length;
function filmShare(episode, scene) {
  const all = episode.scenes.reduce((n, s) => n + filmLetters(s), 0);
  return episode.targetSeconds && all ? Math.max(2, Math.round(episode.targetSeconds * filmLetters(scene) / all)) : 0;
}

/* ---- the tension map ---- */
// one piece per shot; for a long episode one per scene, unless `sceneId` asks for the shots of a scene
function filmMap(episode, sceneId = '') {
  const scenes = episode.scenes.map((scene, i) => ({ scene, i })).filter(x => !sceneId || x.scene.id === sceneId);
  const byScene = !sceneId && filmEpisodeShots(episode).length > FILM_MAP_SHOTS;
  let at = 0;
  const pieces = scenes.flatMap(({ scene, i }) => byScene
    ? [{
      sceneId: scene.id, shotId: '', label: String(i + 1), seconds: filmSeconds(scene.shots), text: scene.title,
      tension: Math.max(0, ...scene.shots.map(s => s.tension)),
      average: scene.shots.length ? Math.round(scene.shots.reduce((n, s) => n + s.tension, 0) / scene.shots.length * 10) / 10 : 0
    }]
    : scene.shots.map((shot, k) => ({ sceneId: scene.id, shotId: shot.id, label: `${i + 1}.${k + 1}`, seconds: filmShotSeconds(shot), text: shot.action, tension: shot.tension, job: shot.job }))
  ).filter(p => p.seconds > 0).map(p => {
    const from = at;
    at = Math.round((at + p.seconds) * 10) / 10;
    return { ...p, from };
  });
  return { byScene, pieces, seconds: at };
}
/* ---- the Story room: from an idea to a script (js/23-film-story.js) ---- */
const FILM_STARTS = [['idea', 'An idea'], ['script', 'A script that is ready'], ['book', 'A book, a story or a real event'], ['next', 'The next episode']];
const FILM_SIZES = [['reel', 'A reel, 30 to 90 s'], ['reels', 'One story in several reels'], ['short', 'A short, 3 to 15 min'], ['episode', 'An episode, 20 to 45 min'], ['feature', 'A movie, 80 to 120 min']];
const FILM_LONG_SIZES = ['episode', 'feature'];   // their scenes are one list, written some at a time
const FILM_READ_IN = ['English', 'Tanglish', 'Tamil'];
const FILM_PREMISE = [['promise', 'What the viewer comes for, in one sentence'], ['who', 'Who'], ['wants', 'Wants what'], ['against', 'Against whom or what'], ['stake', 'What they lose if they fail'], ['ending', 'How it ends']];
const FILM_PERSON = [['want', 'What they want'], ['need', 'What they need'], ['fear', 'What they fear'], ['secret', 'Their secret'], ['wrongBelief', 'The wrong thing they believe'], ['change', 'How they change'], ['speech', 'How they speak: region, age, words they use and never use']];
const FILM_LEDGER_KINDS = [['question', 'Question'], ['setup', 'Setup'], ['secret', 'Secret']];
const FILM_KNOWS = [['viewer', 'the viewer knows, the character does not'], ['character', 'a character knows, the viewer does not'], ['both', 'both know'], ['nobody', 'nobody knows yet']];

// `at`: level -> when it was last decided or changed; `ask`: level -> what Claude asked and proposed, and the draft
const filmNewStory = () => ({
  start: '', idea: '', size: 'reel', targetSeconds: 0, episodes: 1, read: 'English',
  promise: '', premise: { who: '', wants: '', against: '', stake: '', ending: '' },
  people: [], beats: [], ledger: [], versions: [], at: {}, ask: {}
});
const filmNewPerson = () => ({ id: uid('who'), castId: '', lead: false, want: '', need: '', fear: '', secret: '', wrongBelief: '', change: '', speech: '' });
const filmNewBeat = () => ({ id: uid('beat'), episodeId: '', name: '', text: '', tension: 5 });
const filmNewEntry = () => ({ id: uid('open'), kind: 'question', text: '', opens: '', reminders: [], closes: '', knows: 'nobody' });
function filmWholeStory(raw) {
  const story = filmFill(filmNewStory(), raw);
  story.premise = filmFill(filmNewStory().premise, story.premise);
  story.people = filmFillAll(story.people, filmNewPerson);
  story.beats = filmFillAll(story.beats, filmNewBeat);
  story.ledger = filmFillAll(story.ledger, filmNewEntry);
  story.versions = filmFillAll(story.versions, () => ({ at: 0, note: '', data: {} }));
  return story;
}

/* what Claude proposes, taken on nothing: trimmed, and every field there */
const filmClean = (raw, keys) => Object.fromEntries(keys.map(k => [k, filmTrim(raw?.[k])]));
const filmTension = value => value !== '' && value !== null && Number.isFinite(Number(value)) ? Math.min(10, Math.max(0, Math.round(Number(value)))) : 5;
// one proposal of a level: the premise as an object, the others as a list
function filmIdea(level, raw) {
  if (level === 'premise') return filmClean(raw, FILM_PREMISE.map(([k]) => k));
  if (level === 'people') {
    return filmRows(raw?.people).map(x => ({ id: uid('who'), ...filmClean(x, ['name', 'who', 'looks', 'sound', ...FILM_PERSON.map(([k]) => k)]), wrongBelief: filmTrim(x.wrong_belief), lead: x.lead === true, use: '' })).filter(x => x.name);
  }
  if (level === 'beats') {
    return filmRows(raw?.beats).map(x => ({ id: uid('beat'), episode: Math.max(1, Math.round(Number(x.episode)) || 1), ...filmClean(x, ['name', 'text']), tension: filmTension(x.tension) })).filter(x => x.name || x.text);
  }
  return filmRows(raw?.scenes).map(x => ({
    id: uid('scene'), ...filmClean(x, ['title', 'place', 'place_description', 'place_layout', 'time', 'light', 'wants', 'turn', 'learns', 'summary', 'sides']),
    tension: filmTension(x.tension), beat: Math.round(Number(x.beat)) || 0, cast: filmRows(x.cast).map(c => filmClean(c, ['name', 'outfit'])).filter(c => c.name)
  })).filter(x => x.title || x.summary);
}
// Puts one field (of the premise), person, beat or scene of a proposal into the draft. A person takes the place
// of the one with the same name, a beat or scene of the one at the same position.
function filmTake(level, draft, proposal, at) {
  if (level === 'premise') return { ...draft, [at]: proposal[at] };
  const item = structuredClone(proposal[at]), list = [...draft];
  if (level === 'people') {
    const i = list.findIndex(x => filmKey(x.name) === filmKey(item.name));
    list[i < 0 ? list.length : i] = item;
  } else if (!list.some(x => x.id === item.id)) list[Math.min(at, list.length)] = item;
  return list;
}

// true when something above this level was changed after it was decided. Levels: premise, people, beats, scenes:<episode>.
const filmLevelRank = key => ['premise', 'people', 'beats', 'scenes'].indexOf(key.split(':')[0]);
const filmStoryOld = (story, key) => !!story.at[key] && Object.entries(story.at).some(([other, time]) => filmLevelRank(other) < filmLevelRank(key) && time > story.at[key]
  && (!other.includes(':') || !key.includes(':') || other.split(':')[1] === key.split(':')[1]));   // another episode's are its own

// the beats of the draft, for their episodes; those of other episodes stay
function filmUseBeats(story, draft, episodeIds) {
  const made = draft.map(x => ({ ...filmNewBeat(), id: x.id, episodeId: episodeIds[x.episode - 1] || episodeIds.at(-1), name: x.name, text: x.text, tension: x.tension }));
  const taken = new Set(made.map(x => x.episodeId));
  story.beats = [...story.beats.filter(b => !taken.has(b.episodeId)), ...made].sort((a, b) => episodeIds.indexOf(a.episodeId) - episodeIds.indexOf(b.episodeId));
}
// Planned scenes become the scenes of the episode; places and outfits that are new go into the film.
// Returns what was added.
function filmUsePlan(film, episode, plan, beats) {
  const outfits = [];
  for (const c of plan.flatMap(x => x.cast)) {
    const member = filmNamed(film.cast, c.name, true);
    if (!member || !c.outfit || filmKey(c.outfit) === 'usual' || filmNamed(member.outfits, c.outfit)) continue;   // the first outfit can have another name
    const outfit = filmNewOutfit(c.outfit);
    member.outfits.push(outfit);
    outfits.push(outfit.id);
  }
  const places = plan.filter(x => x.place).map(x => ({ name: x.place, desc: x.place_description, layout: x.place_layout }));
  const added = filmUseOutline(film, episode, { cast: [], props: [], places, scenes: plan.map(x => ({ ...x, text: '' })) });
  episode.scenes.forEach((scene, i) => {
    const x = plan[i];
    Object.assign(scene, {
      castIds: [...new Set(x.cast.map(c => filmNamed(film.cast, c.name, true)?.id).filter(Boolean))],
      wants: x.wants, learns: x.learns, tension: x.tension, beatId: beats[x.beat - 1]?.id || ''
    });
  });
  added.outfits.push(...outfits);
  return added;
}
// roughly how long a scene will be: its shots, once there are some; else the time it took to read aloud; else what
// is spoken and the seconds the user adds
function filmSceneRough(film, scene) {
  if (scene.shots.length) return filmSeconds(scene.shots);
  if (scene.readSeconds > 0) return scene.readSeconds;
  const names = film.cast.flatMap(m => [m.name, ...filmAka(m)]);
  return Math.round(filmSpoken(scene.text, names).reduce((n, x) => n + x.text.length, 0) / FILM_SPEECH_RATE + (Number(scene.extraSeconds) || 0));
}

/* ---- the ledger: what the viewer wants to know ---- */
// the lines that are open in a scene, or opened or answered in it. `order`: the ids of all scenes of the story
function filmOpenAt(story, order, sceneId) {
  const at = order.indexOf(sceneId);
  return story.ledger.filter(e => {
    const from = order.indexOf(e.opens), to = order.indexOf(e.closes);
    return !!filmTrim(e.text) && from >= 0 && from <= at && (to < 0 || to >= at);
  });
}
const filmChoice = (list, id, other) => list.some(([x]) => x === id) ? id : other;
// What a scene does to the ledger. `changes` as Claude writes them; `sent`: the texts it got numbers for.
// A scene that is written again first takes back what it reminded and answered before.
function filmLedgerApply(story, sceneId, changes, sent = []) {
  for (const e of story.ledger) {
    e.reminders = e.reminders.filter(id => id !== sceneId);
    if (e.closes === sceneId) e.closes = '';
  }
  const named = text => story.ledger.find(e => filmKey(e.text) === filmKey(text));
  for (const x of filmRows(changes)) {
    const text = filmTrim(x.text), entry = sent[x.number - 1] === undefined ? null : named(sent[x.number - 1]);
    if (x.do === 'open') {
      if (text && !named(text)) story.ledger.push({ ...filmNewEntry(), kind: filmChoice(FILM_LEDGER_KINDS, x.kind, 'question'), text, opens: sceneId, knows: filmChoice(FILM_KNOWS, x.knows, 'nobody') });
    } else if (entry && x.do === 'remind') {
      if (entry.opens !== sceneId && !entry.reminders.includes(sceneId)) entry.reminders.push(sceneId);
    } else if (entry && x.do === 'close') entry.closes = sceneId;
  }
}
// the ledger as it will be when the pages that wait in these scenes are used
function filmLedgerAhead(story, scenes) {
  const ahead = { ledger: structuredClone(story.ledger) };
  for (const s of scenes) if (s.pages) filmLedgerApply(ahead, s.id, s.pages.ledger.filter(x => x.keep), s.pages.sent);
  return ahead;
}

/* ---- advice about the story, counted by the app ---- */
// `episodes`: [{ scenes, targetSeconds }] in the order of the story. A scene is judged by the ledger once it has
// its text, and what is still open at the end once all scenes have theirs.
function filmStoryHints(film, story, episodes) {
  const all = episodes.flatMap((e, no) => e.scenes.map((scene, i) => ({ scene, no, i, last: i === e.scenes.length - 1 })));
  const hints = [];
  const where = x => `${episodes.length > 1 ? `Episode ${x.no + 1}, scene` : 'Scene'} ${x.i + 1}`;
  const say = (x, kind, text) => hints.push({ sceneId: x.scene.id, label: where(x), kind, text });
  const ids = all.map(x => x.scene.id), written = all.map(x => !!x.scene.text.trim()), upTo = written.lastIndexOf(true);
  const lines = story.ledger.map(e => ({
    e, from: ids.indexOf(e.opens), to: ids.indexOf(e.closes), back: e.reminders.map(id => ids.indexOf(id)).filter(i => i >= 0)
  })).filter(l => l.from >= 0 && filmTrim(l.e.text));
  const asked = lines.filter(l => l.e.kind !== 'setup');   // a question or a secret is what the viewer wants to know
  const openAfter = i => asked.some(l => l.from <= i && (l.to < 0 || l.to > i));
  // a series goes on, so none of it has to be closed; one story in several reels ends with its last reel
  const goesOn = film.kind === 'series' && story.size !== 'reels';
  const complete = all.length > 0 && written.every(Boolean);

  if (lines.length) {
    for (let i = 0; i <= upTo; i++) {
      if (!asked.some(l => l.from <= i && (l.to < 0 || l.to >= i))) say(all[i], 'quiet', 'Nothing is being asked here: no question or secret is open.');
      else if (!lines.some(l => l.from === i || l.to === i || l.back.includes(i))) say(all[i], 'quiet', 'Nothing is being asked anew: no line is opened, brought back or answered here.');
      const endsEpisode = all[i].last && (goesOn || all[i].no < episodes.length - 1);
      if (!endsEpisode && i < all.length - 1 && asked.some(l => l.to === i) && !openAfter(i)) say(all[i], 'emptied', 'The last open question is answered here, and it is not the end.');
    }
    for (const l of lines) {
      const quoted = filmQuote(l.e.text);
      if (l.to >= 0 && l.to < l.from) say(all[l.to], 'early', `Answered before it is asked: ${quoted} is asked in ${where(all[l.from]).toLowerCase()}.`);
      // the scenes that touch it, and where the waiting ends: its answer, or the last scene that is written
      const stops = [l.from, ...l.back.filter(i => i > l.from).sort((a, b) => a - b), l.to >= l.from ? l.to : Math.max(l.from, upTo) + 1];
      const gap = stops.findIndex((at, k) => k && at - stops[k - 1] - 1 > all.length / 4);
      if (gap > 0) say(all[stops[gap - 1]], 'forgotten', `Forgotten: ${quoted} is not touched for ${stops[gap] - stops[gap - 1] - 1} scenes after this one.`);
    }
  }
  if (complete && lines.length) {
    for (const [i, x] of all.entries()) {
      if (x.last && (goesOn || x.no < episodes.length - 1) && !openAfter(i)) say(x, 'closed', 'The episode ends with nothing open. Give the viewer a reason to come back.');
    }
    for (const l of lines) {
      if (l.to >= 0) continue;
      if (l.e.kind === 'setup') say(all[l.from], 'unused', `Set up and never used: ${filmQuote(l.e.text)}`);
      else if (!goesOn) say(all[l.from], 'unanswered', `Never answered: ${filmQuote(l.e.text)}`);
    }
  }
  for (const [no, episode] of episodes.entries()) {
    const mine = all.filter(x => x.no === no);
    filmRuns(mine, (a, b) => a.scene.tension === b.scene.tension, 3, (a, b, n) => say(a, 'flat', `No climb: ${n} scenes in a row have the tension ${a.scene.tension}.`));
    filmRuns(mine, (a, b) => a.scene.tension >= 8 && b.scene.tension >= 8, 4, (a, b, n) => say(a, 'rest', `No breath: ${n} scenes in a row at 8 or higher. Let the viewer rest once.`));
    const target = episode.targetSeconds || story.targetSeconds, seconds = mine.reduce((n, x) => n + filmSceneRough(film, x.scene), 0);
    if (target && seconds > target * 1.1) say(mine[0], 'long', `Over length: the scenes add up to about ${filmClock(seconds)}, and ${filmClock(target)} was planned.`);
  }
  return hints;
}

// The ledger as bars over the scenes. `order`: the ids of all scenes of the story; `spans`: Map of scene id ->
// [from, to] for those that are drawn. `row`: bars that do not overlap share one.
function filmBars(story, order, spans) {
  const bars = story.ledger.flatMap(e => {
    const opens = order.indexOf(e.opens), closes = order.indexOf(e.closes), open = closes < 0;
    if (opens < 0 || !filmTrim(e.text)) return [];
    const end = open ? order.length - 1 : closes;
    const mine = order.slice(Math.min(opens, end), Math.max(opens, end) + 1).map(id => spans.get(id)).filter(Boolean);
    if (!mine.length) return [];
    const marks = e.reminders.map(id => spans.get(id)).filter(Boolean).map(([a, b]) => (a + b) / 2);
    return [{ entry: e, open, from: mine[0][0], to: mine.at(-1)[1], marks }];
  }).sort((a, b) => a.from - b.from);
  const ends = [];
  for (const bar of bars) {
    let row = ends.findIndex(end => end <= bar.from);
    if (row < 0) row = ends.length;
    ends[row] = bar.to;
    bar.row = row;
  }
  return bars;
}

/* ---- what Claude says about the whole story, taken on nothing ---- */
const FILM_STORY_PROBLEMS = [['sagging', 'It sags'], ['too_easy', 'Too easy'], ['unclear_want', 'Unclear want'], ['repeated', 'Twice the same'], ['unearned', 'Not set up'], ['logic', 'Logic'], ['voice', 'Two sound alike'], ['ending', 'The ending']];
const FILM_SCENE_FIXED = ['title', 'summary', 'wants', 'turn', 'learns'];
// `ids`: the scenes in the order of their numbers
const filmProblems = (raw, ids) => filmRows(raw?.problems).map(x => ({
  id: uid('problem'), sceneId: ids[x.scene - 1] || '', kind: filmChoice(FILM_STORY_PROBLEMS, x.kind, 'logic'), problem: filmTrim(x.problem), suggestion: filmTrim(x.suggestion), on: false
})).filter(x => x.problem).slice(0, 10);
// the scenes Claude changed; one that is the same, or is not there, is dropped
function filmFixScenes(raw, scenes) {
  return filmRows(raw?.scenes).flatMap(x => {
    const scene = scenes[x.number - 1];
    if (!scene) return [];
    const change = { sceneId: scene.id, on: true, tension: filmTension(x.tension), ...Object.fromEntries(FILM_SCENE_FIXED.map(k => [k, filmTrim(x[k]) || scene[k]])) };
    return change.tension !== scene.tension || FILM_SCENE_FIXED.some(k => change[k] !== scene[k]) ? [change] : [];
  });
}
const filmColdRead = (raw, ids) => ({
  retelling: (Array.isArray(raw?.retelling) ? raw.retelling : []).map(filmTrim).filter(Boolean),
  scenes: filmRows(raw?.scenes).map(x => ({ sceneId: ids[x.scene - 1], expected: filmTrim(x.expected) })).filter(x => x.sceneId && x.expected),
  stopped: ids[raw?.stopped_at - 1] || '', why: filmTrim(raw?.why)
});

/* ---- older versions: text only ---- */
const FILM_VERSIONS = 10;
const FILM_STORY_KEPT = ['promise', 'premise', 'people', 'beats', 'ledger'];
const FILM_SCENE_KEPT = ['title', 'text', 'placeId', 'light', 'time', 'summary', 'turn', 'sides', 'tension', 'castIds', 'outfitOf', 'wants', 'learns', 'beatId', 'extraSeconds', 'writtenFor', 'readSeconds'];
const filmPick = (from, keys) => Object.fromEntries(keys.map(k => [k, structuredClone(from[k])]));
// Keeps the story, and the scenes of `episode` that are about to change, as they are now.
// `ids`: those scenes; null when the list of scenes changes.
function filmKeepVersion(story, note, episode = null, ids = []) {
  const data = { story: filmPick(story, FILM_STORY_KEPT) };
  if (episode) Object.assign(data, {
    episodeId: episode.id, order: ids ? null : episode.scenes.map(s => s.id),
    scenes: episode.scenes.filter(s => !ids || ids.includes(s.id)).map(s => ({ id: s.id, ...filmPick(s, FILM_SCENE_KEPT) }))
  });
  story.versions = [{ at: Date.now(), note, data }, ...story.versions].slice(0, FILM_VERSIONS);
}
// Goes back to a version. No scene with shots is lost, and what is there now becomes a version first.
// `episode`: the one the version has scenes of; without it only the story notes go back.
function filmRestoreVersion(story, version, episode = null) {
  const { data } = version, mine = episode && data.scenes && data.episodeId === episode.id;
  filmKeepVersion(story, 'going back', mine ? episode : null, mine && !data.order ? data.scenes.map(s => s.id) : null);
  Object.assign(story, structuredClone(data.story));
  if (!mine) return;
  const here = new Map(episode.scenes.map(s => [s.id, s]));
  const put = old => {
    const scene = here.get(old.id) || { ...filmNewScene(), id: old.id };
    if (scene.shots.length && (scene.text !== old.text || scene.placeId !== old.placeId)) scene.stale = true;
    return Object.assign(scene, structuredClone(old), { pages: null });
  };
  if (data.order) episode.scenes = [...data.scenes.map(put), ...episode.scenes.filter(s => !data.order.includes(s.id) && s.shots.length)];
  else data.scenes.filter(old => here.has(old.id)).forEach(put);
  if (data.script !== undefined) episode.script.text = data.script;   // the user's own text, which pages had replaced
}
/* ---- takes: the clips that are made of the shots ---- */
// Kie's credits, read on 2026-12-29: `draft` and `full` for one second of a Kling 4.5 clip, `lips` for one second of
// lip-sync, `music` and `effect` for one press. A made take says what it really cost.
const FILM_CREDITS = { draft: 11.8, full: 44.2, lips: 8, music: 12, effect: 2.5 };
const FILM_CLIP_SHORTEST = 3;
const FILM_DRAFT_DAYS = 14;   // a draft can be made into 1080p this long
const FILM_REFS = 9;          // pictures Kling 4.5 takes as references
const FILM_DAY = 86400000;
const FILM_DRAWN = 'Hand-drawn 2D animation with ink outlines and flat cel shading, animated on twos with held poses and small movements, without 3D rendering or motion blur.';
const FILM_ROUTES = [['', 'Automatic'], ['kling_45_preview', 'Start from the start frame'], ['kling_45_ref', 'From reference pictures']];

// `cuts`: which part of the file is which shot; `sure` false: the cut was not found, the planned time stands.
// `base`: the prompt the app wrote then, to see later that the shot has changed. `frame`: a still of an earlier clip
// that this one starts from.
const filmNewTake = () => ({
  id: uid('take'), createdAt: Date.now(), kind: 'draft', shotIds: [], cuts: {}, modelKey: '', options: {}, prompt: '', base: '',
  draftOf: '', jobId: '', histId: '', taskId: '', blobId: '', url: '', frame: null, estimate: 0, credits: null, seconds: 0,
  state: 'waiting', error: '', saved: false,
  toCheck: false, check: null, checkError: '',   // Claude looks once by itself when `toCheck`; `check`: what it said
  // of a lip-sync: the voice takes in it, where the voice starts in its shot, the sound that was sent with
  // its length, and the length of the clip that came back
  voiceIds: [], talkAt: 0, sound: null, sent: 0, length: 0,
  clipSound: '',  // the sound of the clip itself: '' is off where our voice stands in for it, else 'on' or 'off'
  fileName: '',   // its name in the media folder of the edit packages, once it has one
  pictures: []    // the pictures it was made from, so that a changed one can be said
});

const filmRound = n => Math.round(n * 100) / 100;
const filmClipSeconds = shots => Math.min(FILM_CLIP_SECONDS, Math.max(FILM_CLIP_SHORTEST, Math.ceil(filmSeconds(shots) + FILM_CLIP_ROOM)));
const filmCreditsFor = (seconds, draft) => Math.ceil(seconds * (draft ? FILM_CREDITS.draft : FILM_CREDITS.full));
const filmTakeCost = take => take.state === 'failed' ? 0 : take.credits ?? take.estimate;
const filmDaysLeft = (take, now) => Math.floor((take.createdAt + FILM_DRAFT_DAYS * FILM_DAY - now) / FILM_DAY);
const filmWaitingOn = (scene, shotIds) => scene.takes.some(t => t.state === 'waiting' && t.shotIds.some(id => shotIds.includes(id)));
const filmSentence = parts => parts.map(filmTrim).filter(Boolean).map(t => /[.!?…।。]$/.test(t) ? t : t + '.').join(' ');

// The planned times. A clip made from references may open with those pictures, so its first shot starts later.
function filmPlannedCuts(shots, modelKey) {
  const lead = modelKey === 'kling_45_ref' ? 1 : 0, cuts = {};
  let at = 0;
  shots.forEach((shot, i) => {
    const from = i ? at : lead;
    at = filmRound(at + filmShotSeconds(shot));
    cuts[shot.id] = { in: from, out: shots.length > 1 ? at : filmRound(at + lead) };
    if (shots.length === 1) cuts[shot.id].sure = true;
  });
  return cuts;
}

// `diffs`: how much the picture changed from one still to the next, around a planned cut
function filmFindCut(diffs) {
  if (!diffs.length) return null;
  const sorted = diffs.map(d => d.diff).sort((a, b) => a - b), usual = sorted[sorted.length >> 1];
  const most = diffs.reduce((a, b) => b.diff > a.diff ? b : a);
  return { at: most.at, sure: most.diff > 12 && most.diff > usual * 3 };
}

// the planned cuts with what the stills showed; `found[k]` is the cut after shot k
function filmFoundCuts(shots, planned, found, length) {
  const cuts = structuredClone(planned), list = shots.map(s => cuts[s.id]);
  found.forEach((hit, k) => {
    const a = list[k], b = list[k + 1];
    if (hit?.sure) a.out = b.in = filmRound(hit.at);
    a.sure = a.sure !== false && !!hit?.sure;
    b.sure = !!hit?.sure;
  });
  const last = list.at(-1);
  last.out = filmRound(Math.min(length || Infinity, last.in + filmShotSeconds(shots.at(-1))));
  return cuts;
}

// What goes to Kling for one clip of these shots: the model, the pictures, and what is missing.
// `saved(member)`: the saved character of a person of the film, with its pictures and looks.
function filmClipPlan(film, scene, shots, saved, route = shots[0].modelKey) {
  const cast = film.cast.filter(m => shots.some(s => s.castIds.includes(m.id)));
  const people = cast.map(member => {
    const outfit = filmOutfit(member, scene), usual = outfit === member.outfits[0], ch = saved(member);
    return {
      name: filmTrim(member.name) || 'No name', outfit, usual,
      wears: usual ? ch?.look || ch?.desc || '' : filmTrim(outfit.desc) || outfit.name,
      list: usual ? [...outfit.refs, ...(ch?.refs || [])] : outfit.refs
    };
  });
  const plan = { model: 'kling_45_preview', start: null, pictures: [], people, missing: [] };
  const start = shots[0].startFrame;
  if (route === 'kling_45_preview' || !route && start) {
    if (start) plan.start = start;
    else if (cast.length) plan.missing.push('a start frame for the first shot of this clip');
    return plan;
  }

  for (const p of people) {
    if (!p.list.length) plan.missing.push(p.usual ? `a photo of ${p.name}` : `a picture of the outfit “${p.outfit.name}” of ${p.name}`);
  }
  if (people.length > FILM_REFS) plan.missing.push(`fewer people: one clip takes ${FILM_REFS} pictures`);
  const place = film.places.find(p => p.id === scene.placeId);
  const views = [...new Set(shots.map(s => place?.views.find(v => v.id === s.viewId) || place && filmFittingView(place, scene)))]
    .filter(v => v?.refs.length)
    .map(v => ({ item: v.refs[0], what: `the place "${filmTrim(place.name)}"${filmTrim(v.name) ? `, seen as "${filmTrim(v.name)}"` : ''}` }));
  const props = film.props.filter(p => p.refs.length && shots.some(s => s.propIds.includes(p.id))).map(p => ({ item: p.refs[0], what: `the ${filmTrim(p.name)}` }));
  // one picture of each person, then the views and things, then more pictures of the people
  const count = people.map(p => Math.min(1, p.list.length));
  const more = [...views, ...props].slice(0, Math.max(0, FILM_REFS - count.reduce((a, b) => a + b, 0)));
  let room = FILM_REFS - more.length - count.reduce((a, b) => a + b, 0);
  for (let n = 2; n <= 3; n++) people.forEach((p, i) => { if (room > 0 && p.list.length >= n) { count[i]++; room--; } });
  plan.pictures = [
    ...people.flatMap((p, i) => p.list.slice(0, count[i]).map(item => ({ item, what: p.usual ? p.name : `${p.name} in the outfit "${p.outfit.name}"` }))),
    ...more
  ].slice(0, FILM_REFS);
  if (route === 'kling_45_ref' && !plan.pictures.length && !plan.missing.length) plan.missing.push('a reference picture');
  if (plan.pictures.length || plan.missing.length) plan.model = 'kling_45_ref';
  return plan;
}

// what tells two pictures apart
const filmPictureKeys = items => items.map(x => x.blobId || x.id || x.remoteUrl || '');

// The prompt of one clip. The start frame shows who and where already, so they are left out with one.
function filmClipPrompt(film, scene, shots, plan) {
  const place = film.places.find(p => p.id === scene.placeId), many = shots.length > 1;
  const speech = shot => {
    const lines = film.speech === 'dialogue' ? shot.dialogue.filter(d => d.onScreen && d.line.trim()) : [];
    if (!lines.length) return 'Nobody speaks.';
    return lines.map(d => `${film.cast.find(m => m.id === d.castId)?.name || filmTrim(d.speaker) || 'Somebody'} says in ${filmTrim(d.lang) || filmTrim(film.language) || 'the language of the line'}${
      filmTrim(d.delivery) ? ', ' + filmTrim(d.delivery) : ''}: "${d.line.trim()}"`).join(' ');
  };
  const told = shot => [
    /^(still)?$/i.test(shot.camera.trim()) ? 'The camera does not move.' : filmSentence([`Camera: ${shot.camera.trim()}`]),
    speech(shot),
    filmTrim(shot.sound) && filmSentence([`Sound: ${shot.sound.trim()}`])
  ].filter(Boolean);
  const what = shot => filmSentence([shot.framing, shot.action, shot.acting]);
  const named = plan.pictures.map((p, i) => `@image_${i + 1} is ${p.what}.`).join(' ');
  const who = plan.start ? '' : plan.people.map(p => filmSentence([p.wears ? `${p.name}: ${p.wears}` : p.name])).join(' ');
  const where = plan.start ? '' : filmSentence([place && [place.name, place.desc].map(filmTrim).filter(Boolean).join(', '), filmSceneLight(scene) && `Light: ${filmSceneLight(scene)}`]);
  const sides = filmSentence([scene.sides]);
  const end = `No music.${filmTrim(film.look) ? ' ' + filmSentence([`Look: ${film.look.trim()}`]) : ''} No text or subtitles on the screen.`;
  let at = 0;
  return [
    film.medium === 'drawn' && FILM_DRAWN,
    ...(many ? [
      `${shots.length} shots with hard cuts, one scene without a break. The same people, clothes, room and light in every shot.`,
      named, who, sides, where,
      ...shots.map((shot, i) => `Shot ${i + 1} (${at}-${at = filmRound(at + filmShotSeconds(shot))}s): ${[what(shot), ...told(shot)].filter(Boolean).join(' ')}`)
    ] : [
      `One continuous shot, no cuts. ${what(shots[0])}`.trim(),
      named, who, sides, ...told(shots[0]), where
    ]),
    end
  ].filter(Boolean).join('\n');
}

// the take a shot is shown with: the approved one, else the newest that is ready
const filmShownTake = (scene, shot) => scene.takes.find(t => t.id === shot.approvedTakeId && t.state === 'ready' && t.cuts[shot.id])
  || scene.takes.filter(t => t.state === 'ready' && t.cuts[shot.id]).at(-1) || null;

// what Play shows, shot by shot: a part of a clip, else a picture, else the words.
// A lip-synced clip has its lines in it; over any other clip they are played with it. `pick`: the clip of a shot.
function filmPlayItems(film, scenes, pick = filmShownTake) {
  return scenes.flatMap(scene => scene.shots.map(shot => {
    const take = pick(scene, shot), cut = take?.cuts[shot.id];
    const inClip = d => take?.kind === 'lipsync' && filmLineWay(film, d) === 'lipsync';
    const voices = shot.dialogue.filter(d => filmUsesVoice(film, d) && !inClip(d)).map(d => filmLineTake(scene, d)).filter(Boolean);
    // silent where our voice stands in for the clip's, but not when the clip says a line of its own
    const says = shot.dialogue.some(d => d.line.trim() && ['native', ''].includes(filmLineWay(film, d)));
    const quiet = !!take && take.kind !== 'lipsync' && (take.clipSound ? take.clipSound === 'off' : voices.length > 0 && !says);
    const view = film.places.find(p => p.id === scene.placeId)?.views.find(v => v.id === shot.viewId);
    return {
      sceneId: scene.id, shotId: shot.id, take, from: cut?.in || 0,
      seconds: cut && cut.out > cut.in ? filmRound(cut.out - cut.in) : filmShotSeconds(shot),
      picture: shot.startFrame || view?.refs[0] || null, text: filmTrim(shot.action), tension: shot.tension, voices, quiet, talkAt: shot.talkAt ?? FILM_TALK_ROOM
    };
  }));
}

/* ---- voices: the lines as sound ---- */
const FILM_TALK_ROOM = 0.4;    // silence a shot needs around its lines
// who says a line whose mouth is seen. Nothing is chosen for the user.
const FILM_WAYS = [['', 'Not chosen yet'], ['native', 'Kling says it, with the clip'], ['lipsync', 'Our voice']];
// a voice take: one paid task that says one line. `prompt`: the words that were sent
const filmNewVoiceTake = () => ({
  id: uid('take'), createdAt: Date.now(), lineId: '', modelKey: '', options: {}, prompt: '', jobId: '', histId: '', taskId: '', blobId: '', url: '',
  seconds: 0, estimate: 0, credits: null, state: 'waiting', error: '', saved: false, fileName: ''
});
// Kie's price on 2026-12-30: 11.2 credits for 1,000 characters. A made take says what it really cost.
const filmVoiceCredits = text => Math.ceil(text.length * 1120 / 1000) / 100;
const filmSpokenText = line => filmTrim(line.spoken) || filmTrim(line.line);
// a mouth that is not seen leaves one way; so does a film where only a narrator speaks
const filmLineWay = (film, line) => film.speech === 'dialogue' && line.onScreen ? line.way : 'offscreen';
const filmUsesVoice = (film, line) => film.speech !== 'none' && filmLineWay(film, line) !== 'native' && filmLineWay(film, line) !== '' && !!filmSpokenText(line);
// the voice of who says a line, in the outfit of the scene; null when none is chosen
function filmLineVoice(film, scene, line) {
  const member = film.cast.find(m => m.id === line.castId);
  if (!member) {
    const own = film.voices[filmKey(line.speaker)];
    return own?.voice ? own : null;
  }
  const outfit = filmOutfit(member, scene), aged = outfit !== member.outfits[0] && outfit.voice?.voice;
  const voice = aged ? { ...member.voice, voice: outfit.voice.voice } : member.voice;
  return voice?.voice ? voice : null;
}
// the take a line is heard with: the chosen one, else the newest that is ready
function filmLineTake(scene, line) {
  const ready = scene.voices.filter(t => t.lineId === line.id && t.state === 'ready');
  return ready.find(t => t.id === line.approvedTakeId) || ready.at(-1) || null;
}
// the words or the voice changed after the take was made
const filmVoiceOld = (take, line, voice) => take.prompt !== filmSpokenText(line) || !!voice && (take.options.voice !== voice.voice || (take.options.filter || '') !== (voice.preset || ''));
// how long the lines of a shot take with our voice, as far as they are made
const filmShotTalk = (film, scene, shot) => filmRound(shot.dialogue.reduce((sum, d) => sum + (filmUsesVoice(film, d) ? filmLineTake(scene, d)?.seconds || 0 : 0), 0));
// the seconds the shot should have for them, or 0 when it has enough
function filmShotNeeds(film, scene, shot) {
  const talk = filmShotTalk(film, scene, shot), end = filmRound(talk + (shot.talkAt ?? FILM_TALK_ROOM));
  return talk && end > filmShotSeconds(shot) ? Math.ceil(end * 2) / 2 : 0;
}
// Claude wrote the shots again: a line with the same words and speaker keeps its takes and what the user chose for it.
// `before`: the lines as they were
function filmCarryLines(scene, before) {
  const old = [...before];
  for (const line of scene.shots.flatMap(s => s.dialogue)) {
    const at = old.findIndex(o => o.line === line.line && o.castId === line.castId && filmKey(o.speaker) === filmKey(line.speaker));
    if (at < 0) continue;
    const [{ id, way, spoken, approvedTakeId }] = old.splice(at, 1);
    Object.assign(line, { id, way, spoken, approvedTakeId });
  }
}

/* ---- lip-sync: a clip gets a new mouth for our voice ---- */
const filmLipLines = (film, shot) => shot.dialogue.filter(d => filmLineWay(film, d) === 'lipsync' && filmSpokenText(d));
// Whether this take can get a new mouth: null when no line of it needs one, '' when it can, else why not.
function filmLipWhy(film, scene, take) {
  if (take.state !== 'ready' || take.kind === 'lipsync') return null;
  const shots = take.shotIds.map(id => scene.shots.find(s => s.id === id)).filter(Boolean);
  const lines = shots.flatMap(s => filmLipLines(film, s));
  if (!lines.length || shots.length !== take.shotIds.length) return null;
  if (take.kind === 'draft') return 'Our voice moves the mouth on the 1080p clip: make that first.';
  if (shots.length > 1) return 'Lip-sync needs a clip of one shot, and this one has several. Press “This shot alone again” on the shot that speaks.';
  const [shot] = shots, speakers = new Set(shot.dialogue.filter(d => d.onScreen && d.line.trim()).map(d => d.castId || filmKey(d.speaker)));
  if (shot.castIds.length > 1 || speakers.size > 1) return 'Two people are in this picture, and lip-sync needs one. Give the speaker a shot alone, and show the listener’s face in another one.';
  // the result has only the sound that is sent, so a line the clip says itself would be lost
  if (shot.dialogue.some(d => d.line.trim() && ['native', ''].includes(filmLineWay(film, d)))) return 'Kling says another line of this shot, and lip-sync would lose it. Choose “Our voice” on every line whose mouth is seen.';
  if (lines.some(d => !filmLineTake(scene, d)?.seconds)) return 'Make the voice of the line first.';
  return take.blobId ? '' : 'Save the clip first.';
}
// the Kling clip a take goes back to: a 1080p clip to its draft, a lip-sync to the clip it was made of
function filmSourceTake(scene, take) {
  const from = take.draftOf && scene.takes.find(t => t.id === take.draftOf);
  return from ? filmSourceTake(scene, from) : take;
}
// the 44 bytes in front of the samples of a WAV file of `frames` samples in each of `n` channels
function filmWavHead(frames, n, rate, out = new DataView(new ArrayBuffer(44))) {
  const size = frames * n * 2;
  const word = (at, text) => [...text].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  const long = (at, value) => out.setUint32(at, value, true), short = (at, value) => out.setUint16(at, value, true);
  word(0, 'RIFF'); long(4, 36 + size); word(8, 'WAVEfmt '); long(16, 16); short(20, 1); short(22, n);
  long(24, rate); long(28, rate * n * 2); short(32, n * 2); short(34, 16); word(36, 'data'); long(40, size);
  return out.buffer;
}
// samples (-1 to 1) as a WAV file: one channel, or a list of channels of one length
function filmWavBytes(samples, rate) {
  const channels = typeof samples[0] === 'number' ? [samples] : samples, n = channels.length;
  const out = new DataView(new ArrayBuffer(44 + channels[0].length * n * 2));
  filmWavHead(channels[0].length, n, rate, out);
  channels.forEach((channel, c) => channel.forEach((v, i) => out.setInt16(44 + (i * n + c) * 2, Math.max(-1, Math.min(1, v)) * 32767, true)));
  return out.buffer;
}

/* ---- music and effects ---- */
const FILM_TONE_GAIN = 0.25;   // a room tone under everything
const filmSounds = (film, episode) => [...film.themes, ...film.places.flatMap(p => p.tone ? [p.tone] : []), ...(episode ? [...episode.audio.music, ...episode.audio.effects] : [])];
const filmSoundById = (film, episode, id) => filmSounds(film, episode).find(s => s.id === id);
// the take a sound is heard with: the chosen one, else the newest that is ready
function filmPickedTake(sound) {
  const ready = sound.takes.filter(t => t.state === 'ready');
  return ready.find(t => t.id === sound.approvedTakeId) || ready.at(-1) || null;
}
// what is sent for it. `kind`: 'theme', 'cue', 'effect' or 'tone'. Music of a film is never sung.
function filmSoundPrompt(kind, sound) {
  const text = filmTrim(sound.prompt);
  return !text || kind === 'effect' || kind === 'tone' || /no vocals/i.test(text) ? text : text.replace(/[\s.,;]+$/, '') + ', instrumental, no vocals';
}
const filmMusicSeconds = seconds => Math.min(360, Math.max(10, Math.ceil(seconds || 60)));
// the shots a cue lies on, in the order of the episode; none when its first shot is gone
function filmCueShots(episode, cue) {
  const shots = filmEpisodeShots(episode), a = shots.findIndex(s => s.id === cue.fromShotId), b = shots.findIndex(s => s.id === cue.toShotId);
  return a < 0 ? [] : shots.slice(a, Math.max(a, b) + 1);
}
// cues that begin while an earlier one still plays
function filmCueOverlaps(episode) {
  const taken = new Set(), over = new Set();
  for (const cue of episode.audio.music) {
    const shots = filmCueShots(episode, cue);
    if (shots.some(s => taken.has(s.id))) over.add(cue.id);
    shots.forEach(s => taken.add(s.id));
  }
  return over;
}
// When everything but the lines is heard, in seconds from the start, as Play has it. `items`: filmPlayItems
// of all scenes of the episode. A cue, an effect and a tone each end with their file at the latest.
function filmSoundPlan(film, episode, items) {
  const spans = new Map(), plan = [], rooms = [], scenes = new Map(episode.scenes.map(s => [s.id, s]));
  let at = 0;
  for (const item of items) {
    const span = { from: at, to: filmRound(at + item.seconds) };
    spans.set(item.shotId, span);
    at = span.to;
    const tone = film.places.find(p => p.id === scenes.get(item.sceneId)?.placeId)?.tone || null;
    if (rooms.at(-1)?.tone === tone) rooms.at(-1).to = span.to;
    else rooms.push({ tone, ...span });
  }
  const add = (sound, from, to, gain, fadeIn = 0, fadeOut = 0, loop = false) => {
    const take = sound && filmPickedTake(sound);
    const end = take && (loop || !take.seconds ? to : Math.min(to, filmRound(from + take.seconds)));
    if (take && end > from) plan.push({ sound, take, from, to: end, gain, fadeIn, fadeOut, loop });
  };
  for (const cue of episode.audio.music) {
    const a = spans.get(cue.fromShotId), b = spans.get(cue.toShotId) || a;
    if (a) add(film.themes.find(t => t.id === cue.themeId) || cue, filmRound(a.from + cue.offset), Math.max(a.to, b.to), cue.gain, cue.fadeIn, cue.fadeOut);
  }
  for (const effect of episode.audio.effects) {
    const a = spans.get(effect.shotId);
    if (a) add(effect, filmRound(a.from + effect.offset), Infinity, effect.gain);
  }
  for (const room of rooms) add(room.tone, room.from, room.to, FILM_TONE_GAIN, 0.3, 0.3, true);
  return plan;
}
const filmSoundGain = (part, at) => part.gain * Math.max(0, Math.min(1, part.fadeIn ? (at - part.from) / part.fadeIn : 1, part.fadeOut ? (part.to - at) / part.fadeOut : 1));
// The shots of a scene were replaced: what hung on a shot that is gone hangs on the one now in its place
function filmCarryCues(audio, before, after) {
  if (!after.length) return;
  const kept = new Set(after.map(s => s.id));
  const next = new Map(before.filter(s => !kept.has(s.id)).map(s => [s.id, after[Math.min(before.indexOf(s), after.length - 1)].id]));
  for (const cue of audio.music) for (const key of ['fromShotId', 'toShotId']) cue[key] = next.get(cue[key]) ?? cue[key];
  for (const effect of audio.effects) effect.shotId = next.get(effect.shotId) ?? effect.shotId;
}

/* ---- what Claude looks at ---- */
const FILM_DRAFTS_ENOUGH = 3;
// Stills of the used parts of a clip: two a second, at least 6, at most 90, spread evenly.
function filmStillTimes(cuts, length) {
  const parts = Object.values(cuts).map(c => [Math.max(0, c.in), Math.min(length, c.out)]).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
  if (!parts.length) parts.push([0, length]);
  const used = parts.reduce((sum, [a, b]) => sum + b - a, 0);
  const count = Math.min(90, Math.max(6, Math.ceil(used * 2)));
  return Array.from({ length: count }, (_, i) => {
    let at = (i + 0.5) * used / count;
    for (const [a, b] of parts) {
      if (at <= b - a) return filmRound(a + at);
      at -= b - a;
    }
    return filmRound(parts.at(-1)[1]);
  });
}
// the shot of a clip that is on screen at this second, else the nearest
function filmFlagShot(take, at) {
  const off = id => Math.max(0, take.cuts[id].in - at, at - take.cuts[id].out + 0.01);
  return take.shotIds.filter(id => take.cuts[id]).sort((a, b) => off(a) - off(b))[0] || take.shotIds[0];
}
const filmShotFlags = (take, shotId) => (take.check?.flags || []).filter(f => !f.ignored && filmFlagShot(take, f.at) === shotId);
// what was ignored stays ignored when the same thing is found again
const filmKeepIgnored = (before, flags) => flags.map(f => ({ ...f, ignored: before.some(o => o.ignored && o.kind === f.kind && Math.abs(o.at - f.at) <= 1) }));

/* ---- does it stay the same film? ---- */
// a scene that goes on where the one before ended: same place, light and clothes
function filmSameMoment(film, a, b) {
  return !!b.placeId && a.placeId === b.placeId && filmSceneLight(a) === filmSceneLight(b)
    && film.cast.every(m => filmOutfit(m, a) === filmOutfit(m, b));
}
// every cut between two shots that should fit each other
function filmJoinPairs(film, episode) {
  return episode.scenes.flatMap((scene, i) => {
    const before = episode.scenes[i - 1], last = before?.shots.at(-1);
    const list = last && scene.shots.length && filmSameMoment(film, before, scene) ? [[{ scene: before, shot: last }, { scene, shot: scene.shots[0] }]] : [];
    scene.shots.slice(1).forEach((shot, k) => list.push([{ scene, shot: scene.shots[k] }, { scene, shot }]));
    return list.map(([a, b]) => ({ key: `${a.shot.id}>${b.shot.id}`, a, b }));
  });
}
// the takes on both sides of a cut, and where the cut is in them
function filmJoinSides({ a, b }) {
  const ta = filmShownTake(a.scene, a.shot), tb = filmShownTake(b.scene, b.shot);
  return { ta, tb, inOut: [ta?.cuts[a.shot.id].out ?? 0, tb?.cuts[b.shot.id].in ?? 0] };
}
const filmJoinOld = (entry, { ta, tb, inOut }) => entry.takeA !== ta?.id || entry.takeB !== tb?.id || String(entry.inOut) !== String(inOut);

// every approved shot with this person (`kind` 'cast') or at this place, in the order of the film
function filmWallShots(film, episodes, kind, id) {
  const list = episodes.flatMap((episode, n) => episode.scenes.flatMap((scene, i) => scene.shots.flatMap((shot, k) => {
    const take = scene.takes.find(t => t.id === shot.approvedTakeId && t.state === 'ready' && t.blobId && t.cuts[shot.id]);
    if (!take || !(kind === 'cast' ? shot.castIds.includes(id) : scene.placeId === id)) return [];
    const cut = take.cuts[shot.id];
    return [{
      episodeId: episode.id, sceneId: scene.id, shotId: shot.id, takeId: take.id, blobId: take.blobId, at: filmRound((cut.in + cut.out) / 2),
      label: `${episodes.length > 1 ? `${n + 1} · ` : ''}${i + 1}.${k + 1}`, viewId: shot.viewId, odd: shot.odd, outfitOf: scene.outfitOf[id] || ''
    }];
  })));
  if (kind !== 'place') return list;
  const views = film.places.find(p => p.id === id)?.views.map(v => v.id) || [];
  return list.sort((a, b) => views.indexOf(a.viewId) - views.indexOf(b.viewId));
}

// one line of the scene board
function filmBoard(scene, now) {
  const ready = kind => scene.takes.filter(t => t.state === 'ready' && kind.includes(t.kind));
  const has = (shot, takes) => takes.some(t => t.shotIds.includes(shot.id));
  const finals = ready(['final', 'direct']);
  const drafts = ready(['draft']);
  const open = drafts.filter(d => d.shotIds.some(id => scene.shots.some(s => s.id === id && !has(s, finals))));
  return {
    shots: scene.shots.length,
    frames: scene.shots.filter(s => s.startFrame).length,
    drafts: scene.shots.filter(s => has(s, drafts)).length,
    approved: scene.shots.filter(s => scene.takes.some(t => t.id === s.approvedTakeId && t.state === 'ready')).length,
    finals: scene.shots.filter(s => has(s, finals)).length,
    days: open.length ? Math.min(...open.map(t => filmDaysLeft(t, now))) : null,
    credits: Math.round([...scene.takes, ...scene.voices].reduce((sum, t) => sum + filmTakeCost(t), 0))
  };
}

/* ---- pictures of the Library, made through the Image Studio (js/31-film-pictures.js) ---- */
// how a view is asked for in words
const FILM_SEEN = {
  wide: 'A wide view of the whole place', reverse: 'Seen from the opposite side of the wide view',
  left: 'The left side of the place', right: 'The right side of the place', detail: 'A close detail of the place'
};
const filmViewName = view => filmTrim(view.name) || (FILM_SIDES.find(([id]) => id === view.side) || FILM_SIDES[0])[1];

// The tick list of one shelf: a line for each picture job. `why`: why it cannot be made yet ('' when it can),
// `has`: there is a picture already. `saved(member)`: the saved character of a person of the film.
// A person in the usual outfit becomes a row of the saved character (`charId`). Every other line
// says its whole `prompt`, takes `refs` with it, and its picture goes to its own card.
function filmPictureJobs(film, shelf, saved) {
  const job = (kind, targetId, name, why, has, more) => ({ kind, targetId, name, why, has, charId: '', prompt: '', refs: [], ...more });
  const named = (...parts) => parts.map(filmTrim).filter(Boolean).join(' · ');
  // A name twice would block the whole list. A person's row carries the name of the saved character, so it stays.
  const numbered = list => {
    const used = new Set();
    for (const j of list) {
      let name = j.name;
      for (let n = 2; j.kind !== 'cast' && used.has(name.toLowerCase()); n++) name = `${j.name} ${n}`;
      used.add((j.name = name).toLowerCase());
    }
    return list;
  };
  if (shelf === 'cast') return numbered(film.cast.flatMap(member => {
    const ch = saved(member), name = filmTrim(ch?.name || member.name) || 'No name';
    const [usual, ...others] = member.outfits, pictures = [...usual.refs, ...(ch?.refs || [])], notes = ch?.look || ch?.desc || '';
    return [
      job('cast', member.id, name, !ch ? 'the saved character is gone' : !notes && !pictures.length ? 'write how they look in the Character Sheet, or add a photo' : '',
        !!pictures.length, { charId: ch?.id || '' }),
      ...others.map(outfit => job('outfit', outfit.id, named(name, outfit.name || 'Outfit'),
        !pictures.length ? `first a picture of ${name}` : !filmTrim(outfit.desc) ? 'write what they wear' : '', !!outfit.refs.length, {
          refs: pictures.slice(0, 3),
          prompt: `The same person as in the reference pictures: the same face, hair and build, only the clothes are different. They wear: ${filmSentence([outfit.desc])} Full body, standing, arms relaxed. Plain light grey background, soft even light. No text.`
        }))
    ];
  }));
  if (shelf === 'place') return numbered(film.places.flatMap(place => {
    const base = place.views.find(v => v.side === 'wide') || place.views[0], layout = filmTrim(place.layout), look = filmTrim(film.look);
    // a place without views gets a wide one when it is sent
    return (base ? [base, ...place.views.filter(v => v !== base)] : [null]).map(view => {
      const first = view === null || view === base, light = filmTrim(view?.light);
      const rest = [light && `Light: ${light}`, look && `Look: ${look}`, 'The place is empty, nobody is in it', 'No text'];
      return job('view', view?.id || '', named(place.name || 'No name', view ? filmViewName(view) : 'Wide'),
        first ? (filmTrim(place.desc) || layout ? '' : 'write what the place is like') : !base.refs.length ? `first the picture of “${filmViewName(base)}”` : '',
        !!view?.refs.length, {
          placeId: place.id, refs: first ? [] : base.refs.slice(0, 1),
          prompt: filmSentence(first ? [
            [place.name, place.desc].map(filmTrim).filter(Boolean).join(': '), layout && `Where the fixed things are: ${layout}`, FILM_SEEN[view?.side || 'wide'], ...rest
          ] : [
            'The same place as in the reference picture', FILM_SEEN[view.side], 'Its walls, furniture and fixed things are the same and stand where they belong',
            layout && `In the wide view: ${layout}`, ...rest
          ])
        });
    });
  }));
  return numbered(film.props.map(prop => job('prop', prop.id, filmTrim(prop.name) || 'No name', filmTrim(prop.desc) ? '' : 'write what it looks like', !!prop.refs.length, {
    prompt: filmSentence([[prop.name, prop.desc].map(filmTrim).filter(Boolean).join(': '), 'One thing alone on a plain light grey background, soft even light, all of it seen', 'No text'])
  })));
}

// The tick list of one scene: a line for the start frame of each shot; `no`: the number of the scene.
// The pictures that go along are those a clip from references would take. `joined`: the shot goes on in the
// clip of the one before, which needs no start frame of its own.
function filmFrameJobs(film, scene, no, saved) {
  const place = film.places.find(p => p.id === scene.placeId), light = filmSceneLight(scene), look = filmTrim(film.look);
  return scene.shots.map((shot, i) => {
    const plan = filmClipPlan(film, scene, [shot], saved, 'kling_45_ref'), before = scene.shots[i - 1];
    const view = place && (place.views.find(v => v.id === shot.viewId) || filmFittingView(place, scene));
    const alone = plan.people.find(p => !p.list.length);
    const what = filmTrim(shot.framePrompt) || filmSentence([shot.framing, shot.action, shot.acting]);
    const why = alone ? `first a picture of ${alone.name}${alone.usual ? '' : ` in “${alone.outfit.name}”`}`
      : plan.people.length > FILM_REFS ? 'too many people for one picture'
      : place?.views.length && !view?.refs.length ? (view ? `first the picture of the view “${filmViewName(view)}”` : 'choose the view of the place')
      : !what ? 'write what the first picture shows' : '';
    return {
      kind: 'shot', targetId: shot.id, name: `Shot ${no}.${i + 1}`, why, has: !!shot.startFrame, joined: !!before?.joinNext,
      refs: plan.pictures.map(p => p.item),
      prompt: filmSentence([
        film.medium === 'drawn' ? FILM_DRAWN : 'A film still from a live-action film',
        ...plan.pictures.map((p, n) => `Reference picture ${n + 1} is ${p.what}`),
        plan.pictures.length ? 'The people, their clothes, the room and the things look exactly as in the reference pictures' : '',
        what,
        filmTrim(before?.ends) && `As this begins: ${before.ends}`,
        scene.sides,
        place && !view?.refs.length ? [place.name, place.desc].map(filmTrim).filter(Boolean).join(': ') : '',
        light && `Light: ${light}`, look && `Look: ${look}`, 'No text'
      ])
    };
  });
}

// the card or shot a picture goes to; null when it is gone. A shot is looked for in its episode.
const filmPictureTarget = (film, { kind, targetId }, episode) => (kind === 'outfit' ? film.cast.flatMap(m => m.outfits)
  : kind === 'view' ? film.places.flatMap(p => p.views) : kind === 'shot' ? episode?.scenes.flatMap(s => s.shots) || []
  : film.props).find(x => x.id === targetId) || null;

// The newest picture is the first one, which clips use. One made again by the same row takes the place of its old one.
function filmPlaceRef(target, ref) {
  if (!target.refs) return void (target.startFrame = ref);   // a shot has one start frame
  const mine = ref.sheet.slice(0, ref.sheet.lastIndexOf('/') + 1);   // list/row/pose/
  target.refs = [ref, ...target.refs.filter(r => !r.sheet?.startsWith(mine))];
}
/* ===== END FILM HELPERS ===== */

/* ---------- the open film, and its own database ---------- */
// `unsaved` holds what a closing page could not write in time; the next start puts it in place
const FILM_STORES = ['films', 'episodes', 'files', 'unsaved'];
const filmState = {
  db: null,
  film: null,
  episode: null,          // the open episode
  sums: new Map(),        // episode id -> its line in the list
  titles: new Map(),      // film id -> title, for the list of films
  files: null,            // record id -> { id, filmId, blobIds, updatedAt }; null until it is read
  dirty: new Set(),       // changed records that are not written yet
  drop: new Set(),        // ids to delete with the next write
  writing: [],            // records that are being written now
  problem: '',            // why the last write failed
  copy: { at: 0, tried: 0, due: new Set(), missing: [], problem: '' }   // the copy in the save folder
};
let filmTimer = 0, filmCopyTimer = 0;
let filmSaving = Promise.resolve();   // one write after the other

function filmOpenDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('kie_studio_film', 1);
    req.onupgradeneeded = () => { for (const name of FILM_STORES) req.result.createObjectStore(name, { keyPath: 'id' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// `run` gets the transaction and may return a request, whose result comes back
function filmTx(stores, mode, run) {
  return new Promise((resolve, reject) => {
    if (!filmState.db) throw new Error('this browser cannot store films');
    const tx = filmState.db.transaction(stores, mode);
    const back = run(tx);
    tx.oncomplete = () => resolve(back instanceof IDBRequest ? back.result : back);
    tx.onabort = () => reject(tx.filmError || tx.error);
  });
}
const filmGet = (store, id) => filmTx(store, 'readonly', tx => tx.objectStore(store).get(id));
const filmGetAll = store => filmTx(store, 'readonly', tx => tx.objectStore(store).getAll());
const filmStoreOf = rec => rec.filmId ? 'episodes' : 'films';

// Writes all of `put` and deletes `drop`, or nothing. When a stored record is not the one this tab
// has read, another tab wrote meanwhile, and nothing is written; `force` writes over it.
async function filmWrite(put, drop = [], force = false) {
  const made = new Map();
  await filmTx(['films', 'episodes', 'files'], 'readwrite', tx => {
    for (const rec of put) {
      const store = tx.objectStore(filmStoreOf(rec));
      store.get(rec.id).onsuccess = e => {
        const have = e.target.result?.rev || 0;
        if (!force && have !== rec.rev) {
          tx.filmError = Object.assign(new Error('changed in another tab'), { conflict: true });
          tx.abort();
          return;
        }
        const next = { ...rec, rev: Math.max(have, rec.rev) + 1, updatedAt: Date.now() };
        const files = { id: rec.id, filmId: rec.filmId || rec.id, blobIds: [...filmFiles(rec).keys()], updatedAt: next.updatedAt };
        store.put(next);
        tx.objectStore('files').put(files);
        made.set(rec, { next, files });
      };
    }
    for (const id of drop) for (const name of ['films', 'episodes', 'files']) tx.objectStore(name).delete(id);
  });
  for (const [rec, { next, files }] of made) {
    rec.rev = next.rev;
    rec.updatedAt = next.updatedAt;
    filmState.files?.set(rec.id, files);
    filmState.copy.due.add(files.filmId);
  }
  for (const id of drop) filmState.files?.delete(id);
}

/* ---- saving ---- */
// after every change of `rec` by the user
function filmTouch(rec) {
  filmState.dirty.add(rec);
  clearTimeout(filmTimer);
  filmTimer = setTimeout(filmSave, 400);
  filmPaintSoon();
}

// Resolves to false when the changes could not be written.
function filmSave() {
  clearTimeout(filmTimer);
  filmSaving = filmSaving.then(async () => {
    const { dirty, drop } = filmState;
    if (!dirty.size && !drop.size) return true;
    const put = filmState.writing = [...dirty], gone = [...drop];
    dirty.clear();
    drop.clear();
    try {
      await filmWrite(put, gone);
      filmState.problem = '';
      return true;
    } catch (e) {
      if (e.conflict) await filmLoadAgain('This film was changed in another tab. The newer version is shown now; your last change here was not saved.');
      else {
        put.forEach(rec => dirty.add(rec));   // the next change tries again
        gone.forEach(id => drop.add(id));
        const problem = e?.message || String(e);
        if (problem !== filmState.problem) toast('The film could not be saved: ' + problem, 'err', 8000);
        filmState.problem = problem;
      }
      return false;
    } finally {
      filmState.writing = [];
      filmPaintSoon();
      filmCopySoon();
    }
  });
  return filmSaving;
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return void filmLookForOthers();
  filmSave().then(() => filmCopyDue(true));
});
window.addEventListener('focus', () => filmLookForOthers());
// A closing page gets no more answers, so what is not written yet goes into a store of its own in
// one go, without the look at `rev`. The next start does that.
window.addEventListener('pagehide', () => {
  const left = new Set([...filmState.writing, ...filmState.dirty]);
  if (!left.size || !filmState.db) return;
  try {
    const tx = filmState.db.transaction('unsaved', 'readwrite');
    for (const record of left) tx.objectStore('unsaved').put({ id: record.id, record });
    tx.commit?.();
  } catch {}
});

async function filmPutUnsaved() {
  for (const { id, record } of await filmGetAll('unsaved')) {
    const done = await filmWrite([record]).then(() => true, e => !!e.conflict);   // a conflict: written after all, or changed by another tab
    if (done) await filmTx('unsaved', 'readwrite', tx => tx.objectStore('unsaved').delete(id));
  }
}

/* ---- reading ---- */
async function filmLoadEpisode(id) {
  const raw = id && await filmGet('episodes', id);
  return raw ? filmWholeEpisode(raw) : null;
}

// Opens a film, or none when it is gone. Several calls may cross: the last one counts.
let filmOpening = 0;
async function filmOpen(id, episodeId = '') {
  const call = ++filmOpening;
  await filmSave();
  const raw = id && await filmGet('films', id);
  const film = raw ? filmWhole(raw) : null, sums = new Map();
  let episode = null;
  for (const one of film?.episodeIds || []) {
    const read = await filmLoadEpisode(one);
    if (!read) continue;
    sums.set(one, filmSum(read));
    if (one === episodeId || film.kind === 'single') episode ||= read;
  }
  if (call !== filmOpening) return;
  if (film) film.episodeIds = film.episodeIds.filter(one => sums.has(one));
  Object.assign(filmState, { film, episode, sums });
}

async function filmReadTitles() {
  filmState.titles = new Map((await filmGetAll('films')).sort((a, b) => b.createdAt - a.createdAt).map(f => [f.id, f.title]));
}

async function filmLoadAgain(message) {
  const { film, episode } = filmState;
  filmState.dirty.clear();
  filmState.drop.clear();
  // filmOpen waits for filmSave, and this may run inside it
  setTimeout(async () => {
    await filmOpen(film?.id, episode?.id);
    await filmReadTitles();
    toast(filmState.film || !film ? message : `“${film.title || 'Untitled film'}” was deleted in another tab.`, 'warn', 8000);
    filmRender();
  });
}

// when this tab comes to the front: did another one write?
let filmLooking = false;
async function filmLookForOthers() {
  const { film, episode, dirty, writing } = filmState;
  if (filmLooking || !film || dirty.size || writing.length) return;
  filmLooking = true;
  const before = [film.rev, episode?.rev];
  try {
    const [f, e] = [await filmGet('films', film.id), episode && await filmGet('episodes', episode.id)];
    const same = f?.rev === film.rev && (!episode || e?.rev === episode.rev);
    // this tab may have saved while it was read: a clip is stored whenever it arrives, also behind a question box
    const own = dirty.size || filmState.writing.length || film.rev !== before[0] || episode?.rev !== before[1];
    if (!same && !own && filmState.film === film && filmState.episode === episode) await filmLoadAgain('This film was changed in another tab. The newer version is shown now.');
  } catch {} finally { filmLooking = false; }
}

/* ---- the files of all films ---- */
// Reads the list again, because another tab may have changed it. False when that is not possible:
// then nothing may be deleted.
async function filmReadFiles() {
  try {
    filmState.files = new Map((await filmGetAll('files')).map(x => [x.id, x]));
    return true;
  } catch { return false; }
}

// `except`: records that are about to go
function filmFileIds(except = []) {
  const used = new Set();
  for (const [id, entry] of filmState.files || []) if (!except.includes(id)) entry.blobIds.forEach(b => used.add(b));
  for (const rec of [filmState.film, filmState.episode, ...filmState.dirty]) {
    if (rec && !except.includes(rec.id)) for (const b of filmFiles(rec).keys()) used.add(b);
  }
  return used;
}

// Deletes an episode, or a film with all of its episodes, and the files nothing else uses.
async function filmDelete(ids, title, prepare) {
  await filmSave();
  if (!await filmReadFiles()) return void toast('The list of files could not be read, so nothing was deleted.', 'err', 6000);
  const used = blobIdsInUse(ids);
  const own = [...new Set(ids.flatMap(id => filmState.files.get(id)?.blobIds || []))].filter(id => !used.has(id));
  let inFolder = 0;
  for (const id of own) if ((await dbGet('blobs', id))?.path) inFolder++;
  const answer = inFolder ? await askAboutFiles(title, inFolder)
    : confirm(own.length ? `${title}\n\nIts ${own.length} picture(s) or clip(s) that nothing else uses are removed too.` : title) ? 'files' : null;
  if (!answer) return;
  prepare?.();
  ids.forEach(id => filmState.drop.add(id));
  if (!await filmSave()) return;
  for (const id of own) await deleteBlob(id, { keepFile: answer === 'keep' });
  await updateStorageStats();
  return answer;
}

/* ---------- the copy in the save folder ---------- */
// A film exists only inside this browser otherwise, and "clear browsing data" deletes that.
// Two files are written in turn, because writeFolderFile removes a file when writing it fails.
const FILM_COPY_MS = 60000;

function filmCopySoon() {
  const { due, tried } = filmState.copy;
  if (!due.size || !folderState.ready) return;
  filmCopyTimer ||= setTimeout(() => filmCopyDue(), Math.max(2000, tried + FILM_COPY_MS - Date.now()));
}

// `now`: the page is being left
async function filmCopyDue(now = false) {
  const copy = filmState.copy;
  clearTimeout(filmCopyTimer);
  filmCopyTimer = 0;
  if (!copy.due.size || !folderState.ready || !now && filmState.dirty.size) return;   // the write that is waiting calls again
  copy.tried = Date.now();
  for (const id of [...copy.due]) {
    copy.due.delete(id);
    try {
      const run = () => filmWriteCopy(id);
      const missing = await (navigator.locks ? navigator.locks.request('kie-film-copy', run) : run());
      if (id === filmState.film?.id) Object.assign(copy, { at: Date.now(), missing, problem: '' });
    } catch (e) {
      copy.due.add(id);
      if (id === filmState.film?.id) copy.problem = e?.message || String(e);
    }
  }
  filmPaintSoon();
}

// the files in "films": [{ name, base, file }]
async function filmCopies() {
  const list = [];
  const dir = await folderState.handle.getDirectoryHandle('films', { create: true });
  for await (const [name, handle] of dir.entries()) {
    const base = name.match(/^(.+)\.[ab]\.json$/)?.[1];
    if (base && handle.kind === 'file') list.push({ name, base, file: await handle.getFile() });
  }
  return list.sort((a, b) => b.file.lastModified - a.file.lastModified);
}
const filmCopiesOf = (list, id) => list.filter(c => c.base.endsWith('_' + id.slice(-6)));

// everything a copy holds, and the names of the files that are only in this browser
async function filmBundle(id) {
  const film = await filmGet('films', id);
  if (!film) return null;
  const episodes = [];
  for (const one of film.episodeIds) episodes.push(await filmGet('episodes', one));
  const data = {
    app: 'kie-studio-film', version: 1, savedAt: Date.now(), film, episodes: episodes.filter(Boolean),
    characters: state.chars.filter(c => film.cast.some(m => m.charId === c.id)), files: []
  };
  const missing = [];
  for (const [blobId, name] of filmFiles([data.film, data.episodes, data.characters])) {
    const rec = await dbGet('blobs', blobId);
    if (rec?.path) data.files.push({ id: blobId, path: rec.path, mime: rec.mime, mediaType: mediaOf(rec), size: rec.size });
    else missing.push(name || 'a file without a name');
  }
  return { data, missing };
}

async function filmWriteCopy(id) {
  const { data, missing } = await filmBundle(id) || {};
  if (!data) return [];
  const film = data.film, have = filmCopiesOf(await filmCopies(), id);
  const slug = [...film.title.replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '')].slice(0, 40).join('') || 'film';
  const base = have[0]?.base || `${slug}_${id.slice(-6)}`;   // a film that gets another title keeps its file name
  const free = ['a', 'b'].map(x => `${base}.${x}.json`).find(name => !have.some(c => c.name === name));
  await writeFolderFile('films/' + (free || have.at(-1).name), new Blob([JSON.stringify(data)], { type: 'application/json' }));
  return missing;
}

// after the folder was allowed: films that changed without it
async function filmCopyOutdated() {
  if (!folderState.ready || !await filmReadFiles()) return;
  try {
    const copies = await filmCopies();
    for (const { filmId, updatedAt } of filmState.files.values()) {
      if (updatedAt > (filmCopiesOf(copies, filmId)[0]?.file.lastModified || 0)) filmState.copy.due.add(filmId);
    }
    const open = filmState.film?.id, last = open && filmCopiesOf(copies, open)[0];
    if (last) {
      const bundle = await filmBundle(open);
      if (bundle && open === filmState.film?.id) Object.assign(filmState.copy, { at: last.file.lastModified, missing: bundle.missing });
    }
  } catch (e) { filmState.copy.problem = e.message; }
  filmCopySoon();
  filmPaintSoon();
}

const filmIsCopy = data => data?.app === 'kie-studio-film' && typeof data.film?.id === 'string' && Array.isArray(data.episodes);
const filmChangedAt = (film, episodes) => Math.max(film.updatedAt || 0, ...episodes.map(e => e.updatedAt || 0));

// the films in the folder, newest first; of the two files of a film the newest that can be read
async function filmInFolder() {
  const found = new Map();
  for (const { base, file } of await filmCopies()) {
    if (found.has(base)) continue;
    const data = await file.text().then(JSON.parse).catch(() => null);
    if (filmIsCopy(data)) found.set(base, data);
  }
  return [...found.values()];
}

// Puts a film from the folder or a backup into this browser. A film that is here already is replaced
// as a whole, or left alone: the user decides. Returns 'new', 'replaced', 'same' or 'kept'.
async function filmTakeIn(data, from) {
  await filmSave();
  const film = filmWhole(data.film), when = t => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  const episodes = data.episodes.filter(e => typeof e?.id === 'string').map(e => ({ ...filmWholeEpisode(e), filmId: film.id }));
  const ids = episodes.map(e => e.id);
  film.episodeIds = [...film.episodeIds.filter(id => ids.includes(id)), ...ids.filter(id => !film.episodeIds.includes(id))];

  const here = await filmGet('films', film.id);
  let old = [];
  if (here) {
    old = (await filmGetAll('episodes')).filter(e => e.filmId === film.id);
    const mine = filmChangedAt(here, old), theirs = filmChangedAt(data.film, data.episodes);
    if (mine === theirs) return 'same';
    if (!confirm(`“${here.title || 'Untitled film'}” is in this browser already.\n\nHere: last changed ${when(mine)}\nIn ${from}: last changed ${when(theirs)}\n\nOK takes the one from ${from} and replaces the one here. Cancel keeps the one here.`)) return 'kept';
  }
  await filmWrite([film, ...episodes], old.map(e => e.id).filter(id => !ids.includes(id)), true);
  await filmReadTitles();
  return here ? 'replaced' : 'new';
}

/* ---- backup ---- */
async function filmBackup() {
  try {
    await filmSave();
    return { films: await filmGetAll('films'), episodes: await filmGetAll('episodes'), problem: '' };
  } catch (e) { return { films: [], episodes: [], problem: e.message }; }
}

// returns how many films came in
async function filmTakeInBackup({ films, episodes }) {
  let taken = 0;
  for (const film of Array.isArray(films) ? films : []) {
    const data = { app: 'kie-studio-film', film, episodes: (Array.isArray(episodes) ? episodes : []).filter(e => e?.filmId === film?.id) };
    if (filmIsCopy(data) && ['new', 'replaced'].includes(await filmTakeIn(data, 'the backup'))) taken++;
  }
  if (taken) await filmGo(filmState.film?.id || [...filmState.titles.keys()][0], filmState.episode?.id);
  return taken;
}

// the characters and the files a copy names; what is here already is never changed. Returns how many files are not in the folder.
async function filmTakeInFiles(data) {
  for (const c of data.characters || []) if (c?.id && Array.isArray(c.refs) && !await dbGet('characters', c.id)) await dbPut('characters', c);
  let missing = 0;
  for (const { id, path, mime, mediaType, size } of data.files || []) {
    if (!FOLDER_PATH.test(path || '') || await dbGet('blobs', id)) continue;
    const there = await folderFile(path).then(h => h.getFile()).then(f => f.size === size, () => false);
    if (there) await dbPut('blobs', { id, path, mime, mediaType, size, createdAt: Date.now() });
    else missing++;
  }
  await reloadDataFromDB();
  return missing;
}
