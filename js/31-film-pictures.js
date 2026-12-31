'use strict';
/* =========================
   FILM PICTURES: the people, places and things of the Library are made in the Image Studio.
   "Make pictures" on a shelf, and "Start frames" on a scene, open a tick list. What is ticked becomes
   the list under Character Sheet → Many, with the composer set, and the user presses the button there.
   "Make this frame" on a shot fills Scene Frames with that one picture instead. A person in the usual
   outfit is a row of their saved character. Every other picture carries a mark (`filmPic`) on its task,
   so that it finds its card or shot, also after a reload. What can be made, and what is said for it,
   are helpers in 20.
   ========================= */
let filmPlacing = Promise.resolve();   // one picture after the other: several change the same film

/* ---------- the tick list ---------- */
const filmJobKey = job => job.targetId || job.placeId;
// a picture Kie has, or may have: making it again would pay for it twice
const filmAtKie = (job, pending = loadJobs().filter(j => j.studio === 'image')) =>
  pending.some(j => job.kind === 'cast' ? j.charId === job.charId && !!job.charId : j.entry.filmPic?.targetId === job.targetId);

// The button of a shelf or a scene and its list. The list is drawn again only when its lines change, so a tick
// stays where the user put it. `kind`: the shelf, or 'shot' for the start frames of a scene.
function filmPictureList(film, kind, jobsNow = () => filmPictureJobs(film, kind, filmSavedChar), label = 'Make pictures') {
  const box = filmBox('film-make'), ticks = new Map();   // what the user changed, by line
  let shown = '';
  box.hidden = true;
  box.paint = () => {
    if (box.hidden) return;
    const jobs = jobsNow(), pending = loadJobs().filter(j => j.studio === 'image');
    for (const job of jobs) job.atKie = filmAtKie(job, pending);
    const signature = JSON.stringify(jobs.map(j => [filmJobKey(j), j.name, j.why, j.has, j.atKie, j.joined]));
    if (signature === shown) return;
    shown = signature;
    const on = job => !job.why && (ticks.get(filmJobKey(job)) ?? (!job.has && !job.atKie && !job.joined));
    const said = job => job.why || (job.atKie ? 'one is at Kie already, or may be' : job.has ? (kind === 'shot' ? 'has a start frame' : 'has a picture')
      : job.joined ? 'goes on in the clip of the shot before, so it needs none' : '');
    const count = sheetText('span', 'muted', '');
    const send = sheetButton('btn-primary btn-sm', 'Send to the Image tab', () => filmSendPictures(film, kind, new Set(jobs.filter(on).map(filmJobKey)), jobsNow));
    const tell = () => {
      const picked = jobs.filter(on), now = picked.slice(0, SHEET_MAX_ROWS);
      const pictures = now.reduce((sum, j) => sum + (j.kind === 'cast' ? SHEET_POSES.length : 1), 0);
      count.textContent = filmPlural(pictures, 'picture')
        + (picked.length > now.length ? ` now. ${filmPlural(picked.length - now.length, 'line')} more with the next press.` : '');
      send.disabled = !picked.length;
    };
    box.replaceChildren(...jobs.map(job => {
      const line = sheetText('label', 'film-make-line', ''), tick = Object.assign(document.createElement('input'), { type: 'checkbox' });
      tick.checked = on(job);
      tick.disabled = !!job.why;
      tick.onchange = () => { ticks.set(filmJobKey(job), tick.checked); tell(); };
      line.append(tick, sheetText('span', '', job.name), sheetText('span', 'muted', said(job)));
      return line;
    }), jobs.length ? filmBox('film-make-foot', send, count) : sheetText('div', 'muted', kind === 'shot' ? 'This scene has no shots yet.' : 'Nothing here yet. Add it below first.'));
    tell();
  };
  const open = sheetButton('btn-soft btn-xs film-more', label, () => {
    box.hidden = !box.hidden;
    open.setAttribute('aria-expanded', !box.hidden);
    ticks.clear();
    shown = '';
    box.paint();
  });
  open.setAttribute('aria-expanded', 'false');
  return [open, box];
}

/* ---------- to the Image Studio ---------- */
// what stays in the composer would go into the pictures of a film
function filmComposerUsed() {
  const words = $('prompt').value.trim();
  return !!((words && !Object.values(SHEET_STYLES).includes(words)) || state.refs.length
    || Object.values(state.subjectsByModel).some(list => list.length) || ['endPrompt', 'customId', 'extra'].some(id => $(id).value.trim()));
}
// the composer emptied, and set as a film picture needs it
function filmSetComposer(film, mode, shape) {
  setActiveStudio('image');
  clearComposer('image', false);
  setMode(mode);
  if (mode === 'character') setCharMany(true);
  selectModel('nb3', { aspect_ratio: shape, resolution: '2K' });
  setVariationCount(1);
  agentNextTag = null;   // what is made now is not the step the agent filled in before
}

