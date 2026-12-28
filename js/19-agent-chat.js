'use strict';
/* =========================
   AGENT: chats, memory, the Claude request and the side panel
   ========================= */
const AGENT_EFFORT = 'medium';
const AGENT_MAX_ROUNDS = 8;      // tool rounds for one message
const AGENT_IMAGE_SIDE = 1568;   // longest side of the copy sent to Claude
const AGENT_RATES = { input: 2, write: 2.5, read: 0.1, output: 10 };   // USD per 1M tokens, Sonnet 5.6

const agentState = {
  db: null,
  chats: [],      // [{ id, title, createdAt, updatedAt, system, messages, files, cards, cost }]
  chat: null,     // the open chat; null = a new one that has nothing sent yet
  memory: [],     // [{ id, text, createdAt }]
  pending: [],    // images attached but not sent: [{ name, blob, data }]
  busy: null,     // AbortController of the running reply
  busyChat: null,
  live: null,     // the element the running reply is written into
  liveText: ''
};
const agentUndos = new Map();   // card id -> composer as it was before Apply (this page session only)

/* ---------- storage (its own database, so the studio's stays as it is) ---------- */
function agentOpenDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('kie_studio_agent', 1);
    req.onupgradeneeded = e => {
      for (const name of ['chats', 'files', 'memory']) e.target.result.createObjectStore(name, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function agentStore(store, mode, fn) {
  if (!agentState.db) return Promise.resolve(undefined);
  return new Promise((resolve, reject) => {
    const tx = agentState.db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
  });
}

async function agentSaveChat(chat) {
  if (!agentState.chats.includes(chat)) return;   // deleted meanwhile
  chat.updatedAt = Date.now();
  try { await agentStore('chats', 'readwrite', s => s.put(chat)); }
  catch (err) { toast('The chat could not be saved: ' + (err?.message || err), 'warn'); }
}

/* ---------- the request ---------- */
async function agentRequest(chat, signal, onText) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal,
    headers: {
      'x-api-key': getAnthropicKey(),
      'anthropic-version': '2023-06-01',
      'anthropic-beta': 'server-side-fallback-2026-07-01,thinking-binding-controls-2026-08-01',
      'anthropic-dangerous-direct-browser-access': 'true',
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      model: ANTHROPIC_MODEL,
      max_tokens: 32000,
      stream: true,
      // after an app update the tool list can differ from the one an old chat was written with
      thinking: { type: 'adaptive', block_binding: { prefix_mismatch_behavior: 'drop_block' } },
      output_config: { effort: AGENT_EFFORT },
      fallbacks: 'default',
      cache_control: { type: 'ephemeral' },
      system: [{ type: 'text', text: chat.system, cache_control: { type: 'ephemeral' } }],
      tools: AGENT_TOOLS,
      messages: chat.messages
    })
  });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new Error(j.error?.message || `Anthropic API error (${res.status})`);
  }

  const reply = { content: [], stopReason: '', usage: {}, badInputs: new Set() };
  const partial = {};
  let finished = false;
  const addUsage = usage => {
    for (const [k, v] of Object.entries(usage || {})) if (typeof v === 'number') reply.usage[k] = v;
  };
  const handle = ev => {
    if (ev.type === 'error') throw new Error(ev.error?.message || 'Anthropic stream error');
    if (ev.type === 'message_start') addUsage(ev.message?.usage);
    else if (ev.type === 'content_block_start') reply.content[ev.index] = { ...ev.content_block };
    else if (ev.type === 'content_block_delta') {
      const block = reply.content[ev.index], d = ev.delta;
      if (d.type === 'text_delta') { block.text += d.text; onText(d.text); }
      else if (d.type === 'input_json_delta') partial[ev.index] = (partial[ev.index] || '') + d.partial_json;
      else if (d.type === 'thinking_delta') block.thinking = (block.thinking || '') + d.thinking;
      else if (d.type === 'signature_delta') block.signature = d.signature;
    } else if (ev.type === 'content_block_stop') {
      const block = reply.content[ev.index];
      if (block.type !== 'tool_use' || !partial[ev.index]) return;
      try { block.input = JSON.parse(partial[ev.index]); }
      catch { block.input = {}; reply.badInputs.add(block.id); }
    } else if (ev.type === 'message_delta') {
      reply.stopReason = ev.delta?.stop_reason || reply.stopReason;
      addUsage(ev.usage);
    } else if (ev.type === 'message_stop') finished = true;
  };

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    buffer += done ? '\n\n' : decoder.decode(value, { stream: true });
    const events = buffer.split(/\r?\n\r?\n/);
    buffer = events.pop();
    for (const event of events) {
      const data = event.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5)).join('');
      if (data.trim()) handle(JSON.parse(data));
    }
    if (done) break;
  }
  if (!finished) throw new Error('The connection dropped before the reply was complete.');
  reply.content = reply.content.filter(Boolean);
  return reply;
}

