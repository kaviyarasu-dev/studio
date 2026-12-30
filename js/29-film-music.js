'use strict';
/* =========================
   FILM, music and effects: themes of the film, the room tone of a place, and for each episode the music cues
   and effects that hang on its shots. A sound is made with takes like a line: one press, one paid task (filmPay,
   24), or a file of one's own, which costs nothing. Claude only proposes (21); nothing is made by itself.
   ========================= */
const FILM_MUSIC_MODEL = 'music_v6', FILM_SOUND_MODEL = 'sound_v6';
const filmIsMusic = kind => kind === 'theme' || kind === 'cue';
const filmSoundCredits = kind => filmIsMusic(kind) ? FILM_CREDITS.music : FILM_CREDITS.effect;

/* ---------- sending ---------- */
// What a press would send: { m, snapshot, take }, or { why } when it may not be sent.
function filmSoundRequest(film, sound, kind, seconds) {
  const text = filmSoundPrompt(kind, sound), music = filmIsMusic(kind);
  if (!text) return { why: 'Say what it should sound like first.' };
  const m = VIDEO_MODELS.find(x => x.key === (music ? FILM_MUSIC_MODEL : FILM_SOUND_MODEL));
  const chosen = music
    ? { model: 'V6', instrumental: true, title: (filmTrim(sound.name) || filmTitle(film)).slice(0, 80), duration: filmMusicSeconds(seconds) }
    : { model: 'V6', sound_loop: kind === 'tone' };
  const snapshot = filmSnapshot(chosen, {}, text);
  const why = videoWarnings(m, snapshot).find(w => !w.startsWith('Note:'));
  if (why) return { why };
  return { m, snapshot, take: { ...filmNewVoiceTake(), modelKey: m.key, options: chosen, prompt: text, estimate: filmSoundCredits(kind) } };
}

// `episodeId`: '' for a theme and the tone of a room. `kind`: 'theme', 'cue', 'effect' or 'tone'
async function filmSendSound({ filmId, episodeId, soundId, kind }) {
  const { episode } = await filmRecords(filmId, episodeId);
  return filmPay({ filmId, episodeId, soundId, takeId: uid('take') }, (film, sound) => {
    if (sound.takes.some(t => t.state === 'waiting')) return { why: 'It is being made already.' };
    // music of a cue is asked for as long as its shots are
    return filmSoundRequest(film, sound, kind, kind === 'cue' ? filmSeconds(filmCueShots(episode, sound)) - sound.offset : sound.seconds);
  });
}

// a file of one's own, for example from a music library: a take that costs nothing
async function filmAddSoundFile(sound, file, rec) {
  try {
    const { duration } = await filmDecode(file);
    const blobId = await saveBlob(file, 'audio', { label: file.name });
    const take = { ...filmNewVoiceTake(), modelKey: 'file', name: file.name, blobId, seconds: filmRound(duration), credits: 0, state: 'ready', saved: true };
    sound.takes.push(take);
    sound.approvedTakeId = take.id;
    filmTouch(rec);
  } catch (e) { toast(`${file.name} could not be read as sound: ${e.message}`, 'err', 6000); }
}

/* ---------- one sound on the screen ---------- */
// The price of a new take, a file of one's own, and the takes. `rec`: the film, or the episode that holds it.
// `paint` draws what can change.
function filmSoundBox(sound, kind, rec) {
  const { film } = filmState, episodeId = rec === film ? '' : rec.id;
  const send = sheetButton('btn-primary btn-sm film-make-sound', '', () => {
    send.disabled = true;
    filmSendSound({ filmId: film.id, episodeId, soundId: sound.id, kind });
  });
  const upload = sheetText('label', 'btn-sm sheet-upload', 'Own file'), input = document.createElement('input');
  Object.assign(input, { type: 'file', accept: 'audio/*', hidden: true });
  input.onchange = () => {
    const file = input.files[0];
    input.value = '';
    if (file) filmAddSoundFile(sound, file, rec);
  };
  upload.append(input);
  const why = sheetText('span', 'film-warn', ''), list = filmBox('film-takes');
  const box = filmBox('film-sound', filmBox('film-clip-buttons', send, upload, why), list);
  box.paint = () => {
    const takes = [...sound.takes].reverse(), estimate = filmSoundCredits(kind);
    const reason = !filmTrim(sound.prompt) ? 'Say what it should sound like first.'
      : takes.some(t => t.state === 'waiting') ? 'Being made…'
      : film.budget.credits && film.spent + estimate > film.budget.credits ? `Over the limit of this film (${film.budget.credits}, ${film.spent} counted).` : '';
    filmSet(send, `${takes.some(t => t.state === 'ready') ? 'Another' : 'Make'} · about ${estimate} credits`);
    send.disabled = !!reason;
    filmSet(why, reason);
    why.hidden = !reason;
    filmSync(list, takes, () => filmBox('film-take-card film-voice-take'));
    takes.forEach((take, i) => filmPaintHeard(list.children[i], take, {
      name: 'film-sound-' + sound.id, on: filmPickedTake(sound)?.id === take.id, info: take.name || '',
      choose: () => { sound.approvedTakeId = take.id; filmTouch(rec); },
      old: take.state === 'ready' && take.modelKey !== 'file' && take.prompt !== filmSoundPrompt(kind, sound) ? 'The words have changed since this take.' : '',
      mark: { filmId: film.id, episodeId, takeId: take.id, soundId: sound.id }
    }));
  };
  box.paint();
  return box;
}

