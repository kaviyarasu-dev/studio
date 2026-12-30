'use strict';
/* =========================
   FILM, does it hold? Claude looks at still pictures of a new clip and at the cut between two shots, and the
   wall shows one person or place in every approved shot. Claude flags and the user decides: nothing is made
   or made again by itself. A check is paid with the Claude key, and is never bought twice by itself: the record
   says it was asked before the question leaves.
   ========================= */
const FILM_SURE = { type: 'string', enum: ['clear', 'maybe'] };
const FILM_FLAG_KINDS = ['face', 'hands', 'clothes', 'object', 'place', 'light', 'movement', 'camera', 'text', 'action', 'missing_shot', 'other'];
const FILM_CUT_KINDS = ['clothes', 'hair', 'prop', 'screen_side', 'looking_direction', 'light', 'colour', 'place'];
const FILM_LOOK_SCHEMA = filmShape({ seen: FILM_TEXT, flags: filmListOf(filmShape({ kind: { type: 'string', enum: FILM_FLAG_KINDS }, at: { type: 'number' }, sure: FILM_SURE, problem: FILM_TEXT, fix: FILM_TEXT })) });
const FILM_CUT_SCHEMA = filmShape({ flags: filmListOf(filmShape({ kind: { type: 'string', enum: FILM_CUT_KINDS }, sure: FILM_SURE, problem: FILM_TEXT, fix: FILM_TEXT, whichShot: { type: 'string', enum: ['first', 'second'] } })) });
const FILM_ODD_SCHEMA = filmShape({ odd: filmListOf(filmShape({ number: FILM_NUMBER, sure: FILM_SURE, problem: FILM_TEXT })) });
const FILM_WORDS_SCHEMA = filmShape({ text: FILM_TEXT });

const FILM_LOOK_RULES = `You check one clip of a film before the director decides. The photos show how the people, the place and the start of the shot should look. Report only what a viewer could notice at normal speed: a face that turns into another person, extra or melted fingers, clothes, hair or jewellery that change, objects that appear or vanish, a door or person that is on the wrong side, a person who is there twice, light that jumps, writing that was not asked for, an action that does not happen, an unwanted cut or a planned shot that is missing. In a drawn film also: lines that thicken, blur or lose detail, and a drawing style that turns into another one. Give the second. Write "clear" only when you can point at it in a still, otherwise "maybe". An empty list is a good answer. You cannot hear the clip: say nothing about voice, sound or lip-sync. Do not judge the acting.
- You see still frames only, each with its time in the file. "at" is that time in seconds. Do not guess what happens between two frames.
- "seen": one sentence saying what happens in the clip. "problem": one short sentence in simple English. "fix": the wording to add or change in the prompt so that the next generation avoids it, one short English phrase.`;
const FILM_CUT_RULES = `You check one cut of a film: the last moments before it and the first moments after it, as still frames. Report only what a viewer would notice as a mistake at this cut: clothes, hair or a thing in a hand that change, a person who changes the side of the screen or looks the wrong way, light or colour that jumps, another place. A change of camera angle and of shot size at a cut is normal. An empty list is a good answer. You cannot hear: say nothing about sound.
- "problem": one short sentence in simple English. "fix": what to change, one short English phrase. "whichShot": the shot that should be made again.`;
const FILM_ODD_RULES = `You get one still of every shot of a film with one person, or at one place, and pictures of how they should look. Which of these stills would a viewer take for another person, another room or another drawing style? Light, angle, size and pose change from scene to scene, and that is normal. An empty list is a good answer.
- "number" is the number of the still. "problem": one short sentence in simple English. Write "clear" only when the difference is plain to see.`;

/* ---------- one question at a time ---------- */
const filmChecking = new Set();    // take ids, join keys and wall ids that are looked at or wait for it
let filmCheckChain = Promise.resolve();

function filmCheckLater(key, run) {
  if (filmChecking.has(key)) return;
  filmChecking.add(key);
  filmPaintSoon();
  filmCheckChain = filmCheckChain
    .then(() => navigator.locks ? navigator.locks.request('kie-film-check', run) : run())   // one across the tabs too
    .catch(e => toast('The check did not work: ' + e.message, 'warn', 6000))
    .finally(() => { filmChecking.delete(key); filmPaintSoon(); });
}