// `keys`: the lines that are ticked
async function filmSendPictures(film, kind, keys, jobsNow) {
  if (sheetBusy()) return toast('The list under Character Sheet → Many is running. Wait for it, or stop it, first.', 'warn', 6000);
  const jobs = jobsNow().filter(j => keys.has(filmJobKey(j)) && !j.why).slice(0, SHEET_MAX_ROWS);
  if (!jobs.length) return toast('Tick at least one line.', 'warn');

  const rows = sheetUsedRows().length, composer = filmComposerUsed();
  const ask = [
    rows && `The list under Character Sheet → Many has ${filmPlural(rows, 'row')}. This one takes its place: what was not sent yet is not made, and what Kie is still making arrives all the same.`,
    composer && 'The composer of the Image Studio is emptied: its prompt, references and elements would go into every picture.'
  ].filter(Boolean);
  if (ask.length && !confirm(ask.join('\n\n'))) return;

  for (const job of jobs.filter(j => j.kind === 'view' && !j.targetId)) {
    const view = filmNewView('Wide', 'wide');
    film.places.find(p => p.id === job.placeId).views.push(view);
    job.targetId = view.id;
    filmTouch(film);
  }
  // a card that is not stored yet could be lost, and its picture would be paid for nothing
  if (!await filmSave()) return toast('The film could not be saved, so nothing went to the Image tab.', 'warn', 8000);
  sheet = sheetNew({
    film: { filmId: film.id, kind },
    // a person's row holds no copy of the notes: the list would write it back over a later change
    rows: jobs.map(job => sheetNewRow(job.kind === 'cast' ? { name: job.name, charId: job.charId } : {
      name: job.name, notes: job.prompt,
      photos: job.refs.map(r => ({ blobId: r.blobId, remoteUrl: r.remoteUrl, uploadedAt: r.uploadedAt, name: r.name })),
      poses: [{ id: 'film', name: 'Picture', text: '' }],
      film: { filmId: film.id, kind: job.kind, targetId: job.targetId, ...(job.episodeId && { episodeId: job.episodeId }) }
    }))
  });
  sheetSave();

  filmSetComposer(film, 'character', { cast: '3:4', place: film.aspect, prop: '1:1', shot: film.aspect }[kind]);
  $('prompt').value = '';
  sheetStyle(film.medium === 'drawn' ? 'anime' : 'photo');
  $('charMany').scrollIntoView({ block: 'start' });
  toast(`${filmPlural(jobs.length, 'row')} under Character Sheet → Many. Read them, then press the button below.`, 'ok', 6000);
}

// "Make this frame": one shot in Scene Frames, where the user sees all of it before pressing Generate
async function filmMakeFrame(scene, shot) {
  const { film, episode } = filmState;
  const job = filmFrameJobs(film, scene, episode.scenes.indexOf(scene) + 1, filmSavedChar).find(j => j.targetId === shot.id);
  if (job.why) return toast(`${job.name}: ${job.why}.`, 'warn', 7000);
  const ask = [
    filmAtKie(job) && 'A picture of this frame is at Kie already, or may be. One more is paid again.',
    sheet.rows.some(r => r.film?.targetId === shot.id && !r.pics.film?.tries) && 'The list under Character Sheet → Many has this frame too and has not made it yet. If both make it, it is paid twice.',
    filmComposerUsed() && 'The composer of the Image Studio is emptied first: its prompt, references and elements would go into the picture.'
  ].filter(Boolean);
  if (ask.length && !confirm(ask.join('\n\n'))) return;
  if (!await filmSave()) return toast('The film could not be saved, so nothing went to the Image tab.', 'warn', 8000);

  // a list that waits under "Many" keeps the composer it was going to use, not the one of this frame
  if (!sheet.settings && sheetUsedRows().length) { sheet.settings = sheetComposer(); sheetSave(); }
  filmSetComposer(film, 'scene', film.aspect);
  state.refs = job.refs.map(r => ({ blobId: r.blobId, remoteUrl: r.remoteUrl, uploadedAt: r.uploadedAt, name: r.name }));
  $('prompt').value = `${job.prompt} ${SHEET_STYLES[film.medium === 'drawn' ? 'anime' : 'photo']}`;
  setFilmShot({ filmId: film.id, episodeId: episode.id, kind: 'shot', targetId: shot.id, label: job.name.toLowerCase() });
  await renderRefs();
  validateLive();
  $('filmShotLine').scrollIntoView({ block: 'center' });
  toast('Read the text and the pictures, then press Generate. The picture becomes the start frame of the shot.', 'ok', 6000);
}

/* ---------- the way back ---------- */
// what the Film tab shows of the pictures
function filmPicturesChanged() {
  for (const el of $('filmBody')?.querySelectorAll('.film-pics') || []) el.redraw?.();
  filmPaintCast();
  filmPaintSoon();
}

// Puts one picture of a marked task on its card. False: the film could not be written, so it stays to do.
async function filmPutPicture(entry, pick = 0) {
  const mark = entry.filmPic, output = entry.outputs?.[pick];
  if (!output) return false;
  const there = await filmChange(mark.filmId, mark.episodeId || '', (film, episode) => {
    const target = filmPictureTarget(film, mark, episode);
    if (!target) return false;
    filmPlaceRef(target, { blobId: output.blobId, remoteUrl: output.url, uploadedAt: entry.createdAt, name: 'film-picture.png', sheet: mark.tag });
  });
  if (!there) toast(`The ${mark.kind === 'shot' ? 'shot' : 'card'} of a new picture is not in the film any more. The picture is in the Image history.`, 'warn', 8000);
  else if (filmState.film?.id === mark.filmId && !await filmSaving) return false;
  filmPicturesChanged();
  return true;
}

// Once for each task: a picture the user has removed from its card does not come back.
function filmOnPicture(entry) {
  return filmPlacing = filmPlacing.then(async () => {
    const kept = filmReady && await dbGet('history', entry.id);   // another tab may have placed it
    if (!kept || kept.filmPicDone || !await filmPutPicture(kept)) return;
    kept.filmPicDone = true;
    await dbPut('history', kept);
    const here = state.hist.find(h => h.id === kept.id);
    if (here) here.filmPicDone = true;
  }).catch(e => toast('A picture could not be put into the film: ' + e.message, 'warn', 8000));
}

// pictures that came while the film could not be read or written
async function filmSettlePictures() {
  for (const entry of [...state.hist].reverse()) if (entry.filmPic && !entry.filmPicDone) await filmOnPicture(entry);
}