// what goes back to the API as this assistant turn
function agentEchoContent(content) {
  const cut = content.map(b => b.type).lastIndexOf('fallback');
  return content.filter((b, i) => !(i < cut && ['thinking', 'redacted_thinking', 'tool_use'].includes(b.type))
    && !(b.type === 'text' && !b.text));
}

function agentAddCost(chat, u) {
  chat.cost = (chat.cost || 0) + ((u.input_tokens || 0) * AGENT_RATES.input + (u.cache_creation_input_tokens || 0) * AGENT_RATES.write
    + (u.cache_read_input_tokens || 0) * AGENT_RATES.read + (u.output_tokens || 0) * AGENT_RATES.output) / 1e6;
}

/* ---------- tools ---------- */
async function agentRunTool(chat, block) {
  const input = block.input && typeof block.input === 'object' ? block.input : {};
  const chatImages = chat.files.map(f => f.n);
  const done = value => ({ type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(value) });
  const failed = value => ({ ...done(value), is_error: true });

  if (block.name === 'get_model_details') {
    const keys = Array.isArray(input.keys) ? input.keys.slice(0, 5) : [];
    if (!keys.length) return failed({ error: 'Give "keys" as a list of model keys.' });
    return done(keys.map(input.studio === 'video' ? agentVideoDetails : agentImageDetails));
  }
  if (block.name === 'get_studio_state') return done(agentStudioState());
  if (['load_skill', 'read_skill_file', 'save_skill'].includes(block.name)) return agentRunSkillTool(chat, block, input, done, failed);
  if (block.name === 'check_video') {
    const videos = agentVideos();
    const number = Math.max(1, Math.round(Number(input.number) || 1));
    if (!videos[number - 1]) return failed({ error: videos.length ? `There are only ${videos.length} finished videos.` : 'There is no finished video in the Video Studio yet.' });
    const { h, o } = videos[number - 1];
    let found = input.again === true ? null : resultChecks.get(resultKey(o));
    if (!found) {
      agentState.liveText = 'Watching the video…';
      agentPaintLive();
      found = await agentUnlessStopped(reviewResult(h, o, usage => agentAddCost(chat, usage)), agentState.busy.signal);
    }
    const problems = crewProblems(found.out, found.roles, false)
      .map(p => ({ who: p.name, kind: p.kind, problem: p.problem, fix: p.suggestion, setting: p.setting || undefined, value: p.value || undefined }));
    const made = new Date(h.createdAt).toLocaleString();
    chat.cards[block.id] = { note: `Crew checked the video from ${h.modelName}, ${made}: ${problems.length ? problems.length + ' problem(s)' : 'no problems found'}.` };
    return done({
      video: { number, of: videos.length, model_key: h.modelKey, model: h.modelName, made, prompt: h.prompt || '', options: h.options || {} },
      problems, not_checked: 'sound, speech and lip sync (still frames only)'
    });
  }
  if (block.name === 'propose_image_setup' || block.name === 'propose_video_setup') {
    const check = (block.name === 'propose_image_setup' ? agentCheckImage : agentCheckVideo)(input, chatImages);
    if (check.errors.length) return failed({ errors: check.errors, still_needed: check.todo });
    chat.cards[block.id] = { setup: check.setup, todo: check.todo, status: 'ready' };
    return done({ card: 'shown to the user', still_needed: check.todo });
  }
  if (block.name === 'save_memory') {
    const text = agentText(input.text).slice(0, 500);
    if (!text) return failed({ error: 'Give the fact in "text".' });
    const item = await agentAddMemory(text);
    chat.cards[block.id] = { note: 'Saved to memory: ' + text };
    return done({ saved: item.id });
  }
  if (block.name === 'delete_memory') {
    const item = agentState.memory.find(x => x.id === input.id);
    if (!item) return failed({ error: 'There is no memory with this id.' });
    await agentRemoveMemory(item.id);
    chat.cards[block.id] = { note: 'Removed from memory: ' + item.text };
    return done({ removed: item.id });
  }
  return failed({ error: 'Unknown tool.' });
}

