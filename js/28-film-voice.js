'use strict';
/* =========================
   FILM, the voices: the lines of a scene as sound, and the mouth that moves to them. A voice is a take like a
   clip: one paid task, sent by filmPay (24), kept in `scene.voices`, collected and settled by the same code.

   A line needs our voice when its mouth is not seen, or when the user chose "our voice" for a seen mouth.
   For the second kind a lip-sync makes a new take of a 1080p clip, kept in `scene.takes`.
   ========================= */
const FILM_VOICE_MODEL = 'eleven_v4', FILM_LIP_MODEL = 'volcengine_lipsync';
const filmHearing = new Set();   // takes that are played as soon as they are ready
const filmEar = new Audio();     // samples and "Hear a line": one sound at a time

const filmNewVoice = () => ({ voice: '', stability: 0.5, similarity: 0.75, preset: '' });
// '' when the name is not known: the voice model then finds the language out
const filmLanguageCode = name => Object.keys(ELEVEN_LANGUAGES).find(code => filmKey(ELEVEN_LANGUAGES[code]) === filmKey(name)) || '';
const filmPlaySound = url => {
  filmEar.src = url;
  filmEar.play().catch(e => toast('The sound could not be played: ' + e.message, 'warn', 6000));
};
// the samples of a sound file, at 44,100 a second
const filmDecode = async blob => new OfflineAudioContext(1, 1, 44100).decodeAudioData(await blob.arrayBuffer());

/* ---------- sending ---------- */
// What a press would send for a line: { m, snapshot, take }, or { why } when it may not be sent.
function filmVoiceRequest(film, scene, line) {
  const voice = filmLineVoice(film, scene, line), text = filmSpokenText(line);
  if (!text) return { why: 'The line is empty.' };
  if (!voice) return { why: 'No voice is chosen.' };
  const chosen = { voice: voice.voice, stability: voice.stability, similarity_boost: voice.similarity, language_code: filmLanguageCode(line.lang || film.language), filter: voice.preset };
  const m = VIDEO_MODELS.find(x => x.key === FILM_VOICE_MODEL);
  const snapshot = filmSnapshot(chosen, {}, text);
  const why = videoWarnings(m, snapshot).find(w => !w.startsWith('Note:'));
  if (why) return { why };
  return { m, snapshot, take: { ...filmNewVoiceTake(), lineId: line.id, modelKey: m.key, options: chosen, prompt: text, estimate: filmVoiceCredits(text) } };
}

/* One press, one paid task. `hear`: play it when it is there. */
async function filmSendLine({ filmId, episodeId, sceneId, lineId, hear = false }) {
  const takeId = uid('take');
  if (hear) filmHearing.add(takeId);
  const result = await filmPay({ filmId, episodeId, sceneId, takeId, lineId }, (film, scene) => {
    const line = scene.shots.flatMap(s => s.dialogue).find(d => d.id === lineId);
    if (!line) return { why: 'This line is not there any more.' };
    if (scene.voices.some(t => t.lineId === lineId && t.state === 'waiting')) return { why: 'This line is being made already.' };
    return filmVoiceRequest(film, scene, line);
  });
  if (result.error) filmHearing.delete(takeId);
  return result;
}

// how long a made line or sound lasts: a shot is checked against its lines, and Play lays the sounds with it
async function filmMeasure(mark) {
  try {
    const { film, episode } = await filmRecords(mark.filmId, mark.episodeId);
    const all = mark.soundId ? film && filmSoundById(film, episode, mark.soundId)?.takes : episode?.scenes.flatMap(s => s.voices);
    // the versions of one music request arrive together
    for (const take of (all || []).filter(t => t.state === 'ready' && (t.id === mark.takeId || mark.soundId && !t.seconds))) {
      if (filmHearing.delete(take.id)) filmPlaySound(await filmTakeUrl(take));
      const blob = !take.seconds && take.blobId && await getBlobRecord(take.blobId);
      if (!blob) continue;
      const sound = await filmDecode(blob);
      await filmTakeChange({ ...mark, takeId: take.id }, t => { t.seconds = filmRound(sound.duration); });
    }
  } catch (e) {
    toast('The length of a sound could not be read: ' + e.message, 'warn', 6000);
  }
}

