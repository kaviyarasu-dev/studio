'use strict';
/* =========================
   CREW CHECK: a film crew reads the prompt and lists what would go wrong. Nothing is rewritten here:
   the user ticks and edits the list, and Enhance then fixes only those.
   ========================= */
const CREW_TICKED = 6;   // how many problems start ticked; more than this makes a long, muddled prompt
const crewChecked = new WeakMap();   // crew box -> what it was written for

const crewSchema = roles => ({
  type: 'object',
  properties: {
    problems: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          role: { type: 'string', enum: roles.map(r => r.key) }, shot: { type: 'integer' },
          kind: { type: 'string', enum: ['wrong', 'missing'] }, problem: { type: 'string' },
          suggestion: { type: 'string' }, setting: { type: 'string' }, value: { type: 'string' }
        },
        required: ['role', 'shot', 'kind', 'problem', 'suggestion', 'setting', 'value'], additionalProperties: false
      }
    },
    looks: enhanceLooksSchema
  },
  required: ['problems', 'looks'], additionalProperties: false
});

// the words a check reads, and the facts that go with them
function crewText(kind) {
  if (kind === 'shots') return vidState.shots.filter(s => s.prompt.trim()).map(s => s.prompt.trim()).join('\n');
  return $(kind === 'end_frame' ? 'endPrompt' : kind === 'video_main' ? 'vidPrompt' : 'prompt').value.trim();
}
function crewContext(kind, text) {
  return kind === 'shots' || kind === 'video_main' ? enhanceVideoContext(text) : enhanceImageContext(kind, text);
}

// what a check was made for: the model, the words and the attached files
function crewSignature(kind, ctx = null) {
  const text = crewText(kind);
  const c = ctx || crewContext(kind, text);
  return JSON.stringify([c.model.key, text, c.pictures.map(p => p.item.blobId || p.item.remoteUrl)]);
}

// says so on the box when what it checked is not what is there now; returns true then
function markCrewStale(anchor, kind) {
  const box = enhanceBoxAt(anchor, 'crew-box');
  if (!box) return false;
  const stale = crewSignature(kind) !== crewChecked.get(box)?.signature;
  box.querySelector('.crew-stale').hidden = !stale;
  return stale;
}

// the ticked problems with the user's wording, or null (with a message) when Enhance should not run
function crewTicked(box) {
  const made = crewChecked.get(box);
  if (markCrewStale(made.anchor, made.kind)) {
    toast('Something changed since the crew check. Press Check crew again, or close the list to enhance everything.', 'warn', 6000);
    return null;
  }
  const fixes = [...box.querySelectorAll('.crew-item')].filter(li => li.querySelector('input').checked)
    .map(li => ({ role: li.dataset.role, shot: Number(li.dataset.shot), problem: li.dataset.problem, suggestion: li.querySelector('textarea').value.trim() }))
    .filter(f => f.suggestion);
  if (!fixes.length) {
    toast('Tick at least one problem, or close the crew list to enhance everything.', 'warn', 5000);
    return null;
  }
  return fixes;
}

function crewItem(problem, index, studio, modelKey, fixable) {
  const li = document.createElement('li');
  li.className = 'crew-item';
  Object.assign(li.dataset, { role: problem.name, shot: problem.shot, problem: problem.problem });
  const label = document.createElement('label');
  const tick = Object.assign(document.createElement('input'), { type: 'checkbox', checked: index < CREW_TICKED });
  label.append(tick, Object.assign(document.createElement('b'), { textContent: (problem.shot ? `Shot ${problem.shot} · ` : '') + problem.name }),
    Object.assign(document.createElement('span'), { className: 'pill' + (problem.kind === 'wrong' ? ' warn' : ''), textContent: problem.kind === 'wrong' ? 'wrong' : 'not said' }));
  const wording = Object.assign(document.createElement('textarea'), { rows: 2, value: problem.suggestion });
  wording.setAttribute('aria-label', `Fix for ${problem.name}`);
  li.append(label, Object.assign(document.createElement('div'), { textContent: problem.problem }), wording);
  const [read] = enhanceReadNotes([{ text: problem.problem, setting: problem.setting, value: problem.value }], fixable);
  if (read?.fix) li.append(enhanceFixButton(studio, modelKey, read.fix));
  return li;
}

