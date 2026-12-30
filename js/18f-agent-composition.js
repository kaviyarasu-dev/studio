'use strict';
/* =========================
   AGENT: VIDEOS WRITTEN AS WEB PAGES (HyperFrames, https://github.com/heygen-com/hyperframes)
   The agent writes one index.html (the show_composition tool). It is checked here, run once in a
   hidden sandbox (preview.html), and shown as a card with a preview and a .zip. The MP4 is made on
   a computer with the HyperFrames command line; a browser cannot make it. No Kie credits are used.
   ========================= */

const AGENT_COMP_VERSION = '0.10.82';   // of HyperFrames: the player here and the command in the .zip
const AGENT_COMP_RUNTIME = `https://cdn.jsdelivr.net/npm/@hyperframes/core@${AGENT_COMP_VERSION}/dist/hyperframe.runtime.iife.js`;
const AGENT_COMP_CLI = `npx hyperframes@${AGENT_COMP_VERSION}`;
// the fonts a HyperFrames render supplies by name; the preview loads them from Google Fonts
const AGENT_COMP_FONTS = ['Inter', 'Montserrat', 'Outfit', 'Nunito', 'Oswald', 'League Gothic', 'Archivo Black', 'Space Mono',
  'IBM Plex Mono', 'JetBrains Mono', 'EB Garamond', 'Playfair Display', 'Source Code Pro', 'Noto Sans JP', 'Roboto', 'Open Sans', 'Lato', 'Poppins'];
const AGENT_COMP_MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', aac: 'audio/aac', flac: 'audio/flac'
};
const AGENT_COMP_EXT = Object.keys(AGENT_COMP_MIME).join('|');
const AGENT_COMP_LIMITS = { html: 200000, seconds: 600, embed: 60 * 1024 * 1024 };
// warnings that mean the video is wrong, not only untidy
const AGENT_COMP_REAL = /GSAP target|not bound|Cannot tween|Invalid property/i;

// preview.html has to be fetched again when the app changes, like every other file
const agentCompPage = 'preview.html' + (document.currentScript ? new URL(document.currentScript.src).search : '');
const agentCompFrames = new Set();   // { frame, onMessage, post }: the previews that are open
const agentCompTimes = new Map();    // card id -> where its preview was, so that a redraw does not lose it

window.addEventListener('message', e => {
  if (!e.data?.hfp) return;
  for (const view of agentCompFrames) if (view.frame.contentWindow === e.source) return view.onMessage(e.data);
});

const agentCompExtOf = path => path.split('.').pop().toLowerCase();
const agentCompPathRegex = path => new RegExp(`(?<![\\w/.-])${path.replace(/\./g, '\\.')}(?![\\w-])`, 'g');