/* ---------- lip-sync ---------- */
// The sound that is sent is exactly as long as the clip, with the lines where the shot has them: the model
// makes its result as long as the sound, so a shorter one would cut the clip off and a longer one loop it.
async function filmLipSound(clip, lines, at) {
  const length = await withVideo(clip, async video => video.duration);
  const said = [];
  for (const blob of lines) said.push(await filmDecode(blob));
  const end = at + said.reduce((sum, s) => sum + s.duration, 0);
  if (end > length + 0.05) throw new Error(`the line would end at ${filmClock(end)}, and the clip is ${filmClock(length)} long. Start it earlier, or make a longer clip.`);
  const mix = new OfflineAudioContext(1, Math.round(length * 44100), 44100);
  let from = at;
  for (const sound of said) {
    const node = Object.assign(mix.createBufferSource(), { buffer: sound });
    node.connect(mix.destination);
    node.start(from);
    from += sound.duration;
  }
  const out = await mix.startRendering();
  return { length: filmRound(length), wav: new Blob([filmWavBytes(out.getChannelData(0), 44100)], { type: 'audio/wav' }) };
}
// the voice takes that would go into a lip-sync of this shot
const filmLipTakes = (film, scene, shot) => filmLipLines(film, shot).map(d => filmLineTake(scene, d));

// One press, one paid task: the clip and the sound go to the lip-sync model; the result is a take of the same shot.
async function filmSendLip({ filmId, episodeId, sceneId, takeId, mode = 'lite' }) {
  const { film, episode } = await filmRecords(filmId, episodeId);
  const scene = episode?.scenes.find(s => s.id === sceneId), clip = scene?.takes.find(t => t.id === takeId);
  const not = clip ? filmLipWhy(film, scene, clip) : 'This clip is not there any more.';
  if (not !== '') return filmRefuse(not || 'No line of this clip needs our voice.', { unsent: true });
  const [shot] = filmShotsOf(scene, clip.shotIds), voices = filmLipTakes(film, scene, shot), at = shot.talkAt;
  let sent = null;
  try {
    if (getKey()) {   // without a key filmPay asks for one, and nothing needs to be mixed
      const blobs = [];
      for (const item of [clip, ...voices]) {
        const blob = item.blobId && await getBlobRecord(item.blobId);
        if (!blob) throw new Error('the clip or the voice could not be read. Save it first.');
        blobs.push(blob);
      }
      sent = await filmLipSound(blobs[0], blobs.slice(1), clip.cuts[shot.id].in + at);
      sent.blobId = await saveBlob(sent.wav, 'audio', { label: 'lip-sync-line' });
    }
  } catch (e) { return filmRefuse('Nothing was sent: ' + e.message, { unsent: true }); }

  const result = await filmPay({ filmId, episodeId, sceneId, takeId: uid('take') }, (film, scene) => {
    const clip = scene.takes.find(t => t.id === takeId), not = clip ? filmLipWhy(film, scene, clip) : 'This clip is not there any more.';
    if (not !== '') return { why: not || 'No line of this clip needs our voice.' };
    const [shot] = filmShotsOf(scene, clip.shotIds);
    if (filmWaitingOn(scene, clip.shotIds)) return { why: 'A clip of these shots is being made already.' };
    // what was mixed is still what is chosen
    if (shot.talkAt !== at || filmLipTakes(film, scene, shot).map(t => t.id).join() !== voices.map(t => t.id).join()) return { why: 'The line changed meanwhile. Press again.' };
    const m = VIDEO_MODELS.find(x => x.key === FILM_LIP_MODEL);
    const file = (blobId, name, media) => ({ blobId, remoteUrl: '', uploadedAt: 0, name, media });
    const bag = { videoRefs: [file(clip.blobId, 'clip.mp4', 'video')], audioRefs: [file(sent.blobId, 'line.wav', 'audio')] };
    const snapshot = filmSnapshot({ mode }, bag);
    const why = videoWarnings(m, snapshot).find(w => !w.startsWith('Note:'));
    if (why) return { why };
    return {
      m, snapshot,
      take: {
        ...filmNewTake(), kind: 'lipsync', draftOf: clip.id, shotIds: [...clip.shotIds], cuts: structuredClone(clip.cuts),
        prompt: clip.prompt, base: clip.base, frame: clip.frame, seconds: clip.seconds, modelKey: m.key, options: resolveVideo(m, { mode }, bag).shown,
        estimate: Math.ceil(sent.length * FILM_CREDITS.lips), voiceIds: voices.map(t => t.id), talkAt: at, sent: sent.length, sound: { blobId: sent.blobId }, toCheck: film.autoCheck
      }
    };
  });
  if (result.unsent && sent) await deleteBlob(sent.blobId);
  return result;
}