async function filmLook(filmId, system, content, schema) {
  const spent = {};
  let by = '';
  try {
    const out = await enhanceAsk(system, content, schema, (usage, model) => { agentAddCost(spent, usage, model); by = model.name; }, { use: 'film' });
    return { out, at: Date.now(), model: by, cost: spent.cost || 0 };
  } finally {
    if (spent.cost) filmChange(filmId, '', film => { film.claudeCost += spent.cost; }).catch(() => {});
  }
}
const filmLookSystem = rules => [PROMPT_RULES.goal, PROMPT_RULES.video, PROMPT_RULES.style, rules].join('\n\n');
const filmPictureBlock = data => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } });
function filmNeedKey() {
  if (getAnthropicKey()) return false;
  toast('Save your Anthropic API key first.', 'err');
  openSettingsModal('anthropicKey');
  return true;
}
const filmPhotoOf = (member, outfit) => outfit.refs[0] || (outfit === member.outfits[0] ? filmSavedChar(member)?.refs[0] : null);
const filmShotWords = (film, scene, shot) => {
  const lines = film.props.filter(p => shot.propIds.includes(p.id)).map(p => p.name);
  const people = film.cast.filter(m => shot.castIds.includes(m.id)).map(m => {
    const outfit = filmOutfit(m, scene);
    return outfit === m.outfits[0] ? m.name : `${m.name} (outfit "${outfit.name}"${outfit.desc.trim() ? `: ${outfit.desc.trim()}` : ''})`;
  });
  const place = film.places.find(p => p.id === scene.placeId);
  return [
    filmSentence([shot.framing, shot.action, shot.acting]),
    shot.camera.trim() && `Camera: ${filmSentence([shot.camera])}`,
    people.length && `People: ${people.join(', ')}.`,
    lines.length && `Things: ${lines.join(', ')}.`,
    place && `Place: ${filmSentence([place.name, place.desc])}`,
    filmSceneLight(scene) && `Light: ${filmSentence([filmSceneLight(scene)])}`,
    scene.sides.trim() && filmSentence([scene.sides])
  ].filter(Boolean).join(' ');
};

/* ---------- one clip ---------- */
const filmAutoWanted = take => take.toCheck && take.state === 'ready' && !!take.blobId && !take.check && !take.checkError;

async function filmClipContent(film, episode, scene, take) {
  const blob = await getBlobRecord(take.blobId);
  if (!blob) throw new Error('the clip could not be read.');
  const shots = filmShotsOf(scene, take.shotIds), no = episode.scenes.indexOf(scene) + 1;
  const place = film.places.find(p => p.id === scene.placeId), photos = [];
  for (const member of film.cast.filter(m => shots.some(s => s.castIds.includes(m.id)))) {
    const outfit = filmOutfit(member, scene), item = filmPhotoOf(member, outfit);
    if (item) photos.push({ label: `how ${member.name} should look${outfit === member.outfits[0] ? '' : `, in the outfit "${outfit.name}"`}`, item });
  }
  // the view the clip was made with: the shot's own, else the one that fits the light of the scene
  for (const view of new Set(shots.map(s => place && (place.views.find(v => v.id === s.viewId) || filmFittingView(place, scene))).filter(v => v?.refs.length))) {
    photos.push({ label: `the place "${place.name}", seen as "${view.name}"`, item: view.refs[0] });
  }
  // a final starts from what its draft started from
  const source = filmSourceTake(scene, take);
  const start = source.modelKey !== 'kling_45_ref' && (source.frame || shots[0]?.startFrame);
  if (start) photos.push({ label: 'the picture the clip started from', item: start });

  const [{ blocks }, { stills }] = [await enhancePictureBlocks(photos, photos.length), await videoStills(blob, length => filmStillTimes(take.cuts, length))];
  const list = shots.map(shot => `Shot ${no}.${scene.shots.indexOf(shot) + 1}, in the file from ${take.cuts[shot.id].in} to ${take.cuts[shot.id].out} s: ${filmShotWords(film, scene, shot)}`);
  return [
    ...blocks,
    { type: 'text', text: 'The clip, as still frames:' },
    ...stills.flatMap(s => [{ type: 'text', text: `Frame at ${s.at.toFixed(1)} s` }, filmPictureBlock(s.data)]),
    { type: 'text', text: `${film.medium === 'drawn' ? 'This is a drawn film.\n' : ''}${filmTag('shots', list.join('\n'))}` }
  ];
}