// the problems of a reply that name a real crew member and say something
const crewProblems = (out, roles, shots) => (Array.isArray(out.problems) ? out.problems : []).map(p => {
  const role = roles.find(r => r.key === p?.role);
  const problem = String(p?.problem || '').trim(), suggestion = String(p?.suggestion || '').trim();
  return role && problem && suggestion ? { ...p, name: role.name, problem, suggestion, shot: shots ? Number(p.shot) || 0 : 0 } : null;
}).filter(Boolean);

// the list itself; `studio` says which composer a model change should clear it with
function buildCrewBox(studio, modelKey, fixable, out, roles, shots) {
  const problems = crewProblems(out, roles, shots);
  const named = new Set(problems.map(p => p.name));
  const fine = roles.filter(r => !named.has(r.name)).map(r => r.name);

  const box = document.createElement('div');
  box.className = 'crew-box';
  box.dataset.studio = studio;
  box.innerHTML = `<div class="enhance-notes-head"><b></b><button type="button" class="btn-ghost btn-xs" aria-label="Close crew check">×</button></div>
    <div class="crew-stale" hidden>Changed since this check. Press Check crew again.</div>
    <div class="crew-ok muted"></div><ul class="crew-list"></ul>`;
  box.querySelector('b').textContent = problems.length ? `Crew check: ${problems.length} problem${problems.length > 1 ? 's' : ''}` : 'Crew check: no problems found';
  box.querySelector('button').onclick = () => box.remove();
  box.querySelector('.crew-ok').textContent = fine.length ? '✓ ' + fine.join(', ') : '';
  problems.forEach((p, i) => box.querySelector('ul').append(crewItem(p, i, studio === 'image' ? 'image' : 'video', modelKey, fixable)));
  return { box, count: problems.length };
}

function showCrew(anchor, kind, ctx, signature, out, roles, appNote) {
  enhanceBoxAt(anchor, 'crew-box')?.remove();
  const studio = kind === 'shots' || kind === 'video_main' ? 'video' : 'image';
  const { box, count } = buildCrewBox(studio, ctx.model.key, ctx.fixable, out, roles, kind === 'shots');
  // found by the app itself, and only the user can fix it
  if (appNote) box.querySelector('.crew-ok').after(Object.assign(document.createElement('div'), { className: 'crew-app-note', textContent: appNote }));
  for (const item of enhanceReadLooks(out.looks, ctx.chars || [])) box.append(enhanceLookButton(item));
  if (count) box.append(Object.assign(document.createElement('div'), { className: 'muted', textContent: 'Edit any fix, untick what you do not want, then press Enhance.' }));
  crewChecked.set(box, { signature, kind, anchor });
  anchor.after(box);
}

async function runCrewCheck(kind, anchor, button) {
  const text = crewText(kind);
  if (!text) return toast(kind === 'shots' ? 'Write at least one shot first.' : 'Enter text in this prompt box first.', 'warn');
  if (!getAnthropicKey()) {
    toast('Save your Anthropic API key first.', 'err');
    openSettingsModal('anthropicKey');
    return;
  }
  // everything on screen is read now, before the first await
  const ctx = crewContext(kind, text);
  const roles = crewRolesFor(ctx.family);
  if (!roles.length) return toast(`${ctx.model.name} only cuts pictures apart, so there is nothing for a crew to check.`, 'warn');
  const signature = crewSignature(kind, ctx);
  const written = kind === 'shots'
    ? '<shots>\n' + vidState.shots.filter(s => s.prompt.trim()).map((s, i) => `Shot ${i + 1} (${s.duration} s): ${s.prompt.trim()}`).join('\n') + '\n</shots>'
    : `<prompt>\n${text}\n</prompt>`;
  const lines = [...ctx.lines];
  const origLabel = button.textContent;
  button.disabled = true;
  button.textContent = 'Checking…';
  try {
    const same = await enhanceSameFrames(ctx.pictures);
    const { blocks, missing } = await enhancePictureBlocks(same.pictures);
    if (same.line) lines.push(same.line);
    const R = PROMPT_RULES;
    const system = [
      R.goal, ...PROMPT_SECTIONS[ctx.family].map(name => R[name]), blocks.length ? R.pictures : '',
      kind === 'end_frame' ? R.endFrame : '', kind === 'shots' ? R.shots : '', ctx.chars?.length ? R.looks : '',
      R.crew + '\n\nThe crew:\n' + crewList(roles)
    ].filter(Boolean).join('\n\n');
    const content = [...blocks, { type: 'text', text: `<settings>\n${[...lines, ...missing].join('\n')}\n</settings>\n${written}` }];
    const out = await enhanceAsk(system, content, crewSchema(roles));
    const now = kind === 'shots' || kind === 'video_main' ? vidState.modelKey : state.modelKey;
    if (now !== ctx.model.key) return toast('The model changed while Claude was working. Check again.', 'warn', 5000);
    showCrew(anchor, kind, ctx, signature, out, roles, same.note);
    markCrewStale(anchor, kind);
  } catch (err) {
    toast('Crew check error: ' + err.message, 'err', 5500);
  } finally {
    button.disabled = false;
    button.textContent = origLabel;
  }
}

