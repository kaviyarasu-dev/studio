'use strict';
/* =========================
   FILM, the clips on the screen: below each clip of the open scene its "Make draft" box and its takes, and
   above the scenes the board with the credit limit. Like the rest of the tab these are painted again only
   where something changed, so a playing video and a half typed prompt stay.
   ========================= */
const filmShotName = (scene, id) => `${filmState.episode.scenes.indexOf(scene) + 1}.${scene.shots.findIndex(s => s.id === id) + 1}`;
const filmClipName = (scene, ids) => ids.length > 1 ? `${filmShotName(scene, ids[0])}–${filmShotName(scene, ids.at(-1))}` : filmShotName(scene, ids[0]);
const filmTakeKinds = { draft: 'Draft', final: '1080p from a draft', direct: '1080p', lipsync: '1080p with our voice' };
const filmIfChanged = (el, key, draw) => {
  const shown = JSON.stringify(key);
  if (el.dataset.shown === shown) return;
  el.dataset.shown = shown;
  draw();
};

/* ---------- the box below a clip ---------- */
// `card`: the card of the last shot of the clip; other cards have no box
function filmPaintClip(card, scene, group, last) {
  let box = card.querySelector('.film-clipbox');
  if (!last) return void (box && (dropLazy(box), box.remove()));
  if (!box) {
    box = filmBox('film-clipbox', filmBox('film-clip-head'), filmBox('film-editor'), filmBox('film-takes'));
    box.children[1].hidden = true;
    card.append(box);
  }
  const [head, editor, list] = box.children, ids = group.map(s => s.id);
  const takes = scene.takes.filter(t => t.shotIds.some(id => ids.includes(id))).reverse();
  filmIfChanged(head, [filmClipName(scene, ids), takes.length], () => head.replaceChildren(
    sheetText('b', '', `Clip ${filmClipName(scene, ids)}`),
    sheetButton('btn-primary btn-sm film-open-editor', takes.length ? 'Another draft' : 'Make draft', () => filmEdit(box, scene, ids))));
  filmPaintEditor(editor, scene);
  filmSync(list, takes, take => filmBox('film-take-card'));
  takes.forEach((take, i) => filmPaintTake(list.children[i], box, scene, take));
}

// opens the box with the prompt. `more`: { prompt } to redo a take, { still } to redo one shot of a clip
function filmEdit(box, scene, ids, more = {}) {
  const editor = box.children[1];
  editor.replaceChildren();
  delete editor.dataset.shown;
  editor.edit = { ids, prompt: more.prompt, still: more.still, fixes: more.fixes || [] };
  editor.hidden = false;
  filmPaintEditor(editor, scene);
  editor.scrollIntoView({ block: 'nearest' });
}