// another length than what was sent means that the mouth does not sit on the clip
async function filmMeasureLip(mark) {
  try {
    const { episode } = await filmRecords(mark.filmId, mark.episodeId);
    const take = episode?.scenes.flatMap(s => s.takes).find(t => t.id === mark.takeId);
    if (take?.kind !== 'lipsync' || take.state !== 'ready' || take.length) return;
    const blob = take.blobId && await getBlobRecord(take.blobId);
    if (!blob) return;
    const length = await withVideo(blob, async video => video.duration);
    await filmTakeChange(mark, t => { t.length = filmRound(length); });
  } catch (e) {
    toast('The length of a lip-synced clip could not be read: ' + e.message, 'warn', 6000);
  }
}

// "Make all lines of this scene": says what it costs, and starts after one press
async function filmMakeLines(sceneId) {
  const { film, episode } = filmState, scene = episode.scenes.find(s => s.id === sceneId);
  if (!film.budget.credits) return toast('Set a credit limit for this film first, under “Clips and credits”.', 'warn', 6000);
  const queued = new Set(filmQueue.items.map(i => i.lineId));
  const lines = film.speech === 'none' ? [] : scene.shots.flatMap(s => s.dialogue).filter(d => filmSpokenText(d));
  const requests = lines.filter(d => filmUsesVoice(film, d) && !queued.has(d.id) && !scene.voices.some(t => t.lineId === d.id && t.state !== 'failed'))
    .map(line => ({ line, ...filmVoiceRequest(film, scene, line) }));
  const ready = requests.filter(r => !r.why), lacking = requests.filter(r => r.why);
  const who = d => film.cast.find(m => m.id === d.castId)?.name || d.speaker.trim() || 'somebody';
  const left = [...new Set(lacking.map(r => `${who(r.line)}: ${r.why}`))].join(' ');
  const open = lines.filter(d => !filmLineWay(film, d)).length;
  const choose = open && `${filmPlural(open, 'line')} with the mouth seen: choose on the line who says it.`;
  if (!ready.length) return toast(left || choose || 'Every line that needs our voice has one, or it is being made.', left || choose ? 'warn' : 'ok', 7000);
  const balance = await api('https://api.kie.ai/api/v1/chat/credit').catch(() => 'not known');
  const credits = filmRound(ready.reduce((sum, r) => sum + r.take.estimate, 0));
  if (!confirm([
    `Make ${filmPlural(ready.length, 'spoken line')}, ${ready.reduce((sum, r) => sum + r.take.prompt.length, 0)} characters, about ${credits} credits?`,
    `Kie balance: ${balance}. Limit of this film: ${film.budget.credits}, counted so far: ${film.spent}.`,
    film.spent + credits > film.budget.credits && 'The limit is reached before the last one. The rest is not sent.',
    lacking.length && `${filmPlural(lacking.length, 'line')} left out. ${left}`,
    choose
  ].filter(Boolean).join('\n\n'))) return;
  filmQueue.failed = 0;
  filmQueue.note = '';
  filmQueue.items.push(...ready.map(r => ({ filmId: film.id, episodeId: episode.id, sceneId, lineId: r.line.id, running: film.running })));
  filmQueueRun();
}

/* ---------- choosing a voice ---------- */
/* `get` reads the record of the voice, `set` keeps it (null: none). `more`: the filter and the fine tuning too.
   `show()` reads the record again. */
function filmVoicePicker(label, rec, get, set, { none = 'Not chosen', more = true } = {}) {
  const field = (text, el) => {
    const box = sheetText('label', 'film-field', '');
    box.append(sheetText('span', 'film-label', text), el);
    return box;
  };
  const name = document.createElement('select'), filter = document.createElement('select');
  name.append(new Option(none, ''), ...Object.keys(ELEVEN_VOICES).map(v => new Option(v)));
  filter.append(new Option('Nothing', ''), ...Object.entries(ELEVEN_FILTERS).map(([id, text]) => new Option(text, id)));
  const fine = ['stability', 'similarity'].map(key => {
    const input = Object.assign(document.createElement('input'), { type: 'number', min: 0, max: 1, step: 0.05, className: 'film-num' });
    input.onchange = () => change({ [key]: Math.min(1, Math.max(0, Number(input.value) || 0)) });
    return [key, input];
  });
  const sample = sheetButton('btn-sm film-preview', '▶', () => filmPlaySound(ELEVEN_PREVIEW(ELEVEN_VOICES[name.value])));
  sample.title = 'Hear a sample of this voice (free)';
  sample.setAttribute('aria-label', sample.title);
  const show = () => {
    const voice = get();
    if (document.activeElement !== name) name.value = voice?.voice || '';
    filter.value = voice?.preset || '';
    for (const [key, input] of fine) if (document.activeElement !== input) input.value = (voice || filmNewVoice())[key];
    sample.disabled = !name.value;
    for (const el of [filter, ...fine.map(([, input]) => input)]) el.disabled = !name.value;
  };
  const change = patch => {
    set(name.value ? { ...filmNewVoice(), ...get(), voice: name.value, ...patch } : null);
    filmTouch(rec);
    show();
  };
  name.onchange = () => change();
  filter.onchange = () => change({ preset: filter.value });
  const box = filmBox('film-voice', filmBox('film-voice-pick', field(label, name), sample, more && field('Sounds through', filter)),
    more && filmFold('film-voice-more', 'Fine tune', filmBox('film-voice-pick', field('Stability (0 to 1)', fine[0][1]), field('Similarity (0 to 1)', fine[1][1]))));
  box.show = show;
  show();
  return box;
}

