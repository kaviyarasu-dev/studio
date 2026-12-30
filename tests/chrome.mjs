// Headless Chrome with its own empty profile, driven over the DevTools protocol. No packages needed.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function startChrome() {
  const profile = mkdtempSync(path.join(os.tmpdir(), 'kie-test-'));
  const proc = spawn(CHROME, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-extensions', '--mute-audio',
    '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    // nothing may reach the real Kie or Claude, even if a request were missed by the fake below
    '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', 'about:blank'
  ], { stdio: 'ignore' });

  const portFile = path.join(profile, 'DevToolsActivePort');
  let lines = [];
  for (let i = 0; i < 200 && lines.length < 2; i++) { await sleep(50); if (existsSync(portFile)) try { lines = readFileSync(portFile, 'utf8').trim().split('\n'); } catch {} }
  if (lines.length < 2) { proc.kill(); throw new Error('Chrome did not start'); }

  const ws = new WebSocket(`ws://127.0.0.1:${lines[0]}${lines[1]}`);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('no connection to Chrome')); });
  let nextId = 0;
  const waiting = new Map(), listeners = new Map();   // session id -> handler
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id) {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) w?.no(new Error(`${w.method}: ${m.error.message}`)); else w?.ok(m.result);
    } else listeners.get(m.sessionId)?.(m.method, m.params);
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
    const id = ++nextId;
    waiting.set(id, { ok, no, method });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });

  return {
    // a page with storage of its own, like a separate browser; with `context` a second tab of that one
    async page(onEvent, context = '') {
      const browserContextId = context || (await send('Target.createBrowserContext')).browserContextId;
      const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      // a sandboxed frame runs in a process of its own: what comes from it names its session as a third argument
      const listen = (id, frame) => listeners.set(id, (method, params) => {
        if (method === 'Target.attachedToTarget') listen(params.sessionId, params.sessionId);
        onEvent(method, params, frame);
      });
      listen(sessionId, '');
      return {
        context: browserContextId, send: (method, params, frame) => send(method, params, frame || sessionId),
        close: () => context ? send('Target.closeTarget', { targetId }) : send('Target.disposeBrowserContext', { browserContextId })
      };
    },
    async stop() {
      const gone = new Promise(r => proc.once('exit', r));
      await Promise.race([send('Browser.close').catch(() => {}), sleep(3000)]);
      await Promise.race([gone, sleep(3000)]);
      if (proc.exitCode === null) proc.kill();   // only the Chrome started above
      for (let i = 0; i < 10; i++) { try { rmSync(profile, { recursive: true, force: true }); break; } catch { await sleep(300); } }
    }
  };
}
