'use strict';
/* =========================
   GEMINI OMNI: voices and characters made once on Kie (free), then picked for a video
   ========================= */
const OMNI_PRESETS = {
  achernar: 'female, soft, high pitch', achird: 'male, friendly, mid pitch', algenib: 'male, raspy, low pitch',
  algieba: 'male, easygoing, mid-low pitch', alnilam: 'male, steady, mid-low pitch', aoede: 'female, brisk, mid pitch',
  autonoe: 'female, bright, mid pitch', callirrhoe: 'female, easygoing, mid pitch', charon: 'male, intellectual, low pitch',
  despina: 'female, smooth, mid pitch', enceladus: 'male, breathy, low pitch', erinome: 'female, clear, mid pitch',
  fenrir: 'male, lively, younger pitch', gacrux: 'female, mature, mid pitch', iapetus: 'male, clear, mid-low pitch',
  kore: 'female, capable, mid pitch', laomedeia: 'female, cheerful, mid-high pitch', leda: 'female, young, mid-high pitch',
  orus: 'male, steady, mid-low pitch', puck: 'male, cheerful, mid pitch', pulcherrima: 'genderless, forward, mid-high pitch',
  rasalgethi: 'male, intellectual, mid pitch', sadachbia: 'male, vivid, low pitch', sadaltager: 'male, knowledgeable, mid pitch',
  schedar: 'male, smooth, mid-low pitch', sulafat: 'female, warm, mid pitch', umbriel: 'male, smooth, low pitch',
  vindemiatrix: 'female, gentle, mid pitch', zephyr: 'female, bright, mid-high pitch', zubenelgenubi: 'male, casual, mid-low pitch'
};
const OMNI_KEYS = { voices: 'kie_omni_voices', characters: 'kie_omni_characters' };

function omniList(kind) {
  try {
    const list = JSON.parse(localStorage.getItem(OMNI_KEYS[kind]));
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}
function saveOmniList(kind, list) {
  try { localStorage.setItem(OMNI_KEYS[kind], JSON.stringify(list)); }
  catch { toast('This browser does not allow saving the list. Copy the ID before you close the page.', 'warn', 8000); }
}

// what is ticked for a model
const omniPicked = (key = vidState.modelKey) => (vidState.omniByModel[key] ||= { voices: [], characters: [] });

// the ticks as the model engine reads them (anything deleted meanwhile is left out)
function omniForRequest(key = vidState.modelKey) {
  const picked = omniPicked(key);
  const voices = omniList('voices'), characters = omniList('characters');
  return {
    voices: picked.voices.filter(id => voices.some(v => v.id === id)),
    characters: picked.characters.map(id => characters.find(c => c.id === id)).filter(Boolean).map(c => ({ id: c.id, slots: c.slots || 1 }))
  };
}

function renderOmniBlock() {
  const m = getVidModel();
  const cfg = m.omni;
  $('vidOmniBlock').hidden = !cfg;
  if (!cfg) return;
  const picked = omniPicked(m.key);
  const fill = (kind, row, box, max) => {
    $(row).hidden = !max;
    if (!max) return;
    const list = omniList(kind);
    picked[kind] = picked[kind].filter(id => list.some(x => x.id === id));   // a removed one must not keep a place
    $(box).replaceChildren(...list.map(item => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'omni-chip' + (picked[kind].includes(item.id) ? ' on' : '');
      chip.title = item.id;
      chip.innerHTML = `${kind === 'characters' ? '<img alt="">' : '<span>🎙</span>'}<span>${esc(item.name)}</span>`;
      if (kind === 'characters') lazyImage(chip.querySelector('img'), item.blobId, item.url);
      chip.onclick = () => {
        const i = picked[kind].indexOf(item.id);
        if (i >= 0) picked[kind].splice(i, 1);
        else if (picked[kind].length >= max) return toast(`This model takes at most ${max}.`, 'warn');
        else picked[kind].push(item.id);
        renderOmniBlock();
        validateVidLive();
      };
      return chip;
    }));
    if (!list.length) $(box).innerHTML = `<span class="muted">None yet.</span>`;
    $(row).querySelector('.omni-count').textContent = `${picked[kind].length}/${max}`;
  };
  fill('voices', 'omniVoiceRow', 'omniVoiceChips', cfg.voices);
  fill('characters', 'omniCharRow', 'omniCharChips', cfg.characters);
}

/* --- create & manage --- */
function openOmniModal() {
  if (!getKey()) {
    toast('Save your Kie.ai API key first.', 'err');
    openSettingsModal('key');
    return;
  }
  renderOmniManage();
  $('omniModal').hidden = false;
}