function filmPaintEditor(editor, scene) {
  const { edit } = editor;
  if (!edit || editor.hidden) return;
  const { film, episode } = filmState, shots = filmShotsOf(scene, edit.ids);
  if (shots.length !== edit.ids.length) return void (editor.hidden = true);
  const frame = edit.still ? { blobId: '' } : null;
  const draft = filmClip(film, scene, shots, { frame }), full = filmClip(film, scene, shots, { frame, kind: 'direct' });
  if (!editor.firstChild) {
    const route = document.createElement('select'), prompt = document.createElement('textarea');
    route.className = 'film-route';
    route.setAttribute('aria-label', 'Which pictures the clip is made from');
    route.append(...FILM_ROUTES.map(([value, text]) => new Option(text, value)));
    route.onchange = () => {
      filmShotsOf(scene, editor.edit.ids)[0].modelKey = route.value;
      editor.edit.prompt = undefined;
      filmTouch(episode);
    };
    prompt.className = 'film-prompt';
    prompt.setAttribute('aria-label', 'The prompt of the clip');
    prompt.oninput = () => { editor.edit.prompt = prompt.value; };
    const send = kind => () => {
      editor.hidden = true;
      filmSend({ filmId: film.id, episodeId: episode.id, sceneId: scene.id, shotIds: editor.edit.ids, kind, prompt: prompt.value, still: editor.edit.still });
    };
    editor.append(route, sheetText('div', 'muted film-clip-info', ''), sheetText('div', 'film-warn film-clip-why', ''), prompt,
      filmBox('film-clip-buttons',
        sheetButton('btn-primary btn-sm film-send', '', send('draft')),
        sheetButton('btn-sm film-send-full', '', send('direct')),
        sheetButton('btn-xs', 'Words from the shot again', () => { editor.edit.prompt = undefined; filmPaint(); }),
        sheetButton('btn-xs', 'Close', () => { editor.hidden = true; })));
    // "Redo" with what Claude flagged
    const { fixes } = edit;
    if (fixes.length) {
      const words = sheetButton('btn-soft btn-xs film-fix', 'Let Claude change the words for these', async () => {
        if (filmNeedKey()) return;
        words.disabled = true;
        words.textContent = 'Claude is writing…';
        try {
          const text = await filmFixWords(film, fixes, prompt.value);
          editor.edit.prompt = text;
          filmPaint();
        } catch (e) { toast('The words could not be changed: ' + e.message, 'warn', 6000); }
        words.disabled = false;
        words.textContent = 'Let Claude change the words for these';
      });
      editor.append(filmBox('film-fixes-of-take', ...fixes.map(f => sheetText('div', 'film-flag', `${f.problem}${f.fix ? ` Fix: ${f.fix}` : ''}`)), words));
    }
  }
  const [route, info, why, prompt, buttons] = editor.children, { plan } = draft, [send, direct] = buttons.children;
  route.hidden = !!edit.still;
  route.value = shots[0].modelKey;
  filmSet(info, `${edit.still ? 'Starts from a still of the earlier clip' : plan.start ? 'Starts from the start frame' : plan.pictures.length ? `From ${filmPlural(plan.pictures.length, 'reference picture')}` : 'From the words alone'} · ${draft.seconds} s · Kling 4.5${film.resolution === '1080p' ? '' : ' (it makes 1080p, not ' + film.resolution + ')'}`);
  const missing = plan.missing.length ? 'Needed first: ' + plan.missing.join(', ') + '.' : '';
  const waiting = filmWaitingOn(scene, edit.ids) ? 'A clip of these shots is being made.' : '';
  const over = cost => film.budget.credits && film.spent + cost > film.budget.credits;
  filmSet(why, missing || waiting || (over(draft.estimate) ? `Over the limit of this film (${film.budget.credits}, ${film.spent} counted).` : ''));
  why.hidden = !why.textContent;
  if (edit.prompt === undefined && prompt.value !== draft.prompt) prompt.value = draft.prompt;
  else if (edit.prompt !== undefined && prompt.value !== edit.prompt) prompt.value = edit.prompt;
  filmSet(send, `Make draft · about ${draft.estimate} credits`);
  filmSet(direct, `1080p at once · about ${full.estimate}`);
  send.disabled = !!(missing || waiting || over(draft.estimate));
  direct.disabled = !!(missing || waiting || over(full.estimate));
}

/* ---------- our voice on the mouth ---------- */
// below a take whose line uses our voice: what is missing, else where the line starts and what it costs
function filmLipBox(scene, take) {
  const { film, episode } = filmState, why = filmLipWhy(film, scene, take);
  if (why === null) return null;
  if (why) return sheetText('div', 'muted film-lip', why);
  const [shot] = filmShotsOf(scene, take.shotIds), at = document.createElement('input'), mode = document.createElement('select');
  Object.assign(at, { type: 'number', min: 0, max: take.seconds, step: 0.1, value: shot.talkAt, className: 'film-num' });
  at.setAttribute('aria-label', 'The second of the shot at which the line starts');
  at.onchange = () => { shot.talkAt = at.value = filmRound(Math.min(take.seconds, Math.max(0, Number(at.value) || 0))); filmTouch(episode); };
  mode.append(new Option('Face to the front', 'lite'), new Option('Turning head, busy picture', 'basic'));
  mode.setAttribute('aria-label', 'How hard the picture is');
  const price = Math.ceil(take.seconds * FILM_CREDITS.lips);
  const send = sheetButton('btn-primary btn-sm film-lip-send', `Lip-sync · about ${price} credits`, () => {
    send.disabled = true;
    filmSendLip({ filmId: film.id, episodeId: episode.id, sceneId: scene.id, takeId: take.id, mode: mode.value }).then(r => { if (r.error) send.disabled = false; });
  });
  const no = filmWaitingOn(scene, take.shotIds) ? 'A clip of this shot is being made.'
    : film.budget.credits && film.spent + price > film.budget.credits ? `Over the limit of this film (${film.budget.credits}, ${film.spent} counted).` : '';
  send.disabled = !!no;
  return filmBox('film-lip', filmBox('film-clip-buttons', 'The line starts at', at, 's', mode, send),
    sheetText('div', no ? 'film-warn' : 'muted', no || 'It sends this clip, and a sound as long as it with the line in its place.'));
}

