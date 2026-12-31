'use strict';
/* =========================
   TASKS: create, wait, and keep track until the result is saved
   ========================= */
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TASK_WAIT_MS = 60 * 60 * 1000;
const JOBS_KEY = 'kie_pending_jobs';
const activeJobs = new Map();   // job id -> { stop, studio, foreground, sent } for jobs this tab is waiting on

const loadJobs = () => { try { const a = JSON.parse(localStorage.getItem(JOBS_KEY)); return Array.isArray(a) ? a : []; } catch { return []; } };
const saveJobs = list => { try { localStorage.setItem(JOBS_KEY, JSON.stringify(list)); } catch {} };
const putJob = job => saveJobs([...loadJobs().filter(j => j.id !== job.id), job]);
const removeJob = id => saveJobs(loadJobs().filter(j => j.id !== id));

// Only one open tab collects a given job.
const withJobLock = (id, run) => navigator.locks
  ? navigator.locks.request('kie-' + id, { ifAvailable: true }, lock => lock ? run() : null)
  : run();

// A task is never created a second time after an unclear failure (that could charge twice).
// Only a rate-limit refusal is retried, because Kie did not accept the request.
async function createKieTask(body, stopped = () => false) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await api('https://api.kie.ai/api/v1/jobs/createTask', body);
    } catch (e) {
      if (extractResultUrls(e.data).length) return e.data;   // Veo upscale that already exists
      if (e.code !== 429 || attempt >= 3) throw e;
      await sleep(11000);
      if (stopped()) throw e;
    }
  }
}

// Kie said no, so nothing was made. A server error or a lost connection does not tell.
const kieRefused = e => (e.code >= 400 && e.code < 500) || e.code === 505;

async function waitForTask(taskId, shouldStop, onTick) {
  const start = Date.now();
  let misses = 0;
  for (;;) {
    const elapsed = Date.now() - start;
    if (elapsed > TASK_WAIT_MS) throw new Error(`Not finished after 60 minutes (task ${taskId}).`);
    const delay = elapsed < 60000 ? 3000 : elapsed < 300000 ? 6000 : 12000;
    for (let waited = 0; waited < delay; waited += 500) {
      await sleep(500);
      if (shouldStop()) throw new Error(`Stopped waiting. Task ${taskId} keeps running on Kie.ai.`);
    }
    let d;
    try {
      d = await api('https://api.kie.ai/api/v1/jobs/recordInfo?taskId=' + encodeURIComponent(taskId));
      misses = 0;
    } catch (e) {
      // a dropped connection or a busy server does not mean the task failed
      if (e.code === 401 || e.code === 403 || ++misses > 15) throw e;
      onTick?.('connection problem, retrying');
      continue;
    }
    const st = String(d.state || '').toLowerCase();
    if (st === 'success') return d;
    if (st === 'fail' || st === 'failed') {
      throw Object.assign(new Error(d.failMsg || d.error || 'Generation failed on Kie.ai.'), { final: true });
    }
    onTick?.(d.state || 'working');
  }
}

// the files a finished task made, each with what the model says about it
function taskFiles(record, taskId) {
  const { byUrl, extra } = resultDetails(record);
  const urls = extractResultUrls(record).filter(u => !extra.some(x => x.url === u));
  if (!urls.length) throw new Error(`Task ${taskId} succeeded but no file link was found in the answer.`);
  return [...urls.map(url => ({ url, taskId, ...byUrl[url] })), ...extra.map(x => ({ ...x, taskId }))];
}

/* ---- closing the page ---- */
// When the page closes, the browser breaks off its requests. That is no answer from Kie.
let pageLeftAt = 0;
const pageLeaving = () => Date.now() - pageLeftAt < 5000;
const markPageLeft = () => { pageLeftAt = Date.now(); };

// Generate was pressed, and Kie has not confirmed the tasks yet
const unsentWork = () => sheetUnsent() || (typeof filmUnsent === 'function' && filmUnsent()) || [['image', imageRunning], ['video', videoRunning]].some(([studio, running]) =>
  running && ![...activeJobs.values()].some(c => c.foreground && c.studio === studio && c.sent));