/* ---------- a finished video ---------- */
const RESULT_FRAME_SIDE = 1024;
const resultChecks = new Map();   // output -> what the crew said, so looking again costs nothing
const resultRunning = new Map();   // output -> the check in progress

const resultKey = o => o.blobId || o.url;

// Opens a stored video to look at it frame by frame: `run(video, seek)`.
async function withVideo(blob, run) {
  const url = URL.createObjectURL(blob);
  const video = document.createElement('video');
  const wait = event => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The video did not load.')), 20000);
    video.addEventListener(event, () => { clearTimeout(timer); resolve(); }, { once: true });
    video.addEventListener('error', () => { clearTimeout(timer); reject(new Error('This browser cannot play the video.')); }, { once: true });
  });
  try {
    video.muted = true;
    video.preload = 'auto';
    const ready = wait('loadeddata');
    video.src = url;
    await ready;
    // some files do not say how long they are until the browser has been to the end
    if (video.duration === Infinity) {
      const found = wait('seeked');
      video.currentTime = 1e7;
      await found;
    }
    if (!(video.duration > 0) || !isFinite(video.duration) || !video.videoWidth) throw new Error('This video has no picture to check.');
    return await run(video, async at => {
      const moved = wait('seeked');
      video.currentTime = at;
      await moved;
    });
  } finally {
    video.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}

// stills spread over the clip, about two a second, between 6 and 12; or at the moments `pick(duration)` names
const videoStills = (blob, pick) => withVideo(blob, async (video, seek) => {
  const duration = video.duration;
  const times = pick?.(duration);
  const count = times ? times.length : Math.min(12, Math.max(6, Math.ceil(duration * 2)));
  const scale = Math.min(1, RESULT_FRAME_SIDE / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const g = canvas.getContext('2d');
  const stills = [];
  for (let i = 0; i < count; i++) {
    const at = Math.max(0.001, times ? Math.min(times[i], duration - 0.02) : i * (duration - 0.06) / (count - 1));
    await seek(at);
    g.drawImage(video, 0, 0, canvas.width, canvas.height);
    stills.push({ at, data: canvas.toDataURL('image/jpeg', 0.85).split(',')[1] });
  }
  return { duration, stills };
});

async function askResultCrew(h, o, onUsage) {
  const blob = (o.blobId && await getBlobRecord(o.blobId)) || (o.url && await downloadKieFile(o.url));
  if (!blob) throw new Error('The video file could not be read. Press "Cache Locally" first.');
  const { duration, stills } = await videoStills(blob);
  const m = VIDEO_MODELS.find(x => x.key === h.modelKey);
  const used = h.options || {};
  const fixable = m ? enhanceFixable(resolveVideo(m, used, {}).view).filter(f => f.k in used) : [];
  const chars = enhanceNamedChars(h.prompt || '').filter(charNotes);
  const roles = CREW_ROLES.filter(r => r.key !== 'sound' && r.key !== 'writer');
  const lines = [
    `Model that made it: ${h.modelName}`,
    `Clip length: ${duration.toFixed(1)} seconds. You have ${stills.length} frames of it.`,
    `Settings used: ${enhanceSettings(used) || 'not saved'}`,
    enhanceFixableLine(fixable),
    ...(chars.length ? [`Saved characters named in the prompt, and how they should look: ${chars.map(c => `${c.name} (${charNotes(c)})`).join('; ')}`] : [])
  ];
  const content = [
    ...stills.flatMap((s, i) => [{ type: 'text', text: `Frame ${i + 1} at ${s.at.toFixed(1)} s` }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: s.data } }]),
    { type: 'text', text: `<settings>\n${lines.join('\n')}\n</settings>\n<prompt>\n${h.prompt || '(no prompt was saved)'}\n</prompt>` }
  ];
  const R = PROMPT_RULES;
  const system = [R.goal, R.video, R.style, R.crewResult + '\n\nThe crew:\n' + crewList(roles)].join('\n\n');
  const schema = crewSchema(roles);
  delete schema.properties.looks;
  schema.required = ['problems'];
  const out = await enhanceAsk(system, content, schema, onUsage);
  return { out, roles, fixable };
}