/* ---------- a take ---------- */
// the clip as one strip with its shots as pieces: an end of a piece is dragged, or moved with the arrow keys
function filmStrip(take, scene, shots, video, setCut) {
  const length = Math.max(take.seconds, ...shots.map(s => take.cuts[s.id].out)), strip = filmBox('film-strip');
  for (const shot of shots) {
    const cut = take.cuts[shot.id], name = filmShotName(scene, shot.id), piece = sheetText('span', 'film-span', name);
    const place = ends => Object.assign(piece.style, { left: `${ends.in / length * 100}%`, width: `${Math.max(0, ends.out - ends.in) / length * 100}%` });
    place(cut);
    piece.append(...['in', 'out'].map(which => {
      const handle = sheetButton('film-handle ' + which, '', () => {});
      handle.dataset.key = `${shot.id} ${which}`;
      for (const [k, v] of Object.entries({ role: 'slider', 'aria-valuemin': 0, 'aria-valuemax': length, 'aria-valuenow': cut[which],
        'aria-label': `${which === 'in' ? 'Start' : 'End'} of shot ${name} in the clip, seconds` })) handle.setAttribute(k, v);
      let at = cut[which];
      const move = to => {
        at = filmRound(which === 'in' ? Math.max(0, Math.min(to, cut.out - 0.1)) : Math.min(length, Math.max(to, cut.in + 0.1)));
        place({ ...cut, [which]: at });
        video.pause();
        video.currentTime = at;
      };
      handle.onpointerdown = e => { handle.setPointerCapture(e.pointerId); handle.classList.add('held'); };
      handle.onpointermove = e => {
        if (!handle.classList.contains('held')) return;
        const box = strip.getBoundingClientRect();
        move((e.clientX - box.left) / box.width * length);
      };
      handle.onpointerup = handle.onpointercancel = () => {
        handle.classList.remove('held');
        if (at !== cut[which]) setCut(shot, which, at);
        else filmPaintSoon();
      };
      handle.onkeydown = e => {
        const step = { ArrowLeft: -0.1, ArrowRight: 0.1 }[e.key];
        if (!step) return;
        e.preventDefault();
        move(cut[which] + step);
        setCut(shot, which, at);
      };
      return handle;
    }));
    strip.append(piece);
  }
  return strip;
}