/* ---------- memory ---------- */
async function agentAddMemory(text) {
  const item = { id: uid('mem'), text, createdAt: Date.now() };
  agentState.memory.push(item);
  await agentStore('memory', 'readwrite', s => s.put(item));
  return item;
}

async function agentRemoveMemory(id) {
  agentState.memory = agentState.memory.filter(x => x.id !== id);
  await agentStore('memory', 'readwrite', s => s.delete(id));
}

/* ---------- sending ---------- */
async function agentSend() {
  if (agentState.busy) return;
  const text = $('agentInput').value.trim();
  const images = agentState.pending;
  if (!text && !images.length) return;
  const command = !images.length && agentCommandIn(text);
  if (command) {
    $('agentInput').value = '';
    agentSlashClose();
    agentRenderChips();
    agentRunCommand(command);
    return;
  }
  if (!getAnthropicKey()) {
    toast('Save your Anthropic API key first.', 'err');
    openSettingsModal('anthropicKey');
    return;
  }

  // claimed before the first await, so a second tap cannot send twice
  const stop = new AbortController();
  agentState.busy = stop;
  agentState.pending = [];
  $('agentInput').value = '';
  agentSlashClose();
  await agentSkillState.ready;
  let chat = agentState.chat;
  if (!chat) {
    chat = {
      id: uid('chat'), title: text.slice(0, 48) || 'Image chat', createdAt: Date.now(), updatedAt: Date.now(),
      system: agentSystemPrompt(agentState.memory), skillsSeen: agentSkillCatalog(), messages: [], files: [], cards: {}, cost: 0
    };
    agentState.chats.unshift(chat);
    agentState.chat = chat;
  }
  agentState.busyChat = chat;
  agentState.live = document.createElement('div');
  agentState.live.className = 'agent-msg bot';
  agentState.liveText = '';
  const startLength = chat.messages.length, startFiles = chat.files.length, startSkills = chat.skillsSeen;
  let replied = false;

  try {
    const content = [];
    for (const img of images) {
      const n = chat.files.length + 1, fileId = uid('agentfile');
      await agentStore('files', 'readwrite', s => s.put({ id: fileId, blob: img.blob, name: img.name }));
      chat.files.push({ n, fileId, name: img.name, ...(agentState.db ? {} : { blob: img.blob }) });
      content.push({ type: 'text', text: `[Image #${n} attached: ${img.name}]` });
      content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img.data } });
    }
    // the system prompt keeps the list as it was when the chat began, so later changes are told here
    const catalog = agentSkillCatalog();
    if ((chat.skillsSeen || '') !== catalog) {
      content.push({ type: 'text', text: `[The skills list changed. Skills available now:\n${catalog || 'None.'}]` });
      chat.skillsSeen = catalog;
    }
    for (const skill of agentMentioned(text)) content.push({ type: 'text', text: agentSkillMessage(chat, skill) });
    const slash = text.match(/^\/([a-z0-9-]+)(?=\s|$)/i)?.[1];
    if (slash && !agentFindSkill(slash.toLowerCase())) toast(`There is no skill called /${slash}. It was sent as normal text.`, 'warn', 6000);
    content.push({ type: 'text', text: text || 'Look at the attached image.' });
    chat.messages.push({ role: 'user', content });
    await agentSaveChat(chat);
    agentRender();

    for (let round = 0; round < AGENT_MAX_ROUNDS; round++) {
      agentState.liveText = '';
      agentPaintLive();
      const reply = await agentRequest(chat, stop.signal, delta => { agentState.liveText += delta; agentPaintLive(); });
      agentAddCost(chat, reply.usage);
      if (reply.stopReason === 'refusal') throw new Error('Claude declined to answer this. Try wording it differently.');

      let blocks = agentEchoContent(reply.content);
      // a reply cut off by the length limit can hold half a tool call, which must not run
      if (reply.stopReason !== 'tool_use') blocks = blocks.filter(b => b.type !== 'tool_use');
      const calls = blocks.filter(b => b.type === 'tool_use');
      const results = [];
      for (const call of calls) {
        if (reply.badInputs.has(call.id)) {
          results.push({ type: 'tool_result', tool_use_id: call.id, content: 'The input was not valid JSON. Call the tool again.', is_error: true });
          continue;
        }
        try { results.push(await agentRunTool(chat, call)); }
        catch (err) { results.push({ type: 'tool_result', tool_use_id: call.id, content: String(err?.message || err), is_error: true }); }
      }
      stop.signal.throwIfAborted();
      if (!blocks.length) throw new Error('Claude returned an empty reply.');
      // the call and its result are stored together, so the history is never left half done
      chat.messages.push({ role: 'assistant', content: blocks });
      if (results.length) chat.messages.push({ role: 'user', content: results });
      replied = true;
      agentState.liveText = '';
      await agentSaveChat(chat);
      agentRender();
      if (reply.stopReason === 'max_tokens') toast('The reply was cut off at the length limit.', 'warn');
      if (!results.length) break;
    }
  } catch (err) {
    const stopped = err?.name === 'AbortError';
    if (!replied) {
      // nothing was answered: take the message back so it can be changed and sent again
      chat.messages.length = startLength;
      chat.files.length = startFiles;
      chat.skillsSeen = startSkills;
      if (agentState.chat === chat) {
        $('agentInput').value = text;
        agentState.pending = images;
      }
      if (!chat.messages.length) {
        agentState.chats = agentState.chats.filter(c => c !== chat);
        if (agentState.chat === chat) agentState.chat = null;
        await agentStore('chats', 'readwrite', s => s.delete(chat.id));
      } else await agentSaveChat(chat);
    }
    toast(stopped ? 'Stopped.' : 'Agent: ' + (err?.message || err), stopped ? 'warn' : 'err', 6000);
  } finally {
    agentState.busy = null;
    agentState.busyChat = null;
    agentState.live = null;
    agentRender();
  }
}

