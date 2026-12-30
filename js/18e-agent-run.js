'use strict';
/* =========================
   AGENT: the plan card, and running its steps after the user presses its button.
   A step's result is marked in history (and in the pending job) with the step's tag, so a finished
   step is never run again and a task that already exists is only collected, never created twice.
   ========================= */
let agentRunner = null;        // { chat, id, step, stop } while a plan runs
let agentNextTag = draftAgentTag;   // after "Fill": the next Generate the user presses counts for that step
let agentCredits = null;       // { at, value: Promise }
const agentOpenSteps = new Set();   // "cardId:step" whose details are unfolded

const agentStepTag = (chat, cardId, k) => `${chat.id}/${cardId}/${k}`;
const agentTagEntry = tag => state.hist.find(h => h.agentStep === tag) || vidState.hist.find(h => h.agentStep === tag);
const agentTagJob = tag => loadJobs().find(j => j.entry?.agentStep === tag && (j.taskIds.length || j.ready.length));
// the page closed while this step was being sent, so running it again could pay twice
const agentTagUnsure = tag => loadJobs().some(j => j.entry?.agentStep === tag && (j.unsure || j.sending) && !j.taskIds.length && !j.ready.length);
const AGENT_UNSURE = 'The page closed while this step was being sent, so it may exist on Kie. Its card in the gallery helps: "I found it" collects it. If it is not there, remove the card and run this step again.';

function agentStepState(chat, cardId, card, k) {
  const done = card.run?.[k];
  const tag = agentStepTag(chat, cardId, k);
  if (done?.done || agentTagEntry(tag)) return 'done';
  if (agentRunner?.chat === chat && agentRunner.id === cardId && agentRunner.step === k) return 'running';
  if (agentTagJob(tag)) return 'waiting';
  return done?.error || agentTagUnsure(tag) ? 'failed' : 'todo';
}

const agentStepError = (chat, cardId, card, k) =>
  agentTagUnsure(agentStepTag(chat, cardId, k)) ? AGENT_UNSURE : card.run?.[k]?.error;

// what step `number` (1-based) made: its i-th file and the task behind it
function agentStepOutput(chat, cardId, number, i) {
  const h = agentTagEntry(agentStepTag(chat, cardId, number - 1));
  if (!h) throw new Error(`Step ${number} has no saved result (yet).`);
  const o = h.outputs?.[i - 1];
  if (!o) throw new Error(`Step ${number} made ${h.outputs?.length || 0} file(s); there is no #${i}.`);
  return { item: agentItemOfOutput(h, i, vidState.hist.includes(h) ? 'video' : 'image'), taskId: o.taskId || h.taskId };
}

// called by the studios when a Generate starts
function agentTakeTag(studio, modelKey) {
  const next = agentNextTag;
  if (!next || next.studio !== studio || next.modelKey !== modelKey) return '';
  agentNextTag = null;
  return next.tag;
}

// called when a tagged history entry is saved
function agentOnResult(entry) {
  const [chatId, cardId, k] = String(entry.agentStep).split('/');
  const chat = agentState.chats.find(c => c.id === chatId);
  const card = chat?.cards[cardId];
  if (!card?.plan) return;
  (card.run ||= [])[Number(k)] = { done: true };
  agentSaveChat(chat);
  if (agentState.chat === chat && !$('agentPanel').hidden) agentRefresh();
}

// draws the panel again without losing the place
function agentRefresh() {
  const log = $('agentLog'), top = log.scrollTop, stick = agentNearBottom();
  agentRender();
  if (!stick) log.scrollTop = top;
}

