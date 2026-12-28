'use strict';
/* =========================
   AGENT SKILLS ON SCREEN: the "/" menu, the chips under the box, the Skills view and the Save card
   ========================= */
const agentSlash = { items: [], index: 0, token: null };
const agentSkillUi = { draft: null, start: '' };

/* ---------- the "/" menu ---------- */
// the /word the cursor is in, when it starts the message or follows a space
function agentSlashToken() {
  const input = $('agentInput');
  const at = input.selectionStart;
  if (at !== input.selectionEnd) return null;
  const typed = input.value.slice(0, at).match(/(^|\s)\/([a-z0-9-]*)$/i);
  if (!typed) return null;
  return {
    start: at - typed[2].length - 1,
    end: at + input.value.slice(at).match(/^[a-z0-9-]*/i)[0].length,
    query: typed[2].toLowerCase()
  };
}

function agentSlashMatches(token) {
  const text = $('agentInput').value;
  const rest = (text.slice(0, token.start) + ' ' + text.slice(token.end)).trim();
  const used = new Set(agentMentioned(rest).map(s => s.name));
  const q = token.query;
  const rank = x => x.name.startsWith(q) ? 0 : x.name.includes(q) ? 1 : x.description.toLowerCase().includes(q) ? 2 : 3;
  const skills = agentSkillList().filter(s => !used.has(s.name)).map(s => ({ name: s.name, description: s.description }));
  // a command is a whole message of its own
  const commands = rest ? [] : AGENT_COMMANDS.map(c => ({ ...c, command: true }));
  return [...skills, ...commands].filter(x => rank(x) < 3).sort((a, b) => rank(a) - rank(b));
}

function agentSlashClose() {
  const menu = $('agentMenu');
  menu.hidden = true;
  menu.replaceChildren();
  $('agentInput').setAttribute('aria-expanded', 'false');
  $('agentInput').removeAttribute('aria-activedescendant');
  agentSlash.items = [];
}

function agentSlashMark() {
  const rows = [...$('agentMenu').children];
  rows.forEach((row, i) => row.setAttribute('aria-selected', String(i === agentSlash.index)));
  const row = rows[agentSlash.index];
  if (!row) return;
  $('agentInput').setAttribute('aria-activedescendant', row.id);
  row.scrollIntoView({ block: 'nearest' });
}

function agentSlashUpdate() {
  agentRenderChips();
  const token = agentSlashToken();
  const items = token ? agentSlashMatches(token) : [];
  if (!items.length) return agentSlashClose();
  Object.assign(agentSlash, { token, items, index: 0 });
  const menu = $('agentMenu');
  menu.replaceChildren(...items.map((item, i) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.id = 'agentOpt' + i;
    row.className = 'agent-opt';
    row.tabIndex = -1;
    row.setAttribute('role', 'option');
    row.innerHTML = `<strong>/${esc(item.name)}${item.command ? ' <span class="pill">command</span>' : ''}</strong><span class="agent-opt-desc">${esc(item.description)}</span>`;
    row.onclick = () => agentSlashPick(i);
    return row;
  }));
  menu.hidden = false;
  menu.scrollTop = 0;
  $('agentInput').setAttribute('aria-expanded', 'true');
  agentSlashMark();
}

function agentSlashPick(index) {
  const item = agentSlash.items[index], { start, end } = agentSlash.token;
  const input = $('agentInput');
  agentSlashClose();
  if (item.command) {
    input.value = '';
    agentRenderChips();
    agentRunCommand(item.name);
    return;
  }
  const after = input.value.slice(end);
  const word = '/' + item.name + (/^\s/.test(after) ? '' : ' ');
  input.value = input.value.slice(0, start) + word + after;
  const cursor = start + item.name.length + 2;
  input.focus();
  input.setSelectionRange(cursor, cursor);
  agentRenderChips();
}

// true when the key was for the menu
function agentSlashKey(e) {
  if ($('agentMenu').hidden || e.isComposing || e.keyCode === 229) return false;
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (step) {
    agentSlash.index = (agentSlash.index + step + agentSlash.items.length) % agentSlash.items.length;
    agentSlashMark();
  } else if ((e.key === 'Tab' && !e.shiftKey) || (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey)) {
    agentSlashPick(agentSlash.index);
  } else if (e.key === 'Escape') {
    agentSlashClose();
  } else return false;
  e.preventDefault();
  return true;
}