/* ---------- reading what the agent wrote ---------- */
function agentCompRead(input) {
  const errors = [];
  const title = agentText(input.title).slice(0, 80) || 'Video';
  const html = typeof input.html === 'string' ? input.html : '';
  if (!/<[a-z]/i.test(html)) return { errors: ['"html" must hold the whole index.html.'] };
  if (html.length > AGENT_COMP_LIMITS.html) return { errors: [`"html" has ${html.length} characters; keep it under ${AGENT_COMP_LIMITS.html}.`] };

  const doc = new DOMParser().parseFromString(html, 'text/html');
  const island = doc.querySelector('script[type="application/hyperframes-slideshow+json"]');
  const marked = [...doc.querySelectorAll('[data-composition-id]')];
  const scenes = marked.filter(el => !el.parentElement.closest('[data-composition-id]'));
  const number = (el, name) => el.hasAttribute(name) ? Number(el.getAttribute(name)) : NaN;
  const sideOk = v => Number.isInteger(v) && v >= 64 && v <= 4096;

  if (doc.querySelector('[data-composition-src]')) errors.push('Everything must be in this one file: remove data-composition-src and put the scene itself in the page.');
  if (marked.length > scenes.length) errors.push('Only the root has data-composition-id. A scene inside it is a plain element with class="clip", data-start and data-duration.');
  if (!scenes.length) errors.push('There is no root element with data-composition-id, data-start="0", data-duration, data-width and data-height.');
  else if (!island && scenes.length > 1) errors.push('A video has one root element with data-composition-id; put everything inside it.');

  const first = scenes[0];
  const width = first ? number(first, 'data-width') : 0, height = first ? number(first, 'data-height') : 0;
  if (first && !(sideOk(width) && sideOk(height))) errors.push('The root needs data-width and data-height in pixels, from 64 to 4096.');

  let duration = 0, stops = null;
  if (island) {
    let data = null;
    try { data = JSON.parse(island.textContent); }
    catch { errors.push('The slideshow JSON is not valid JSON.'); }
    const times = new Map();
    for (const el of scenes) {
      const start = number(el, 'data-start'), length = number(el, 'data-duration');
      if (!(start >= 0 && length > 0)) errors.push(`Slide "${el.getAttribute('data-composition-id')}" needs data-start and data-duration.`);
      else {
        times.set(el.getAttribute('data-composition-id'), { start, end: start + length });
        duration = Math.max(duration, start + length);
      }
    }
    if (data) {
      const main = agentList(data.slides);
      if (!main.length) errors.push('The slideshow JSON has no "slides".');
      for (const slide of [...main, ...agentList(data.slideSequences).flatMap(q => agentList(q?.slides))]) {
        if (!times.has(slide?.sceneId) && !(slide?.startTime >= 0)) errors.push(`The slideshow JSON names "${slide?.sceneId}", but no scene has that data-composition-id.`);
      }
      // the moments the arrows of the preview stop at
      stops = main.flatMap(slide => {
        const t = times.get(slide?.sceneId) || { start: slide?.startTime, end: slide?.endTime };
        const fragments = agentList(slide?.fragments).map(Number).filter(Number.isFinite);
        return fragments.length ? fragments : [Math.max(t.start, t.end - 0.05)];
      }).filter(Number.isFinite);
    }
  } else if (first) {
    duration = number(first, 'data-duration');
    if (!(duration > 0 && duration <= AGENT_COMP_LIMITS.seconds)) errors.push(`The root needs data-duration: the length of the video in seconds, up to ${AGENT_COMP_LIMITS.seconds}.`);
    if (number(first, 'data-start') !== 0) errors.push('The root needs data-start="0".');
  }

  // where files may come from
  const local = url => /^(data:|blob:|#|assets\/)/i.test(url);
  const hosted = url => /^https:\/\/(cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)(\/|$)/i.test(url);
  for (const el of doc.querySelectorAll('script, link, img, video, audio, source, image')) {
    for (const name of ['src', 'href', 'poster']) {
      const url = el.getAttribute(name)?.trim();
      if (!url) continue;
      if (el.matches('script, link')) {
        if (!hosted(url)) errors.push(`${url.slice(0, 80)}: scripts and styles come only from https://cdn.jsdelivr.net or Google Fonts; your own go inside index.html.`);
      } else if (!local(url)) errors.push(`${url.slice(0, 80)}: put pictures, video and sound under assets/ and list them in "assets".`);
    }
  }
  const styles = [...doc.querySelectorAll('style')].map(s => s.textContent).concat([...doc.querySelectorAll('[style]')].map(el => el.getAttribute('style')));
  for (const match of styles.join('\n').matchAll(/url\(\s*(["']?)([^"')]*)\1\s*\)/gi)) {
    const url = match[2].trim();
    if (url && !local(url) && !hosted(url)) errors.push(`url(${url.slice(0, 80)}): put the file under assets/ and list it in "assets".`);
  }

  // the files the page names, against the ones the agent says it has
  const used = new Set(html.match(new RegExp(`(?<![\\w/.-])assets/[\\w\\-./]+\\.(?:${AGENT_COMP_EXT})(?![\\w-])`, 'gi')));
  if (/["'(=]\s*\.{0,2}\/assets\//.test(html)) errors.push('Write asset paths as assets/name.ext, without ./ or a leading /.');
  const assets = [], listed = new Set();
  const shape = new RegExp(`^assets/(?:[\\w-]+/)*[\\w-]+(?:\\.[\\w-]+)*\\.(?:${AGENT_COMP_EXT})$`, 'i');
  for (const raw of agentList(input.assets)) {
    const path = agentText(raw?.path), source = agentText(raw?.source);
    if (!shape.test(path)) { errors.push(`"${path}" is not an asset path. Use assets/name.ext, ending in one of: ${AGENT_COMP_EXT.replace(/\|/g, ', ')}.`); continue; }
    if (listed.has(path)) errors.push(`${path} is listed twice.`);
    else if (!source) errors.push(`${path}: give its source.`);
    else assets.push({ path, source });
    listed.add(path);
  }
  for (const path of used) if (!listed.has(path)) errors.push(`The page uses ${path}, but "assets" does not say where it comes from.`);
  for (const path of listed) if (!used.has(path)) errors.push(`${path} is listed in "assets", but the page does not use it.`);

  if ([...doc.querySelectorAll('audio')].some(el => !el.id)) errors.push('Every <audio> needs an id, or it is left out of the video.');
  if ([...doc.querySelectorAll('video')].some(el => !el.hasAttribute('muted') && el.getAttribute('data-has-audio') !== 'true'))
    errors.push('Every <video> needs "muted", or data-has-audio="true" to keep its sound.');

  const scripts = [...doc.querySelectorAll('script:not([src])')].filter(s => !/json/i.test(s.type)).map(s => s.textContent).join('\n');
  if (island) {
    // a deck is shown live by `hyperframes present`, which needs both of these
    if (!scripts.includes('__timelines')) errors.push('A deck registers a paused timeline under the first slide\'s data-composition-id in window.__timelines (see the "slideshow" skill\'s template).');
    if (!scripts.includes('hf-preview')) errors.push('A deck posts its list of slides to the window around it, or `hyperframes present` cannot find them (see the "slideshow" skill\'s template).');
  } else {
    const banned = [
      ['Date.now()', /\bDate\.now\s*\(/], ['new Date()', /\bnew\s+Date\s*\(\s*\)/], ['Math.random()', /\bMath\.random\s*\(/],
      ['performance.now()', /\bperformance\.now\s*\(/], ['setTimeout or setInterval', /\bset(?:Timeout|Interval)\s*\(/],
      ['requestAnimationFrame', /\brequestAnimationFrame\s*\(/], ['repeat: -1', /\brepeat\s*:\s*-\s*1\b/], ['play()', /\.play\s*\(/]
    ].filter(([, shapeOf]) => shapeOf.test(scripts)).map(([name]) => name);
    if (banned.length) errors.push(`The script uses ${banned.join(', ')}. The video is drawn frame by frame by seeking, so everything must follow from the timeline's time: a paused timeline, fixed numbers and a finite repeat.`);
    if (/\bgsap\.timeline\s*\(/.test(scripts) && !scripts.includes('__timelines'))
      errors.push('Register the timeline: window.__timelines["<the data-composition-id>"] = tl, with gsap.timeline({ paused: true }).');
  }

  const fonts = AGENT_COMP_FONTS.filter(name => new RegExp(`\\b${name}\\b`).test(html));
  return { errors: [...new Set(errors)].slice(0, 20), title, html, width, height, duration, stops: island ? stops || [] : null, fonts, assets };
}

/* ---------- its files ---------- */
// the bytes a source names, and a key that says whether this chat has them already
async function agentCompBlob(chat, source) {
  const attached = source.match(/^chat:(\d+)$/);
  if (attached) {
    const file = chat.files.find(x => x.n === Number(attached[1]));
    if (!file) throw new Error(`There is no chat image #${attached[1]}.`);
    const stored = file.blob ? file : await agentStore('files', 'readonly', s => s.get(file.fileId));
    return { blob: stored?.blob, fileId: file.fileId };
  }
  const part = agentSource(source, { chatImages: chat.files.map(f => f.n), world: agentWorld(), modelKey: vidState.modelKey });
  if (part.count !== 1) throw new Error(`"${source}" is ${part.count} files; an asset is one file${part.from === 'char' ? `, like "char:${part.name}:1"` : ''}.`);
  const item = part.from === 'char' ? agentFindChar(part.name)?.refs[(part.i || 1) - 1] : part.items?.[0];
  if (!item) throw new Error(`"${source}" has no file.`);
  return { blob: await resolveOutputBlob({ blobId: item.blobId, url: item.remoteUrl }), key: item.blobId || item.remoteUrl };
}

// a copy of its own in the agent's storage, so the video stays whole when a result is deleted
async function agentCompKeep(chat, asset, found) {
  asset.size = found.blob.size;
  asset.fileId = found.fileId || (chat.compFiles || []).find(f => f.key === found.key)?.fileId;
  if (!asset.fileId) {
    asset.fileId = uid('agentfile');
    await agentStore('files', 'readwrite', s => s.put({ id: asset.fileId, blob: found.blob, name: asset.path }));
    (chat.compFiles ||= []).push({ key: found.key, fileId: asset.fileId });
  }
  if (!agentState.db) asset.blob = found.blob;
}

async function agentCompLoad(asset) {
  if (asset.user) return null;
  const stored = asset.blob ? asset : await agentStore('files', 'readonly', s => s.get(asset.fileId)).catch(() => null);
  return stored?.blob || null;
}

// the page with its files written into it, for the sandbox, which cannot read the app's storage
async function agentCompEmbed(comp) {
  let html = comp.html, total = 0;
  const missing = [];
  for (const asset of [...comp.assets].sort((a, b) => b.path.length - a.path.length)) {
    const blob = await agentCompLoad(asset);
    let url = 'data:,';
    if (blob && (total += blob.size) <= AGENT_COMP_LIMITS.embed) {
      const type = /^(image|video|audio)\//.test(blob.type) ? blob.type : AGENT_COMP_MIME[agentCompExtOf(asset.path)];
      url = await blobToDataURL(new Blob([blob], { type }));
    } else missing.push(asset.path);
    html = html.replace(agentCompPathRegex(asset.path), () => url);
  }
  return { html, missing };
}

/* ---------- the sandbox ---------- */
function agentCompPayload(comp, html) {
  const fonts = comp.fonts.length
    ? `https://fonts.googleapis.com/css?family=${comp.fonts.map(f => f.replace(/ /g, '+') + ':100,200,300,400,500,600,700,800,900,400i,700i').join('|')}&display=block`
    : '';
  return { hf: 'load', html, runtime: comp.stops ? '' : AGENT_COMP_RUNTIME, fonts, width: comp.width, height: comp.height, duration: comp.duration };
}

function agentCompFrame(className) {
  const frame = document.createElement('iframe');
  frame.className = className;
  frame.title = 'Video preview';
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('allow', 'autoplay *');
  frame.src = agentCompPage;
  return frame;
}

function agentCompOpen(view) {
  for (const old of agentCompFrames) if (old.seen && !old.frame.isConnected) agentCompFrames.delete(old);
  view.post = message => view.frame.contentWindow?.postMessage(message, '*');
  agentCompFrames.add(view);
}

function agentCompPause(except) {
  for (const view of agentCompFrames) if (view !== except && view.frame.isConnected) view.post({ hf: 'pause' });
}

// what of the reports is a fault of the page
function agentCompJudge(problems, checked) {
  const real = p => p.kind === 'error' || (p.kind === 'warn' && AGENT_COMP_REAL.test(p.text));
  const loading = p => p.kind === 'load' && !/fonts\.(googleapis|gstatic)/.test(p.text);
  // the player never started and nothing says the page is at fault: it is the connection
  const offline = !checked && (problems.some(p => p.kind === 'load') || !problems.some(real));
  return {
    checked,
    errors: offline ? [] : problems.filter(p => real(p) || loading(p)).map(p => p.text).slice(0, 12),
    notes: problems.filter(p => p.kind === 'warn' && !real(p)).map(p => p.text).slice(0, 5)
  };
}

// runs the page once, unseen, to find what a reader of the code cannot
function agentCompTry(payload) {
  return new Promise(resolve => {
    const problems = [];
    const view = { frame: agentCompFrame('agent-comp-probe') };
    const finish = checked => {
      clearTimeout(timer);
      agentCompFrames.delete(view);
      view.frame.remove();
      resolve(agentCompJudge(problems, checked));
    };
    const timer = setTimeout(() => finish(false), 25000);
    view.onMessage = m => {
      view.seen = true;
      if (m.type === 'hello') view.post({ ...payload, check: true });
      else if (m.type === 'problem') problems.push(m);
      else if (m.type === 'checked') finish(true);
      else if (m.type === 'failed') finish(false);
    };
    agentCompOpen(view);
    document.body.append(view.frame);
  });
}

/* ---------- the tool ---------- */
async function agentCompTool(chat, block, input, done, failed) {
  const read = agentCompRead(input);
  if (read.errors.length) return failed({ errors: read.errors });
  const { errors, ...comp } = read;
  const found = [];
  for (const asset of comp.assets) {
    if (asset.source === 'user') { asset.user = true; continue; }
    try {
      const file = await agentCompBlob(chat, asset.source);
      if (!file.blob) throw new Error('the file behind this source is gone.');
      const kind = file.blob.type.split('/')[0], wanted = AGENT_COMP_MIME[agentCompExtOf(asset.path)].split('/')[0];
      if (['image', 'video', 'audio'].includes(kind) && kind !== wanted) throw new Error(`"${asset.source}" is of the type ${kind}, but the name ${asset.path} is for ${wanted}.`);
      found.push([asset, file]);
    } catch (err) { errors.push(`${asset.path}: ${err.message}`); }
  }
  if (errors.length) return failed({ errors });
  for (const [asset, file] of found) await agentCompKeep(chat, asset, file);

  agentState.liveText = 'Checking the video…';
  agentPaintLive();
  const embedded = await agentCompEmbed(comp);
  const run = await agentUnlessStopped(agentCompTry(agentCompPayload(comp, embedded.html)), agentState.busy.signal);
  if (run.errors.length) return failed({ errors: run.errors });

  chat.cards[block.id] = { composition: comp };
  const add = comp.assets.filter(a => a.user).map(a => a.path);
  return done({
    card: 'shown to the user with a preview and a Download .zip button',
    size: `${comp.width}x${comp.height}`, seconds: comp.duration,
    user_adds_before_the_mp4: add.length ? add : undefined,
    notes: run.notes.length ? run.notes : undefined,
    checked: run.checked ? 'it ran in the preview without errors' : 'the preview could not start (no connection to its player), so it was not run',
    remember: 'You cannot see the video. Do not describe how it looks as if you had; tell the user to watch it and say what to change. To change it, call this tool again with the whole new file.'
  });
}

/* ---------- the card ---------- */
// the newest video of a chat shows its preview by itself; older ones on a press
function agentCompNewest(chat) {
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    const blocks = chat.messages[i].content;
    for (let k = blocks.length - 1; k >= 0; k--) if (blocks[k].type === 'tool_use' && chat.cards[blocks[k].id]?.composition) return blocks[k].id;
  }
  return '';
}

function agentCompElement(chat, id, card) {
  const comp = card.composition, deck = comp.stops;
  const length = deck ? `${deck.length} step${deck.length === 1 ? '' : 's'}` : `${+comp.duration.toFixed(1)} s`;
  const add = comp.assets.filter(a => a.user).map(a => a.path);
  const el = document.createElement('div');
  el.className = 'agent-card agent-comp';
  el.innerHTML = `
    <div class="agent-card-title">${deck ? '📊' : '🎞'} ${esc(comp.title)}</div>
    <div class="agent-card-pills"><span class="pill">${comp.width}×${comp.height}</span><span class="pill">${esc(length)}</span>${comp.assets.length ? `<span class="pill">${comp.assets.length} file${comp.assets.length === 1 ? '' : 's'}</span>` : ''}</div>
    <div class="agent-comp-stage"><button type="button" class="btn-soft btn-sm agent-comp-show">▶ Preview</button></div>
    <div class="agent-comp-bar" hidden>${deck
      ? '<button type="button" class="btn-sm agent-comp-prev" aria-label="Back">◀</button><span class="agent-comp-time"></span><button type="button" class="btn-sm agent-comp-next" aria-label="Next">▶</button>'
      : `<button type="button" class="btn-sm agent-comp-play" aria-label="Play">▶</button><input type="range" min="0" max="${comp.duration}" step="0.05" aria-label="Time"><span class="agent-comp-time"></span>`}</div>
    <div class="agent-card-todo agent-comp-note" hidden></div>
    <button type="button" class="btn-soft btn-sm agent-comp-fix" hidden>Ask the agent to fix this</button>
    ${add.length ? `<div class="agent-card-todo">Add yourself before making the ${deck ? 'slides' : 'MP4'}: ${add.map(esc).join(' · ')}</div>` : ''}
    <div class="row"><button type="button" class="btn-primary btn-sm agent-comp-zip">Download .zip</button></div>
    <p class="muted agent-comp-how">${deck ? 'To present' : 'For the MP4'}: on a computer with Node.js 22.19+${deck ? '' : ' and FFmpeg'}, unzip, open the folder in a terminal and run <code>${AGENT_COMP_CLI} ${deck ? 'present .' : 'render -o video.mp4'}</code></p>`;

  const q = selector => el.querySelector(selector);
  const stage = q('.agent-comp-stage'), bar = q('.agent-comp-bar'), note = q('.agent-comp-note'), fix = q('.agent-comp-fix');
  const time = q('.agent-comp-time'), range = q('input[type=range]'), play = q('.agent-comp-play');
  stage.style.aspectRatio = `${comp.width} / ${comp.height}`;
  stage.style.width = `min(100%, ${(52 * comp.width / comp.height).toFixed(2)}vh)`;

  const problems = [];
  const tell = (text, fault) => {
    if (problems.includes(text)) return;
    problems.push(text);
    note.hidden = false;
    note.textContent = problems.join(' · ');
    if (fault) fix.hidden = false;
  };
  fix.onclick = () => {
    $('agentInput').value = `Fix this in the video "${comp.title}": ${note.textContent}`;
    $('agentInput').focus();
  };

  let view = null;
  const open = autoplay => {
    let playing = false, step = 0;
    let poster = !agentCompTimes.has(id);   // still showing the picture it opened with
    const at = agentCompTimes.get(id) ?? (deck ? deck[0] || 0 : comp.duration * 0.4);
    const label = t => {
      if (deck) {
        step = Math.max(0, deck.findIndex(stop => stop >= t - 0.01));
        time.textContent = `${step + 1} / ${deck.length}`;
        return;
      }
      time.textContent = `${t.toFixed(1)} / ${+comp.duration.toFixed(1)} s`;
      range.value = t;
    };
    view = { frame: agentCompFrame('agent-comp-frame') };
    view.onMessage = async m => {
      view.seen = true;
      if (m.type === 'hello') {
        const embedded = await agentCompEmbed(comp);
        view.post({ ...agentCompPayload(comp, embedded.html), at });
        const gone = embedded.missing.filter(path => !add.includes(path));
        if (gone.length) tell('Not in the preview (missing or too large): ' + gone.join(', '));
      } else if (m.type === 'ready') {
        bar.hidden = false;
        label(at);
        if (autoplay) { poster = false; view.post({ hf: 'seek', t: 0 }); view.post({ hf: 'play' }); }
      } else if (m.type === 'state') {
        playing = m.playing;
        if (play) play.textContent = playing ? '❚❚' : '▶';
        label(m.t);
        if (!poster) agentCompTimes.set(id, m.t);
      } else if (m.type === 'problem' && (m.kind === 'error' || AGENT_COMP_REAL.test(m.text))) tell(m.text, true);
      else if (m.type === 'sound-blocked') tell('Press Play again to hear the sound.');
      else if (m.type === 'failed') tell('The preview did not start. Check the internet connection, then open the chat again.');
    };
    if (deck) {
      const go = by => {
        poster = false;
        view.post({ hf: 'seek', t: deck[Math.min(deck.length - 1, Math.max(0, step + by))] });
      };
      q('.agent-comp-prev').onclick = () => go(-1);
      q('.agent-comp-next').onclick = () => go(1);
    } else {
      play.onclick = () => {
        if (playing) return view.post({ hf: 'pause' });
        agentCompPause(view);
        if (poster) view.post({ hf: 'seek', t: 0 });
        poster = false;
        view.post({ hf: 'play' });
      };
      range.oninput = () => {
        poster = false;
        view.post({ hf: 'seek', t: Number(range.value) });
      };
    }
    agentCompOpen(view);
    stage.replaceChildren(view.frame);
  };
  q('.agent-comp-show').onclick = () => open(!deck);
  if (!$('agentPanel').hidden && (agentCompTimes.has(id) || agentCompNewest(chat) === id)) open(false);

  const zip = q('.agent-comp-zip');
  zip.onclick = async () => {
    zip.disabled = true;
    try { await agentCompZip(comp); }
    catch (err) { toast('Download: ' + (err?.message || err), 'err', 6000); }
    zip.disabled = false;
  };
  return el;
}

/* ---------- the folder to render on a computer ---------- */
async function agentCompZip(comp) {
  const name = comp.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'video';
  const encoder = new TextEncoder();
  const files = [{ name: `${name}/index.html`, data: encoder.encode(comp.html) }];
  const add = comp.assets.filter(a => a.user).map(a => a.path);
  for (const asset of comp.assets) {
    if (asset.user) continue;
    const blob = await agentCompLoad(asset);
    if (!blob) throw new Error(`${asset.path} is not saved in this browser any more.`);
    files.push({ name: `${name}/${asset.path}`, data: new Uint8Array(await blob.arrayBuffer()) });
  }
  const deck = comp.stops;
  const how = `${comp.title}

This is a HyperFrames project (https://github.com/heygen-com/hyperframes).
${deck ? 'To present the slides' : 'To make the MP4'}, use a computer (not a phone):

1. Install Node.js 22.19 or newer${deck ? '' : ' and FFmpeg'}.
   On Windows:  winget install OpenJS.NodeJS.LTS${deck ? '' : '\n                winget install Gyan.FFmpeg'}
2. Unzip, and open a new terminal in this folder.${add.length ? `\n3. First put these files here yourself: ${add.join(', ')}\n4.` : '\n3.'} Run:  ${AGENT_COMP_CLI} ${deck ? 'present .' : 'render -o video.mp4'}

${deck ? '' : `To watch and edit it in the browser first:  ${AGENT_COMP_CLI} preview\n`}If something fails:  ${AGENT_COMP_CLI} doctor
HyperFrames sends anonymous usage data. To turn that off:  ${AGENT_COMP_CLI} telemetry disable
`;
  files.push({ name: `${name}/HOW-TO.txt`, data: encoder.encode(how.replace(/\n/g, '\r\n')) });
  triggerDownloadBlob(buildZipBlob(files), name + '.zip');
}
