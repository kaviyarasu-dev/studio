'use strict';
/* =========================
   FILM, the clips: a press sends one, the result finds its shot again (also after a reload), the cuts of a
   clip with several shots are looked for, and "Make all drafts" sends them in turn.
   The voices of the lines, the lip-syncs (28) and the sounds (29) are takes too: they are paid, collected and
   settled by the same code.

   Money: a take is saved before anything is sent, the request leaves only when the browser could record it
   (runJob `strict`), nothing is sent a second time, and every estimate is counted in `film.spent` at once.
   ========================= */
const filmSending = new Set();    // takes on their way to Kie from this tab
const filmLaunched = new Set();   // takes this tab works on until their result is in
const filmQueue = { items: [], running: 0, failed: 0, on: false, note: '' };
const filmFetching = new Set();   // takes whose file is downloaded now
const filmCutting = new Map();    // take id -> the look for its cuts

const filmSavedChar = member => state.chars.find(c => c.id === member.charId);
const filmUnsent = () => filmSending.size > 0 || filmQueue.items.length > 0;
const filmShotsOf = (scene, ids) => ids.map(id => scene.shots.find(s => s.id === id)).filter(Boolean);
// a lock for each take: a second tab that opens the film must not think that a take being sent is lost
const filmTakeLock = (id, run, options = {}) => navigator.locks ? navigator.locks.request('kie-take-' + id, options, run) : run(true);

// Changes one take, whatever film is open now. A mark with a `lineId` is that of a voice, one with a
// `soundId` that of a sound. `change(take, film, where)`: `where` is its scene, or its sound.
function filmTakeChange(mark, change) {
  const list = mark.lineId ? 'voices' : 'takes';
  return filmChange(mark.filmId, mark.episodeId, (film, episode) => {
    const where = mark.soundId ? filmSoundById(film, episode, mark.soundId) : episode.scenes.find(s => s[list].some(t => t.id === mark.takeId));
    const take = where?.[list].find(t => t.id === mark.takeId);
    return take ? change(take, film, where) : false;
  });
}

/* ---------- results ---------- */
function filmFillTake(film, take, entry) {
  const o = entry.outputs.find(x => x.mediaType === 'video') || entry.outputs[0];
  if (!o) return false;
  const blobId = o.blobId || take.blobId;
  if (take.state === 'ready' && take.histId === entry.id && take.blobId === blobId) return false;   // here already
  if (take.state !== 'ready') {
    film.spent = filmRound(Math.max(0, film.spent + (entry.credits ?? take.estimate) - (take.state === 'failed' ? 0 : take.estimate)));
  }
  Object.assign(take, {
    state: 'ready', error: '', histId: entry.id, taskId: o.taskId || entry.taskId, url: o.url, blobId, saved: !!blobId,
    credits: entry.credits ?? take.credits
  });
}
// a music request gives more than one version: each is a take of its own, paid with the first
function filmFillSound(film, take, entry, sound) {
  const filled = filmFillTake(film, take, entry);
  let added = false;
  entry.outputs.filter(o => o.mediaType === 'audio').slice(1).forEach((o, i) => {
    const id = `${take.id}_${i + 2}`;
    if (sound.takes.some(t => t.id === id)) return;
    sound.takes.push({ ...take, id, jobId: '', estimate: 0, credits: 0, url: o.url, blobId: o.blobId || '', saved: !!o.blobId, seconds: 0 });
    added = true;
  });
  return filled === false && !added ? false : undefined;
}
// `refund`: Kie made nothing, so nothing was charged
function filmFail(film, take, message, refund) {
  if (take.state !== 'waiting') return false;
  if (refund) film.spent = filmRound(Math.max(0, film.spent - take.estimate));
  Object.assign(take, { state: 'failed', error: message });
}