// the "/" button: for phones, where the slash sits behind the symbols keyboard
function agentSlashButton() {
  const input = $('agentInput');
  input.focus();
  if (!agentSlashToken()) {
    const before = input.value.slice(0, input.selectionStart);
    input.setRangeText((before && !/\s$/.test(before) ? ' ' : '') + '/', input.selectionStart, input.selectionEnd, 'end');
  }
  agentSlashUpdate();
}

function agentRenderChips() {
  const box = $('agentChips');
  const skills = agentMentioned($('agentInput').value);
  box.hidden = !skills.length;
  box.innerHTML = skills.map(s => `<span class="pill acc">🧩 ${esc(s.name)}</span>`).join('');
}

function agentRunCommand(name) {
  if (name === 'new') { agentOpenChat(null); $('agentInput').focus(); }
  else agentShowView(name);
}

function agentSlashBind() {
  const input = $('agentInput');
  input.addEventListener('input', agentSlashUpdate);
  input.addEventListener('click', agentSlashUpdate);
  input.addEventListener('keyup', e => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) agentSlashUpdate(); });
  input.addEventListener('blur', agentSlashClose);
  // a tap or a drag on the list must not take the cursor (and the phone keyboard) away from the text box
  $('agentMenu').onmousedown = e => e.preventDefault();
  $('agentSlashBtn').onpointerdown = e => e.preventDefault();
  $('agentSlashBtn').onclick = agentSlashButton;
}

/* ---------- the Skills view ---------- */
function agentEditSkill(skill, copy = false) {
  agentSkillUi.draft = {
    id: skill && !skill.builtin && !copy ? skill.id : null,
    name: skill ? skill.name + (copy ? '-copy' : '') : '',
    description: skill?.description || '',
    instructions: skill?.instructions || '',
    files: (skill?.files || []).map(f => ({ ...f }))
  };
  agentSkillUi.start = JSON.stringify(agentSkillUi.draft);
  agentRenderSkills();
}

async function agentSaveDraft() {
  const draft = agentSkillUi.draft;
  const { errors, skill } = agentCheckSkill(draft);
  if (!errors.length && agentSkillState.own.some(s => s.name === skill.name && s.id !== draft.id)) errors.push(`You already have a skill called "${skill.name}".`);
  if (errors.length) return toast(errors[0], 'err', 6000);
  try {
    await agentSaveSkill(skill, draft.id);
  } catch (err) {
    return toast('The skill could not be saved: ' + (err?.message || err), 'err', 6000);
  }
  agentSkillUi.draft = null;
  agentRenderSkills();
  toast(`Saved. Use it with /${skill.name}`, 'ok');
}

function agentSkillEditor() {
  const draft = agentSkillUi.draft;
  const form = document.createElement('div');
  form.className = 'agent-skill-form';
  form.innerHTML = `
    <label class="field"><span>Name (you type /name)</span><input type="text" data-field="name" maxlength="64" autocapitalize="none" spellcheck="false" placeholder="product-poster"></label>
    <label class="field"><span>Description: when should the agent use it?</span><textarea data-field="description" rows="3" placeholder="Use when the user wants a poster for a product."></textarea></label>
    <label class="field"><span>Instructions</span><textarea data-field="instructions" rows="12" placeholder="Steps and rules the agent follows."></textarea></label>
    <div class="agent-skill-files"></div>
    <button type="button" class="btn-sm agent-file-add">+ Add a text file</button>
    <div class="row">
      <button type="button" class="btn-primary btn-sm agent-skill-save">Save</button>
      <button type="button" class="btn-sm agent-skill-cancel">Cancel</button>
    </div>`;
  for (const el of form.querySelectorAll('[data-field]')) {
    el.value = draft[el.dataset.field];
    el.oninput = () => { draft[el.dataset.field] = el.value; };
  }
  form.querySelector('.agent-skill-files').replaceChildren(...draft.files.map((file, i) => {
    const box = document.createElement('div');
    box.className = 'agent-skill-file';
    box.innerHTML = `
      <div class="row-between">
        <input type="text" aria-label="File name" placeholder="examples.md" spellcheck="false" autocapitalize="none">
        <button type="button" class="btn-danger btn-xs">Remove</button>
      </div>
      <textarea rows="6" aria-label="File text"></textarea>`;
    const name = box.querySelector('input'), text = box.querySelector('textarea');
    name.value = file.name;
    text.value = file.text;
    name.oninput = () => { file.name = name.value; };
    text.oninput = () => { file.text = text.value; };
    box.querySelector('button').onclick = () => { draft.files.splice(i, 1); agentRenderSkills(); };
    return box;
  }));
  form.querySelector('.agent-file-add').onclick = () => { draft.files.push({ name: '', text: '' }); agentRenderSkills(); };
  form.querySelector('.agent-skill-save').onclick = agentSaveDraft;
  form.querySelector('.agent-skill-cancel').onclick = () => {
    if (JSON.stringify(draft) !== agentSkillUi.start && !confirm('Leave without saving?')) return;
    agentSkillUi.draft = null;
    agentRenderSkills();
  };
  return form;
}

