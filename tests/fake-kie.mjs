// A pretend Kie and Claude. It answers the page's requests on this computer, so nothing is sent or paid.
import { deflateSync, crc32 } from 'node:zlib';

export function png(width = 64, height = 64, [r, g, b] = [200, 60, 60]) {
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0); out.write(type, 4, 'latin1'); data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array(width).fill(Buffer.from([r, g, b])))]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}

// a short quiet tone as a real WAV file, so that the page can measure its length
export function wav(seconds, rate = 8000) {
  const data = Math.round(seconds * rate) * 2, out = Buffer.alloc(44 + data);
  out.write('RIFF', 0, 'latin1'); out.writeUInt32LE(36 + data, 4); out.write('WAVEfmt ', 8, 'latin1');
  out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36, 'latin1'); out.writeUInt32LE(data, 40);
  for (let i = 0; i < data / 2; i++) out.writeInt16LE(i % 40 < 20 ? 1000 : -1000, 44 + i * 2);
  return out;
}

export class FakeKie {
  constructor() {
    this.tasks = new Map();
    this.created = [];      // the body of every createTask: each one would cost credits
    this.uploads = [];
    this.claude = [];       // bodies sent to Claude
    this.unknown = [];      // addresses the fake does not know: a test problem
    this.refuseNext = [];   // answers to give instead of a task, first come first served
    // answers of Claude, first come first served: a list of texts and tool calls; or { hold: true } (never answers),
    // { status, message } (refuses), { blocks, stop } (ends for another reason)
    this.claudeReplies = [];
    this.failWith = '';     // a text: every task fails with it
    this.failFor = '';      // a text: the tasks with it in their prompt fail
    this.imageModels = new Set();   // their results are pictures
    this.finish = true;     // false: tasks stay "generating"; or a function that is asked for each one
    this.holdAnswers = 0;   // so many createTask requests are accepted but never answered
    this.video = null;      // { type, body } of a small playable clip
    this.noFiles = false;   // the results cannot be downloaded
    this.soundSeconds = 2;  // how long every sound is
  }

  answer({ method, url, postData }) {
    const json = (body, status = 200) => ({ status, type: 'application/json', body: Buffer.from(JSON.stringify(body)) });
    const ok = data => json({ code: 200, msg: 'success', data });
    const { host, pathname, searchParams } = new URL(url);
    const body = () => { try { return JSON.parse(postData); } catch { return {}; } };
    if (method === 'OPTIONS') return { status: 204, type: 'text/plain', body: Buffer.alloc(0) };

    if (host === 'api.anthropic.com') {
      this.claude.push(body());
      const next = this.claudeReplies.shift();
      if (next?.hold) return { hold: true };
      if (next?.status) return json({ error: { message: next.message } }, next.status);
      const reply = next?.blocks || next, stop = next?.stop;
      if (reply && !body().stream) return json({ content: reply.map(text => ({ type: 'text', text })), stop_reason: stop || 'end_turn', usage: { input_tokens: 10, output_tokens: 10 } });
      return reply ? { status: 200, type: 'text/event-stream', body: Buffer.from(claudeStream(reply, stop)) } : json({ error: { message: 'the fake Claude has no reply ready' } }, 500);
    }
    // what a video page of the Agent loads: small stand-ins for the HyperFrames player and GSAP, and no fonts
    const script = make => ({ status: 200, type: 'text/javascript', body: Buffer.from(`(${make})()`) });
    if (host === 'cdn.jsdelivr.net' && pathname.endsWith('/hyperframe.runtime.iife.js')) return script(fakePlayer);
    if (host === 'cdn.jsdelivr.net' && pathname.endsWith('/gsap.min.js')) return script(fakeGsap);
    if (host === 'fonts.googleapis.com') return { status: 200, type: 'text/css', body: Buffer.alloc(0) };
    if (host === 'files.fake') {
      const kind = pathname.split('.').pop();
      if (this.noFiles && kind === 'mp4') return { drop: true };
      if (kind === 'mp4' && this.video) return { status: 200, ...this.video };
      if (kind === 'mp3') return { status: 200, type: 'audio/wav', body: wav(this.soundSeconds) };
      return { status: 200, type: 'image/png', body: png() };
    }
    if (host === 'kieai.redpandaai.co') {
      const link = `https://files.fake/upload${this.uploads.length + 1}.png`;
      this.uploads.push({ pathname, link });
      return ok({ downloadUrl: link });
    }
    if (host === 'api.kie.ai') {
      if (pathname.endsWith('/jobs/createTask')) {
        const task = body();
        this.created.push(task);
        const refusal = this.refuseNext.shift();
        if (refusal === 'drop') return { drop: true };
        if (refusal) return json(refusal.body, refusal.status);
        const taskId = `task-${this.created.length}`;
        this.tasks.set(taskId, task);
        if (this.holdAnswers > 0) { this.holdAnswers--; return { hold: true }; }
        return ok({ taskId });
      }
      if (pathname.endsWith('/jobs/recordInfo')) {
        const taskId = searchParams.get('taskId'), task = this.tasks.get(taskId);
        if (!task) return json({ code: 422, msg: 'no such task' });
        const { model } = task;
        if (this.failWith) return ok({ taskId, model, state: 'fail', failMsg: this.failWith, creditsConsumed: 0 });
        if (this.failFor && JSON.stringify(task).includes(this.failFor)) return ok({ taskId, model, state: 'fail', failMsg: 'the face was refused', creditsConsumed: 0 });
        if (typeof this.finish === 'function' ? !this.finish(task) : !this.finish) return ok({ taskId, model, state: 'generating' });
        // Suno answers with tracks and no result links: two for music, one for a sound
        if (model.startsWith('ai-music-api/')) return ok({ taskId, model, state: 'success', creditsConsumed: 12, costTime: 40, response: {
          data: (model.endsWith('/generate') ? [1, 2] : [1]).map(i => ({
            id: `${taskId}-${i}`, title: `Track ${i}`, duration: this.soundSeconds, image_url: `https://files.fake/${taskId}-${i}.png`,
            audio_url: `https://files.fake/${taskId}-${i}.mp3`, stream_audio_url: `https://files.fake/${taskId}-${i}-stream.mp3`
          }))
        } });
        const kind = /audio|eleven/.test(task.model) ? 'mp3' : this.imageModels.has(task.model) ? 'png' : 'mp4';
        return ok({ taskId, model, state: 'success', creditsConsumed: 12, costTime: 40, resultJson: JSON.stringify({ resultUrls: [`https://files.fake/${taskId}.${kind}`] }) });
      }
      if (pathname.endsWith('/chat/credit')) return ok(1000);
      if (pathname.endsWith('/common/download-url')) return ok(body().url);
    }
    this.unknown.push(`${method} ${url}`);
    return json({ code: 404, msg: 'unknown to the fake Kie' }, 404);
  }
}