/* ---------- attaching images ---------- */
async function agentAttach(fileList) {
  for (const file of fileList) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { toast('Attach PNG, JPEG or WEBP images.', 'warn'); continue; }
    if (agentState.pending.length >= 6) { toast('At most 6 images in one message.', 'warn'); break; }
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, AGENT_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const g = canvas.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      agentState.pending.push({ name: file.name || 'pasted.png', blob: file, data: canvas.toDataURL('image/jpeg', 0.85).split(',')[1] });
    } catch (err) {
      toast(`${file.name}: could not be read (${err.message}).`, 'err');
    }
  }
  agentRenderPending();
}

function agentRenderPending() {
  const box = $('agentPending');
  box.hidden = !agentState.pending.length;
  box.replaceChildren(...agentState.pending.map(img => {
    const item = document.createElement('div');
    item.className = 'agent-thumb';
    item.innerHTML = `<img src="data:image/jpeg;base64,${img.data}" alt="${esc(img.name)}"><button type="button" aria-label="Remove">×</button>`;
    item.querySelector('button').onclick = () => {
      agentState.pending = agentState.pending.filter(x => x !== img);
      agentRenderPending();
    };
    return item;
  }));
}

/* ---------- drawing the conversation ---------- */
// the small part of Markdown that chat replies use; everything is escaped first
function agentMarkdown(text) {
  const inline = s => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  let html = '', list = '', code = null;
  const closeList = () => { if (list) html += `</${list}>`; list = ''; };
  for (const line of text.split('\n')) {
    if (line.trim().startsWith('```')) {
      closeList();
      if (code === null) code = [];
      else { html += `<pre>${esc(code.join('\n'))}</pre>`; code = null; }
      continue;
    }
    if (code !== null) { code.push(line); continue; }
    const item = line.match(/^\s*(?:([-*•])|\d+[.)])\s+(.*)$/);
    if (item) {
      const tag = item[1] ? 'ul' : 'ol';
      if (list !== tag) { closeList(); html += `<${tag}>`; list = tag; }
      html += `<li>${inline(item[2])}</li>`;
      continue;
    }
    closeList();
    const head = line.match(/^#{1,4}\s+(.*)$/);
    if (head) html += `<p><strong>${inline(head[1])}</strong></p>`;
    else if (line.trim()) html += `<p>${inline(line)}</p>`;
  }
  closeList();
  if (code !== null) html += `<pre>${esc(code.join('\n'))}</pre>`;
  return html;
}