function renderOmniManage() {
  const voices = omniList('voices'), characters = omniList('characters');
  const ticked = new Set([...$('omniCharVoices').querySelectorAll('input:checked')].map(x => x.value));
  $('omniCharVoices').innerHTML = voices.length
    ? voices.map(v => `<label class="omni-check"><input type="checkbox" value="${esc(v.id)}" ${ticked.has(v.id) ? 'checked' : ''}> ${esc(v.name)}</label>`).join('')
    : '<span class="muted">Create a voice first if you want one.</span>';

  const rows = [...voices.map(v => ['voices', v]), ...characters.map(c => ['characters', c])].map(([kind, item]) => {
    const row = document.createElement('div');
    row.className = 'omni-item';
    row.innerHTML = `
      ${kind === 'characters' ? '<img alt="">' : '<span class="omni-icon">🎙</span>'}
      <div class="omni-item-info">
        <strong>${esc(item.name)}</strong>
        <span class="muted mono">${esc(item.id)}</span>
      </div>
      <button type="button" class="btn-xs omni-copy">Copy ID</button>
      <button type="button" class="btn-danger btn-xs omni-del">Remove</button>`;
    if (kind === 'characters') lazyImage(row.querySelector('img'), item.blobId, item.url);
    row.querySelector('.omni-copy').onclick = async () => {
      try { await navigator.clipboard.writeText(item.id); toast('ID copied.', 'ok'); } catch {}
    };
    row.querySelector('.omni-del').onclick = () => {
      if (!confirm(`Remove "${item.name}" from this device? Its ID will be gone from this list.`)) return;
      saveOmniList(kind, omniList(kind).filter(x => x.id !== item.id));
      renderOmniManage();
      renderOmniBlock();
      validateVidLive();
    };
    return row;
  });
  $('omniItems').replaceChildren(...rows);
  if (!rows.length) $('omniItems').innerHTML = '<span class="muted">Nothing saved on this device yet.</span>';
}

async function withBusyButton(button, run) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Creating…';
  try {
    await run();
  } catch (err) {
    toast(err.message, 'err', 7000);
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

// makes a voice on Kie and remembers it (used by the dialog and by an agent plan)
async function omniAddVoice({ name, preset, description, dialogue }) {
  const made = await api('https://api.kie.ai/api/v1/omni/audio/create', {
    audio_id: preset,
    name,
    ...(description ? { voice_description: description } : {}),
    ...(dialogue ? { example_dialogue: dialogue } : {})
  });
  if (!made?.audioId) throw new Error('Kie.ai did not return a voice ID.');
  saveOmniList('voices', [{ id: made.audioId, name, preset, createdAt: Date.now() }, ...omniList('voices')]);
  renderOmniManage();
  renderOmniBlock();
}

async function createOmniVoice() {
  const preset = $('omniPreset').value;
  const name = $('omniVoiceName').value.trim();
  const description = $('omniVoiceDesc').value.trim();
  const dialogue = $('omniVoiceLine').value.trim();
  if (!name) return toast('Give the voice a name.', 'err');
  await withBusyButton($('omniVoiceCreate'), async () => {
    await omniAddVoice({ name, preset, description, dialogue });
    $('omniVoiceName').value = $('omniVoiceDesc').value = $('omniVoiceLine').value = '';
    toast(`Voice "${name}" created.`, 'ok');
  });
}

// makes a character on Kie from a portrait and an optional full-body photo, and remembers it
async function omniAddCharacter({ name, description, portrait, body, audioIds }) {
  for (const file of [portrait, body].filter(Boolean)) {
    const problem = fileProblem(file, JPG_PNG_WEBP, 20);
    if (problem) throw new Error(`${file.name}: ${problem}.`);
  }
  const images = [await uploadBlobToKie(portrait, portrait.name, 'studio')];
  if (body) images.push(await uploadBlobToKie(body, body.name, 'studio'));
  const made = await api('https://api.kie.ai/api/v1/omni/character/create', {
    character_name: name,
    descriptions: description,
    image_urls: images,
    ...(audioIds.length ? { audio_ids: audioIds } : {})
  });
  if (!made?.characterId) throw new Error('Kie.ai did not return a character ID.');
  const blobId = await saveBlob(portrait, 'image', { label: name });
  // a character made with a body photo takes two image places in a video
  saveOmniList('characters', [{ id: made.characterId, name, desc: description, blobId, url: made.imageUrl || images[0], slots: images.length, createdAt: Date.now() }, ...omniList('characters')]);
  renderOmniManage();
  renderOmniBlock();
  await updateStorageStats();
}

async function createOmniCharacter() {
  const name = $('omniCharName').value.trim();
  const description = $('omniCharDesc').value.trim();
  const portrait = $('omniPortrait').files[0], body = $('omniBody').files[0];
  if (!name) return toast('Give the character a name.', 'err');
  if (!description) return toast('Describe the character (looks, clothes, manner).', 'err');
  if (!portrait) return toast('Choose a portrait photo.', 'err');
  const audioIds = [...$('omniCharVoices').querySelectorAll('input:checked')].map(x => x.value);
  await withBusyButton($('omniCharCreate'), async () => {
    await omniAddCharacter({ name, description, portrait, body, audioIds });
    $('omniCharName').value = $('omniCharDesc').value = $('omniPortrait').value = $('omniBody').value = '';
    $('omniCharVoices').replaceChildren();   // the next character starts with no voice ticked
    renderOmniManage();
    toast(`Character "${name}" created.`, 'ok');
  });
}

function bindOmniEvents() {
  $('omniPreset').innerHTML = Object.entries(OMNI_PRESETS).map(([id, about]) => `<option value="${id}">${id} — ${about}</option>`).join('');
  $('omniOpenBtn').onclick = openOmniModal;
  $('omniCloseBtn').onclick = () => { $('omniModal').hidden = true; };
  $('omniModal').onclick = e => { if (e.target === $('omniModal')) $('omniModal').hidden = true; };
  $('omniVoiceCreate').onclick = createOmniVoice;
  $('omniCharCreate').onclick = createOmniCharacter;
}