/* ---------- in the Library ---------- */
const filmThemeCard = (theme, film) => [
  filmField('What the music is like', theme, 'prompt', film, { area: true, placeholder: 'Slow veena over a soft drone, sad but warm' }),
  filmField('Length in seconds (empty: a minute)', theme, 'seconds', film, { type: 'number', read: v => Math.max(0, Number(v) || 0), show: v => v || '' }),
  filmSoundBox(theme, 'theme', film)
];

// the sound of the room itself, made once and looped under every shot of the place
function filmToneBox(place, film) {
  const box = filmBox('film-tone');
  const draw = () => {
    if (!place.tone) return void box.replaceChildren(sheetButton('btn-soft btn-xs', '+ Room tone', () => {
      place.tone = filmNewSound(filmName(place), `Quiet room tone, no voices and no music: ${filmTrim(place.desc) || filmName(place)}`.slice(0, 500));
      filmTouch(film);
      draw();
    }));
    box.replaceChildren(filmField('Room tone, looped under every shot here', place.tone, 'prompt', film, { area: true }), filmSoundBox(place.tone, 'tone', film));
  };
  draw();
  return box;
}

/* ---------- in an episode ---------- */
function filmNumber(label, owner, key, rec, max, step) {
  const field = filmField(label, owner, key, rec, { type: 'number', read: v => Math.min(max, Math.max(0, Number(v) || 0)) });
  Object.assign(field.querySelector('input'), { min: 0, max, step, className: 'film-num' });
  return field;
}
// a select of the shots of the episode, made again only when shots come or go
function filmShotSelect(label, episode, owner, key) {
  const box = sheetText('label', 'film-field', ''), select = document.createElement('select');
  box.append(sheetText('span', 'film-label', label), select);
  select.onchange = () => { owner[key] = select.value; filmTouch(episode); };
  box.paint = () => {
    const list = episode.scenes.flatMap((scene, i) => scene.shots.map((shot, k) => [shot.id, `${i + 1}.${k + 1} ${filmTrim(shot.action).slice(0, 40)}`]));
    filmIfChanged(select, [list, owner[key]], () => {
      select.replaceChildren(...list.map(([id, text]) => new Option(text, id)));
      if (!list.some(([id]) => id === owner[key])) select.prepend(new Option('Its shot was deleted', owner[key]));
      select.value = owner[key];
    });
  };
  return box;
}
function filmSoundHead(sound, list, episode) {
  const x = sheetButton('btn-ghost btn-xs sheet-del', '×', () => {
    if (sound.takes.length && !confirm(`Remove “${filmName(sound)}” with its ${filmPlural(sound.takes.length, 'take')}? What they cost stays counted.`)) return;
    list.splice(list.indexOf(sound), 1);
    filmTouch(episode);
  });
  x.setAttribute('aria-label', 'Remove');
  return filmBox('film-card-head', filmField('Name', sound, 'name', episode), x);
}

function filmCueCard(film, episode, cue) {
  const theme = filmField('Music', cue, 'themeId', episode, { options: [['', 'Its own music'], ...film.themes.map(t => [t.id, 'Theme: ' + filmName(t)])] });
  const from = filmShotSelect('From shot', episode, cue, 'fromShotId'), to = filmShotSelect('To the end of shot', episode, cue, 'toShotId');
  const prompt = filmField('What the music is like', cue, 'prompt', episode, { area: true, wide: true, placeholder: 'A low drone that rises slowly' });
  const own = filmSoundBox(cue, 'cue', episode), note = sheetText('div', 'film-warn', '');
  const el = filmBox('film-take-card film-cue', filmSoundHead(cue, episode.audio.music, episode),
    filmBox('film-fields', theme, from, to,
      filmNumber('Starts after (s)', cue, 'offset', episode, 600, 0.5), filmNumber('Fade in (s)', cue, 'fadeIn', episode, 30, 0.5),
      filmNumber('Fade out (s)', cue, 'fadeOut', episode, 30, 0.5), filmNumber('Volume (0 to 1)', cue, 'gain', episode, 1, 0.05)),
    note, prompt, own);
  el.paint = () => {
    from.paint();
    to.paint();
    const used = film.themes.find(t => t.id === cue.themeId);
    prompt.hidden = own.hidden = !!used;
    own.paint();
    const shots = filmCueShots(episode, cue), seconds = filmRound(filmSeconds(shots) - cue.offset), take = filmPickedTake(used || cue);
    filmSet(note, [
      !shots.length && 'Its first shot was deleted: choose another.',
      filmCueOverlaps(episode).has(cue.id) && 'An earlier cue still plays here.',
      used && !take && 'This theme has no music yet: make it in the Library.',
      take?.seconds && seconds > take.seconds + 0.5 && `The music lasts ${filmClock(take.seconds)}, and its shots ${filmClock(seconds)}.`
    ].filter(Boolean).join(' '));
    note.hidden = !note.textContent;
  };
  return el;
}