// `pressed`: the user asked. Else it runs only for a new clip, with the switch of the film on.
function filmCheckTake(mark, pressed = false) {
  if (pressed ? filmNeedKey() : !getAnthropicKey()) return;
  filmCheckLater(mark.takeId, async () => {
    const { film, episode } = await filmRecords(mark.filmId, mark.episodeId);
    const scene = episode?.scenes.find(s => s.takes.some(t => t.id === mark.takeId));
    const take = scene?.takes.find(t => t.id === mark.takeId);
    if (!film || !take || take.state !== 'ready' || !take.blobId) return;
    if (!pressed && !filmAutoWanted(take)) return;
    const skip = !pressed && (!film.autoCheck || scene.shots.some(s => s.approvedTakeId === take.id));
    // asked once, or not wanted any more: it does not ask by itself later, also after a closed page
    if (!await filmTakeChange(mark, t => { t.toCheck = false; t.checkError = ''; }) || !await filmSave() || skip) return;
    try {
      const { out, ...made } = await filmLook(film.id, filmLookSystem(FILM_LOOK_RULES), await filmClipContent(film, episode, scene, take), FILM_LOOK_SCHEMA);
      const flags = filmRows(out.flags).filter(f => filmTrim(f.problem)).slice(0, 30).map(f => ({
        id: uid('flag'), kind: FILM_FLAG_KINDS.includes(f.kind) ? f.kind : 'other', at: filmRound(Math.max(0, Number(f.at) || 0)),
        sure: f.sure === 'clear' ? 'clear' : 'maybe', problem: filmTrim(f.problem), fix: filmTrim(f.fix), ignored: false
      }));
      await filmTakeChange(mark, t => { t.check = { ...made, seen: filmTrim(out.seen), flags: filmKeepIgnored(t.check?.flags || [], flags) }; });
    } catch (e) {
      await filmTakeChange(mark, t => { t.checkError = e.message; });
    }
  });
}

// the check below a take that is ready (the body is drawn by filmPaintTake)
function filmCheckBox(mark, scene, take, video) {
  const box = filmBox('film-look'), episode = filmState.episode;
  const ask = text => sheetButton('btn-xs film-ask', text, () => filmCheckTake(mark, true));
  if (filmChecking.has(take.id)) box.append(sheetText('div', 'muted', 'Claude is looking at still pictures of this clip…'));
  else if (take.check) {
    const { flags, seen, cost, model } = take.check;
    box.append(sheetText('div', 'muted', `Claude saw: ${seen}`), ...flags.map(flag => {
      const shot = scene.shots.find(s => s.id === filmFlagShot(take, flag.at));
      const toggle = sheetButton('btn-xs film-ignore', flag.ignored ? 'Count it again' : 'Ignore', () => {
        flag.ignored = !flag.ignored;
        filmTouch(episode);
      });
      return filmBox('film-flag' + (flag.ignored ? ' off' : ''),
        sheetButton('btn-xs film-at', `${flag.at} s`, () => { video.pause(); video.currentTime = flag.at; }),
        sheetText('b', '', `${shot ? filmShotName(scene, shot.id) + ' · ' : ''}${flag.kind.replace('_', ' ')}${flag.sure === 'maybe' ? ' (maybe)' : ''}`),
        sheetText('span', 'film-flag-text', flag.problem + (flag.fix ? ` Fix: ${flag.fix}` : '')),
        toggle);
    }));
    if (!flags.length) box.append(sheetText('div', 'muted', 'Nothing flagged.'));
    box.append(sheetText('div', 'muted', `From still pictures: sound, lip-sync and acting were not checked. ${model}, ${filmDollars(cost)}.`), ask('Check again'));
  } else box.append(ask(take.checkError ? 'Check again' : 'Check with Claude'));
  if (take.checkError && !filmChecking.has(take.id)) box.prepend(sheetText('div', 'film-warn', 'The check did not work: ' + take.checkError));
  return box;
}

// "Redo" with flags: Claude changes the words of the prompt, the user reads them and presses
async function filmFixWords(film, fixes, text) {
  const list = fixes.map(f => `- ${f.problem}${f.fix ? ` Wanted: ${f.fix}` : ''}`).join('\n');
  const { out } = await filmLook(film.id, filmLookSystem(PROMPT_RULES.fixOnly), [{ type: 'text', text: `${filmTag('fixes', list)}\n${filmTag('text', text)}` }], FILM_WORDS_SCHEMA);
  return filmTrim(out.text) || text;
}