// called by saveVideoResult, possibly twice for one result, and by runJob when the task failed
async function filmOnResult(entry) {
  if (!filmReady) return;   // filmSettle finds it in the history
  const mark = entry.film;
  await filmTakeChange(mark, (take, film, where) => mark.soundId ? filmFillSound(film, take, entry, where) : filmFillTake(film, take, entry));
  if (mark.lineId || mark.soundId) return filmMeasure(mark);
  // not waited for: the cuts and the length of a lip-sync are free, and Claude looks after them
  filmLookForCuts(mark).then(() => filmMeasureLip(mark)).then(() => filmCheckTake(mark));
}
async function filmOnFail(mark, message) {
  if (filmReady) await filmTakeChange(mark, (take, film) => filmFail(film, take, message, true));
}
// the user removed the card of the task: it is not collected again, and stays counted
// (a voice too)
function filmOnDrop(mark) {
  if (filmReady) filmTakeChange(mark, (take, film) => filmFail(film, take, 'You stopped tracking it. Its credits stay counted.', false)).catch(() => {});
}

/* ---------- sending ---------- */
// What a press would send now: it is shown before the press and sent by it.
// `frame`: a still of an earlier clip that this one starts from.
function filmClip(film, scene, shots, { kind = 'draft', frame = null, route } = {}) {
  const use = frame ? [{ ...shots[0], startFrame: frame }, ...shots.slice(1)] : shots;
  const plan = filmClipPlan(film, scene, use, filmSavedChar, frame ? 'kling_45_preview' : route ?? shots[0].modelKey);
  const seconds = filmClipSeconds(shots);
  return { plan, seconds, prompt: filmClipPrompt(film, scene, use, plan), estimate: filmCreditsFor(seconds, kind === 'draft') };
}

// The request of one press: { m, snapshot, take, estimate } or { why } when it may not be sent.
function filmRequest(film, scene, shots, { kind, prompt, frame, from }) {
  let key, options = {}, bag = {}, text = '', taskId = '', take, estimate;
  if (kind === 'final') {
    if (!from?.taskId) return { why: 'This draft has no task ID.' };
    if (filmDaysLeft(from, Date.now()) < 0) return { why: `This draft is more than ${FILM_DRAFT_DAYS} days old, so it cannot be made into 1080p.` };
    if (scene.takes.some(t => t.draftOf === from.id && t.state !== 'failed')) return { why: 'This draft has its 1080p clip already, or it is being made.' };
    key = 'kling_45_draft';
    taskId = from.taskId;
    estimate = filmCreditsFor(from.seconds, false);
    take = { draftOf: from.id, cuts: structuredClone(from.cuts), prompt: from.prompt, base: from.base, frame: from.frame, seconds: from.seconds };
  } else {
    const clip = filmClip(film, scene, shots, { kind, frame });
    if (clip.plan.missing.length) return { why: 'Needed first: ' + clip.plan.missing.join(', ') + '.' };
    key = clip.plan.model;
    options = { draft: kind === 'draft', duration: clip.seconds, aspect_ratio: film.aspect, resolution: '1080p' };
    if (clip.plan.start) bag = { firstFrame: [clip.plan.start] };
    else if (clip.plan.pictures.length) bag = { imageRefs: clip.plan.pictures.map(p => p.item) };
    text = (prompt ?? clip.prompt).trim();
    estimate = clip.estimate;
    take = { cuts: filmPlannedCuts(shots, key), prompt: text, base: clip.prompt, frame, seconds: clip.seconds, pictures: filmPictureKeys(bag.firstFrame || bag.imageRefs || []) };
  }
  const m = VIDEO_MODELS.find(x => x.key === key);
  const snapshot = filmSnapshot(options, bag, text, taskId);
  const why = videoWarnings(m, snapshot).find(w => !w.startsWith('Note:'));
  if (why) return { why };
  return { m, snapshot, estimate, take: { ...take, kind, modelKey: key, options: resolveVideo(m, options, bag).shown, estimate, shotIds: shots.map(s => s.id) } };
}

const filmRefuse = (error, more) => { toast(error, 'warn', 7000); filmPaintSoon(); return { error, ...more }; };   // a pressed button is drawn again
// what videoWarnings and buildVideoRequest read
const filmSnapshot = (chosen, bag = {}, prompt = '', taskId = '') =>
  ({ chosen, bag, prompt, taskId, shots: [], times: {}, subjects: [], voices: [], omni: { voices: [], characters: [] }, customId: '', extra: {}, callbackUrl: '' });