window.addEventListener('beforeunload', e => {
  setTimeout(markPageLeft);   // timers stand still while the question is open, so this runs after the answer
  markPageLeft();
  if (!unsentWork()) return;
  e.preventDefault();
  e.returnValue = '';   // Chrome before version 119 asks only with this
});
window.addEventListener('pagehide', markPageLeft);

/* Runs a job to the end: creates the tasks (when `body` is given), waits, saves the files and
   writes the history entry. The job stays in the pending list until that has happened, so a
   reload, a Stop or a lost connection loses nothing. Returns null if another tab has it.
   While a request is on its way the record says how many (`sending`): see settleSending.
   `strict` is for many requests in a row: nothing is sent that could not be recorded first, and a
   request without a clear answer keeps its record. `onSend` runs in the moment of sending, `onSent`
   when Kie has taken it. */
async function runJob(job, { body = null, count = 1, onTick = () => {}, foreground = false, strict = false, onSend = () => {}, onSent = () => {}, stopped } = {}) {
  if (activeJobs.has(job.id)) return null;
  const ctl = { stop: false, studio: job.studio, foreground, sent: !body };
  activeJobs.set(job.id, ctl);
  try {
    return await withJobLock(job.id, async () => {
      const createErrors = [];
      if (body) {
        job.sending = count;
        putJob(job);   // written before the request leaves
        if (strict && !loadJobs().some(j => j.id === job.id)) throw new Error('This browser cannot remember what is sent, so nothing was sent.');
        try { onSend(); } catch (e) { removeJob(job.id); throw e; }
        const answered = () => { if (!--job.sending) delete job.sending; };
        const made = await Promise.allSettled(Array.from({ length: count }, async () => {
          let created;
          try {
            created = await createKieTask(body, stopped);
          } catch (e) {
            if (strict ? kieRefused(e) : e.code || !pageLeaving()) answered();
            throw e;
          }
          answered();
          const ready = extractResultUrls(created);
          const taskId = created?.taskId || created?.task_id || '';
          if (ready.length) job.ready.push(...ready.map(url => ({ url, taskId })));
          else if (taskId) job.taskIds.push(taskId);
          else throw new Error('Kie.ai did not return a task ID.');
          putJob(job);   // written the moment the task exists
        }));
        for (const r of made) if (r.status === 'rejected') createErrors.push(r.reason.message);
        const unsure = strict && !!job.sending;
        if (unsure) {
          setUnsure(job, made.find(r => r.status === 'rejected' && !kieRefused(r.reason)).reason.message);
          delete job.sending;
        }
        if (!job.taskIds.length && !job.ready.length) {
          if (!job.sending && !unsure) removeJob(job.id);
          throw Object.assign(new Error(createErrors[0] || 'Could not create the task.'), { code: made.find(r => r.status === 'rejected')?.reason.code, unsure, refused: !unsure });
        }
        putJob(job);
        ctl.sent = true;
        onSent();
        refreshPending(job.studio);
      } else if (!loadJobs().some(j => j.id === job.id)) {
        return null;
      }

      let done = 0, seconds = 0;
      const paid = job.ready.map(() => null);   // credits of every finished task; null when Kie did not say
      const settled = await Promise.allSettled(job.taskIds.map(async taskId => {
        const record = await waitForTask(taskId, () => ctl.stop, state => onTick(state, done));
        done++;
        onTick('done', done);
        paid.push(record.creditsConsumed ?? null);
        seconds = Math.max(seconds, Number(record.costTime) || 0);
        return taskFiles(record, taskId);
      }));

      const results = [...job.ready];
      const errors = [...createErrors];
      let unfinished = null;
      for (const r of settled) {
        if (r.status === 'fulfilled') results.push(...r.value);
        else {
          errors.push(r.reason.message);
          if (!r.reason.final) unfinished = r.reason;
        }
      }
      if (unfinished) {
        putJob({ ...job, lastError: unfinished.message });
        throw unfinished;
      }
      if (!results.length) {
        removeJob(job.id);
        if (job.entry.sheet) sheetOnFail(job.entry.sheet, errors[0]);
        if (job.entry.film && typeof filmOnFail === 'function') await filmOnFail(job.entry.film, errors[0]).catch(() => {});
        throw new Error(errors[0] || 'All tasks failed.');
      }
      onTick('saving', done);
      // what it really cost, kept with the result: Kie forgets the task after a while
      const finished = { ...job, entry: {
        ...job.entry,
        ...(!paid.includes(null) && { credits: paid.reduce((sum, c) => sum + Number(c), 0) }),
        ...(seconds && { costTime: seconds })
      } };
      const entry = await (job.studio === 'video' ? saveVideoResult(finished, results) : saveImageResult(finished, results));
      removeJob(job.id);
      return { entry, outputs: entry.outputs, errors };
    });
  } finally {
    activeJobs.delete(job.id);
    refreshPending(job.studio);
  }
}

