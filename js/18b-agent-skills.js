'use strict';
/* =========================
   AGENT SKILLS: the library (its own database), SKILL.md and .zip files, backup, and what Claude is told.
   A skill is text only: nothing in it is ever run.
   ========================= */
const AGENT_SKILL_LIMITS = { name: 64, description: 1024, instructions: 30000, files: 20, file: 50000, zip: 5 * 1024 * 1024 };
const AGENT_SKILL_TEXT = /\.(md|markdown|txt|json|csv|tsv|ya?ml|xml|srt)$/i;
const AGENT_COMMANDS = [
  { name: 'new', description: 'Start a new chat' },
  { name: 'chats', description: 'Saved chats' },
  { name: 'memory', description: 'What the agent remembers about you' },
  { name: 'skills', description: 'Add, edit and switch skills on or off' }
];
const AGENT_SKILLS_OFF = 'agent_skills_off';   // ready-made skills that are switched off

const agentSkillState = { db: null, own: [], ready: null };

/* ---------- storage ---------- */
function agentSkillOpenDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('kie_studio_skills', 1);
    req.onupgradeneeded = e => { e.target.result.createObjectStore('skills', { keyPath: 'id' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function agentSkillStore(mode, fn) {
  if (!agentSkillState.db) return Promise.resolve(undefined);
  return new Promise((resolve, reject) => {
    const tx = agentSkillState.db.transaction('skills', mode);
    const req = fn(tx.objectStore('skills'));
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
  });
}

async function agentLoadSkills() {
  try {
    agentSkillState.db = await agentSkillOpenDb();
    agentSkillState.own = await agentSkillStore('readonly', s => s.getAll());
  } catch (err) {
    toast('Skills cannot be saved in this browser: ' + (err?.message || err), 'warn', 6000);
  }
}

/* ---------- the list ---------- */
function agentBuiltinOff() {
  const list = readStored(AGENT_SKILLS_OFF);
  return new Set(Array.isArray(list) ? list : []);
}

// the user's own skills, then the ready-made ones
function agentAllSkills() {
  const off = agentBuiltinOff();
  const own = [...agentSkillState.own].sort((a, b) => a.name.localeCompare(b.name));
  const ready = AGENT_BUILTIN_SKILLS.filter(b => !own.some(s => s.name === b.name))
    .map(b => ({ ...b, builtin: true, off: off.has(b.name) }));
  return [...own, ...ready];
}

const agentSkillList = () => agentAllSkills().filter(s => !s.off);
const agentFindSkill = name => agentSkillList().find(s => s.name === name);

// the skills named as /name anywhere in a message, in the order they appear
function agentMentioned(text) {
  const names = [...text.matchAll(/(?:^|\s)\/([a-z0-9][a-z0-9-]*)(?=$|\s|[.,;:!?)\]])/gi)].map(m => m[1].toLowerCase());
  return [...new Set(names)].map(agentFindSkill).filter(Boolean);
}

const agentCommandIn = text => text.match(/^\/(new|chats|memory|skills)$/i)?.[1].toLowerCase() || '';

async function agentSetSkillOff(skill, off) {
  if (skill.builtin) {
    const list = agentBuiltinOff();
    if (off) list.add(skill.name); else list.delete(skill.name);
    try { localStorage.setItem(AGENT_SKILLS_OFF, JSON.stringify([...list])); } catch {}
    return;
  }
  const own = agentSkillState.own.find(s => s.id === skill.id);
  if (!own) return;
  own.off = off;
  await agentSkillStore('readwrite', s => s.put(own));
}

/* ---------- checking and saving ---------- */
const agentSkillName = raw => String(raw ?? '').toLowerCase().trim()
  .replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-')
  .slice(0, AGENT_SKILL_LIMITS.name).replace(/^-|-$/g, '');

const agentFilePath = raw => String(raw ?? '').replace(/\\/g, '/').split('/')
  .map(part => part.trim()).filter(part => part && part !== '.' && part !== '..').join('/').slice(0, 120);

// the skill as it would be stored, and what stops it
function agentCheckSkill(raw) {
  const errors = [], L = AGENT_SKILL_LIMITS;
  const skill = {
    name: agentSkillName(raw?.name),
    description: String(raw?.description ?? '').trim(),
    instructions: String(raw?.instructions ?? '').replace(/\r\n?/g, '\n').trim(),
    files: (Array.isArray(raw?.files) ? raw.files : [])
      .map(f => ({ name: agentFilePath(f?.name), text: String(f?.text ?? '').replace(/\r\n?/g, '\n') }))
  };
  if (!skill.name) errors.push('The skill needs a name made of English letters, numbers and dashes.');
  else if (AGENT_COMMANDS.some(c => c.name === skill.name)) errors.push(`"${skill.name}" is a chat command. Use another name.`);
  else if (AGENT_BUILTIN_SKILLS.some(b => b.name === skill.name)) errors.push(`"${skill.name}" is a ready-made skill. Use another name.`);
  if (!skill.description) errors.push('The skill needs a description.');
  if (skill.description.length > L.description) errors.push(`The description is longer than ${L.description} characters.`);
  if (!skill.instructions) errors.push('The skill needs instructions.');
  if (skill.instructions.length > L.instructions) errors.push(`The instructions are longer than ${L.instructions} characters.`);
  if (skill.files.length > L.files) errors.push(`A skill can have at most ${L.files} files.`);
  if (skill.files.some(f => !f.name)) errors.push('Every file needs a name.');
  if (new Set(skill.files.map(f => f.name)).size !== skill.files.length) errors.push('Two files have the same name.');
  const big = skill.files.find(f => f.text.length > L.file);
  if (big) errors.push(`${big.name} is longer than ${L.file} characters.`);
  return { errors, skill };
}

const agentSameSkill = (a, b) => a.description === b.description && a.instructions === b.instructions
  && JSON.stringify(a.files) === JSON.stringify(b.files);

// `id` = the skill being edited (it may get a new name); without it, a skill with this name is replaced
async function agentSaveSkill(skill, id) {
  const old = agentSkillState.own.find(s => (id ? s.id === id : s.name === skill.name));
  const record = {
    id: old?.id || uid('skill'), ...skill, off: old ? !!old.off : !!skill.off,
    createdAt: old?.createdAt || Date.now(), updatedAt: Date.now()
  };
  await agentSkillStore('readwrite', s => s.put(record));
  agentSkillState.own = [...agentSkillState.own.filter(s => s.id !== record.id), record];
  return record;
}

async function agentDeleteSkill(id) {
  await agentSkillStore('readwrite', s => s.delete(id));
  agentSkillState.own = agentSkillState.own.filter(s => s.id !== id);
}

/* ---------- SKILL.md ---------- */
function agentParseSkillMd(source, fallbackName) {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const head = text.match(/^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
  const meta = {};
  const lines = head ? head[1].split('\n') : [];
  for (let i = 0; i < lines.length; i++) {
    const pair = lines[i].match(/^([A-Za-z_-]+):[ \t]*(.*)$/);
    if (!pair) continue;
    const more = [];
    while (i + 1 < lines.length && /^([ \t]|$)/.test(lines[i + 1])) more.push(lines[++i].trim());
    let value = pair[2].trim();
    value = /^[>|][+-]?$/.test(value) ? more.join(value[0] === '|' ? '\n' : ' ') : [value, ...more].join(' ');
    value = value.trim();
    if (/^"[\s\S]*"$/.test(value)) {
      try { value = JSON.parse(value); } catch { value = value.slice(1, -1); }
    } else if (/^'[\s\S]*'$/.test(value)) value = value.slice(1, -1).replace(/''/g, "'");
    meta[pair[1].toLowerCase()] = value;
  }
  const body = (head ? text.slice(head[0].length) : text).trim();
  const firstLine = body.split('\n').map(l => l.replace(/^#+\s*/, '').trim()).find(Boolean) || '';
  return { name: meta.name || fallbackName, description: meta.description || firstLine.slice(0, 200), instructions: body };
}

const agentSkillMd = skill => `---\nname: ${skill.name}\ndescription: ${JSON.stringify(skill.description)}\n---\n\n${skill.instructions}\n`;

function agentDownloadSkill(skill) {
  const enc = new TextEncoder();
  const files = [{ name: 'SKILL.md', text: agentSkillMd(skill) }, ...skill.files]
    .map(f => ({ name: `${skill.name}/${f.name}`, data: enc.encode(f.text) }));
  triggerDownloadBlob(buildZipBlob(files), skill.name + '.zip');
}

/* ---------- reading .zip ---------- */
async function agentInflate(data, limit, format = 'deflate-raw') {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream(format)).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { await reader.cancel(); throw new Error('A file in the .zip is too large.'); }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

// the files inside, each read only when asked for
function agentZipEntries(buffer) {
  const view = new DataView(buffer), bytes = new Uint8Array(buffer);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('This is not a .zip file.');
  const entries = [];
  const decoder = new TextDecoder();
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('This .zip file is damaged.');
    const method = view.getUint16(at + 10, true), packed = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength)).replace(/\\/g, '/');
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (name.endsWith('/') || name.split('/').some(part => part.startsWith('.') || part === '__MACOSX')) continue;
    entries.push({
      name,
      read: async (limit = AGENT_SKILL_LIMITS.file * 4) => {
        const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
        const data = bytes.subarray(start, start + packed);
        if (method !== 0 && method !== 8) throw new Error('This .zip uses a compression the app cannot read.');
        if (method === 0 && data.length > limit) throw new Error('A file in the .zip is too large.');
        return decoder.decode(method === 0 ? data : await agentInflate(data, limit));
      }
    });
  }
  return entries;
}

/* ---------- uploading ---------- */
// one SKILL.md, or a .zip / .skill holding one or more skill folders
async function agentSkillsFromFile(file) {
  if (file.size > AGENT_SKILL_LIMITS.zip) throw new Error('The file is larger than 5 MB.');
  const buffer = await file.arrayBuffer();
  const zip = buffer.byteLength > 4 && new DataView(buffer).getUint32(0, true) === 0x04034b50;
  if (!zip) {
    if (!/\.(md|markdown|txt)$/i.test(file.name)) throw new Error('Choose a SKILL.md, .zip or .skill file.');
    const base = file.name.replace(/\.[^.]+$/, '');
    const text = new TextDecoder().decode(buffer);
    const parsed = agentParseSkillMd(text, /^skill$/i.test(base) ? '' : base);
    return { skills: [{ ...parsed, files: [] }], skipped: [] };
  }

  const entries = agentZipEntries(buffer);
  const isSkill = e => e.name.split('/').at(-1).toLowerCase() === 'skill.md';
  const roots = entries.filter(isSkill).map(e => e.name.slice(0, -'skill.md'.length)).sort((a, b) => b.length - a.length);
  if (!roots.length) throw new Error('There is no SKILL.md in this .zip.');
  const skills = [], skipped = [];
  for (const root of roots) {
    // a file belongs to the deepest skill folder around it
    const mine = entries.filter(e => roots.find(r => e.name.startsWith(r)) === root);
    const fallback = root.split('/').filter(Boolean).at(-1) || file.name.replace(/\.[^.]+$/, '');
    const parsed = agentParseSkillMd(await mine.find(isSkill).read(), fallback);
    const files = [];
    for (const e of mine.filter(x => !isSkill(x))) {
      const name = e.name.slice(root.length);
      if (!AGENT_SKILL_TEXT.test(name)) skipped.push(name);
      else if (files.length >= AGENT_SKILL_LIMITS.files) skipped.push(name);
      else files.push({ name, text: await e.read() });
    }
    skills.push({ ...parsed, files });
  }
  return { skills, skipped };
}

// saves what can be saved; a skill with the same name is replaced only if the user agrees
async function agentImportSkills(list, from) {
  const added = [], problems = [];
  for (const raw of list || []) {
    const { errors, skill } = agentCheckSkill(raw);
    if (errors.length) { problems.push(`${raw?.name || 'skill'}: ${errors[0]}`); continue; }
    const old = agentSkillState.own.find(s => s.name === skill.name);
    if (old && agentSameSkill(old, skill)) continue;
    if (old && !confirm(`The skill "${skill.name}" is already here. Replace it with the one from ${from}?`)) continue;
    await agentSaveSkill({ ...skill, off: !!raw.off });
    added.push(skill.name);
  }
  return { added, problems };
}

async function agentUploadSkills(fileList) {
  await agentSkillState.ready;
  for (const file of fileList) {
    try {
      const { skills, skipped } = await agentSkillsFromFile(file);
      const { added, problems } = await agentImportSkills(skills, file.name);
      if (added.length) toast('Skill added: ' + added.join(', '), 'ok');
      if (skipped.length) toast(`Left out (only text files are used; scripts cannot run here): ${skipped.slice(0, 6).join(', ')}${skipped.length > 6 ? ` and ${skipped.length - 6} more` : ''}`, 'warn', 9000);
      for (const problem of problems) toast(problem, 'err', 7000);
    } catch (err) {
      toast(`${file.name}: ${err?.message || err}`, 'err', 7000);
    }
  }
}

/* ---------- what Claude gets ---------- */
const agentSkillCatalog = () => agentSkillList()
  .map(s => `- ${s.name}: ${s.description.replace(/\s+/g, ' ').slice(0, 500)}`).join('\n');

// changes when the skill's text does, so an edited skill is sent again
const agentSkillRef = s => `skill-ref ${s.name}@${s.updatedAt || 0}.${s.instructions.length}`;

const agentSkillFileNote = s => s.files.length
  ? `\n\nFiles of this skill (read one with read_skill_file when the instructions need it): ${s.files.map(f => f.name).join(', ')}` : '';

// the block that goes with a message naming /skill
function agentSkillMessage(chat, skill) {
  const head = `[Skill /${skill.name} chosen by the user for this message]`;
  const ref = agentSkillRef(skill);
  // the backslash is the escaped quote after the id, so one id cannot match the start of a longer one
  if (JSON.stringify(chat.messages).includes(ref + '\\')) return `${head}\nFollow it; its text is earlier in this chat.`;
  return `${head}\n<skill name="${skill.name}" id="${ref}">\n${skill.instructions}${agentSkillFileNote(skill)}\n</skill>\nFollow this skill for this message.`;
}

// load_skill, read_skill_file and save_skill
function agentRunSkillTool(chat, block, input, done, failed) {
  if (block.name === 'save_skill') {
    const old = agentSkillState.own.find(s => s.name === agentSkillName(input.name));
    const { errors, skill } = agentCheckSkill({ ...input, files: input.files === undefined ? old?.files : input.files });
    if (errors.length) return failed({ errors });
    chat.cards[block.id] = { skill };
    return done({ card: 'shown to the user', saved: 'only when the user presses Save', replaces_existing: !!old });
  }
  const skill = agentFindSkill(agentSkillName(input.name));
  if (!skill) return failed({ error: 'There is no skill with this name.', skills: agentSkillList().map(s => s.name) });
  if (block.name === 'load_skill') {
    chat.cards[block.id] = { note: 'Using the skill: ' + skill.name };
    return done({ skill: skill.name, id: agentSkillRef(skill), instructions: skill.instructions, files: skill.files.map(f => f.name) });
  }
  const wanted = agentFilePath(input.file);
  const file = skill.files.find(f => f.name === wanted) || skill.files.find(f => f.name.split('/').at(-1) === wanted.split('/').at(-1));
  return file ? done({ skill: skill.name, file: file.name, text: file.text })
    : failed({ error: 'This skill has no such file.', files: skill.files.map(f => f.name) });
}