// the line of a person that is used to hear their voice: one that needs our voice, else any line of theirs
function filmHearLine(member) {
  const { film, episode } = filmState;
  const all = (episode?.scenes || []).flatMap(scene => scene.shots.flatMap(s => s.dialogue)
    .filter(d => d.castId === member.id && filmSpokenText(d)).map(line => ({ scene, line })));
  return all.find(x => filmUsesVoice(film, x.line)) || all[0];
}
// the real sound in a voice, before all lines are made. It is a take of that line, paid like every take.
function filmHearButton(member) {
  const heard = () => {
    const found = filmHearLine(member);
    const take = found && filmLineTake(found.scene, found.line);
    return { found, take: take && !filmVoiceOld(take, found.line, filmLineVoice(filmState.film, found.scene, found.line)) ? take : null };
  };
  const button = sheetButton('btn-soft btn-xs film-hear', '', async () => {
    const { found, take } = heard(), { film, episode } = filmState;
    if (take) return filmPlaySound(await filmTakeUrl(take));
    button.disabled = true;
    await filmSendLine({ filmId: film.id, episodeId: episode.id, sceneId: found.scene.id, lineId: found.line.id, hear: true });
    button.paint();
  });
  button.paint = () => {
    const { found, take } = heard();
    const busy = found && found.scene.voices.some(t => t.lineId === found.line.id && t.state === 'waiting');
    filmSet(button, !member.voice?.voice ? 'Choose a voice, then hear a line in it' : !found ? 'No line of theirs in this episode yet'
      : take ? '▶ Hear a line in this voice' : busy ? 'Being made…' : `Hear a line in this voice · about ${filmVoiceCredits(filmSpokenText(found.line))} credits`);
    button.disabled = !member.voice?.voice || !found || !take && !!busy;
  };
  button.paint();
  return button;
}

/* ---------- the voice of a line ---------- */
function filmLineBlock(line) {
  const { film, episode } = filmState;
  const picker = filmVoicePicker('Their voice', film, () => film.voices[filmKey(line.speaker)], voice => {
    if (voice) film.voices[filmKey(line.speaker)] = voice;
    else delete film.voices[filmKey(line.speaker)];
  });
  const words = filmField('Words for the voice, only if different', line, 'spoken', episode, { area: true, wide: true, placeholder: 'Empty: the line as it is. Tags work: [whispers], [sighs]' });
  words.classList.add('film-spoken');
  const send = sheetButton('btn-primary btn-sm film-say', '', () => {
    send.disabled = true;
    filmSendLine({ filmId: film.id, episodeId: episode.id, sceneId: send.dataset.scene, lineId: line.id });
  });
  return filmBox('film-line-voice', picker, words, sheetText('div', 'muted film-lips', 'The mouth moves to this voice after “Lip-sync” on the 1080p clip of this shot.'),
    filmBox('film-clip-buttons', send, sheetText('span', 'film-warn', '')), filmBox('film-takes'));
}