/* ---------- running ---------- */
async function agentRunPlan(chat, cardId) {
  if (agentRunner) return toast('A plan is already running.', 'warn');
  const card = chat.cards[cardId];
  const steps = card.plan.steps;
  if (steps.some(s => s.setup.kind !== 'save_character') && !getKey()) {
    toast('Save your Kie.ai API key first.', 'err');
    openSettingsModal('key');
    return;
  }
  const run = { chat, id: cardId, step: -1, stop: false };
  agentRunner = run;
  card.run ||= [];
  try {
    for (let k = 0; k < steps.length && !run.stop; k++) {
      if (agentStepState(chat, cardId, card, k) === 'done') continue;
      run.step = k;
      card.run[k] = {};
      agentRefresh();
      try {
        await agentRunStep(run, card, k);
      } catch (err) {
        // no second try by itself: a task that was created would be paid twice
        if (!agentTagEntry(agentStepTag(chat, cardId, k))) card.run[k] = { error: run.stop ? 'Stopped.' : String(err?.message || err) };
        break;
      }
      await agentSaveChat(chat);
    }
  } finally {
    agentRunner = null;
    agentCredits = null;
    await agentSaveChat(chat);
    agentRefresh();
  }
  const left = steps.some((s, k) => agentStepState(chat, cardId, card, k) !== 'done');
  toast(!left ? 'Plan finished.' : run.stop ? 'Plan stopped.' : 'The plan stopped at a step. See the card.', left ? 'warn' : 'ok', 6000);
}

async function agentRunStep(run, card, k) {
  const { chat, id } = run;
  const setup = card.plan.steps[k].setup;
  const tag = agentStepTag(chat, id, k);
  const job = agentTagJob(tag);
  if (job) return agentCollectJob(job, tag);
  if (agentTagUnsure(tag)) throw new Error(AGENT_UNSURE);
  if (setup.studio === 'none') {
    if (setup.kind === 'save_character') await agentSaveCharacter(setup, agentResolver(chat, id));
    else await agentMakeGemini(setup, agentResolver(chat, id));
    card.run[k] = { done: true };
    return;
  }
  await agentIdle(setup.studio);
  const image = setup.studio === 'image';
  await agentApply(setup, agentResolver(chat, id));
  if (run.stop) throw new Error('Stopped.');
  const warning = (image ? validateLive() : validateVidLive()).find(w => !w.startsWith('Note:'));
  if (warning) throw new Error(warning);
  agentNextTag = null;
  const result = await (image ? runImageGeneration({ tag }) : runVideoGeneration({ tag }));
  if (result.error) throw new Error(result.error);
  card.run[k] = { done: true };
}

// waits for a generation or upload the user started
async function agentIdle(studio) {
  while (uploadsInFlight || (studio === 'image' ? imageRunning : videoRunning)) {
    await sleep(500);
    if (agentRunner?.stop) break;
  }
  if (agentRunner?.stop) throw new Error('Stopped.');
}

// the task of this step exists already (a reload or Stop came in between)
async function agentCollectJob(job, tag) {
  if (!activeJobs.has(job.id)) resumeJob(job);   // not awaited: it reports its own errors
  while (activeJobs.has(job.id)) {
    await sleep(1000);
    const waiting = activeJobs.get(job.id);
    if (agentRunner?.stop && waiting) waiting.stop = true;
  }
  if (agentTagEntry(tag)) return;
  throw new Error(loadJobs().find(j => j.id === job.id)?.lastError || 'The result of the earlier task is not here. It may have failed, or another tab is collecting it.');
}

function agentStopPlan() {
  const run = agentRunner;
  if (!run) return;
  run.stop = true;
  const studio = run.chat.cards[run.id].plan.steps[run.step]?.setup.studio;
  if (studio === 'image') { state.pollingAbort = true; stopForegroundJobs('image'); }
  if (studio === 'video') { vidState.pollingAbort = true; stopForegroundJobs('video'); }
  toast('Stopping. A task already sent keeps running on Kie.ai and can be collected later.', 'warn', 6000);
}