function filmPaintTake(el, box, scene, take) {
  const { film, episode } = filmState, now = Date.now(), job = take.state === 'waiting' && loadJobs().find(j => j.id === take.jobId);
  const shots = take.shotIds.map(id => scene.shots.find(s => s.id === id)).filter(Boolean);
  const source = filmSourceTake(scene, take);
  const stale = take.state === 'ready' && shots.length === take.shotIds.length && take.base
    && filmClip(film, scene, shots, { frame: source.frame, route: source.modelKey }).prompt !== take.base;
  const final = scene.takes.some(t => t.draftOf === take.id && t.state !== 'failed');
  const open = (take.check?.flags || []).filter(f => !f.ignored);
  if (!el.firstChild) {
    const video = document.createElement('video');
    Object.assign(video, { controls: true, playsInline: true, preload: 'metadata' });
    video.style.aspectRatio = film.aspect.replace(':', ' / ');
    el.append(sheetText('div', 'film-take-head', ''), video, filmBox('film-take-body'));
  }
  const [head, video, body] = el.children;
  filmSet(head, `${filmTakeKinds[take.kind]} · ${take.seconds} s · ${take.state === 'failed' ? 'nothing made' : `${take.credits ?? 'about ' + take.estimate} credits`} · ${formatShortTime(take.createdAt)}`);
  video.hidden = take.state !== 'ready';
  const file = take.state === 'ready' ? take.blobId || take.url : '';
  if (file && video.dataset.file !== file) {
    video.dataset.file = file;
    whenVisible(video, async () => { video.src = (take.blobId && await getBlobObjectUrl(take.blobId)) || take.url; });
  }

  const said = shots.flatMap(s => filmLipTakes(film, scene, s)).map(t => t?.id);
  const key = [take.state, take.error, take.saved, take.clipSound, take.cuts, take.check, take.checkError, filmChecking.has(take.id), stale, final, filmDaysLeft(take, now), job && [!!job.unsure, activeJobs.has(job.id), job.lastError],
    shots.map(s => [filmShotName(scene, s.id), s.approvedTakeId === take.id, s.talkAt]),
    take.length, said, filmLipWhy(film, scene, take), filmWaitingOn(scene, take.shotIds), !!film.budget.credits && film.spent + take.seconds * FILM_CREDITS.lips > film.budget.credits];
  // Claude's answer comes at any time: a number that is being typed stays, and the box is painted on leaving it
  const typing = document.activeElement;
  if (typing?.type === 'number' && body.contains(typing)) return void typing.addEventListener('blur', filmPaintSoon, { once: true });
  if (body.querySelector('.film-handle.held')) return;   // letting go paints it
  const focused = body.contains(typing) && typing.dataset.key;   // a handle keeps the keyboard
  filmIfChanged(body, key, () => {
    body.replaceChildren();
    if (take.state === 'waiting') {
      const problem = !(job && activeJobs.has(job.id)) && (job?.lastError || take.error);
      body.append(sheetText('div', 'muted', job?.unsure ? 'Not known whether Kie got it. Its card in the Video Studio asks for the task ID.'
        : problem || 'Being made… The result comes here by itself, also after a reload.'));
      if (job?.unsure) body.append(sheetButton('btn-xs', 'Open the Video Studio', () => setActiveStudio('video')));
      else if (job && !activeJobs.has(job.id)) body.append(sheetButton('btn-xs', 'Check again', () => { resumeJob(job); filmPaint(); }));
      return;
    }
    if (take.state === 'failed') return void body.append(sheetText('div', 'film-warn', take.error));

    const mark = { filmId: film.id, episodeId: episode.id, sceneId: scene.id, takeId: take.id };
    if (!take.saved) body.append(sheetText('div', 'film-warn', `This clip is only on Kie, which keeps it ${filmPlural(Math.max(0, filmDaysLeft(take, now)), 'more day')}. It is tried again each time the film is opened.`),
      sheetButton('btn-xs', 'Save it now', () => filmKeepFile(mark, take)));
    if (stale) body.append(sheetText('div', 'film-warn', 'The shot has changed since this take.'));
    if (take.kind === 'lipsync') {
      if (take.length && Math.abs(take.length - take.sent) > 0.1) {
        body.append(sheetText('div', 'film-warn', `It came back ${filmClock(take.length)} long, and ${filmClock(take.sent)} of sound were sent, so the mouth may not fit. Watch it before you approve it.`));
      }
      if (shots.length && (shots[0].talkAt !== take.talkAt || said.join() !== take.voiceIds.join())) body.append(sheetText('div', 'film-warn', 'The voice, or where it starts, changed after this lip-sync.'));
      body.append(sheetText('div', 'muted', 'Watch the lips yourself: Claude sees still pictures only. This clip has 25 frames a second; your editor converts it if the others differ.'));
    }

    const approve = list => {
      for (const shot of list) shot.approvedTakeId = take.id;
      filmTouch(episode);
      for (const shot of list) filmApprovedShot(shot.id);
    };
    const setCut = (shot, which, at) => {
      take.cuts[shot.id][which] = filmRound(Math.max(0, at));
      take.cuts[shot.id].sure = true;
      filmTouch(episode);
    };
    body.append(filmStrip(take, scene, shots, video, setCut));
    for (const shot of shots) {
      const cut = take.cuts[shot.id], on = shot.approvedTakeId === take.id;
      const set = (which, at) => setCut(shot, which, at);
      const number = which => {
        const input = document.createElement('input');
        Object.assign(input, { type: 'number', step: 0.1, min: 0, max: take.seconds + 1, value: cut[which], className: 'film-num' });
        input.setAttribute('aria-label', `${which === 'in' ? 'Start' : 'End'} of shot ${filmShotName(scene, shot.id)} in the clip, seconds`);
        input.onchange = () => set(which, Number(input.value) || 0);
        return input;
      };
      const clear = filmShotFlags(take, shot.id).filter(f => f.sure === 'clear').length;
      const toggle = sheetButton('btn-sm film-approve' + (on ? ' on' : ''), (on ? '✓ Approved' : 'Approve') + (clear ? ` (${filmPlural(clear, 'problem')})` : ''), () => {
        shot.approvedTakeId = on ? '' : take.id;
        filmTouch(episode);
        if (!on) filmApprovedShot(shot.id);
      });
      toggle.setAttribute('aria-pressed', on);
      body.append(filmBox('film-cut',
        sheetText('b', '', filmShotName(scene, shot.id)), toggle,
        'from', number('in'), sheetButton('btn-xs', 'here', () => set('in', video.currentTime)),
        'to', number('out'), sheetButton('btn-xs', 'here', () => set('out', video.currentTime)),
        cut.sure === false && sheetText('span', 'film-warn', 'Find this cut: it was not clear.'),
        take.shotIds.length > 1 && sheetButton('btn-xs', 'This shot alone again', () => filmEdit(box, scene, [shot.id], { still: take.blobId ? { blobId: take.blobId, at: cut.in } : null }))));
    }
    const tools = filmBox('film-clip-buttons',
      shots.length > 1 && sheetButton('btn-soft btn-sm', 'Approve all shots', () => approve(shots)),
      shots.length === take.shotIds.length && sheetButton('btn-sm film-redo', 'Redo', () => filmEdit(box, scene, take.shotIds, { prompt: take.prompt, fixes: open })));
    body.append(tools, filmCheckBox(mark, scene, take, video));
    if (take.kind !== 'lipsync') {   // a lip-sync has our voice as its own sound
      const sound = document.createElement('select');
      sound.className = 'film-clip-sound';
      sound.setAttribute('aria-label', 'The sound of this clip itself in Play');
      sound.append(new Option('Off under our voice', ''), new Option('Always on', 'on'), new Option('Always off', 'off'));
      sound.value = take.clipSound;
      sound.onchange = () => { take.clipSound = sound.value; filmTouch(episode); };
      body.append(filmBox('film-clip-buttons', 'The clip’s own sound', sound));
    }
    const lip = filmLipBox(scene, take);
    if (lip) body.append(lip);
    if (take.kind !== 'draft') return;
    const days = filmDaysLeft(take, now), price = filmCreditsFor(take.seconds, false);
    const good = shots.filter(s => s.approvedTakeId === take.id);
    const full = sheetButton('btn-primary btn-sm film-final', `Make 1080p · about ${price} credits`, () => {
      full.disabled = true;
      filmSend({ filmId: film.id, episodeId: episode.id, sceneId: scene.id, shotIds: take.shotIds, kind: 'final', from: take.id });
    });
    full.disabled = !good.length || final || days < 0 || shots.length !== take.shotIds.length;
    tools.append(full, sheetText('span', days < 3 ? 'film-warn' : 'muted', final ? 'Its 1080p clip is made or being made.'
      : days < 0 ? 'Too old for 1080p.' : !good.length ? 'Approve a shot of it first.' : `${filmPlural(days, 'day')} left for 1080p.`));
    if (good.length && good.length < shots.length && !final) {
      const alone = good.reduce((sum, s) => sum + filmCreditsFor(filmClipSeconds([s]), false), 0);
      tools.after(sheetText('div', 'muted', `All ${shots.length} shots of this draft cost ${price} credits. Only the approved ones, each in a new 1080p clip: about ${alone}.`));
    }
  });
  if (focused) body.querySelector(`[data-key="${focused}"]`)?.focus();
}