/* ---------- still pictures for the screen ---------- */
const filmFrames = new Map();   // "blob@second" -> data URL
let filmFrameChain = Promise.resolve();   // one video at a time: a phone has few video decoders

function filmFrame(blobId, at) {
  const key = `${blobId}@${at}`;
  if (!filmFrames.has(key)) {
    const made = filmFrameChain.then(async () => {
      const blob = await getBlobRecord(blobId);
      if (!blob) throw new Error('the clip could not be read.');
      return withVideo(blob, async (video, seek) => {
        await seek(Math.max(0, Math.min(at, video.duration - 0.05)));
        const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
        const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(video.videoWidth * scale), height: Math.round(video.videoHeight * scale) });
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', 0.85);
      });
    });
    filmFrameChain = made.catch(() => {});
    made.catch(() => filmFrames.delete(key));
    filmFrames.set(key, made);
  }
  return filmFrames.get(key);
}
function filmFrameImage(blobId, at, alt) {
  const img = document.createElement('img');
  img.alt = alt;
  whenVisible(img, () => filmFrame(blobId, at).then(src => { img.src = src; }, () => { img.alt = alt + ': could not be read'; }));
  return img;
}

/* ---------- the cuts between shots ---------- */
const filmCutTimes = (take, shotId, end) => end ? [take.cuts[shotId].out - 0.5, take.cuts[shotId].out - 0.08] : [take.cuts[shotId].in + 0.02, take.cuts[shotId].in + 0.5];
const filmApproved = ({ shot, scene }) => scene.takes.some(t => t.id === shot.approvedTakeId && t.state === 'ready');

// `pressed`: the user asked. Else it runs once both sides are approved, with the switch of the film on.
function filmCheckJoin(filmId, episodeId, key, pressed = false) {
  if (pressed ? filmNeedKey() : !getAnthropicKey()) return;
  filmCheckLater(key, async () => {
    const { film, episode } = await filmRecords(filmId, episodeId);
    const pair = film && episode && filmJoinPairs(film, episode).find(x => x.key === key);
    if (!pair) return;
    const sides = filmJoinSides(pair), { ta, tb, inOut } = sides, { a, b } = pair;
    if (!ta?.blobId || !tb?.blobId || ta.id === tb.id) return;
    const before = episode.joins[key];
    if (!pressed && (!film.autoCheck || !filmApproved(a) || !filmApproved(b) || before && !filmJoinOld(before, sides))) return;
    const entry = { takeA: ta.id, takeB: tb.id, inOut, flags: null, error: '' };
    const store = more => filmChange(filmId, episodeId, (f, e) => { e.joins[key] = { ...entry, ...more }; });
    if (!await store() || !await filmSave()) return;
    try {
      const stills = async (take, shot, end) => {
        const blob = await getBlobRecord(take.blobId);
        if (!blob) throw new Error('a clip could not be read.');
        return (await videoStills(blob, () => filmCutTimes(take, shot.id, end))).stills.map(s => filmPictureBlock(s.data));
      };
      const { out, ...made } = await filmLook(film.id, filmLookSystem(FILM_CUT_RULES), [
        { type: 'text', text: 'The first shot, just before the cut:' }, ...await stills(ta, a.shot, true),
        { type: 'text', text: 'The second shot, just after the cut:' }, ...await stills(tb, b.shot, false),
        { type: 'text', text: `First shot: ${filmShotWords(film, a.scene, a.shot)}\nSecond shot: ${filmShotWords(film, b.scene, b.shot)}` }
      ], FILM_CUT_SCHEMA);
      await store({ ...made, flags: filmRows(out.flags).filter(f => filmTrim(f.problem)).slice(0, 10).map(f => ({
        kind: FILM_CUT_KINDS.includes(f.kind) ? f.kind : 'place', sure: f.sure === 'clear' ? 'clear' : 'maybe',
        problem: filmTrim(f.problem), fix: filmTrim(f.fix), whichShot: f.whichShot === 'first' ? 'first' : 'second'
      })) });
    } catch (e) { await store({ error: e.message }); }
  });
}
// after a press on "Approve": the cuts on both sides of the shot
function filmApprovedShot(shotId) {
  const { film, episode } = filmState;
  if (!film.autoCheck) return;
  for (const pair of filmJoinPairs(film, episode)) {
    if (pair.a.shot.id === shotId || pair.b.shot.id === shotId) filmCheckJoin(film.id, episode.id, pair.key);
  }
}