/* ---------- steps that only save something ---------- */
async function agentSaveCharacter(setup, resolve) {
  const items = [];
  for (const part of setup.photos) items.push(...await resolve(part));
  const { name, notes } = setup.character;
  let ch = agentFindChar(name);
  if (!ch) {
    ch = { id: uid('char'), name, desc: notes, refs: [], createdAt: Date.now() };
    state.chars.unshift(ch);
  } else if (notes) {
    if (ch.look) ch.look = notes;
    else ch.desc = notes;
  }
  const have = new Set(ch.refs.map(itemKey));
  for (const it of items) {
    if (!have.has(itemKey(it))) ch.refs.push({ blobId: it.blobId, remoteUrl: it.remoteUrl, uploadedAt: it.uploadedAt, name: it.name });
  }
  await dbPut('characters', ch);
  if (state.mode === 'character') await renderCharManagePanel();
  if (state.mode === 'scene') await renderSceneCharPicker();
  await updateStorageStats();
}

async function agentMakeGemini(setup, resolve) {
  const kind = setup.kind === 'gemini_voice' ? 'voices' : 'characters';
  if (omniList(kind).some(x => agentSame(x.name, setup.name))) return;   // made already
  if (kind === 'voices') return omniAddVoice({ name: setup.name, preset: setup.preset, description: setup.description, dialogue: setup.dialogue });
  const items = [];
  for (const part of setup.photos) items.push(...await resolve(part));
  const files = [];
  for (const raw of items.slice(0, 2)) {
    const item = await fitImage(raw, JPG_PNG_WEBP, 20);
    const blob = (item.blobId ? await getBlobRecord(item.blobId) : null) || await downloadKieFile(item.remoteUrl);
    if (!blob) throw new Error('A portrait picture could not be read.');
    files.push(new File([blob], item.name || 'portrait.png', { type: blob.type }));
  }
  const audioIds = setup.voices.map(name => omniList('voices').find(v => agentSame(v.name, name))?.id).filter(Boolean);
  await omniAddCharacter({ name: setup.name, description: setup.description, portrait: files[0], body: files[1], audioIds });
}

/* ---------- Fill: one step into the composer, for the user to check and press Generate ---------- */
async function agentFillStep(chat, cardId, k) {
  const setup = chat.cards[cardId].plan.steps[k].setup;
  const before = await agentApply(setup, agentResolver(chat, cardId));
  const key = `${cardId}:${k}`;
  if (!agentUndos.has(key)) agentUndos.set(key, before);
  agentNextTag = { tag: agentStepTag(chat, cardId, k), studio: setup.studio, modelKey: setup.modelKey };
  agentRender();
  toast(`Step ${k + 1} is in the ${setup.studio === 'video' ? 'Video' : 'Image'} Studio. Check it, then press Generate.`, 'ok');
  if (matchMedia('(max-width: 980px)').matches) agentClose();
}

/* ---------- the card ---------- */
function agentShowBalance(el) {
  if (!getKey()) { el.textContent = 'Kie.ai key not saved'; return; }
  if (!agentCredits || Date.now() - agentCredits.at > 60000) agentCredits = { at: Date.now(), value: api('https://api.kie.ai/api/v1/chat/credit') };
  agentCredits.value.then(
    credits => { el.textContent = `Kie balance: ${credits} credits`; },
    () => { el.textContent = 'Kie balance: not available'; });
}