function refreshPending(studio) {
  if (!db) return;
  if (studio === 'video') renderVidHistory();
  else renderHistory();
}

async function resumeJob(job) {
  try {
    const res = await runJob(job);
    if (res) toast(`${job.entry.modelName}: the earlier job finished and was saved.`, 'ok', 5000);
  } catch (e) {
    toast(`${job.entry.modelName}: ${e.message}`, 'warn', 6000);
    if (job.entry.film && typeof filmPaintSoon === 'function') filmPaintSoon();   // its take says why
  }
}

function resumePendingJobs() {
  if (!getKey()) return;
  for (const job of loadJobs()) {
    if (job.sending) settleSending(job.id);
    else if (job.taskIds.length || job.ready.length) resumeJob(job);
    else if (!job.unsure) removeJob(job.id);
  }
  refreshPending('image');   // their cards now say that they are waited for
  refreshPending('video');
}

// A request has left and Kie's answer never came. Whether the task exists is not known, and asking
// again could charge twice, so the job becomes `unsure` and its card waits for the user.
// Returns the job when some of its tasks are known.
function setUnsure(job, lastError = '') {
  const { sending, ...rest } = job;
  if (!rest.taskIds.length && !rest.ready.length) {
    putJob({ ...rest, unsure: sending, lastError });
    return null;
  }
  // some variations were answered: those are collected, the others get a card of their own
  putJob(rest);
  const { agentStep, sheet: sheetTagOfJob, filmPic, ...entry } = rest.entry;
  putJob({ ...rest, id: uid('job'), taskIds: [], ready: [], charId: '', newChar: null, startHistId: '', entry, unsure: sending, lastError });
  return rest;
}

// the page closed in that moment
async function settleSending(id) {
  const known = await withJobLock(id, () => {   // locked: another open tab is still sending it
    const job = loadJobs().find(j => j.id === id);
    return job?.sending ? setUnsure(job) : null;
  });
  if (known) resumeJob(known);
  refreshPending('image');
  refreshPending('video');
}

// "I found it": the user has looked up the task on kie.ai/logs, so it is only collected
async function claimTask(job, text) {
  const ids = [...new Set(text.split(/[\s,;]+/).filter(Boolean))];
  if (!ids.length) return toast('Paste the task ID from kie.ai/logs first.', 'warn');
  const here = new Set([
    ...[...state.hist, ...vidState.hist].flatMap(h => (h.outputs || []).map(o => o.taskId)),
    ...loadJobs().flatMap(j => j.taskIds)
  ]);
  for (const id of ids) {
    if (here.has(id)) return toast(`${id} is in the app already. This card is about another task.`, 'warn', 6000);
    let record;
    try {
      record = await api('https://api.kie.ai/api/v1/jobs/recordInfo?taskId=' + encodeURIComponent(id));
    } catch (e) {
      return toast(`${id}: ${e.message}`, 'err', 6000);
    }
    if (record.model && record.model !== job.entry.modelId
      && !confirm(`${id} was made with "${record.model}", this card is about "${job.entry.modelId}". Use it anyway?`)) return;
  }
  if (!loadJobs().some(j => j.id === job.id)) return;   // removed meanwhile
  const { unsure, ...found } = job;
  putJob({ ...found, taskIds: ids });
  resumeJob({ ...found, taskIds: ids });
  refreshPending(job.studio);
}