function filmPaintLine(row, scene, line) {
  const box = row.querySelector('.film-line-voice');
  const { film } = filmState, way = filmLineWay(film, line);
  const ours = film.speech !== 'none' && (way === 'offscreen' || way === 'lipsync');
  const takes = scene.voices.filter(t => t.lineId === line.id).reverse();
  box.hidden = !ours && !takes.length;
  if (box.hidden) return;
  const [picker, words, lips, tools, list] = box.children, [send, why] = tools.children;
  picker.hidden = !ours || !!line.castId;   // an unnamed speaker has a voice too: a narrator
  if (!picker.hidden) picker.show();
  words.hidden = tools.hidden = !ours;
  lips.hidden = way !== 'lipsync';
  if (ours) {
    const voice = filmLineVoice(film, scene, line), text = filmSpokenText(line), estimate = filmVoiceCredits(text);
    const busy = takes.some(t => t.state === 'waiting') || filmQueue.items.some(i => i.lineId === line.id);
    const member = film.cast.find(m => m.id === line.castId);
    send.dataset.scene = scene.id;
    const reason = !text ? '' : !voice ? (member ? `Choose a voice for ${filmName(member)} in the Library.` : 'Choose a voice above.')
      : busy ? 'Being made…' : film.budget.credits && film.spent + estimate > film.budget.credits ? `Over the limit of this film (${film.budget.credits}, ${film.spent} counted).` : '';
    filmSet(send, `${takes.some(t => t.state === 'ready') ? 'Another take' : 'Make voice'} · about ${estimate} credits`);
    send.disabled = !text || !!reason;
    filmSet(why, reason);
    why.hidden = !reason;
  }
  filmSync(list, takes, () => filmBox('film-take-card film-voice-take'));
  takes.forEach((take, i) => filmPaintVoiceTake(list.children[i], scene, line, take));
}

function filmPaintVoiceTake(el, scene, line, take) {
  const { film, episode } = filmState;
  filmPaintHeard(el, take, {
    name: 'film-use-' + line.id, on: filmLineTake(scene, line)?.id === take.id, info: take.options.voice,
    choose: () => { line.approvedTakeId = take.id; filmTouch(episode); },
    old: take.state === 'ready' && filmVoiceOld(take, line, filmLineVoice(film, scene, line)) ? 'The words or the voice have changed since this take.' : '',
    mark: { filmId: film.id, episodeId: episode.id, sceneId: scene.id, takeId: take.id, lineId: line.id }
  });
}

// A take that is heard, of a line or of a sound. `name`: of the radios; `on`: it is the one in use; `old`: a
// warning; `mark`: as filmPay has it
function filmPaintHeard(el, take, { name, on, choose, info, old, mark }) {
  const job = take.state === 'waiting' && loadJobs().find(j => j.id === take.jobId);
  if (!el.firstChild) {
    const audio = Object.assign(document.createElement('audio'), { controls: true, preload: 'none' });
    el.append(filmBox('film-take-head'), audio, filmBox('film-take-body'));
  }
  const [head, audio, body] = el.children;
  audio.hidden = take.state !== 'ready';
  const file = take.state === 'ready' ? take.blobId || take.url : '';
  if (file && audio.dataset.file !== file) {
    audio.dataset.file = file;
    whenVisible(audio, async () => { audio.src = await filmTakeUrl(take); });
  }
  filmIfChanged(head, [take.state, take.seconds, take.credits, on], () => {
    const price = take.state === 'failed' ? 'nothing made' : take.modelKey === 'file' ? '' : `${take.credits ?? 'about ' + take.estimate} credits`;
    const told = [take.seconds && `${take.seconds} s`, info, price, formatShortTime(take.createdAt)].filter(Boolean).join(' · ');
    if (take.state !== 'ready') return void head.replaceChildren(sheetText('span', '', told));
    const use = Object.assign(document.createElement('input'), { type: 'radio', name, checked: on });
    use.onchange = choose;
    const label = sheetText('label', 'film-seen', '');
    label.append(use, told);
    head.replaceChildren(label);
  });
  // a radio that was not drawn again follows the choice too
  const radio = head.querySelector('input');
  if (radio) radio.checked = on;
  filmIfChanged(body, [take.state, take.error, take.saved, old, job && [!!job.unsure, activeJobs.has(job.id), job.lastError]], () => {
    body.replaceChildren();
    if (take.state === 'failed') return void body.append(sheetText('div', 'film-warn', take.error));
    if (take.state === 'waiting') {
      const problem = !(job && activeJobs.has(job.id)) && (job?.lastError || take.error);
      body.append(sheetText('div', 'muted', job?.unsure ? 'Not known whether Kie got it. Its card in the Video Studio asks for the task ID.' : problem || 'Being made…'));
      if (job?.unsure) body.append(sheetButton('btn-xs', 'Open the Video Studio', () => setActiveStudio('video')));
      else if (job && !activeJobs.has(job.id)) body.append(sheetButton('btn-xs', 'Check again', () => { resumeJob(job); filmPaint(); }));
      return;
    }
    if (old) body.append(sheetText('div', 'film-warn', old));
    if (!take.saved) body.append(sheetText('div', 'film-warn', 'This sound is only on Kie, which deletes it later. It is tried again each time the film is opened.'),
      sheetButton('btn-xs', 'Save it now', () => filmKeepFile(mark, take)));
  });
}