/* One press, one paid task: the only way a film pays.
   `mark`: where the take goes: { filmId, episodeId, takeId } with `sceneId` (a clip; with `lineId` a voice) or
   with `soundId` (a sound; `episodeId` is '' for a theme and the tone of a room).
   `plan(film, where)` runs in the change that records the take, with that scene or sound: { why } when it may
   not be sent, else { m, snapshot, take }, and `take.estimate` is what is counted.
   Resolves to {} or { error, code, stop, unsent: the film never got a take for it to keep }. */
async function filmPay(mark, plan) {
  if (!getKey()) {
    openSettingsModal('key');
    return filmRefuse('Save your Kie.ai API key first.', { stop: true, unsent: true });
  }
  const { takeId } = mark, jobId = uid('job'), list = mark.lineId ? 'voices' : 'takes';
  return filmTakeLock(takeId, async () => {
    let made, why = '', over = false;
    try {
      // checked and added in one go, so a second press finds the first one
      await filmChange(mark.filmId, mark.episodeId, (film, episode) => {
        const where = mark.soundId ? filmSoundById(film, episode, mark.soundId) : episode.scenes.find(s => s.id === mark.sceneId);
        const request = where ? plan(film, where) : { why: `This ${mark.soundId ? 'sound' : 'scene'} is not there any more.` };
        if (request.why) return !(why = request.why);
        const limit = film.budget.credits, { estimate } = request.take;
        if (limit && film.spent + estimate > limit) {
          over = true;
          return !(why = `This needs about ${estimate} credits, and the limit of this film is ${limit} with ${film.spent} counted. Raise it under “Clips and credits”.`);
        }
        made = request;
        where[list].push({ ...made.take, id: takeId, jobId });
        film.spent = filmRound(film.spent + estimate);
        filmLaunched.add(takeId);
        filmSending.add(takeId);
      });
      if (made && !await filmSave()) throw new Error('the film could not be saved');
    } catch (e) {
      why = 'Nothing was sent: ' + e.message;
      if (made) await filmTakeChange(mark, (take, film) => filmFail(film, take, why, true)).catch(() => {});
      made = null;
    }
    if (!made) {
      filmSending.delete(takeId);
      filmLaunched.delete(takeId);
      return filmRefuse(why || 'This film is not there any more.', { stop: over, unsent: true });
    }
    filmPaintSoon();

    const { m, snapshot, take } = made;
    const files = resolveVideo(m, snapshot.chosen, snapshot.bag).slots.map(slot => ({ slot, items: [...(snapshot.bag[slot.id] || [])] }));
    const entry = {
      modelKey: m.key, modelName: m.name, category: m.categories[0], apiType: 'jobs', outputType: m.outputType,
      variations: 1, prompt: snapshot.prompt, options: take.options, extraJson: '', sourceTaskId: snapshot.taskId, film: mark
    };
    try {
      await launchVideo({
        m, snapshot, files, entry, jobId, strict: true,
        onSent: job => {
          filmSending.delete(takeId);
          // the take knows its task too, so it is collected even if the record of the job gets lost
          if (job.taskIds[0]) filmTakeChange(mark, t => { t.taskId = job.taskIds[0]; }).catch(() => {});
        }
      });
      return {};
    } catch (e) {
      // a job that is still there is collected later; without one Kie made nothing
      if (loadJobs().some(j => j.id === jobId)) await filmTakeChange(mark, t => { t.error = e.message; });
      else await filmTakeChange(mark, (t, film) => filmFail(film, t, e.message, true));
      return filmRefuse(e.message, { code: e.code });
    } finally {
      filmSending.delete(takeId);
      filmLaunched.delete(takeId);
      filmPaintSoon();
    }
  });
}

/* A clip. `from`: the draft a final is made of. `still`: { blobId, at }, where a clip of one shot takes its
   first picture from. */