function agentBubble(who, html) {
  const el = document.createElement('div');
  el.className = 'agent-msg ' + who;
  el.innerHTML = html;
  return el;
}

function agentCardElement(chat, id, card) {
  if (card.note) return agentBubble('note', esc(card.note));
  if (card.skill) return agentSkillCardElement(chat, card);
  const s = card.setup, isVideo = s.studio === 'video';
  const pills = [
    !isVideo && s.mode !== 'simple' ? (s.mode === 'character' ? 'Character Sheet' : 'Scene Frames') : '',
    ...Object.entries(s.options).map(([k, v]) => `${k}: ${v}`),
    ...(s.characters || []).map(name => 'Character: ' + name),
    ...(s.images || []).map(n => `Reference: image #${n}`),
    ...(s.attachments || []).map(a => `${a.slot}: image #${a.image}`),
    s.clearRefs && !s.images.length ? 'Removes old references' : ''
  ].filter(Boolean);
  const texts = [
    s.prompt,
    s.endPrompt ? 'End frame: ' + s.endPrompt : '',
    ...(s.shots || []).map((x, i) => `Shot ${i + 1} (${x.duration}s): ${x.prompt}`)
  ].filter(Boolean);

  const el = document.createElement('div');
  el.className = 'agent-card';
  el.innerHTML = `
    <div class="agent-card-title">${isVideo ? '🎬' : '🖼'} ${esc(s.modelName)}</div>
    ${pills.length ? `<div class="agent-card-pills">${pills.map(p => `<span class="pill">${esc(p)}</span>`).join('')}</div>` : ''}
    ${texts.length ? `<div class="agent-card-prompt">${texts.map(t => `<p>${esc(t)}</p>`).join('')}</div>` : ''}
    ${card.todo?.length ? `<div class="agent-card-todo">Still needed: ${card.todo.map(esc).join(' · ')}</div>` : ''}
    <div class="row">
      <button type="button" class="btn-primary btn-sm agent-apply">${card.status === 'applied' ? 'Apply again' : 'Apply'}</button>
      ${agentUndos.has(id) ? '<button type="button" class="btn-sm agent-undo">Undo</button>' : ''}
      ${card.status === 'applied' ? '<span class="pill ok">Applied</span>' : ''}
    </div>`;

  const applyBtn = el.querySelector('.agent-apply');
  applyBtn.onclick = async () => {
    applyBtn.disabled = true;
    try {
      const wanted = new Set([...(s.images || []), ...(s.attachments || []).map(a => a.image)]);
      const files = [];
      for (const f of chat.files.filter(x => wanted.has(x.n))) {
        const stored = f.blob ? f : await agentStore('files', 'readonly', st => st.get(f.fileId));
        if (!stored?.blob) throw new Error(`Image #${f.n} of this chat is not saved any more.`);
        files.push({ n: f.n, name: f.name, blob: stored.blob });
      }
      const before = await agentApply(s, files);
      if (!agentUndos.has(id)) agentUndos.set(id, before);   // Undo goes back to before the first Apply
      card.status = 'applied';
      await agentSaveChat(chat);
      agentRender();
      toast(`Filled into the ${isVideo ? 'Video' : 'Image'} Studio. Check it, then press Generate.`, 'ok');
      if (matchMedia('(max-width: 980px)').matches) agentClose();
    } catch (err) {
      applyBtn.disabled = false;
      toast('Apply: ' + err.message, 'err', 6000);
    }
  };
  const undoBtn = el.querySelector('.agent-undo');
  if (undoBtn) undoBtn.onclick = async () => {
    try {
      await agentUndo(agentUndos.get(id));
      agentUndos.delete(id);
      card.status = 'ready';
      await agentSaveChat(chat);
      agentRender();
      toast('The composer is back as it was before Apply.');
    } catch (err) { toast('Undo: ' + err.message, 'err'); }
  };
  return el;
}