/* ---------- the board: the limit, the queue, and how far each scene is ---------- */
function filmClipBoard(film, episode) {
  const fold = filmFold('film-board', ''), limit = filmField('Credit limit of this film (0: none)', film.budget, 'credits', film, { type: 'number', read: v => Math.max(0, Math.round(Number(v) || 0)) });
  const running = filmField('Clips made at once', film, 'running', film, { type: 'number', read: v => Math.min(20, Math.max(1, Math.round(Number(v) || 1))) });
  fold.open = filmView.board;
  fold.ontoggle = () => { filmView.board = fold.open; filmRemember(); filmPaint(); };
  limit.querySelector('input').min = 0;
  Object.assign(running.querySelector('input'), { min: 1, max: 20 });
  const auto = sheetText('label', 'film-join film-auto', ''), check = document.createElement('input');
  Object.assign(check, { type: 'checkbox', checked: film.autoCheck });
  check.onchange = () => { film.autoCheck = check.checked; filmTouch(film); };
  auto.append(check, 'Claude looks at each new clip and at each cut I approve (paid with the Claude key)');
  fold.append(filmBox('film-fields', limit, running), auto,
    filmBox('film-queue', sheetText('span', '', ''), sheetButton('btn-sm', 'Stop sending', () => filmQueueStop('Stopped. What was sent is still collected.'))),
    sheetText('div', 'muted', 'Finish a long film scene by scene: a draft can be made into 1080p for 14 days only. Keep the page open while clips are sent. A limit on the Kie key (kie.ai/api-key) holds even if the app is wrong.'),
    filmBox('film-scroll film-board-rows'),
    sheetButton('btn-soft btn-sm film-play-all', '▶ Play the episode', () => filmPlay()));
  return fold;
}