async function filmSend({ filmId, episodeId, sceneId, shotIds, kind = 'draft', prompt, from = null, still = null }) {
  let frame = null;
  try {
    if (still && getKey()) frame = await filmStill(still.blobId, still.at);
  } catch (e) {
    return filmRefuse('Nothing was sent: ' + e.message);
  }
  const result = await filmPay({ filmId, episodeId, sceneId, takeId: uid('take') }, (film, scene) => {
    const shots = filmShotsOf(scene, shotIds);
    if (shots.length !== shotIds.length) return { why: 'These shots are not there any more.' };
    if (filmWaitingOn(scene, shotIds)) return { why: 'A clip of these shots is being made already.' };
    const request = filmRequest(film, scene, shots, { kind, prompt, frame, from: from && scene.takes.find(t => t.id === from) });
    return request.why ? request : { ...request, take: { ...filmNewTake(), ...request.take, toCheck: film.autoCheck } };
  });
  if (result.unsent && frame) await deleteBlob(frame.blobId);
  return result;
}

/* ---------- the clip itself ---------- */
// one still of a stored clip, saved as a picture
async function filmStill(blobId, at) {
  const blob = await getBlobRecord(blobId);
  if (!blob) throw new Error('the clip it starts from could not be read');
  const still = await withVideo(blob, async (video, seek) => {
    await seek(Math.max(0, Math.min(at + 0.04, video.duration - 0.05)));
    const canvas = Object.assign(document.createElement('canvas'), { width: video.videoWidth, height: video.videoHeight });
    canvas.getContext('2d').drawImage(video, 0, 0);
    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  });
  return { blobId: await saveBlob(still, 'image', { label: 'film-still' }), remoteUrl: '', uploadedAt: 0, name: 'still.png', media: 'image' };
}

// For each planned time: the biggest change of the picture within 0.7 s of it, from small stills every 0.1 s
const filmWatchCuts = (blob, times) => withVideo(blob, async (video, seek) => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 160, height: Math.max(1, Math.round(160 * video.videoHeight / video.videoWidth)) });
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const found = [];
  for (const time of times) {
    const diffs = [];
    let before = null;
    for (let step = -7; step <= 7; step++) {
      const at = filmRound(time + step / 10);
      if (at < 0 || at > video.duration - 0.02) continue;
      await seek(at);
      g.drawImage(video, 0, 0, canvas.width, canvas.height);
      const now = g.getImageData(0, 0, canvas.width, canvas.height).data;
      if (before) {
        let sum = 0;
        for (let i = 0; i < now.length; i += 4) sum += Math.abs(now[i] - before[i]) + Math.abs(now[i + 1] - before[i + 1]) + Math.abs(now[i + 2] - before[i + 2]);
        diffs.push({ at, diff: sum / (now.length / 4 * 3) });
      }
      before = now;
    }
    found.push(filmFindCut(diffs));
  }
  return { found, length: video.duration };
});

const filmNotLooked = take => take.state === 'ready' && take.shotIds.length > 1 && take.cuts[take.shotIds[1]]?.sure === undefined;

// where the shots of a clip with several of them really begin. Free: nothing is sent.
function filmLookForCuts(mark) {
  if (!filmCutting.has(mark.takeId)) filmCutting.set(mark.takeId, filmFindCuts(mark).finally(() => filmCutting.delete(mark.takeId)));
  return filmCutting.get(mark.takeId);
}
async function filmFindCuts(mark) {
  try {
    const { episode } = await filmRecords(mark.filmId, mark.episodeId);
    const scene = episode?.scenes.find(s => s.takes.some(t => t.id === mark.takeId));
    const take = scene?.takes.find(t => t.id === mark.takeId);
    if (!take || !filmNotLooked(take)) return;
    const shots = filmShotsOf(scene, take.shotIds), blob = await getBlobRecord(take.blobId);
    if (!blob || shots.length !== take.shotIds.length) return;
    const { found, length } = await filmWatchCuts(blob, take.shotIds.slice(1).map(id => take.cuts[id].in));
    await filmTakeChange(mark, t => { t.cuts = filmFoundCuts(shots, t.cuts, found, length); });
  } catch (e) {
    toast('The cuts of a clip could not be looked for: ' + e.message, 'warn', 6000);
  }
}