function stopForegroundJobs(studio) {
  for (const ctl of activeJobs.values()) if (ctl.foreground && ctl.studio === studio) ctl.stop = true;
}

// Cards for jobs whose result is not saved yet (the one shown in the progress banner is left out).
function pendingCards(studio) {
  return loadJobs()
    .filter(j => j.studio === studio && (j.taskIds.length || j.ready.length || j.unsure) && !activeJobs.get(j.id)?.foreground)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(job => {
      const waiting = activeJobs.has(job.id);
      const card = document.createElement('article');
      card.className = 'hist-card';
      card.innerHTML = `
        <div class="hist-head">
          <span class="hist-model">${esc(job.entry.modelName)}</span>
          <span class="pill warn">${job.unsure ? 'Not known if sent' : waiting ? 'Waiting on Kie' : 'Not collected yet'}</span>
        </div>
        <div class="hist-body">
          <div class="hist-prompt">${esc(job.entry.prompt || '(No prompt)')}</div>
          <div class="muted mono" style="font-size:11px;word-break:break-all">${job.taskIds.map(esc).join('<br>')}</div>
          ${job.lastError && !waiting && !job.unsure ? `<div class="muted" style="font-size:11px">${esc(job.lastError)}</div>` : ''}
          ${job.unsure ? `
          <div class="muted" style="font-size:11.5px">${job.lastError ? `Kie gave no clear answer (${esc(job.lastError)})` : `The page closed while ${job.unsure > 1 ? `${job.unsure} requests were` : 'this was'} being sent`}, so it may exist on Kie. Look for it on <a href="https://kie.ai/logs" target="_blank" rel="noopener">kie.ai/logs</a> and paste its task ID: it is only collected, not paid again. Not there? Remove this card and generate again.</div>
          <div class="input-group">
            <input type="text" class="mono claim-id" placeholder="Task ID" aria-label="Task ID from kie.ai/logs">
            <button type="button" class="btn-soft btn-sm claim-btn">I found it</button>
          </div>` : ''}
          <div class="hist-foot">
            <span class="hist-time">${formatShortTime(job.createdAt)}</span>
            <div class="row" style="gap:5px">
              ${waiting || job.unsure ? '' : '<button type="button" class="btn-soft btn-xs check-btn">Check again</button>'}
              <button type="button" class="btn-danger btn-xs drop-btn">Remove</button>
            </div>
          </div>
        </div>`;
      const check = card.querySelector('.check-btn');
      if (check) check.onclick = () => { resumeJob(job); refreshPending(studio); };
      const claim = card.querySelector('.claim-btn');
      if (claim) claim.onclick = () => claimTask(job, card.querySelector('.claim-id').value);
      card.querySelector('.drop-btn').onclick = () => {
        if (!confirm('Stop tracking this job? Its result will not be saved here.')) return;
        const ctl = activeJobs.get(job.id);
        if (ctl) ctl.stop = true;
        removeJob(job.id);
        if (job.entry.film && typeof filmOnDrop === 'function') filmOnDrop(job.entry.film);
        refreshPending(studio);
      };
      return card;
    });
}

/* =========================
   UPLOAD LOCK: no Generate while a file is still on its way to Kie
   ========================= */
let uploadsInFlight = 0, imageRunning = false, videoRunning = false;

function syncGoButtons() {
  $('go').disabled = uploadsInFlight > 0 || (sheetOn() ? sheetBusy() : imageRunning);
  $('vidGo').disabled = uploadsInFlight > 0 || videoRunning;
  setVariationCount($('varCount').value);
  updateVidGoLabel();
}

async function whileUploading(run) {
  uploadsInFlight++;
  syncGoButtons();
  try {
    return await run();
  } finally {
    uploadsInFlight--;
    syncGoButtons();
  }
}

