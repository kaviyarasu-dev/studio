'use strict';
/* =========================
   TASKS: create, wait, and keep track until the result is saved
   ========================= */
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TASK_WAIT_MS = 60 * 60 * 1000;
const JOBS_KEY = 'kie_pending_jobs';
const activeJobs = new Map();   // job id -> { stop, status, studio, foreground } for jobs this tab is waiting on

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
async function createKieTask(body) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await api('https://api.kie.ai/api/v1/jobs/createTask', body);
    } catch (e) {
      if (extractResultUrls(e.data).length) return e.data;   // Veo upscale that already exists
      if (e.code !== 429 || attempt >= 3) throw e;
      await sleep(11000);
    }
  }
}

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

/* Runs a job to the end: creates the tasks (when `body` is given), waits, saves the files and
   writes the history entry. The job stays in the pending list until that has happened, so a
   reload, a Stop or a lost connection loses nothing. Returns null if another tab has it. */
async function runJob(job, { body = null, count = 1, onTick = () => {}, foreground = false } = {}) {
  if (activeJobs.has(job.id)) return null;
  const ctl = { stop: false, studio: job.studio, foreground };
  activeJobs.set(job.id, ctl);
  try {
    return await withJobLock(job.id, async () => {
      const createErrors = [];
      if (body) {
        const made = await Promise.allSettled(Array.from({ length: count }, async () => {
          const created = await createKieTask(body);
          const ready = extractResultUrls(created);
          const taskId = created?.taskId || created?.task_id || '';
          if (ready.length) job.ready.push(...ready.map(url => ({ url, taskId })));
          else if (taskId) job.taskIds.push(taskId);
          else throw new Error('Kie.ai did not return a task ID.');
          putJob(job);   // written the moment the task exists
        }));
        for (const r of made) if (r.status === 'rejected') createErrors.push(r.reason.message);
        if (!job.taskIds.length && !job.ready.length) throw new Error(createErrors[0] || 'Could not create the task.');
        refreshPending(job.studio);
      } else if (!loadJobs().some(j => j.id === job.id)) {
        return null;
      }

      let done = 0;
      const settled = await Promise.allSettled(job.taskIds.map(async taskId => {
        const record = await waitForTask(taskId, () => ctl.stop, state => onTick(state, done));
        done++;
        onTick('done', done);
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
        throw new Error(errors[0] || 'All tasks failed.');
      }
      onTick('saving', done);
      const entry = await (job.studio === 'video' ? saveVideoResult(job, results) : saveImageResult(job, results));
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
  }
}

function resumePendingJobs() {
  if (!getKey()) return;
  for (const job of loadJobs()) {
    if (job.taskIds.length || job.ready.length) resumeJob(job);
    else removeJob(job.id);
  }
}

function stopForegroundJobs(studio) {
  for (const ctl of activeJobs.values()) if (ctl.foreground && ctl.studio === studio) ctl.stop = true;
}

// Cards for jobs whose result is not saved yet (the one shown in the progress banner is left out).
function pendingCards(studio) {
  return loadJobs()
    .filter(j => j.studio === studio && (j.taskIds.length || j.ready.length) && !activeJobs.get(j.id)?.foreground)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(job => {
      const waiting = activeJobs.has(job.id);
      const card = document.createElement('article');
      card.className = 'hist-card';
      card.innerHTML = `
        <div class="hist-head">
          <span class="hist-model">${esc(job.entry.modelName)}</span>
          <span class="pill warn">${waiting ? 'Waiting on Kie' : 'Not collected yet'}</span>
        </div>
        <div class="hist-body">
          <div class="hist-prompt">${esc(job.entry.prompt || '(No prompt)')}</div>
          <div class="muted mono" style="font-size:11px;word-break:break-all">${job.taskIds.map(esc).join('<br>')}</div>
          ${job.lastError && !waiting ? `<div class="muted" style="font-size:11px">${esc(job.lastError)}</div>` : ''}
          <div class="hist-foot">
            <span class="hist-time">${formatShortTime(job.createdAt)}</span>
            <div class="row" style="gap:5px">
              ${waiting ? '' : '<button type="button" class="btn-soft btn-xs check-btn">Check again</button>'}
              <button type="button" class="btn-danger btn-xs drop-btn">Remove</button>
            </div>
          </div>
        </div>`;
      const check = card.querySelector('.check-btn');
      if (check) check.onclick = () => { resumeJob(job); refreshPending(studio); };
      card.querySelector('.drop-btn').onclick = () => {
        if (!confirm('Stop tracking this job? Its result will not be saved here.')) return;
        const ctl = activeJobs.get(job.id);
        if (ctl) ctl.stop = true;
        removeJob(job.id);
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
  $('go').disabled = uploadsInFlight > 0 || imageRunning;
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