// the picture at the end of a shot becomes the start frame of the next one, which goes on in the same view
async function filmUseLastFrame({ a, b }, take) {
  if (b.shot.startFrame && !confirm(`Shot ${filmShotName(b.scene, b.shot.id)} has a start frame. Replace it?`)) return;
  const { film, episode } = filmState;
  try {
    const still = await filmStill(take.blobId, take.cuts[a.shot.id].out - 0.09);
    await filmChange(film.id, episode.id, (f, e) => {
      const shot = e.scenes.flatMap(s => s.shots).find(s => s.id === b.shot.id);
      if (shot) shot.startFrame = still;
      return !!shot;
    });
    toast(`It is the start frame of shot ${filmShotName(b.scene, b.shot.id)} now.`, 'ok', 5000);
    filmRedraw(b.scene.id);
  } catch (e) { toast('The picture could not be taken: ' + e.message, 'warn', 6000); }
}

// the fold of the open scene: every cut with its two pictures
function filmPaintJoins(fold, scene) {
  if (!fold) return;
  const { film, episode } = filmState;
  const rows = filmJoinPairs(film, episode).filter(p => p.b.scene === scene).map(pair => ({ pair, sides: filmJoinSides(pair), entry: episode.joins[pair.key] }))
    .filter(({ sides: { ta, tb } }) => ta?.blobId && ta.id !== tb?.id);
  const flagged = rows.reduce((n, r) => n + (r.entry?.flags?.length && !filmJoinOld(r.entry, r.sides) ? 1 : 0), 0);
  fold.hidden = !rows.length;
  filmSet(fold.firstChild, `Cuts between the shots · ${rows.length}${flagged ? `, ${flagged} flagged` : ''}`);
  if (!fold.open) return;
  filmIfChanged(fold.lastChild, rows.map(({ pair, sides: { ta, tb, inOut }, entry }) => [
    pair.key, filmShotName(pair.a.scene, pair.a.shot.id), filmShotName(scene, pair.b.shot.id), ta.id, tb?.id, inOut, entry, filmChecking.has(pair.key)
  ]), () => {
    dropLazy(fold.lastChild);
    fold.lastChild.replaceChildren(...rows.map(({ pair, sides, entry }) => {
      const { a, b } = pair, { ta, tb } = sides;
      const names = [filmShotName(a.scene, a.shot.id), filmShotName(b.scene, b.shot.id)];
      const pictures = filmBox('film-pair',
        filmFrameImage(ta.blobId, filmRound(ta.cuts[a.shot.id].out - 0.08), `Last picture of ${names[0]}`),
        tb?.blobId && filmFrameImage(tb.blobId, filmRound(tb.cuts[b.shot.id].in + 0.02), `First picture of ${names[1]}`));
      const tools = filmBox('film-clip-buttons');
      const sameView = a.scene === b.scene && a.shot.viewId === b.shot.viewId && filmKey(a.shot.framing) === filmKey(b.shot.framing);
      if (sameView) tools.append(sheetButton('btn-xs film-use-last', `Use the last picture of ${names[0]} as the start of ${names[1]}`, () => filmUseLastFrame(pair, ta)));
      const row = filmBox('film-join-row', sheetText('b', '', `${names[0]} → ${names[1]}`), pictures);
      if (tb?.blobId) {
        const busy = filmChecking.has(pair.key), old = entry && filmJoinOld(entry, sides);
        if (busy) row.append(sheetText('div', 'muted', 'Claude is looking at this cut…'));
        else {
          if (old) row.append(sheetText('div', 'film-warn', 'A take or a cut changed since this was checked.'));
          if (entry?.error) row.append(sheetText('div', 'film-warn', 'The check did not work: ' + entry.error));
          row.append(...(entry?.flags || []).map(f => sheetText('div', 'film-flag' + (old ? ' off' : ''),
            `${f.kind.replace('_', ' ')}${f.sure === 'maybe' ? ' (maybe)' : ''}: ${f.problem}${f.fix ? ` Fix (${f.whichShot} shot): ${f.fix}` : ''}`)));
          if (entry?.flags && !entry.flags.length && !old) row.append(sheetText('div', 'muted', `Claude found nothing at this cut. ${filmDollars(entry.cost)}.`));
          tools.append(sheetButton('btn-xs film-ask', entry ? 'Check again' : 'Check with Claude', () => filmCheckJoin(film.id, episode.id, pair.key, true)));
        }
      }
      row.append(tools);
      return row;
    }));
  });
}