function filmEffectCard(film, episode, effect) {
  const shot = filmShotSelect('At shot', episode, effect, 'shotId'), own = filmSoundBox(effect, 'effect', episode);
  const el = filmBox('film-take-card film-effect', filmSoundHead(effect, episode.audio.effects, episode),
    filmBox('film-fields', shot, filmNumber('Starts after (s)', effect, 'offset', episode, 600, 0.1), filmNumber('Volume (0 to 1)', effect, 'gain', episode, 1, 0.05)),
    filmField('What the sound is', effect, 'prompt', episode, { area: true, wide: true, placeholder: 'A phone vibrating twice on a wooden table, close' }), own);
  el.paint = () => { shot.paint(); own.paint(); };
  return el;
}

// what Claude proposes for a scene: none of it is there before “Add the ticked”
function filmPaintIdeas(box, episode) {
  const ideas = episode.soundIdeas, scene = ideas && episode.scenes.find(s => s.id === ideas.sceneId);
  filmIfNew(box, scene ? [ideas.id, scene.shots.map(s => s.id)] : null, () => {
    if (!scene) return [];
    const no = episode.scenes.indexOf(scene) + 1, at = id => `${no}.${scene.shots.findIndex(s => s.id === id) + 1}`;
    const row = (x, text) => {
      const label = sheetText('label', 'film-join', ''), tick = Object.assign(document.createElement('input'), { type: 'checkbox', checked: x.on });
      tick.onchange = () => { x.on = tick.checked; filmTouch(episode); };
      label.append(tick, sheetText('span', '', text));
      return label;
    };
    const theme = x => filmState.film.themes.find(t => t.id === x.themeId);
    return [
      sheetText('b', '', `Claude’s ideas for scene ${no}`),
      ...ideas.music.map(x => row(x, `Music, shot ${at(x.fromShotId)} to ${at(x.toShotId)}: ${theme(x) ? 'the theme ' + filmName(theme(x)) : x.prompt}`)),
      ...ideas.effects.map(x => row(x, `Effect, shot ${at(x.shotId)}: ${x.prompt}`)),
      ...ideas.silence.map(x => sheetText('div', 'muted', `No music at shot ${at(x.shotId)}: ${x.why}`)),
      filmBox('film-add', sheetButton('btn-primary btn-sm', 'Add the ticked', filmUseSoundIdeas),
        sheetButton('btn-sm', 'Throw away', () => { episode.soundIdeas = null; filmTouch(episode); }))
    ];
  });
}
function filmUseSoundIdeas() {
  const { episode } = filmState, { music, effects } = episode.soundIdeas;
  for (const { on, ...x } of music) if (on) episode.audio.music.push({ ...filmNewCue(), ...x });
  for (const { on, ...x } of effects) if (on) episode.audio.effects.push({ ...filmNewEffect(), ...x });
  episode.soundIdeas = null;
  filmTouch(episode);
}

// the fold “Music and effects” of an episode; `paint` draws what can change
function filmSoundFold(film, episode) {
  const fold = filmFold('film-soundfold', ''), ideas = filmBox('film-ideas-sound'), cues = filmBox('film-takes'), effects = filmBox('film-takes');
  const add = (list, sound) => {
    const shot = filmEpisodeShots(episode)[0];
    if (!shot) return toast('This episode has no shots yet.', 'warn');
    list.push(Object.assign(sound, 'fromShotId' in sound ? { fromShotId: shot.id, toShotId: shot.id } : { shotId: shot.id }));
    filmTouch(episode);
  };
  fold.open = filmView.sounds;
  fold.ontoggle = () => { filmView.sounds = fold.open; filmRemember(); filmPaint(); };
  // the content of a fold is laid out by a box of its own
  fold.append(filmBox('film-sound-body', ideas,
    sheetText('div', 'muted', 'Music and effects hang on shots, so a moved shot takes them along. The room tone of a place is made on its card in the Library. Play has all of it; the mixing is done in your editor.'),
    sheetText('b', '', 'Music'), cues, sheetButton('btn-soft btn-xs film-more film-add-cue', '+ Music cue', () => add(episode.audio.music, filmNewCue())),
    sheetText('b', '', 'Effects'), effects, sheetButton('btn-soft btn-xs film-more film-add-effect', '+ Effect', () => add(episode.audio.effects, filmNewEffect()))));
  fold.paint = () => {
    filmSet(fold.firstChild, `Music and effects · ${filmPlural(episode.audio.music.length, 'cue')}, ${filmPlural(episode.audio.effects.length, 'effect')}`);
    filmPaintIdeas(ideas, episode);
    if (!fold.open) return;
    filmSync(cues, episode.audio.music, cue => filmCueCard(film, episode, cue));
    filmSync(effects, episode.audio.effects, effect => filmEffectCard(film, episode, effect));
    for (const card of [...cues.children, ...effects.children]) card.paint();
  };
  return fold;
}