function agentMessageElements(chat, message) {
  const blocks = message.content;
  if (message.role === 'user') {
    if (blocks[0]?.type === 'tool_result') return [];
    const images = blocks.filter(b => b.type === 'image').map(b => `<img src="data:${esc(b.source.media_type)};base64,${b.source.data}" alt="Attached image">`);
    const own = blocks.at(-1);   // the blocks before it belong to the images and skills
    const skills = blocks.slice(0, -1).map(b => b.text?.match(/^\[Skill \/([a-z0-9-]+) chosen/)?.[1]).filter(Boolean);
    const pills = skills.length ? `<div class="agent-card-pills">${skills.map(s => `<span class="pill acc">🧩 ${esc(s)}</span>`).join('')}</div>` : '';
    return [agentBubble('me', `${images.length ? `<div class="agent-msg-images">${images.join('')}</div>` : ''}<p>${esc(own.text).replace(/\n/g, '<br>')}</p>${pills}`)];
  }
  return blocks.flatMap(b => {
    if (b.type === 'text') return [agentBubble('bot', agentMarkdown(b.text))];
    if (b.type === 'tool_use' && chat.cards[b.id]) return [agentCardElement(chat, b.id, chat.cards[b.id])];
    return [];
  });
}

const agentNearBottom = () => { const log = $('agentLog'); return log.scrollHeight - log.scrollTop - log.clientHeight < 90; };
const agentToBottom = () => { $('agentLog').scrollTop = $('agentLog').scrollHeight; };

function agentPaintLive() {
  if (!agentState.live) return;
  const stick = agentNearBottom();
  agentState.live.innerHTML = agentState.liveText ? agentMarkdown(agentState.liveText) : '<p class="muted">Thinking…</p>';
  if (stick) agentToBottom();
}

function agentEmptyElement() {
  const el = document.createElement('div');
  el.className = 'agent-empty';
  el.innerHTML = `
    <p><strong>Ask which model to use, and how.</strong></p>
    <p class="muted">Tamil, Tanglish or English. I can fill the composer for you; you press Generate. Type / for skills.</p>
    ${getAnthropicKey() ? '' : '<button type="button" class="btn-soft btn-sm agent-key">Add your Anthropic API key</button>'}
    <div class="agent-ideas">
      <button type="button" class="btn-sm">Which model for an Instagram poster with text?</button>
      <button type="button" class="btn-sm">How do I keep the same character in many pictures?</button>
      <button type="button" class="btn-sm">Make a photo talk with my audio</button>
      <button type="button" class="btn-sm">Check my last video with the crew</button>
    </div>`;
  const key = el.querySelector('.agent-key');
  if (key) key.onclick = () => openSettingsModal('anthropicKey');
  el.querySelectorAll('.agent-ideas button').forEach(b => b.onclick = () => { $('agentInput').value = b.textContent; agentSend(); });
  return el;
}

function agentRender() {
  const chat = agentState.chat;
  const running = !!chat && chat === agentState.busyChat;
  $('agentTitle').textContent = chat ? chat.title : 'New chat';
  const parts = chat ? chat.messages.flatMap(m => agentMessageElements(chat, m)) : [];
  if (!parts.length && !running) parts.push(agentEmptyElement());
  if (running) parts.push(agentState.live);
  $('agentLog').replaceChildren(...parts);
  if (running) agentPaintLive();
  agentToBottom();
  agentRenderPending();
  agentRenderChips();
  $('agentSendBtn').hidden = running;
  $('agentSendBtn').disabled = !!agentState.busy;
  $('agentStopBtn').hidden = !running;
  $('agentCost').textContent = chat?.cost ? `≈ $${chat.cost < 0.01 ? chat.cost.toFixed(4) : chat.cost.toFixed(2)} this chat` : '';
  if (!$('agentChats').hidden) agentRenderChats();
}

/* ---------- chat list and memory ---------- */
function agentOpenChat(chat) {
  agentState.chat = chat;
  agentState.pending = [];
  $('agentInput').value = '';
  agentShowView('log');
  agentRender();
}

async function agentDeleteChat(chat) {
  if (!confirm(`Delete the chat "${chat.title}"?`)) return;
  if (agentState.busyChat === chat) agentState.busy.abort();
  agentState.chats = agentState.chats.filter(c => c !== chat);
  if (agentState.chat === chat) agentState.chat = null;
  await agentStore('chats', 'readwrite', s => s.delete(chat.id));
  for (const f of chat.files) await agentStore('files', 'readwrite', s => s.delete(f.fileId));
  agentRender();
}

function agentRenderChats() {
  const box = $('agentChats');
  const rows = [...agentState.chats].sort((a, b) => b.updatedAt - a.updatedAt).map(chat => {
    const row = document.createElement('div');
    row.className = 'agent-row' + (chat === agentState.chat ? ' on' : '');
    row.innerHTML = `
      <button type="button" class="agent-row-open"><span>${esc(chat.title)}</span><small class="muted">${esc(new Date(chat.updatedAt).toLocaleString())}</small></button>
      <button type="button" class="btn-xs agent-rename">Rename</button>
      <button type="button" class="btn-danger btn-xs agent-delete">Delete</button>`;
    row.querySelector('.agent-row-open').onclick = () => agentOpenChat(chat);
    row.querySelector('.agent-rename').onclick = async () => {
      const title = prompt('Chat name', chat.title)?.trim();
      if (!title) return;
      chat.title = title.slice(0, 80);
      await agentSaveChat(chat);
      agentRender();
    };
    row.querySelector('.agent-delete').onclick = () => agentDeleteChat(chat);
    return row;
  });
  if (!rows.length) rows.push(agentBubble('note', 'No saved chats yet.'));
  box.replaceChildren(...rows);
}

function agentRenderMemory() {
  const box = $('agentMemory');
  const note = agentBubble('note', 'What the agent remembers about you. Changes here are used from your next new chat.');
  const rows = agentState.memory.map(item => {
    const row = document.createElement('div');
    row.className = 'agent-row';
    row.innerHTML = `<textarea rows="2" aria-label="Memory">${esc(item.text)}</textarea><button type="button" class="btn-danger btn-xs">Delete</button>`;
    row.querySelector('textarea').onchange = async e => {
      const text = e.target.value.trim();
      if (!text) return;
      item.text = text.slice(0, 500);
      await agentStore('memory', 'readwrite', s => s.put(item));
      toast('Memory updated.', 'ok');
    };
    row.querySelector('button').onclick = async () => { await agentRemoveMemory(item.id); agentRenderMemory(); };
    return row;
  });
  const add = document.createElement('div');
  add.className = 'agent-row';
  add.innerHTML = '<textarea rows="2" placeholder="e.g. Reply in Tanglish. I mostly make Instagram posters."></textarea><button type="button" class="btn-soft btn-xs">Add</button>';
  add.querySelector('button').onclick = async () => {
    const text = add.querySelector('textarea').value.trim();
    if (!text) return;
    await agentAddMemory(text.slice(0, 500));
    agentRenderMemory();
  };
  box.replaceChildren(note, ...rows, add);
}

// 'log', 'chats', 'memory' or 'skills'
function agentShowView(view) {
  agentSlashClose();
  $('agentLog').hidden = view !== 'log';
  $('agentChats').hidden = view !== 'chats';
  $('agentMemory').hidden = view !== 'memory';
  $('agentSkills').hidden = view !== 'skills';
  $('agentCompose').hidden = view !== 'log';
  if (view === 'chats') agentRenderChats();
  if (view === 'memory') agentRenderMemory();
  if (view === 'skills') agentRenderSkills();
}

function agentOpen() {
  $('agentPanel').hidden = false;
  agentShowView('log');
  agentRender();
  $('agentInput').focus();
}

function agentClose() { $('agentPanel').hidden = true; }

function agentBindEvents() {
  const panel = $('agentPanel');
  $('agentOpenBtn').onclick = () => (panel.hidden ? agentOpen() : agentClose());
  $('agentCloseBtn').onclick = agentClose;
  $('agentListBtn').onclick = () => agentShowView($('agentChats').hidden ? 'chats' : 'log');
  $('agentMemoryBtn').onclick = () => agentShowView($('agentMemory').hidden ? 'memory' : 'log');
  $('agentNewBtn').onclick = () => { agentOpenChat(null); $('agentInput').focus(); };
  $('agentSkillsBtn').onclick = () => agentShowView($('agentSkills').hidden ? 'skills' : 'log');
  agentSlashBind();
  $('agentSendBtn').onclick = () => { agentSend(); $('agentInput').focus(); };
  $('agentStopBtn').onclick = () => agentState.busy?.abort();
  $('agentFiles').onchange = async e => {
    const picked = [...e.target.files];
    e.target.value = '';
    await agentAttach(picked);
  };

  // the studios' shortcuts must not fire from inside the chat: Ctrl+Enter there would start a paid generation
  panel.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.target === $('agentInput') && agentSlashKey(e)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') return agentClose();
    if (mod && e.key.toLowerCase() === 'k') return e.preventDefault();
    if (e.target !== $('agentInput') || e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    // on a phone Enter makes a new line and the Send button sends
    if (mod || (!e.shiftKey && !matchMedia('(pointer: coarse)').matches)) {
      e.preventDefault();
      agentSend();
    }
  });
  // pasted and dropped images belong to the chat, not to the studio behind it
  panel.addEventListener('paste', e => {
    e.stopPropagation();
    const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    agentAttach(files);
  });
  panel.addEventListener('dragover', e => e.preventDefault());
  panel.addEventListener('drop', e => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer?.files?.length && !$('agentCompose').hidden) agentAttach([...e.dataTransfer.files]);
  });
}

(async function agentInit() {
  agentBindEvents();
  agentSkillState.ready = agentLoadSkills();
  await agentSkillState.ready;
  try {
    agentState.db = await agentOpenDb();
    agentState.chats = (await agentStore('chats', 'readonly', s => s.getAll())).sort((a, b) => b.updatedAt - a.updatedAt);
    agentState.memory = (await agentStore('memory', 'readonly', s => s.getAll())).sort((a, b) => a.createdAt - b.createdAt);
    agentState.chat ||= agentState.chats[0] || null;
  } catch (err) {
    toast('Agent chats cannot be saved in this browser: ' + (err?.message || err), 'warn', 6000);
  }
  if (!$('agentPanel').hidden) agentRender();
})();