/* ---------- the wall ---------- */
const FILM_WALL_PAGE = 24, FILM_WALL_STILLS = 40;
const filmWall = { film: '', id: '', shown: FILM_WALL_PAGE, episodes: null };
const filmWallKind = (film, id) => film.cast.some(m => m.id === id) ? 'cast' : 'place';

async function filmWallLoad(film) {
  const episodes = [];
  for (const id of film.episodeIds) {
    const episode = id === filmState.episode?.id ? filmState.episode : await filmLoadEpisode(id);
    if (episode) episodes.push(episode);
  }
  return episodes;
}

function filmWallFold(film) {
  if (filmWall.film !== film.id) Object.assign(filmWall, { film: film.id, id: '', episodes: null, shown: FILM_WALL_PAGE });
  const fold = filmFold('film-wall', 'The wall: one person or place in every approved shot'), pick = document.createElement('select');
  pick.setAttribute('aria-label', 'Whose shots');
  pick.append(new Option('Choose a person or a place', ''), ...film.cast.map(m => new Option(filmName(m), m.id)), ...film.places.map(p => new Option(filmName(p), p.id)));
  pick.value = filmWall.id;
  if (pick.selectedIndex < 0) pick.value = '';
  const show = async () => {
    Object.assign(filmWall, { id: pick.value, shown: FILM_WALL_PAGE, episodes: pick.value ? await filmWallLoad(film) : null });
    filmPaint();
  };
  pick.onchange = show;
  fold.append(sheetText('div', 'muted', 'Free. Look after every scene, and before any 1080p: shots that are each a little different add up to another person.'),
    filmBox('film-clip-buttons', pick, sheetButton('btn-sm', 'Show again', show)), filmBox('film-wall-body'));
  fold.open = filmView.wall;
  fold.ontoggle = () => { filmView.wall = fold.open; filmRemember(); filmPaint(); };
  return fold;
}

function filmPaintWall(film) {
  const fold = filmParts.wall, body = fold?.lastChild;
  if (!body || !fold.open) return;
  if (!filmWall.episodes) {
    delete body.dataset.shown;
    return body.replaceChildren();
  }
  const { id } = filmWall, kind = filmWallKind(film, id);
  const items = filmWallShots(film, filmWall.episodes, kind, id), shown = items.slice(0, filmWall.shown);
  const said = film.wall[id], busy = filmChecking.has(id);
  filmIfChanged(body, [id, items.length, shown.map(x => [x.shotId, x.takeId, x.at, x.odd, x.label]), said, busy], () => {
    dropLazy(body);
    if (!items.length) return void body.replaceChildren(sheetText('div', 'muted', 'No approved shot yet.'));
    const thumbs = sheetText('div', 'sheet-thumbs', '');
    const member = kind === 'cast' && film.cast.find(m => m.id === id);
    const refs = member ? member.outfits.filter(o => items.some(x => (x.outfitOf || member.outfits[0].id) === o.id)).map(o => filmPhotoOf(member, o))
      : film.places.find(p => p.id === id).views.map(v => v.refs[0]);
    thumbs.append(...refs.filter(Boolean).map(item => {
      const thumb = sheetText('span', 'sheet-thumb', ''), img = document.createElement('img');
      img.alt = 'How it should look';
      lazyImage(img, item.blobId, item.remoteUrl);
      thumb.append(img);
      return thumb;
    }));
    const grid = filmBox('film-wall-grid', ...shown.map(x => {
      const open = sheetButton('film-wall-open', '', async () => {
        if (x.episodeId !== filmState.episode?.id) await filmGoEpisode(x.episodeId);
        filmGoTo(x.sceneId, x.shotId);
      });
      open.setAttribute('aria-label', `Open shot ${x.label}`);
      open.append(filmFrameImage(x.blobId, x.at, `Shot ${x.label}`));
      const mark = sheetButton('btn-xs film-odd', x.odd ? 'Does not fit ✓' : 'Does not fit', async () => {
        const odd = !x.odd;
        for (const episode of filmWall.episodes) for (const scene of episode.scenes) for (const shot of scene.shots) if (shot.id === x.shotId) shot.odd = odd;
        await filmChange(film.id, x.episodeId, (f, e) => { const shot = e.scenes.flatMap(s => s.shots).find(s => s.id === x.shotId); if (shot) shot.odd = odd; return !!shot; });
        filmPaint();
      });
      mark.setAttribute('aria-pressed', x.odd);
      const flag = said?.odd.find(o => o.shotId === x.shotId && o.takeId === x.takeId);
      return filmBox('film-wall-shot' + (x.odd ? ' odd' : ''), open, filmBox('film-clip-buttons', sheetText('b', '', x.label), mark),
        flag && sheetText('div', 'film-warn', `Claude${flag.sure === 'maybe' ? ' (maybe)' : ''}: ${flag.problem}`));
    }));
    const ask = sheetButton('btn-soft btn-sm film-ask-wall', busy ? 'Claude is looking…' : 'Ask Claude which do not fit', () => filmAskWall(film, id, items));
    ask.disabled = busy;
    body.replaceChildren(thumbs, grid, filmBox('film-clip-buttons',
      items.length > shown.length && sheetButton('btn-sm', `More (${items.length - shown.length})`, () => { filmWall.shown += FILM_WALL_PAGE; filmPaint(); }), ask,
      said && sheetText('span', 'muted', `${said.odd.length ? filmPlural(said.odd.length, 'shot') + ' flagged' : 'Claude found none that do not fit'}, ${filmDollars(said.cost)}.`)));
  });
}