function paintShownResultCrew(key) {
  const shown = vlbState.items[vlbState.index];
  if (shown && resultKey(shown.outputObj) === key) paintResultCrew(shown.histEntry, shown.outputObj);
}

// one check per output at a time; the lightbox and the agent share it and its answer
function reviewResult(h, o, onUsage) {
  const key = resultKey(o);
  if (!resultRunning.has(key)) {
    resultRunning.set(key, askResultCrew(h, o, onUsage)
      .then(found => { resultChecks.set(key, found); return found; })
      .finally(() => { resultRunning.delete(key); paintShownResultCrew(key); }));
    paintShownResultCrew(key);
  }
  return resultRunning.get(key);
}

async function runResultCheck(h, o) {
  if (resultRunning.has(resultKey(o))) return;
  if (!getAnthropicKey()) {
    toast('Save your Anthropic API key first.', 'err');
    openSettingsModal('anthropicKey');
    return;
  }
  try { await reviewResult(h, o); }
  catch (err) { toast('Crew check error: ' + err.message, 'err', 6000); }
}

// the crew part of the video lightbox, for the output on screen
function paintResultCrew(h, o) {
  const audio = (o.mediaType || h.outputType) === 'audio';
  const button = $('vlbCrewBtn');
  const busy = resultRunning.has(resultKey(o));
  const found = resultChecks.get(resultKey(o));
  $('vlbCrewWrap').hidden = audio;
  $('vlbCrew').replaceChildren();
  button.disabled = busy;
  button.textContent = busy ? 'Watching the video…' : found ? '🎬 Check this video again' : '🎬 Check crew on this video';
  button.onclick = () => runResultCheck(h, o);
  if (audio || busy || !found) return;

  const { box, count } = buildCrewBox('result', h.modelKey, found.fixable, found.out, found.roles, false);
  box.querySelector('.enhance-notes-head button').remove();
  box.querySelector('.crew-ok').after(Object.assign(document.createElement('div'), { className: 'muted', textContent: 'Checked from still frames: sound and lip sync were not checked.' }));
  if (count && h.prompt) {
    const use = Object.assign(document.createElement('button'), { type: 'button', className: 'btn-primary btn-sm crew-use', textContent: 'Fix these in the composer' });
    use.onclick = () => useResultFixes(h, box, use);
    box.append(use);
  } else if (count) {
    box.append(Object.assign(document.createElement('div'), { className: 'muted', textContent: 'No prompt was saved for this video, so there is nothing to rewrite.' }));
  }
  $('vlbCrew').append(box);
}

// loads the video's prompt and settings, and puts the ticked list under the prompt for Enhance
function useResultFixes(h, box, useButton) {
  if (!VIDEO_MODELS.some(m => m.key === h.modelKey)) return toast(`"${h.modelName}" is not in the app any more.`, 'warn');
  box.remove();   // loading a model clears the lists of the composer
  $('vidLightboxModal').hidden = true;
  $('vlbVideo').pause();
  setActiveStudio('video');
  loadVidHistoryIntoComposer(h);
  const anchor = enhanceAnchor($('vidPrompt'));
  enhanceBoxAt(anchor, 'crew-box')?.remove();
  useButton.remove();
  box.dataset.studio = 'video';
  box.append(Object.assign(document.createElement('div'), { className: 'muted', textContent: 'Check the attached files, edit the fixes, then press Enhance.' }));
  const close = Object.assign(document.createElement('button'), { type: 'button', className: 'btn-ghost btn-xs', textContent: '×' });
  close.setAttribute('aria-label', 'Close crew check');
  close.onclick = () => box.remove();
  box.querySelector('.enhance-notes-head').append(close);
  crewChecked.set(box, { signature: crewSignature('video_main'), kind: 'video_main', anchor });
  anchor.after(box);
  box.scrollIntoView({ block: 'nearest' });
}

function attachCrewCheck(inputEl, button, kind) {
  button.onclick = () => runCrewCheck(kind, enhanceAnchor(inputEl), button);
  inputEl.addEventListener('input', () => markCrewStale(enhanceAnchor(inputEl), kind));
}

function checkShotsCrew() {
  runCrewCheck('shots', $('vidShotSummary'), $('vidCheckShotsBtn'));
}