// a clip whose download failed is only on Kie, which deletes it after 14 days
async function filmKeepFile(mark, take) {
  if (filmFetching.has(mark.takeId) || !take.url || !getKey()) return;
  filmFetching.add(mark.takeId);
  try {
    const blob = await downloadKieFile(take.url);
    if (!blob) return;
    const blobId = await saveBlob(blob, mark.lineId || mark.soundId ? 'audio' : 'video', { label: take.modelKey, made: true });
    await filmTakeChange(mark, t => { Object.assign(t, { blobId, saved: true }); });
  } catch (e) {
    toast('A clip could not be saved: ' + e.message, 'warn', 6000);
  } finally {
    filmFetching.delete(mark.takeId);
  }
}

/* ---------- when the film is opened ---------- */
function filmSettleTake(mark, take, entry) {
  if (entry) return filmOnResult(entry);
  return filmTakeLock(take.id, lock => {
    if (!lock || filmLaunched.has(take.id) || activeJobs.has(take.jobId) || loadJobs().some(j => j.id === take.jobId)) return;
    if (!take.taskId) return filmTakeChange(mark, (t, film) => filmFail(film, t, 'No task was created, or it was removed.', true));
    if (!getKey()) return;
    // the record of the job got lost (a full browser), but the task is known: it is only collected
    const m = VIDEO_MODELS.find(x => x.key === take.modelKey);
    const job = {
      id: take.jobId, studio: 'video', createdAt: take.createdAt, taskIds: [take.taskId], ready: [],
      entry: {
        modelKey: take.modelKey, modelId: '', modelName: m?.name || take.modelKey, category: m?.categories[0] || '', apiType: 'jobs', outputType: m?.outputType || 'video',
        variations: 1, prompt: take.prompt, options: take.options, extraJson: '', sourceTaskId: '', film: mark
      }
    };
    putJob(job);
    resumeJob(job);
  }, { ifAvailable: true });
}

// every take that waits is brought up to date, in all episodes of the open film
const filmSettle = () => filmSettleAll().catch(e => toast('The clips of the film could not be brought up to date: ' + e.message, 'warn', 6000));
async function filmSettleAll() {
  if (!state.dataRead || !db) return;
  await filmSettlePictures();   // of every film, also when none is open
  const film = filmState.film;
  if (!film) return;
  const open = [];
  const unheard = take => take.state === 'waiting' || take.state === 'ready' && (!take.saved || !take.seconds);
  const sounds = (list, episodeId) => {
    for (const sound of list) for (const take of sound.takes) if (unheard(take)) open.push({ mark: { filmId: film.id, episodeId, takeId: take.id, soundId: sound.id }, take });
  };
  sounds(filmSounds(film, null), '');
  for (const episodeId of film.episodeIds) {
    const episode = episodeId === filmState.episode?.id ? filmState.episode : await filmLoadEpisode(episodeId);
    if (episode) sounds([...episode.audio.music, ...episode.audio.effects], episodeId);
    for (const scene of episode?.scenes || []) {
      const mark = take => ({ filmId: film.id, episodeId, sceneId: scene.id, takeId: take.id });
      for (const take of scene.takes) {
        if (take.state === 'waiting' || take.state === 'ready' && (!take.saved || filmNotLooked(take) || filmAutoWanted(take) || take.kind === 'lipsync' && !take.length)) {
          open.push({ mark: mark(take), take });
        }
      }
      for (const take of scene.voices) if (unheard(take)) open.push({ mark: { ...mark(take), lineId: take.lineId }, take });
    }
  }
  if (!open.length) return;
  // from the database: another tab may have saved the result
  const made = new Map((await dbGetAll('video_history')).filter(h => h.film).map(h => [h.film.takeId, h]));
  for (const { mark, take } of open) {
    if (take.state === 'waiting') await filmSettleTake(mark, take, made.get(take.id));
    else {
      if (!take.saved) await filmKeepFile(mark, take);
      if (mark.lineId || mark.soundId) await filmMeasure(mark);
      else {
        await filmLookForCuts(mark);
        await filmMeasureLip(mark);
        filmCheckTake(mark);
      }
    }
  }
}