function filmAskWall(film, id, all) {
  if (filmNeedKey() || !all.length) return;
  // more than Claude gets at once: spread from the first to the last, whether they are on the screen or not
  const items = all.length <= FILM_WALL_STILLS ? all : Array.from({ length: FILM_WALL_STILLS }, (_, i) => all[Math.round(i * (all.length - 1) / (FILM_WALL_STILLS - 1))]);
  const kind = filmWallKind(film, id), { rates } = claudeChoice('film').model;
  const price = ((items.length * 800 + 5000) * rates.input + 3000 * rates.output) / 1e6;
  const many = items.length < all.length ? `, spread over the ${all.length},` : '';
  if (!confirm(`Claude looks at ${filmPlural(items.length, 'still')}${many} with ${claudeChoice('film').model.name}: ${filmDollars(price)}. Go on?`)) return;
  filmWall.shown = Math.max(filmWall.shown, all.length);   // so that what it flags can be seen
  filmCheckLater(id, async () => {
    const member = kind === 'cast' && film.cast.find(m => m.id === id), place = !member && film.places.find(p => p.id === id);
    const photos = member ? member.outfits.map(o => ({ label: `how ${member.name} should look, outfit "${o.name}"`, item: filmPhotoOf(member, o) })).filter(x => x.item)
      : place.views.filter(v => v.refs.length).map(v => ({ label: `the place "${place.name}", seen as "${v.name}"`, item: v.refs[0] }));
    const stills = [];
    for (const [i, x] of items.entries()) {
      const outfit = member && (member.outfits.find(o => o.id === x.outfitOf) || member.outfits[0]);
      stills.push({ type: 'text', text: `Still ${i + 1}${outfit ? `, outfit "${outfit.name}"` : ''}` }, filmPictureBlock((await filmFrame(x.blobId, x.at)).split(',')[1]));
    }
    const { out, ...made } = await filmLook(film.id, filmLookSystem(FILM_ODD_RULES), [
      ...(await enhancePictureBlocks(photos, photos.length)).blocks, ...stills,
      { type: 'text', text: member ? `The person: ${member.name}.` : `The place: ${filmSentence([place.name, place.desc])}` }
    ], FILM_ODD_SCHEMA);
    const odd = filmRows(out.odd).filter(o => items[o.number - 1] && filmTrim(o.problem))
      .map(o => ({ shotId: items[o.number - 1].shotId, takeId: items[o.number - 1].takeId, sure: o.sure === 'clear' ? 'clear' : 'maybe', problem: filmTrim(o.problem) }));
    await filmChange(film.id, '', f => { f.wall[id] = { ...made, odd }; });
  });
}