// these two run in the video page, not here
function fakePlayer() {
  addEventListener('DOMContentLoaded', () => {
    const duration = Number(document.querySelector('[data-composition-id]').getAttribute('data-duration'));
    let t = 0, timer = 0;
    window.__player = {
      seek: v => { t = Math.max(0, Math.min(duration, v)); for (const tl of Object.values(window.__timelines)) tl.seek(t); },
      play: () => { clearInterval(timer); timer = setInterval(() => { t = Math.min(duration, t + 0.1); }, 100); },
      pause: () => { clearInterval(timer); timer = 0; },
      getTime: () => t, getDuration: () => duration, isPlaying: () => !!timer
    };
    window.__renderReady = true;
  });
}
// warns about a target that is not there, as GSAP does
function fakeGsap() {
  window.gsap = {
    timeline() {
      let t = 0, total = 0, update = null;
      const tl = {
        to(_, o) { total = Math.max(total, o.duration || 0); return tl; },
        fromTo(target) { if (!document.querySelector(target)) console.warn(`GSAP target ${target} not found.`); return tl; },
        eventCallback(_, fn) { update = fn; return tl; },
        seek(v) { t = v; update?.(); return tl; }, play() {}, pause() {}, time: () => t, duration: () => total, paused: () => true
      };
      return tl;
    }
  };
}

// blocks: text strings, or { name, input } for a tool call
function claudeStream(blocks, stop) {
  const events = [{ type: 'message_start', message: { usage: { input_tokens: 10 } } }];
  blocks.forEach((b, index) => {
    const text = typeof b === 'string';
    events.push({ type: 'content_block_start', index, content_block: text ? { type: 'text', text: '' } : { type: 'tool_use', id: `tool-${b.name}-${Math.random().toString(36).slice(2)}`, name: b.name, input: {} } });
    events.push({ type: 'content_block_delta', index, delta: text ? { type: 'text_delta', text: b } : { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } });
    events.push({ type: 'content_block_stop', index });
  });
  events.push({ type: 'message_delta', delta: { stop_reason: stop || (blocks.some(b => b.name) ? 'tool_use' : 'end_turn') }, usage: { output_tokens: 10 } }, { type: 'message_stop' });
  return events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
}