/* ---------- many in turn ---------- */
function filmQueueStop(note = '') {
  filmQueue.items = [];
  filmQueue.note = note;
  filmPaintSoon();
}

async function filmQueueRun() {
  if (filmQueue.on) return;
  filmQueue.on = true;
  const done = result => {
    filmQueue.running--;
    filmPaintSoon();
    if (!result.error) return void (filmQueue.failed = 0);
    filmQueue.failed++;
    // no credits, the limit of the key, maintenance, a request Kie does not take, or the film's own limit
    if (result.stop || [402, 422, 433, 455].includes(result.code)) filmQueueStop(`Stopped: ${result.error} Nothing more is sent.`);
    else if (filmQueue.failed >= 3) filmQueueStop('Stopped: three in a row failed. Nothing more is sent.');
  };
  try {
    while (filmQueue.items.length || filmQueue.running) {
      const item = filmQueue.items[0];
      const most = item && (filmState.film?.id === item.filmId ? filmState.film.running : item.running);
      if (!item || filmQueue.running >= most) { await sleep(300); continue; }
      filmQueue.items.shift();
      filmQueue.running++;
      (item.lineId ? filmSendLine(item) : filmSend(item)).then(done, e => done({ error: e.message }));
      filmPaintSoon();
      await sleep(600);   // Kie takes 20 new tasks in 10 seconds
    }
  } finally {
    filmQueue.on = false;
    filmPaintSoon();
  }
}

// "Make all drafts of this scene": says what it costs, and starts after one press
async function filmMakeAll(sceneId) {
  const { film, episode } = filmState, scene = episode.scenes.find(s => s.id === sceneId);
  if (!film.budget.credits) return toast('Set a credit limit for this film first, under “Clips and credits”.', 'warn', 6000);
  const queued = new Set(filmQueue.items.flatMap(i => i.shotIds || []));
  const todo = filmGroups(scene).filter(group => !group.some(s => queued.has(s.id))
    && !scene.takes.some(t => t.state !== 'failed' && t.shotIds.some(id => group.some(s => s.id === id))));
  if (!todo.length) return toast('Every shot of this scene has a clip, or one is being made.', 'ok', 5000);
  const clips = todo.map(group => ({ group, ...filmClip(film, scene, group) }));
  const ready = clips.filter(c => !c.plan.missing.length), lacking = clips.filter(c => c.plan.missing.length);
  const needed = [...new Set(lacking.flatMap(c => c.plan.missing))].join(', ');
  if (!ready.length) return toast('Needed first: ' + needed + '.', 'warn', 8000);
  const balance = await api('https://api.kie.ai/api/v1/chat/credit').catch(() => 'not known');
  const credits = ready.reduce((sum, c) => sum + c.estimate, 0);
  if (!confirm([
    `Make ${filmPlural(ready.length, 'draft')}, ${ready.reduce((sum, c) => sum + c.seconds, 0)} s of video, about ${credits} credits?`,
    `Kie balance: ${balance}. Limit of this film: ${film.budget.credits}, counted so far: ${film.spent}.`,
    film.spent + credits > film.budget.credits && 'The limit is reached before the last one. The rest is not sent.',
    lacking.length && `${filmPlural(lacking.length, 'clip')} left out. Needed: ${needed}.`,
    !scene.played && 'Nobody has played this scene yet. Play it with the still pictures first: a change is free now.'
  ].filter(Boolean).join('\n\n'))) return;
  filmQueue.failed = 0;
  filmQueue.note = '';
  filmQueue.items.push(...ready.map(c => ({ filmId: film.id, episodeId: episode.id, sceneId, shotIds: c.group.map(s => s.id), running: film.running })));
  filmQueueRun();
}