function filmPaintBoard(film, episode) {
  const board = filmParts.board;
  if (!board) return;
  filmSet(board.firstChild, `Clips and credits · ${film.spent} of ${film.budget.credits || 'no limit'}`);
  const queue = board.querySelector('.film-queue'), [text, stop] = queue.children;
  filmSet(text, filmQueue.items.length || filmQueue.running ? `${filmQueue.running} being made, ${filmQueue.items.length} waiting.` : filmQueue.note);
  queue.hidden = !text.textContent;
  stop.hidden = !filmQueue.items.length;
  if (!board.open) return;
  const now = Date.now(), rows = episode.scenes.map((scene, i) => [i + 1, scene, filmBoard(scene, now)]);
  const box = board.querySelector('.film-board-rows');
  filmIfChanged(box, rows.map(([i, scene, r]) => [i, scene.title, r]), () => {
    const table = document.createElement('table');
    table.className = 'film-table';
    const row = (tag, cells) => { const tr = document.createElement('tr'); tr.append(...cells.map(c => { const cell = document.createElement(tag); cell.append(c); return cell; })); return tr; };
    table.append(row('th', ['Scene', 'Shots', 'Start frames', 'Drafts', 'Approved', '1080p', 'Draft days', 'Credits']),
      ...rows.map(([i, scene, r]) => row('td', [sheetButton('btn-xs', `${i}. ${scene.title.trim() || 'No title'}`, () => filmGoTo(scene.id)),
        ...[r.shots, r.frames, r.drafts, r.approved, r.finals, r.days === null ? '–' : r.days, r.credits].map(String)])));
    box.replaceChildren(table);
  });
}