function agentStepElement(chat, cardId, card, k, stepState) {
  const step = card.plan.steps[k], s = step.setup;
  const { pills, texts } = agentSetupDetails(s);
  const key = `${cardId}:${k}`;
  const marks = { done: '✓', running: '⏳', waiting: '⏳', failed: '✕', todo: '' };
  const problem = stepState === 'done' || stepState === 'running' ? '' : agentStepError(chat, cardId, card, k);
  const row = document.createElement('div');
  row.className = 'agent-step ' + stepState;
  row.innerHTML = `
    <div class="agent-step-head">
      <span class="agent-step-mark">${marks[stepState]}</span>
      <span class="agent-step-label">${k + 1}. ${esc(step.label)}</span>
      ${agentUndos.has(key) ? '<button type="button" class="btn-xs agent-undo">Undo</button>' : ''}
      ${s.studio !== 'none' && !agentRunner ? '<button type="button" class="btn-xs agent-fill">Fill</button>' : ''}
    </div>
    <details ${agentOpenSteps.has(key) ? 'open' : ''}>
      <summary>${esc(s.modelName || s.kind.replace(/_/g, ' '))}${s.studio === 'video' ? ' · video studio' : ''}</summary>
      ${pills.length ? `<div class="agent-card-pills">${pills.map(p => `<span class="pill">${esc(p)}</span>`).join('')}</div>` : ''}
      ${texts.length ? `<div class="agent-card-prompt">${texts.map(t => `<p>${esc(t)}</p>`).join('')}</div>` : ''}
    </details>
    ${problem ? `<div class="agent-card-todo">${esc(problem)}</div>` : ''}`;
  const details = row.querySelector('details');
  details.ontoggle = () => { if (details.open) agentOpenSteps.add(key); else agentOpenSteps.delete(key); };
  const fill = row.querySelector('.agent-fill');
  if (fill) fill.onclick = async () => {
    fill.disabled = true;
    try { await agentFillStep(chat, cardId, k); }
    catch (err) { fill.disabled = false; toast('Fill: ' + err.message, 'err', 6000); }
  };
  const undo = row.querySelector('.agent-undo');
  if (undo) undo.onclick = async () => {
    if (agentRunner) return toast('A plan is running.', 'warn');
    try {
      await agentUndo(agentUndos.get(key));
      agentUndos.delete(key);
      agentNextTag = null;
      agentRender();
      toast('The composer is back as it was before Fill.');
    } catch (err) { toast('Undo: ' + err.message, 'err'); }
  };
  return row;
}

function agentPlanElement(chat, cardId, card) {
  const steps = card.plan.steps;
  const states = steps.map((s, k) => agentStepState(chat, cardId, card, k));
  const running = agentRunner?.chat === chat && agentRunner.id === cardId;
  const next = states.findIndex(x => x !== 'done');
  const generations = studio => steps.reduce((sum, s) => sum + (s.setup.studio === studio ? s.setup.variations || 1 : 0), 0);
  const images = generations('image'), videos = generations('video');
  const paid = images + videos > 0;
  const label = states[next] === 'failed' ? `Run step ${next + 1} again`
    : states.some(x => x === 'done' || x === 'waiting') ? 'Continue'
    : paid ? 'OK, Generate' : 'OK, Save';

  const el = document.createElement('div');
  el.className = 'agent-card agent-plan';
  el.innerHTML = `
    <div class="agent-card-title">📋 ${esc(card.plan.title)}</div>
    <div class="agent-card-pills">
      <span class="pill">${steps.length} step${steps.length > 1 ? 's' : ''}</span>
      ${images ? `<span class="pill">${images} picture generation${images > 1 ? 's' : ''}</span>` : ''}
      ${videos ? `<span class="pill">${videos} video / audio generation${videos > 1 ? 's' : ''}</span>` : ''}
      ${paid ? '<span class="pill agent-balance">Kie balance…</span>' : ''}
    </div>
    <div class="agent-steps"></div>
    <div class="row">
      ${running ? '<button type="button" class="btn-danger btn-sm agent-plan-stop">Stop</button><span class="muted">Keep this page open.</span>'
        : next < 0 ? '<span class="pill ok">Finished</span>'
        : `<button type="button" class="btn-primary btn-sm agent-plan-run" ${agentRunner ? 'disabled' : ''}>${label}</button>`}
    </div>`;
  el.querySelector('.agent-steps').append(...steps.map((s, k) => agentStepElement(chat, cardId, card, k, states[k])));
  const balance = el.querySelector('.agent-balance');
  if (balance) agentShowBalance(balance);
  const go = el.querySelector('.agent-plan-run');
  if (go) go.onclick = () => agentRunPlan(chat, cardId).catch(err => toast('Plan: ' + err.message, 'err', 6000));
  const stop = el.querySelector('.agent-plan-stop');
  if (stop) stop.onclick = agentStopPlan;
  return el;
}