/* =========================
   OPTION CONTROLS (shared by both studios)
   ========================= */
function optionField(opt, attr, set) {
  const wrap = document.createElement('div');
  wrap.dataset.opt = opt.k;
  if (opt.type === 'checkbox') {
    wrap.className = 'field-check';
    wrap.innerHTML = `<span>${esc(opt.label)}</span><input type="checkbox" data-${attr}="${opt.k}">`;
    const box = wrap.querySelector('input');
    box.onchange = () => set(box.checked);
    wrap.onclick = e => { if (e.target !== box) { box.checked = !box.checked; set(box.checked); } };
    return wrap;
  }
  if (opt.type === 'select') {
    wrap.className = 'field';
    wrap.innerHTML = `<label>${esc(opt.label)}</label><select data-${attr}="${opt.k}"></select>`;
    const sel = wrap.querySelector('select');
    sel.onchange = () => set(sel.value);
    return wrap;
  }
  if (opt.type === 'number') {
    wrap.className = 'field';
    wrap.innerHTML = `<label>${esc(opt.label)}</label><input type="number" data-${attr}="${opt.k}" min="${opt.min}" max="${opt.max}" step="${opt.step || 1}" placeholder="Optional">`;
  } else if (opt.k === 'mask_url') {
    wrap.className = 'field span-2';
    wrap.innerHTML = `
      <label>${esc(opt.label)}</label>
      <div class="input-group">
        <input type="text" data-${attr}="mask_url" placeholder="${esc(opt.placeholder || '')}">
        <button type="button" class="btn-soft btn-sm open-mask-btn">Paint Mask</button>
      </div>`;
    wrap.querySelector('.open-mask-btn').onclick = async () => openMaskEditor(await getFirstAvailableRefSrc());
  } else if (opt.k === 'negative_prompt') {
    wrap.className = 'field span-2';
    wrap.innerHTML = `
      <div class="row-between">
        <label>${esc(opt.label)}</label>
        <span class="row" style="gap:4px">
          <button type="button" class="btn-xs neg-undo-btn" hidden>Undo</button>
          <button type="button" class="btn-ai btn-xs neg-ai-btn">✨ Enhance</button>
        </span>
      </div>
      <input type="text" data-${attr}="negative_prompt" placeholder="${esc(opt.placeholder || '')}">`;
    attachEnhanceControls(wrap.querySelector('input'), wrap.querySelector('.neg-ai-btn'), wrap.querySelector('.neg-undo-btn'), attr === 'vk' ? 'video_negative' : 'negative');
  } else if (opt.multiline) {
    wrap.className = 'field span-2';
    wrap.innerHTML = `<label>${esc(opt.label)}</label><textarea rows="4" data-${attr}="${opt.k}" placeholder="${esc(opt.placeholder || '')}"></textarea>`;
  } else {
    wrap.className = 'field span-2';
    wrap.innerHTML = `<label>${esc(opt.label)}</label><input type="text" data-${attr}="${opt.k}" placeholder="${esc(opt.placeholder || '')}">`;
  }
  const input = wrap.querySelector('input, textarea');
  input.oninput = () => set(input.value);
  return wrap;
}

// shows, hides and fills the controls to match the resolved state
function paintOptions(container, view) {
  for (const { opt, on, values, value } of view) {
    const wrap = container.querySelector(`[data-opt="${opt.k}"]`);
    if (!wrap) continue;
    wrap.hidden = !on;
    const el = wrap.querySelector('input, select, textarea');
    if (opt.type === 'checkbox') el.checked = value;
    else if (opt.type === 'select') {
      const signature = values.join('|');
      if (el.dataset.values !== signature) {
        el.dataset.values = signature;
        el.innerHTML = values.map(v => `<option value="${esc(v)}">${esc(opt.labels?.[v] ?? v)}</option>`).join('');
      }
      el.value = value;
    } else if (el !== document.activeElement && el.value !== value) el.value = value;
  }
}