function agentSkillRow(skill) {
  const row = document.createElement('div');
  row.className = 'agent-skill' + (skill.off ? ' off' : '');
  row.dataset.skill = skill.name;
  row.innerHTML = `
    <label class="agent-skill-head">
      <input type="checkbox" aria-label="Use ${esc(skill.name)}" ${skill.off ? '' : 'checked'}>
      <strong>/${esc(skill.name)}</strong>
      ${skill.builtin ? '<span class="pill">Ready-made</span>' : ''}
      ${skill.files.length ? `<span class="pill">${skill.files.length} file(s)</span>` : ''}
    </label>
    <div class="muted agent-skill-desc">${esc(skill.description)}</div>
    <div class="row">
      <button type="button" class="btn-xs agent-skill-edit">${skill.builtin ? 'Copy and edit' : 'Edit'}</button>
      <button type="button" class="btn-xs agent-skill-download">Download .zip</button>
      ${skill.builtin ? '' : '<button type="button" class="btn-danger btn-xs agent-skill-delete">Delete</button>'}
    </div>`;
  row.querySelector('input').onchange = async e => {
    await agentSetSkillOff(skill, !e.target.checked);
    agentRenderSkills();
  };
  row.querySelector('.agent-skill-edit').onclick = () => agentEditSkill(skill, skill.builtin);
  row.querySelector('.agent-skill-download').onclick = () => agentDownloadSkill(skill);
  const remove = row.querySelector('.agent-skill-delete');
  if (remove) remove.onclick = async () => {
    if (!confirm(`Delete the skill "${skill.name}"?`)) return;
    await agentDeleteSkill(skill.id);
    agentRenderSkills();
  };
  return row;
}

function agentRenderSkills() {
  const box = $('agentSkills');
  if (agentSkillUi.draft) {
    const top = box.scrollTop;
    box.replaceChildren(agentSkillEditor());
    box.scrollTop = top;
    return;
  }
  const tools = document.createElement('div');
  tools.className = 'row';
  tools.innerHTML = `
    <button type="button" class="btn-soft btn-sm agent-skill-new">+ New skill</button>
    <label class="btn-xs agent-attach">⬆ Upload SKILL.md / .zip<input type="file" multiple hidden></label>`;
  tools.querySelector('.agent-skill-new').onclick = () => agentEditSkill(null);
  tools.querySelector('input').onchange = async e => {
    const picked = [...e.target.files];
    e.target.value = '';
    await agentUploadSkills(picked);
    agentRenderSkills();
  };
  const note = agentBubble('note', 'Type /name in the chat to use a skill. The agent also picks one by itself from the description. Unticked skills are not used.');
  box.replaceChildren(note, tools, ...agentAllSkills().map(agentSkillRow));
}

/* ---------- a skill the agent wrote, waiting for Save ---------- */
function agentSkillCardElement(chat, card) {
  const skill = card.skill;
  const old = agentSkillState.own.find(s => s.name === skill.name);
  const saved = old && agentSameSkill(old, skill);
  const el = document.createElement('div');
  el.className = 'agent-card';
  el.innerHTML = `
    <div class="agent-card-title">🧩 Skill: /${esc(skill.name)}</div>
    <div class="muted">${esc(skill.description)}</div>
    <div class="agent-card-prompt"><p>${esc(skill.instructions)}</p></div>
    ${skill.files.length ? `<div class="agent-card-pills">${skill.files.map(f => `<span class="pill">${esc(f.name)}</span>`).join('')}</div>` : ''}
    <div class="row">
      ${saved ? '<span class="pill ok">Saved</span>' : `<button type="button" class="btn-primary btn-sm agent-skill-keep">${old ? 'Replace /' + esc(skill.name) : 'Save'}</button>`}
    </div>`;
  const keep = el.querySelector('.agent-skill-keep');
  if (keep) keep.onclick = async () => {
    keep.disabled = true;
    try {
      await agentSaveSkill(skill);
      agentRender();
      toast(`Saved. Use it with /${skill.name}`, 'ok');
    } catch (err) {
      keep.disabled = false;
      toast('The skill could not be saved: ' + (err?.message || err), 'err', 6000);
    }
  };
  return el;
}
