'use strict';
/* =========================
   FILM, the tab: the film and its library, episodes, scenes, shots, and the tension map.
   Fields write straight into the open records. filmRender draws everything new and runs when another
   film, episode or tab is opened; while something is typed only filmPaint runs, which changes numbers,
   hints, clips and the map, so the cursor stays where it is.
   ========================= */
const FILM_VIEW_KEY = 'kie_film_view';
// where the user is, kept for the next visit. `mapScene`: the scene whose own map is shown
const filmView = { film: '', tab: 'story', episode: '', scene: '', mapScene: '', setup: false, board: false, wall: false, cuts: false, sounds: false };
let filmReady = false;       // the database was read
let filmParts = {};          // elements that filmPaint changes
let filmPainting = 0;

const filmShown = () => !$('filmWorkspace').hidden;
const filmScene = () => filmState.episode?.scenes.find(s => s.id === filmView.scene);
const filmTitle = film => film.title.trim() || 'Untitled film';
const filmName = item => item.name.trim() || 'No name';
const filmPlural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const filmSay = text => { $('filmSay').textContent = text; };   // for screen readers

function filmRemember() {
  Object.assign(filmView, { film: filmState.film?.id || '', episode: filmState.episode?.id || '' });
  try { localStorage.setItem(FILM_VIEW_KEY, JSON.stringify(filmView)); } catch {}
}

/* ---------- small parts ---------- */
function filmBox(className, ...children) {
  const el = sheetText('div', className, '');
  el.append(...children.filter(Boolean));
  return el;
}
function filmFold(className, title, ...children) {
  const el = document.createElement('details');
  el.className = 'film-fold ' + className;
  el.append(sheetText('summary', '', title), ...children);
  return el;
}
const filmSet = (el, text) => { if (el.textContent !== text) el.textContent = text; };

// A labelled field that writes into owner[key]; `rec` is the record to save then.
function filmField(label, owner, key, rec, { area = false, options = null, list = '', type = 'text', wide = false, placeholder = '', read = v => v, show = v => v, after = null } = {}) {
  const box = sheetText('label', 'film-field' + (wide ? ' wide' : ''), '');
  const input = document.createElement(area ? 'textarea' : options ? 'select' : 'input');
  if (options) input.append(...options.map(([value, text]) => new Option(text, value)));
  else {
    if (area) input.rows = 2;
    else input.type = type;
    if (list) input.setAttribute('list', list);
    input.placeholder = placeholder;
    input.autocomplete = 'off';
  }
  input.value = show(owner[key]);
  if (options && input.selectedIndex < 0) input.selectedIndex = 0;   // what was chosen is gone
  input.addEventListener(options ? 'change' : 'input', () => {
    owner[key] = read(input.value);
    filmTouch(rec);
    after?.(input);
  });
  box.append(sheetText('span', 'film-label', label), input);
  return box;
}

// Puts the elements of a list into its order. Those that stay are moved, not made again, so the
// cursor and the pictures in them stay too.
function filmSync(box, items, make) {
  const have = new Map([...box.children].map(el => [el.dataset.id, el]));
  for (const [id, el] of have) if (!items.some(x => x.id === id)) { dropLazy(el); el.remove(); }
  items.forEach((item, i) => {
    let el = have.get(item.id);
    const place = box.children[i] || null;
    if (el && el === place) return;
    if (!el) {
      el = make(item);
      el.dataset.id = item.id;
      box.insertBefore(el, place);
    } else if (box.moveBefore) box.moveBefore(el, place);
    else {
      const at = document.activeElement;
      box.insertBefore(el, place);
      if (el.contains(at)) at.focus();
    }
  });
}

// Pictures of an outfit, a view, a prop, or the start frame of a shot (`multi` false).
function filmPictures(label, rec, get, set, multi = true) {
  const box = filmBox('film-pics'), thumbs = sheetText('span', 'sheet-thumbs', '');
  const change = items => { set(items); filmTouch(rec); draw(); };
  const add = item => { if (!get().some(x => itemKey(x) === itemKey(item))) change(multi ? [...get(), item] : [item]); };
  const draw = () => {
    dropLazy(thumbs);
    thumbs.replaceChildren(...get().map(item => {
      const thumb = sheetText('span', 'sheet-thumb', ''), img = document.createElement('img');
      img.alt = item.name || 'picture';
      lazyImage(img, item.blobId, item.remoteUrl);
      const x = sheetButton('sheet-thumb-x', '×', () => change(get().filter(other => other !== item)));
      x.title = 'Remove';
      x.setAttribute('aria-label', 'Remove this picture');
      thumb.append(img, x);
      return thumb;
    }));
  };
  const upload = sheetText('label', 'btn-xs sheet-upload', '+ Photo'), input = document.createElement('input');
  Object.assign(input, { type: 'file', accept: 'image/png,image/jpeg,image/webp', multiple: multi, hidden: true });
  input.onchange = () => {
    const files = [...input.files];
    input.value = '';
    whileUploading(async () => {
      for (const file of files) {
        const item = await makeUploadItem(file, 'image').catch(err => { toast(err.message, 'err'); });
        if (item) add(item);
      }
    });
  };
  upload.append(input);
  draw();
  box.redraw = draw;   // for a picture that arrives from the Image Studio (31)
  box.append(sheetText('span', 'film-label', label), thumbs, upload, sheetButton('btn-soft btn-xs', 'From Studio', () => openAssetPicker(null, 'image', { label, multi, add })));
  return box;
}

/* ---------- the whole tab ---------- */
function filmShow() {
  if (!filmReady) return;
  filmRender();
  filmSettle();
}
// the saved characters were read again
function filmDataRead() {
  if (filmReady && filmShown()) filmPaintCast();
  if (filmReady) filmSettle();
}

function filmRender() {
  if (!filmReady || !filmShown()) return;   // drawn when the tab is opened
  const { film, episode } = filmState, body = $('filmBody'), top = $('filmWorkspace').scrollTop;
  if (!episode?.scenes.some(s => s.id === filmView.scene)) filmView.scene = '';
  if (!episode?.scenes.some(s => s.id === filmView.mapScene)) filmView.mapScene = '';
  filmRemember();
  $('filmChars').replaceChildren(...state.chars.map(c => new Option(c.name)));
  const picker = $('filmPicker');
  picker.replaceChildren(...[...filmState.titles].map(([id, title]) => new Option(title.trim() || 'Untitled film', id)));
  if (film) picker.value = film.id;
  picker.hidden = !film;
  $('filmDeleteBtn').hidden = !film;
  $('filmFolderBtn').hidden = !folderSupported() || !folderState.handle;

  dropLazy(body);
  filmParts = {};
  if (!film) {
    body.replaceChildren(filmBox('film-empty',
      sheetText('div', 'film-empty-title', 'No film yet'),
      sheetText('div', 'muted', 'A film holds its people, places and things once, and one or more episodes with scenes and shots that use them. It can be a reel of 30 seconds, a story in several reels, an episode or a whole movie.'),
      sheetButton('btn-primary', '+ New film', filmMake)));
  } else body.replaceChildren(filmSetup(film), filmTabs(film), filmView.tab === 'library' ? filmLibrary(film) : filmView.tab === 'room' ? filmStoryRoom(film) : episode ? filmEpisodeView(film, episode) : filmEpisodeList(film));
  filmPaint();
  $('filmWorkspace').scrollTop = top;
}

function filmSetup(film) {
  const box = filmFold('film-setup', '');
  const pairs = list => list.map(x => [x, x]);
  box.open = filmView.setup;
  box.ontoggle = () => { filmView.setup = box.open; filmRemember(); };
  const kind = filmField('What it is', film, 'kind', film, {
    options: [['single', 'One film'], ['series', 'Several episodes or reels']],
    after: input => {
      if (film.kind === 'single' && film.episodeIds.length > 1) {
        film.kind = input.value = 'series';
        return toast(`This film has ${film.episodeIds.length} episodes. Delete the others first, or keep it a series.`, 'warn', 6000);
      }
      filmGoEpisode(filmState.episode?.id || film.episodeIds[0]);
    }
  });
  const title = filmField('Title', film, 'title', film, { placeholder: 'Missed call', after: () => filmState.titles.set(film.id, film.title) });
  box.append(filmBox('film-fields',
    title, kind,
    filmField('Speech', film, 'speech', film, { options: FILM_SPEECH }),
    filmField('Spoken language', film, 'language', film, { list: 'filmLanguages' }),
    filmField('Aspect ratio', film, 'aspect', film, { options: pairs(FILM_ASPECTS) }),
    filmField('Resolution', film, 'resolution', film, { options: pairs(FILM_RESOLUTIONS) }),
    filmField('Pictures', film, 'medium', film, { options: [['photo', 'Photographed'], ['drawn', 'Drawn (anime, cartoon)']] }),
    filmField('The story in one or two sentences', film, 'logline', film, { area: true, wide: true, placeholder: 'A nurse gets a call from the phone of her mother, who died a year ago.' }),
    filmField('Look: light, colours, texture. It goes into every picture and clip', film, 'look', film, { area: true, wide: true, placeholder: 'Night, one warm lamp, deep shadows, muted greens, handheld camera, fine grain.' })));
  filmParts.setup = box.firstChild;
  filmParts.title = title.querySelector('input');
  return box;
}

function filmTabs(film) {
  const bar = filmBox('sheet-switch film-tabs');
  for (const [id, text] of [['room', 'Story'], ['story', film.kind === 'series' ? 'Episodes' : 'Scenes and shots'], ['library', 'Library: people, places, things']]) {
    const b = sheetButton(filmView.tab === id ? 'on' : '', text, () => { filmView.tab = id; filmRender(); });
    b.setAttribute('aria-pressed', filmView.tab === id);
    bar.append(b);
  }
  return bar;
}

/* ---- new, open, delete ---- */
async function filmMake() {
  await filmSave();
  filmOpening++;   // an opening that is still reading must not take its place
  const film = filmNew(), episode = filmNewEpisode(film.id), first = !filmState.titles.size;
  film.episodeIds = [episode.id];
  Object.assign(filmState, { film, episode, sums: new Map([[episode.id, filmSum(episode)]]), titles: new Map([[film.id, ''], ...filmState.titles]) });
  filmState.dirty.add(film).add(episode);
  Object.assign(filmView, { tab: 'story', scene: '', mapScene: '', setup: true });
  filmFolderList(null);
  filmRender();
  filmParts.title.focus();
  await filmSave();
  if (first) {   // a film is worth asking for; the answer stands in Settings
    await navigator.storage?.persist?.().catch(() => {});
    await updateStorageStats();
  }
}

async function filmGo(id, episodeId = '', view = {}) {
  await filmOpen(id, episodeId);
  Object.assign(filmState.copy, { at: 0, missing: [], problem: '' });
  Object.assign(filmView, { scene: '', mapScene: '', ...view });
  filmRender();
  filmCopyOutdated();
  filmSettle();
}
async function filmGoEpisode(id) {
  await filmOpen(filmState.film.id, id);
  Object.assign(filmView, { tab: 'story', scene: '', mapScene: '' });
  filmRender();
}

async function filmDeleteOpen() {
  const film = filmState.film, n = film.episodeIds.length;
  const answer = await filmDelete([film.id, ...film.episodeIds], `Delete the film “${filmTitle(film)}”${n > 1 ? ` with its ${n} episodes` : ''}?`);
  if (!answer) return;
  let kept = 0;
  if (folderState.ready) {
    const copies = filmCopiesOf(await filmCopies().catch(() => []), film.id);
    if (answer === 'files') for (const c of copies) await removeFolderFile('films/' + c.name);
    else kept = copies.length;
  }
  await filmReadTitles();
  await filmGo([...filmState.titles.keys()][0] || '');
  toast(`Deleted “${filmTitle(film)}”.${kept ? ' Its copy in the save folder stays; “Open from the folder” brings it back.' : ''}`, 'ok', 6000);
}

// the films in the save folder; `films` null closes the list
function filmFolderList(films) {
  const box = $('filmFolderList');
  box.hidden = !films;
  if (!films) return box.replaceChildren();
  box.replaceChildren(
    sheetText('b', '', films.length ? 'Films in the save folder' : 'There is no film in the save folder.'),
    ...films.map(data => filmBox('film-row',
      filmBox('film-row-text', sheetText('b', '', filmTitle(filmWhole(data.film))),
        sheetText('span', 'muted', `${filmPlural(data.episodes.length, 'episode')} · saved ${new Date(data.savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`)),
      sheetButton('btn-soft btn-sm', 'Open', () => filmOpenFolder(data)))),
    sheetButton('btn-sm', 'Close', () => filmFolderList(null)));
}

async function filmShowFolder() {
  if (!folderState.ready) await allowFolder();   // needs this tap
  if (!folderState.ready) return;
  try { filmFolderList(await filmInFolder()); }
  catch (e) { toast('The films in the folder could not be read: ' + e.message, 'err', 6000); }
}

async function filmOpenFolder(data) {
  try {
    const done = await filmTakeIn(data, 'the folder');
    const missing = done === 'kept' ? 0 : await filmTakeInFiles(data);
    filmFolderList(null);
    await filmGo(data.film.id);
    toast({
      new: 'The film was opened from the folder.', replaced: 'The film was replaced by the one from the folder.',
      same: 'This film is here already, and it is the same.', kept: 'The film in this browser was kept.'
    }[done] + (missing ? ` ${filmPlural(missing, 'file')} of it ${missing === 1 ? 'is' : 'are'} not in the folder.` : ''), missing ? 'warn' : 'ok', 6000);
  } catch (e) { toast('This film could not be opened: ' + e.message, 'err', 8000); }
}

/* ---------- library ---------- */
function filmLibrary(film) {
  const box = filmBox('film-library');
  for (const shelf of [
    { kind: 'cast', title: 'People', list: film.cast, card: filmCastCard, add: 'Name of the person', names: 'filmChars', make: filmAddCast,
      note: 'Each one is a saved character, so the Image Studio uses the same photos. Type a saved name to use that character.' },
    { kind: 'place', title: 'Places', list: film.places, card: filmPlaceCard, add: 'Name of the place', make: name => filmNewPlace(name),
      note: 'One place can be seen from several sides and in several lights. Each of these is a view with pictures of its own.' },
    { kind: 'prop', title: 'Things', list: film.props, card: filmPropCard, add: 'Name of the thing', make: name => filmNewProp(name),
      note: 'Things that must look the same whenever they are seen: a phone, a letter, a car.' },
    { kind: 'theme', title: 'Music themes', list: film.themes, card: filmThemeCard, add: 'Name of the theme', make: name => filmNewSound(name),
      note: 'Two or three themes for the whole film, for a person or an idea, sound like one film. Each is made once and used in every episode.' }
  ]) {
    const grid = filmBox('film-cards'), name = document.createElement('input');
    const draw = () => filmSync(grid, shelf.list, item => filmCard(shelf, item, draw));
    Object.assign(name, { type: 'text', placeholder: shelf.add, autocomplete: 'off' });
    name.setAttribute('aria-label', shelf.add);
    if (shelf.names) name.setAttribute('list', shelf.names);
    const add = async () => {
      const item = name.value.trim() && await shelf.make(name.value.trim());
      if (!item) return name.focus();
      name.value = '';
      shelf.list.push(item);
      filmTouch(film);
      draw();
      filmPaintCast();
    };
    name.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    draw();
    const pictures = shelf.kind === 'theme' ? [] : filmPictureList(film, shelf.kind);
    box.append(filmBox('film-shelf', sheetText('h3', 'film-h', shelf.title), sheetText('div', 'muted', shelf.note), ...pictures, grid,
      filmBox('film-add', name, sheetButton('btn-soft btn-sm', '+ Add', add))));
  }
  filmParts.library = box;
  filmPaintCast();
  return box;
}

function filmCard(shelf, item, draw) {
  const film = filmState.film;
  const name = filmField('Name', item, 'name', film), x = sheetButton('btn-ghost btn-xs sheet-del', '×', async () => {
    const used = await filmCountUses(shelf.kind, item.id);
    if (!confirm(`Remove “${filmName(item)}” from the film?${used ? ` It is used in ${filmPlural(used, { place: 'scene', theme: 'music cue' }[shelf.kind] || 'shot')}.` : ''}${shelf.kind === 'cast' ? '\n\nThe saved character stays.' : ''}`)) return;
    shelf.list.splice(shelf.list.indexOf(item), 1);
    filmTouch(film);
    draw();
  });
  x.title = 'Remove from the film';
  x.setAttribute('aria-label', 'Remove from the film');
  return filmBox('film-card', filmBox('film-card-head', name, x), ...shelf.card(item, film));
}

async function filmCountUses(kind, id) {
  let used = 0;
  for (const one of filmState.film.episodeIds) {
    const episode = one === filmState.episode?.id ? filmState.episode : await filmLoadEpisode(one);
    if (episode) used += filmUses(episode, kind, id);
  }
  return used;
}

/* ---- people ---- */
// after characters came or went: the Image Studio shows them too
async function filmShowChars() {
  await renderCharManagePanel({ keepText: true });
  await renderSceneCharPicker();
  await updateStorageStats();
}
async function filmSaveChars(list) {
  for (const ch of list) {
    await dbPut('characters', ch);
    state.chars.unshift(ch);
  }
  if (list.length) await filmShowChars();
}
// the saved character with this name, or a new one
async function filmCharNamed(name) {
  const same = state.chars.find(c => c.name.trim().toLowerCase() === name.toLowerCase());
  if (same) return same;
  const ch = { id: uid('char'), name, desc: '', refs: [], createdAt: Date.now() };
  await filmSaveChars([ch]);
  return ch;
}
async function filmAddCast(name) {
  const { film } = filmState;
  try {
    const ch = await filmCharNamed(name);
    if (film.cast.some(m => m.charId === ch.id)) return void toast(`${ch.name} is in this film already.`, 'warn');
    return filmNewCast(ch.name, ch.id);
  } catch (e) { toast('The character could not be saved: ' + e.message, 'err'); }
}

function filmCastCard(member, film) {
  const outfits = filmBox('film-subs');
  const draw = () => filmSync(outfits, member.outfits.slice(1), outfit => filmSub(outfit, member.outfits, 'outfit', draw,
    filmField('What they wear, or how they look then', outfit, 'desc', film, { area: true, placeholder: 'A dark red silk saree with a gold border, jasmine in the hair.' }),
    filmVoicePicker('Own voice then (another age)', film, () => outfit.voice, voice => { outfit.voice = voice; }, { none: 'Same as usual', more: false }),
    filmPictures('Pictures', film, () => outfit.refs, items => { outfit.refs = items; })));
  draw();
  const saved = filmBox('film-char');
  saved.dataset.member = member.id;
  return [
    filmField('Who they are in the story', member, 'desc', film, { area: true, placeholder: 'A nurse. Lives alone since her mother died, and tells nobody how lonely it is.' }),
    filmBox('film-fields',
      filmField('How they sound', member, 'sound', film, { placeholder: 'Low, tired, Chennai Tamil' }),
      filmField('Other names in the script', member, 'aka', film, { placeholder: 'MEENA, மீனா, Akka' })),
    filmBox('film-cast-voice', filmVoicePicker('Voice for the lines', film, () => member.voice, voice => { member.voice = voice; }), filmHearButton(member)),
    saved,
    sheetText('span', 'film-label', 'Outfits'),
    sheetText('div', 'muted', '“Usual” is the saved character with its photos and notes.'),
    outfits,
    sheetButton('btn-soft btn-xs film-more', '+ Outfit', () => {
      member.outfits.push(filmNewOutfit());
      filmTouch(film);
      draw();
      outfits.lastChild.querySelector('input').focus();
    })
  ];
}

// an outfit or a view: a smaller card inside a card
function filmSub(item, list, kind, draw, ...fields) {
  const film = filmState.film;
  const x = sheetButton('btn-ghost btn-xs sheet-del', '×', async () => {
    const used = await filmCountUses(kind, item.id);
    if ((used || item.refs.length) && !confirm(`Remove the ${kind} “${filmName(item)}”?${used ? ` It is used in ${filmPlural(used, kind === 'outfit' ? 'scene' : 'shot')}.` : ''}`)) return;
    list.splice(list.indexOf(item), 1);
    filmTouch(film);
    draw();
  });
  x.setAttribute('aria-label', 'Remove this ' + kind);
  return filmBox('film-sub', filmBox('film-card-head', filmField('Name', item, 'name', film, { placeholder: kind === 'outfit' ? 'Wedding' : 'Wide, night' }), x), ...fields);
}

// the saved character on the card of each person: it can change in the Image Studio
function filmPaintCast() {
  for (const box of filmParts.library?.querySelectorAll('.film-char') || []) {
    const member = filmState.film.cast.find(m => m.id === box.dataset.member);
    const ch = state.chars.find(c => c.id === member?.charId);
    if (!member || !ch && !state.dataRead) continue;
    dropLazy(box);
    if (!ch) {
      box.replaceChildren(sheetText('div', 'film-warn', 'The saved character is gone.'), sheetButton('btn-soft btn-xs', `Save ${filmName(member)} again`, async () => {
        member.charId = (await filmCharNamed(filmName(member))).id;
        filmTouch(filmState.film);
        filmPaintCast();
      }));
      continue;
    }
    const thumbs = sheetText('span', 'sheet-thumbs', '');
    thumbs.append(...ch.refs.slice(0, 4).map((ref, i) => {
      const thumb = sheetText('span', 'sheet-thumb', ''), img = document.createElement('img');
      img.alt = `${ch.name}, picture ${i + 1}`;
      lazyImage(img, ref.blobId, ref.remoteUrl);
      thumb.append(img);
      return thumb;
    }));
    box.replaceChildren(thumbs,
      sheetText('span', 'film-char-notes', charNotes(ch) || 'No notes about the looks yet.'),
      sheetButton('btn-xs', ch.refs.length ? 'Open in Character Sheet' : 'Add photos in Character Sheet', () => {
        setActiveStudio('image');
        state.activeCharId = ch.id;
        setCharMany(false);
        setMode('character');
      }));
  }
}

/* ---- places and things ---- */
function filmPlaceCard(place, film) {
  const views = filmBox('film-subs');
  const draw = () => filmSync(views, place.views, view => filmSub(view, place.views, 'view', draw,
    filmField('Seen from', view, 'side', film, { options: FILM_SIDES }),
    filmField('Light', view, 'light', film, { placeholder: 'night, one lamp' }),
    filmPictures('Pictures', film, () => view.refs, items => { view.refs = items; })));
  draw();
  return [
    filmField('What it is like', place, 'desc', film, { area: true, placeholder: 'A small living room in an old flat in Chennai, green walls, too many cushions.' }),
    filmField('Where the fixed things are, as seen in the wide view', place, 'layout', film, { area: true, placeholder: 'Door on the right wall, barred window beside it, photo on the left wall, sofa in the middle.' }),
    sheetText('span', 'film-label', 'Views'),
    views,
    sheetButton('btn-soft btn-xs film-more', '+ View', () => {
      const side = FILM_SIDES.find(([id]) => !place.views.some(v => v.side === id)) || FILM_SIDES[0];
      place.views.push(filmNewView('', side[0]));
      filmTouch(film);
      draw();
      views.lastChild.querySelector('input').focus();
    }),
    filmToneBox(place, film)
  ];
}
const filmPropCard = (prop, film) => [
  filmField('What it looks like', prop, 'desc', film, { area: true, placeholder: 'An old black phone with a cracked corner.' }),
  filmPictures('Pictures', film, () => prop.refs, items => { prop.refs = items; })
];

/* ---------- episodes ---------- */
function filmEpisodeList(film) {
  const rows = filmBox('film-rows');
  const draw = () => {
    filmSync(rows, film.episodeIds.map(id => ({ id })), ({ id }) => filmBox('film-row',
      filmBox('film-row-text', sheetText('b', '', ''), sheetText('span', 'muted', '')),
      filmBox('film-row-tools',
        sheetButton('btn-primary btn-sm', 'Open', () => filmGoEpisode(id)),
        sheetButton('btn-sm', '↑', () => move(id, -1)), sheetButton('btn-sm', '↓', () => move(id, 1)),
        sheetButton('btn-sm', 'Copy', () => copy(id)), sheetButton('btn-danger btn-sm', 'Delete', () => remove(id)))));
    [...rows.children].forEach((row, i) => {
      const sum = filmState.sums.get(row.dataset.id), [up, down] = row.querySelectorAll('.film-row-tools button:nth-child(n+2):nth-child(-n+3)');
      filmSet(row.querySelector('b'), `${i + 1}. ${sum.title.trim() || 'No title'}`);
      filmSet(row.querySelector('span'), `${filmClock(sum.seconds)}${sum.targetSeconds ? ` of ${filmClock(sum.targetSeconds)}` : ''} · ${filmPlural(sum.scenes, 'scene')} · ${filmPlural(sum.shots, 'shot')}`);
      up.disabled = !i;
      down.disabled = i === film.episodeIds.length - 1;
      up.setAttribute('aria-label', 'Move episode up');
      down.setAttribute('aria-label', 'Move episode down');
    });
    const all = [...filmState.sums.values()];
    filmSet(total, `${filmPlural(all.length, 'episode')} · ${filmClock(all.reduce((n, s) => n + s.seconds, 0))} in all`);
  };
  const move = (id, step) => {
    const list = film.episodeIds, at = list.indexOf(id);
    [list[at], list[at + step]] = [list[at + step], list[at]];
    filmTouch(film);
    draw();
    filmSay(`Episode moved to place ${at + step + 1}`);
  };
  const put = async (episode, at) => {
    film.episodeIds.splice(at, 0, episode.id);
    filmState.sums.set(episode.id, filmSum(episode));
    filmState.dirty.add(film).add(episode);
    return filmSave();
  };
  const copy = async id => {
    const episode = await filmLoadEpisode(id);
    if (!episode) return;
    if (await put(filmCopyEpisode(episode, `${episode.title.trim() || 'No title'} (copy)`), film.episodeIds.indexOf(id) + 1)) draw();
  };
  const remove = async id => {
    const title = filmState.sums.get(id).title.trim() || 'No title';
    if (!await filmDelete([id], `Delete the episode “${title}”?`, () => {
      film.episodeIds = film.episodeIds.filter(x => x !== id);
      filmState.dirty.add(film);
    })) return;
    filmState.sums.delete(id);
    draw();
  };
  const total = sheetText('div', 'muted', '');
  draw();
  return filmBox('film-episodes', rows, filmBox('film-add', sheetButton('btn-soft btn-sm', '+ Episode', async () => {
    const episode = filmNewEpisode(film.id, `Part ${film.episodeIds.length + 1}`);
    if (await put(episode, film.episodeIds.length)) filmGoEpisode(episode.id);
  }), sheetButton('btn-sm film-package-film', 'Edit package of the film', () => filmPackOpen()), total));
}

function filmEpisodeView(film, episode) {
  const series = film.kind === 'series', box = filmBox('film-episode');
  if (series) {
    box.append(sheetButton('btn-sm film-back', '← All episodes', () => filmGoEpisode('')),
      filmBox('film-fields',
        filmField('Title of the episode', episode, 'title', episode, { placeholder: 'The call' }),
        filmField('This episode in one or two sentences', episode, 'logline', episode, { area: true, wide: true })));
  }
  const target = filmField('Planned length', episode, 'targetSeconds', episode, {
    placeholder: '1:30', read: filmParseClock, show: v => v ? filmClock(v) : '', after: () => {}
  });
  target.querySelector('input').onchange = e => { e.target.value = episode.targetSeconds ? filmClock(episode.targetSeconds) : ''; };
  const text = filmField('The script of this episode', episode.script, 'text', episode, { area: true, wide: true, placeholder: 'Paste or write the script here, in any language. Claude can split it into scenes and shots, or you do it by hand below.' });
  const script = filmFold('film-script', 'Script', text, ...filmScriptTools(episode));
  script.open = !episode.scenes.length;

  const map = filmBox('film-map'), scenes = filmBox('film-scenes');
  Object.assign(filmParts, {
    total: sheetText('b', 'film-total', ''), map, scenes, mapNote: sheetText('span', 'film-readout muted', ''), legend: filmBox('film-legend muted'),
    mapBack: sheetButton('btn-xs', 'Whole episode', () => { filmView.mapScene = ''; filmRemember(); filmPaint(); }),
    mapList: filmFold('film-maplist', 'The map as a list'), hints: filmFold('film-hintlist', ''),
    scriptBox: text.querySelector('textarea'), outline: filmBox('film-outline'), next: filmBox('film-add film-next'), advice: filmBox('film-outline film-advice'),
    board: filmClipBoard(film, episode), sounds: filmSoundFold(film, episode), wall: filmWallFold(film)
  });
  for (const fold of [filmParts.mapList, filmParts.hints]) fold.ontoggle = () => filmPaint();   // filled only while it is open
  filmWidths?.disconnect();
  filmWidths?.observe(map);
  if (film.story?.ledger.length) filmFindScenes(film);   // for the bars: a line can open in another episode
  box.append(
    filmBox('film-lengths', filmParts.total, target),
    script, filmParts.outline, filmParts.next, filmParts.advice,
    filmBox('film-mapbox', filmBox('film-map-head', sheetText('h3', 'film-h', 'Tension'), filmParts.mapNote, filmParts.mapBack), map, filmParts.legend, filmParts.mapList, filmParts.hints),
    filmParts.board, filmParts.sounds, filmParts.wall,
    sheetText('h3', 'film-h', 'Scenes'), scenes,
    filmBox('film-add', sheetButton('btn-soft btn-sm', '+ Scene', () => {
      const scene = filmNewScene();
      episode.scenes.push(scene);
      filmTouch(episode);
      filmShowScene(scene.id);
      filmSceneElement(scene.id).querySelector('input').focus();
    }), sheetButton('btn-sm film-package-episode', 'Edit package of the episode', () => filmPackOpen())));
  filmSync(scenes, episode.scenes, filmSceneCard);
  return box;
}
// the map is drawn for the width it has
const filmWidths = 'ResizeObserver' in window ? new ResizeObserver(() => filmPaintSoon()) : null;

/* ---------- scenes ---------- */
const filmSceneElement = id => [...filmParts.scenes?.children || []].find(el => el.dataset.id === id);

// one line; the scene that is open has its fields and shots below it
function filmSceneCard(scene) {
  const line = sheetButton('film-scene-line', '', () => filmShowScene(filmView.scene === scene.id ? '' : scene.id));
  line.append(...['no', 'title', 'where', 'sum', 'hints'].map(name => sheetText('span', 'film-scene-' + name, '')));
  const el = filmBox('film-scene', line);
  if (scene.id === filmView.scene) el.append(filmSceneBody(scene));
  return el;
}

function filmShowScene(id) {
  filmView.scene = id;
  if (filmView.mapScene) filmView.mapScene = id;
  filmRemember();
  filmSync(filmParts.scenes, filmState.episode.scenes, filmSceneCard);
  for (const el of filmParts.scenes.children) {
    const body = el.querySelector('.film-scene-body'), open = el.dataset.id === id;
    if (open && !body) el.append(filmSceneBody(filmScene()));
    else if (!open && body) { dropLazy(body); body.remove(); }
  }
  filmPaint();
}

// after Claude changed the shots of a scene. `open`: show it, unless the user is writing somewhere
function filmRedraw(id, open = false) {
  if (!filmShown() || !filmParts.scenes) return;
  const el = filmSceneElement(id), body = el?.querySelector('.film-scene-body');
  if (body) {
    dropLazy(body);
    body.replaceWith(filmSceneBody(filmScene()));
  } else if (el && open && !document.activeElement?.matches('.film input, .film textarea, .film select')) return filmGoTo(id);
  filmPaint();
}

function filmSceneBody(scene) {
  const { film, episode } = filmState, shots = filmBox('film-shots'), wears = filmBox('film-wears');
  const page = filmField('Claude writes the shots from this, and the app compares the dialogue with it', scene, 'text', episode, { area: true, wide: true });
  page.querySelector('textarea').onchange = () => filmPageEdited(film, episode, scene);
  const draw = () => { filmSync(shots, scene.shots, shot => filmShotCard(scene, shot, draw)); filmPaint(); };
  filmSync(shots, scene.shots, shot => filmShotCard(scene, shot, draw));
  const longest = document.createElement('input');
  Object.assign(longest, { type: 'number', min: 3, max: FILM_CLIP_SECONDS, step: 1, value: film.groupSeconds, className: 'film-num' });
  longest.setAttribute('aria-label', 'Longest clip in seconds');
  longest.onchange = () => {
    film.groupSeconds = longest.value = Math.min(FILM_CLIP_SECONDS, Math.max(3, Math.round(Number(longest.value)) || FILM_GROUP_SECONDS));
    filmTouch(film);
  };
  const group = max => { filmGroupScene(scene, max); filmTouch(episode); filmPaint(); };
  const add = () => {
    const shot = filmNewShot();
    filmInsertShot(scene, shot);
    filmTouch(episode);
    draw();
    shots.lastChild.querySelector('textarea').focus();
  };
  const move = step => {
    const at = episode.scenes.indexOf(scene);
    if (!episode.scenes[at + step]) return;
    filmKeepCues(episode, () => { [episode.scenes[at], episode.scenes[at + step]] = [episode.scenes[at + step], episode.scenes[at]]; });
    filmTouch(episode);
    filmShowScene(scene.id);
    filmSceneElement(scene.id).scrollIntoView({ block: 'nearest' });
    filmSay(`Scene moved to place ${at + step + 1}`);
  };
  const [frames, framesList] = filmPictureList(film, 'shot',
    () => filmFrameJobs(film, scene, episode.scenes.indexOf(scene) + 1, filmSavedChar).map(j => ({ ...j, episodeId: episode.id })), 'Start frames');
  frames.className = 'btn-soft btn-sm film-frames';
  const cuts = filmFold('film-cuts', '', filmBox('film-cut-rows'));
  cuts.open = filmView.cuts;
  cuts.ontoggle = () => { filmView.cuts = cuts.open; filmRemember(); filmPaint(); };
  return filmBox('film-scene-body',
    filmBox('film-fields',
      filmField('Title', scene, 'title', episode, { placeholder: 'The phone rings' }),
      filmField('Place', scene, 'placeId', episode, {
        options: [['', film.places.length ? 'Not chosen' : 'Add places in the Library'], ...film.places.map(p => [p.id, filmName(p)])],
        after: () => { for (const el of shots.children) filmPaintView(el, scene, scene.shots.find(s => s.id === el.dataset.id)); }
      }),
      filmField('Light', scene, 'light', episode, { placeholder: 'one lamp', after: filmPaintSoon }),
      filmField('Time', scene, 'time', episode, { placeholder: 'night', after: filmPaintSoon }),
      filmField('What happens', scene, 'summary', episode, { area: true, wide: true }),
      filmField('What is different at the end', scene, 'turn', episode, { area: true, wide: true, placeholder: 'She knows that somebody is in the flat.' }),
      filmField('Who and what is on the left and on the right of the picture, in every shot', scene, 'sides', episode, { area: true, wide: true, placeholder: 'Meena on the left looking right. The door on the right.' })),
    filmFold('film-scene-text', 'The script of this scene', page),
    wears,
    sheetText('div', 'film-hints film-scene-advice', ''),
    filmBox('film-shot-bar',
      sheetText('h3', 'film-h', 'Shots'), filmSceneTools(scene),
      filmBox('film-group', sheetButton('btn-soft btn-xs', 'Group this scene', () => group(film.groupSeconds)), 'into clips of up to', longest, 's',
        sheetButton('btn-xs', 'Ungroup', () => group(0)))),
    shots, cuts,
    sheetText('div', 'muted film-voice-note', 'Make the voices before the clips: their length tells how long a shot has to be.'),
    filmBox('film-add', sheetButton('btn-primary btn-sm', '+ Shot', add),
      sheetButton('btn-soft btn-sm film-make-lines', 'Make all lines of this scene', () => filmMakeLines(scene.id)),
      frames,
      sheetButton('btn-soft btn-sm film-make-all', 'Make all drafts of this scene', () => filmMakeAll(scene.id)),
      sheetButton('btn-soft btn-sm film-play-scene', '▶ Play the scene', () => filmPlay(scene.id))),
    framesList,
    filmBox('film-scene-tools',
      sheetButton('btn-sm', '↑ Scene up', () => move(-1)), sheetButton('btn-sm', '↓ Scene down', () => move(1)),
      sheetButton('btn-sm film-package-scene', 'Edit package', () => filmPackOpen(scene.id)),
      sheetButton('btn-sm', 'Copy the scene', () => {
        const copy = filmCopyScene(scene);
        episode.scenes.splice(episode.scenes.indexOf(scene) + 1, 0, copy);
        filmTouch(episode);
        filmShowScene(copy.id);
        filmSceneElement(copy.id).scrollIntoView({ block: 'start' });
      }),
      sheetButton('btn-danger btn-sm', 'Delete the scene', () => {
        if (!confirm(`Delete the scene “${scene.title.trim() || 'No title'}”${scene.shots.length ? ` with its ${filmPlural(scene.shots.length, 'shot')}` : ''}?`)) return;
        filmKeepCues(episode, () => episode.scenes.splice(episode.scenes.indexOf(scene), 1));
        filmTouch(episode);
        filmShowScene('');
      })));
}

// who wears what, for people of this scene who have more than one outfit
function filmPaintWears(box, scene) {
  const { film, episode } = filmState;
  const here = film.cast.filter(m => m.outfits.length > 1 && (scene.outfitOf[m.id] || scene.castIds.includes(m.id) || scene.shots.some(s => s.castIds.includes(m.id))));
  filmSync(box, here, member => filmField(`${filmName(member)} wears`, scene.outfitOf, member.id, episode, {
    options: member.outfits.map((o, i) => [i ? o.id : '', filmName(o)]), show: v => v || ''
  }));
}

/* ---------- shots ---------- */
function filmShotCard(scene, shot, draw) {
  const { film, episode } = filmState, at = () => episode.scenes.indexOf(scene) + 1;
  const tool = (text, label, run) => {
    const b = sheetButton('btn-sm', text, run);
    b.title = label;
    b.setAttribute('aria-label', label);
    return b;
  };
  const move = step => {
    let moved;
    filmKeepCues(episode, () => { moved = filmMoveShot(scene, shot.id, step); });
    if (!moved) return;
    filmTouch(episode);
    draw();
    card.scrollIntoView({ block: 'nearest' });
    filmSay(`Shot moved to ${at()}.${scene.shots.indexOf(shot) + 1}`);
  };
  const after = made => {
    filmInsertShot(scene, made, shot.id);
    filmTouch(episode);
    draw();
    card.nextSibling.scrollIntoView({ block: 'nearest' });
    card.nextSibling.querySelector('textarea').focus({ preventScroll: true });
  };
  const elsewhere = document.createElement('select');
  elsewhere.className = 'film-elsewhere';
  elsewhere.setAttribute('aria-label', 'Move this shot to another scene');
  // the list is made when it is needed, because scenes come and go
  const scenes = () => elsewhere.replaceChildren(new Option('To scene…', ''), ...episode.scenes.filter(s => s !== scene).map(s => new Option(`${episode.scenes.indexOf(s) + 1}. ${s.title.trim() || 'No title'}`, s.id)));
  scenes();
  elsewhere.onfocus = elsewhere.onpointerdown = scenes;
  elsewhere.onchange = () => {
    const to = episode.scenes.find(s => s.id === elsewhere.value);
    if (!to) return;
    filmKeepCues(episode, () => {
      filmRemoveShot(scene, shot.id);
      filmInsertShot(to, shot);
    });
    // its own clips go with it; a clip of several shots stays where it was made
    const own = scene.takes.filter(t => t.shotIds.length === 1 && t.shotIds[0] === shot.id);
    scene.takes = scene.takes.filter(t => !own.includes(t));
    to.takes.push(...own);
    const said = new Set(shot.dialogue.map(d => d.id));
    to.voices.push(...scene.voices.filter(t => said.has(t.lineId)));
    scene.voices = scene.voices.filter(t => !said.has(t.lineId));
    filmTouch(episode);
    draw();
    filmSay(`Shot moved to scene ${episode.scenes.indexOf(to) + 1}`);
  };

  const seconds = filmField('Seconds', shot, 'seconds', episode, { type: 'number', read: v => Math.max(0, Number(v) || 0) });
  Object.assign(seconds.querySelector('input'), { min: 0.5, step: 0.5, className: 'film-num' });
  // not while typing: "30" starts with "3"
  seconds.querySelector('input').onchange = () => filmClipTooLong(scene);
  const tension = filmField('Tension', shot, 'tension', episode, { type: 'range', read: Number, after: input => { number.textContent = input.value; } });
  const number = sheetText('output', 'film-tension', shot.tension);
  Object.assign(tension.querySelector('input'), { min: 0, max: 10, step: 1, value: shot.tension });
  tension.append(number);

  const lines = filmBox('film-lines');
  const drawLines = () => filmSync(lines, shot.dialogue, line => filmLineRow(shot, line, drawLines));
  drawLines();
  const join = sheetText('label', 'film-join', ''), box = document.createElement('input');
  box.type = 'checkbox';
  box.onchange = () => {
    shot.joinNext = box.checked;
    filmTouch(episode);
    filmClipTooLong(scene);
    filmPaint();
  };
  join.append(box, sheetText('span', '', 'Make in one clip with the next shot'), sheetText('span', 'film-clip', ''));

  const fit = sheetButton('btn-soft btn-xs film-fit', '', () => {
    shot.seconds = Number(fit.dataset.seconds);
    seconds.querySelector('input').value = shot.seconds;
    filmTouch(episode);
    filmClipTooLong(scene);
    filmPaint();
  });
  fit.hidden = true;

  const frame = filmPictures('Start frame', episode, () => [shot.startFrame].filter(Boolean), ([item]) => { shot.startFrame = item || null; }, false);
  frame.append(sheetButton('btn-soft btn-xs film-frame-make', 'Make this frame', () => filmMakeFrame(scene, shot)));

  const card = filmBox('film-shot',
    filmBox('film-shot-head',
      sheetText('b', 'film-no', ''), shot.extra && sheetText('span', 'pill film-extra', 'Not in the script'), seconds,
      filmField('Job', shot, 'job', episode, { options: [['', 'No job yet'], ...FILM_JOBS.map(j => [j.id, `${j.mark} ${j.name}`])] }),
      tension,
      filmBox('film-shot-tools',
        tool('↑', 'Move the shot up', () => move(-1)), tool('↓', 'Move the shot down', () => move(1)),
        tool('+', 'New shot after this one', () => after(filmNewShot())), tool('Copy', 'Copy the shot', () => after(filmCopyShot(shot))),
        elsewhere,
        tool('×', 'Delete the shot', () => {
          if ([shot.action, shot.acting, shot.sound, ...shot.dialogue.map(d => d.line)].some(t => t.trim()) && !confirm('Delete this shot?')) return;
          const next = card.nextSibling || card.previousSibling;
          filmKeepCues(episode, () => filmRemoveShot(scene, shot.id));
          filmTouch(episode);
          draw();
          next?.focus({ preventScroll: true });
        }))),
    sheetText('div', 'film-hints', ''),
    fit,
    filmBox('film-fields',
      filmField('What happens', shot, 'action', episode, { area: true, wide: true, placeholder: 'The phone on the table buzzes. She looks at the name on it.' }),
      filmField('Acting: eyes, breath, hands, what is hidden', shot, 'acting', episode, { area: true, wide: true, placeholder: 'Her eyes stay on the screen a second too long. She does not reach for it.' }),
      filmField('Framing', shot, 'framing', episode, { list: 'filmFramings', placeholder: 'Close-up' }),
      filmField('Camera', shot, 'camera', episode, { list: 'filmCameras', placeholder: 'Slow push in' }),
      filmField('Sound', shot, 'sound', episode, { placeholder: 'A phone vibrating on wood' }),
      filmField('What the viewer asks now', shot, 'viewer', episode, { placeholder: 'Who is calling?' }),
      filmField('What the first picture shows', shot, 'framePrompt', episode, { area: true, wide: true, placeholder: 'Close-up. Meena sits on the left of the sofa, the phone on the table in front of her, her eyes on its screen.' }),
      filmField('At the end: where everybody is, what they hold', shot, 'ends', episode, { area: true, wide: true, placeholder: 'Meena still sits, the phone now in her right hand. The lamp is on.' })),
    filmBox('film-talk', sheetText('span', 'film-label', 'Dialogue'), lines, sheetButton('btn-soft btn-xs film-more', '+ Line', () => {
      shot.dialogue.push({ ...filmNewLine(), castId: shot.castIds[0] || '' });
      filmTouch(episode);
      drawLines();
      lines.lastChild.querySelector('textarea').focus();
    })),
    filmBox('film-shot-with',
      filmChips('People in the picture', film.cast, shot.castIds, episode, 'Add people in the Library.'),
      filmChips('Things in the picture', film.props, shot.propIds, episode, ''),
      filmBox('film-view'),
      frame),
    join);
  card.tabIndex = -1;
  filmPaintView(card, scene, shot);
  return card;
}

// after a longer shot or a new join: undoes what does not fit into one clip
function filmClipTooLong(scene) {
  if (!filmRepairGroups(scene)) return;
  filmTouch(filmState.episode);
  filmPaint();
  toast(`One clip can hold ${FILM_CLIP_SECONDS - FILM_CLIP_ROOM} s of shots, so these are made apart.`, 'warn', 5000);
}

function filmChips(label, all, ids, rec, none) {
  if (!all.length && !none) return null;
  const box = filmBox('film-chips', sheetText('span', 'film-label', label));
  if (!all.length) box.append(sheetText('span', 'muted', none));
  for (const item of all) {
    const chip = sheetButton('film-chip', filmName(item), () => {
      const at = ids.indexOf(item.id);
      if (at < 0) ids.push(item.id);
      else ids.splice(at, 1);
      chip.setAttribute('aria-pressed', at < 0);
      filmTouch(rec);
    });
    chip.setAttribute('aria-pressed', ids.includes(item.id));
    box.append(chip);
  }
  return box;
}

function filmLineRow(shot, line, draw) {
  const { film, episode } = filmState;
  const other = filmField('Who speaks', line, 'speaker', episode, { placeholder: 'Voice on the phone' });
  other.hidden = !!line.castId;
  const who = filmField('Speaker', line, 'castId', episode, {
    options: [['', 'Somebody else'], ...film.cast.map(m => [m.id, filmName(m)])],
    after: () => {
      other.hidden = !!line.castId;
      if (line.castId) line.speaker = '';
    }
  });
  const way = filmField('Who says it', line, 'way', episode, { options: FILM_WAYS });
  way.classList.add('film-way');
  const wayShown = () => { way.hidden = !(film.speech === 'dialogue' && line.onScreen); };
  wayShown();
  const seen = sheetText('label', 'film-seen', ''), box = document.createElement('input');
  Object.assign(box, { type: 'checkbox', checked: line.onScreen });
  box.onchange = () => { line.onScreen = box.checked; wayShown(); filmTouch(episode); };
  seen.append(box, 'We see the mouth');
  const x = sheetButton('btn-ghost btn-xs sheet-del', '×', () => {
    shot.dialogue.splice(shot.dialogue.indexOf(line), 1);
    filmTouch(episode);
    draw();
  });
  x.setAttribute('aria-label', 'Remove this line');
  const said = filmField('Line', line, 'line', episode, { area: true, wide: true });
  const more = filmBox('film-line-more',
    way,
    filmField('Language', line, 'lang', episode, { list: 'filmLanguages', placeholder: film.language }),
    line.original && filmBox('film-said', sheetText('span', 'film-label', 'In the script'), sheetText('span', '', line.original)),
    line.suggestion && filmBox('film-said', sheetText('span', 'film-label', 'Claude suggests'), sheetText('span', '', line.suggestion),
      sheetButton('btn-soft btn-xs', 'Use it', () => {
        line.original ||= line.line;   // what the script says stays beside it
        Object.assign(line, { line: line.suggestion, suggestion: '' });
        filmTouch(episode);
        redo();
      }),
      sheetButton('btn-xs', 'No', () => { line.suggestion = ''; filmTouch(episode); redo(); })));
  const row = filmBox('film-line', who, other, said, filmField('How it is said', line, 'delivery', episode, { placeholder: 'whispered, too quickly' }), seen, x, more, filmLineBlock(line));
  const redo = () => {
    const made = filmLineRow(shot, line, draw);
    made.dataset.id = line.id;
    row.replaceWith(made);
    made.querySelector('textarea').focus({ preventScroll: true });
  };
  return row;
}

// the views of the scene's place, and the one that fits when none is chosen
function filmPaintView(card, scene, shot) {
  const { film, episode } = filmState, place = film.places.find(p => p.id === scene.placeId), box = card.querySelector('.film-view');
  const text = v => [filmName(v), v.light.trim()].filter(Boolean).join(', ');
  const fits = place && !shot.viewId && filmFittingView(place, scene);
  const shown = JSON.stringify([place?.id, place?.views.map(v => [v.id, text(v)]), shot.viewId, fits?.id]);
  if (box.dataset.shown === shown) return;
  box.dataset.shown = shown;
  box.replaceChildren(filmField('View of the place', shot, 'viewId', episode, {
    options: [['', !place ? 'The scene has no place' : place.views.length ? 'Not chosen' : 'The place has no views'], ...(place?.views || []).map(v => [v.id, text(v)])]
  }));
  if (fits) box.append(sheetButton('btn-xs', `Use “${text(fits)}”`, () => { shot.viewId = fits.id; filmTouch(episode); filmPaint(); }));
}

/* ---------- what changes while the user works ---------- */
function filmPaintSoon() {
  filmPainting ||= requestAnimationFrame(() => { filmPainting = 0; filmPaint(); });
}

function filmPaint() {
  if (!filmReady || !filmShown()) return;
  const { film, episode } = filmState;
  filmPaintSaved();
  filmPaintClaude(film, episode);
  if (!film) return;
  if (filmParts.room) filmPaintRoom(film);
  for (const part of filmParts.library?.querySelectorAll('.film-hear, .film-sound, .film-make') || []) part.paint();
  filmSet(filmParts.setup, [filmTitle(film), film.speech === 'none' ? 'nobody speaks' : film.language + (film.speech === 'narrator' ? ', narrator' : ''), film.aspect, film.resolution, film.medium === 'drawn' ? 'drawn' : 'photographed'].filter(Boolean).join(' · '));
  const option = $('filmPicker').selectedOptions[0];
  if (option) filmSet(option, filmTitle(film));
  if (!episode || !filmParts.scenes) return;

  const sum = filmSum(episode), hints = filmHints(film, episode);
  filmState.sums.set(episode.id, sum);
  const all = [...filmState.sums.values()].reduce((n, s) => n + s.seconds, 0);
  filmSet(filmParts.total, `${filmClock(sum.seconds)}${sum.targetSeconds ? ` of ${filmClock(sum.targetSeconds)}` : ''} · ${filmPlural(sum.scenes, 'scene')} · ${filmPlural(sum.shots, 'shot')}${film.kind === 'series' ? ` · all episodes ${filmClock(all)}` : ''}`);
  filmPaintMap(episode);
  filmPaintHints(hints);
  const perScene = new Map(episode.scenes.map(s => [s.id, []]));
  for (const h of hints) perScene.get(h.sceneId).push(h);
  [...filmParts.scenes.children].forEach((el, i) => {
    const scene = episode.scenes[i], mine = perScene.get(scene.id), open = scene.id === filmView.scene;
    const place = film.places.find(p => p.id === scene.placeId);
    filmSet(el.querySelector('.film-scene-no'), String(i + 1));
    filmSet(el.querySelector('.film-scene-title'), scene.title.trim() || 'No title');
    filmSet(el.querySelector('.film-scene-where'), [place && filmName(place), scene.light, scene.time].filter(Boolean).join(' · '));
    filmSet(el.querySelector('.film-scene-sum'), `${filmClock(filmSeconds(scene.shots))} · ${filmPlural(scene.shots.length, 'shot')}`);
    filmSet(el.querySelector('.film-scene-hints'), mine.length ? filmPlural(mine.length, 'hint') : '');
    el.classList.toggle('open', open);
    el.firstChild.setAttribute('aria-expanded', open);
    if (open) filmPaintScene(el, scene, i + 1, mine);
  });
  filmPaintBoard(film, episode);
  filmParts.sounds?.paint();
  filmPaintWall(film);
}

function filmPaintScene(el, scene, no, hints) {
  filmPaintWears(el.querySelector('.film-wears'), scene);
  filmPaintSceneTools(el.querySelector('.film-scene-ai'), scene);
  el.querySelector('.film-make').paint();
  filmSet(el.querySelector('.film-scene-advice'), hints.filter(h => !h.shotId).map(h => h.text).join('\n'));
  el.querySelector('.film-make-lines').hidden = el.querySelector('.film-voice-note').hidden = filmState.film.speech === 'none';
  const cards = [...el.querySelectorAll('.film-shot')];
  let i = 0;
  for (const group of filmGroups(scene)) for (const [k, shot] of group.entries()) {
    const card = cards[i];
    if (card?.dataset.id !== shot.id) return;   // the cards are being drawn again
    filmSet(card.querySelector('.film-no'), `${no}.${++i}`);
    filmSet(card.querySelector('.film-hints'), hints.filter(h => h.shotId === shot.id).map(h => h.text).join('\n'));
    filmPaintView(card, scene, shot);
    for (const row of card.querySelector('.film-lines').children) {
      const line = shot.dialogue.find(d => d.id === row.dataset.id);
      if (line) filmPaintLine(row, scene, line);
    }
    const fit = card.querySelector('.film-fit');
    fit.dataset.seconds = Math.min(filmShotNeeds(filmState.film, scene, shot), FILM_CLIP_SECONDS - FILM_CLIP_ROOM);
    fit.hidden = Number(fit.dataset.seconds) <= filmShotSeconds(shot);
    filmSet(fit, `Make the shot ${fit.dataset.seconds} s`);
    card.classList.toggle('joined', group.length > 1);
    card.classList.toggle('first', group.length > 1 && !k);
    card.classList.toggle('last', group.length > 1 && k === group.length - 1);
    const join = card.querySelector('.film-join input');
    join.checked = shot.joinNext;
    join.disabled = i === scene.shots.length;
    filmSet(card.querySelector('.film-clip'), group.length > 1 && !k ? `One clip: ${group.length} shots, ${filmClock(filmSeconds(group))}${filmFitsClip(group) ? '' : '. Too long for one clip'}` : '');
    filmPaintClip(card, scene, group, k === group.length - 1);
  }
  filmPaintJoins(el.querySelector('.film-cuts'), scene);
}

function filmPaintSaved() {
  const { problem, dirty, writing, copy, film } = filmState, box = $('filmSaved');
  const time = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const where = !film ? '' : !folderState.ready ? 'Kept only in this browser. “Export Full Backup” in Settings makes a copy.'
    : copy.problem ? `The copy in the save folder failed: ${copy.problem}` : copy.at ? `Copy in the save folder: ${time(copy.at)}` : '';
  filmSet(box, !film ? '' : [problem ? `Not saved: ${problem}.` : dirty.size || writing.length ? 'Saving…' : 'Saved.', where].join(' '));
  box.classList.toggle('film-warn', !!(film && (problem || copy.problem)));
  const missing = film ? copy.missing : [], list = $('filmMissing');
  list.hidden = !missing.length;
  if (list.dataset.shown === JSON.stringify(missing)) return;
  list.dataset.shown = JSON.stringify(missing);
  list.replaceChildren(sheetText('summary', '', `${filmPlural(missing.length, 'file')} of this film ${missing.length === 1 ? 'is' : 'are'} only in this browser`), sheetText('div', 'muted', missing.join(', ')));
}

function filmPaintHints(hints) {
  const box = filmParts.hints;
  filmSet(box.firstChild, hints.length ? `${filmPlural(hints.length, 'hint')} (counted by the app, free)` : 'No hints');
  const shown = JSON.stringify(box.open && hints);
  if (box.dataset.shown === shown) return;
  box.dataset.shown = shown;
  box.replaceChildren(box.firstChild);
  if (!box.open) return;
  box.append(...hints.slice(0, 40).map(h => {
    const b = sheetButton('film-hint', '', () => filmGoTo(h.sceneId, h.shotId));
    b.append(sheetText('b', '', h.shotId ? h.label : `Scene ${h.label}`), ' ' + h.text);
    return b;
  }));
  if (hints.length > 40) box.append(sheetText('div', 'muted', `… and ${hints.length - 40} more`));
}

// opens the scene and shows the shot
function filmGoTo(sceneId, shotId = '') {
  if (filmView.scene !== sceneId) filmShowScene(sceneId);
  const scene = filmSceneElement(sceneId);
  const el = [...scene.querySelectorAll('.film-shot')].find(x => x.dataset.id === shotId) || scene;
  el.scrollIntoView({ block: el === scene ? 'start' : 'center' });
  (el === scene ? scene.firstChild : el).focus({ preventScroll: true });
}

/* ---------- the tension map ---------- */
const FILM_MAP = { left: 22, right: 8, top: 22, plot: 120, bottom: 20 };
function filmSvg(tag, attributes, text = '') {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, v);
  if (text) el.textContent = text;
  return el;
}

/* ---- the ledger as bars: one for each line, from the scene that opens it to the one that answers it ---- */
const FILM_BAR_ROW = 11;
// `x`: where a number of the bars stands in the picture; `tell`: says which line was touched
function filmSvgBars(bars, x, tell) {
  const g = filmSvg('g', { class: 'film-threads' });
  for (const bar of bars) {
    const { entry } = bar, y = bar.row * FILM_BAR_ROW + 2, line = filmSvg('g', { class: `film-thread ${entry.kind}${bar.open ? ' open' : ''}` });
    const from = x(bar.from) + 1, wide = Math.max(4, x(bar.to) - x(bar.from) - 2);
    line.append(filmSvg('title', {}, filmLineText(entry)), filmSvg('rect', { x: from, y, width: wide, height: 7, rx: 3 }));
    for (const at of bar.marks) line.append(filmSvg('circle', { cx: x(at), cy: y + 3.5, r: 2.5 }));
    line.onclick = e => { e.stopPropagation(); tell(filmLineText(entry)); };
    g.append(line);
  }
  return g;
}
const filmBarsHeight = bars => bars.length ? (Math.max(...bars.map(b => b.row)) + 1) * FILM_BAR_ROW + 6 : 0;
const filmLineText = entry => `${filmKindName(entry.kind)}: ${entry.text} · ${entry.closes ? 'answered' : 'not answered'}`;
const filmBarLegend = () => FILM_LEDGER_KINDS.map(([id, name]) => {
  const el = sheetText('span', 'film-key', `bar: ${name.toLowerCase()}`);
  el.prepend(sheetText('i', 'film-swatch ' + id, ''));
  return el;
});

// the bars of the open episode, over the seconds of its map
function filmMapBars(episode, map) {
  const story = filmState.film.story;
  if (!story?.ledger.length || filmView.mapScene) return [];
  const spans = new Map();
  for (const p of map.pieces) spans.set(p.sceneId, [spans.get(p.sceneId)?.[0] ?? p.from, p.from + p.seconds]);
  return filmBars(story, filmStoryScenes(filmState.film).flatMap(e => e.scenes.map(s => s.id)), spans);
}

function filmPaintMap(episode) {
  const { map: box, mapNote, mapBack, legend, mapList } = filmParts;
  const map = filmMap(episode, filmView.mapScene), space = box.clientWidth, bars = filmMapBars(episode, map);
  const shown = JSON.stringify([space, mapList.open, map, bars]);
  if (box.dataset.shown === shown) return;
  box.dataset.shown = shown;
  const scene = filmView.mapScene && episode.scenes.findIndex(s => s.id === filmView.mapScene) + 1;
  mapBack.hidden = !scene;
  const quiet = `${scene ? `Scene ${scene}: ` : ''}${map.pieces.length ? `${filmPlural(map.pieces.length, map.byScene ? 'scene' : 'shot')}, ${filmClock(map.seconds)}. Tap one to open it.` : 'The map is drawn when there are shots.'}`;
  filmSet(mapNote, quiet);
  legend.hidden = !map.pieces.length;
  if (legend.dataset.shown !== `${map.byScene} ${!!bars.length}`) {
    legend.dataset.shown = `${map.byScene} ${!!bars.length}`;
    const entry = (family, text) => { const el = sheetText('span', 'film-key', text); el.prepend(sheetText('i', 'film-swatch ' + family, '')); return el; };
    legend.replaceChildren(...(map.byScene ? [entry('scene', 'highest shot of the scene'), entry('average', 'average of the scene')]
      : [...['asks', 'hits', 'rests'].map(f => entry(f, FILM_JOBS.filter(j => j.family === f).map(j => `${j.mark} ${j.name.toLowerCase()}`).join(', '))), entry('none', `${FILM_NO_JOB.mark} no job yet`)]),
      ...(bars.length ? filmBarLegend() : []));
  }
  mapList.hidden = !map.pieces.length;
  mapList.replaceChildren(mapList.firstChild);
  if (mapList.open && map.pieces.length) mapList.append(filmMapTable(map));
  if (!map.pieces.length || !space) return box.replaceChildren();

  const { left, right, plot, bottom } = FILM_MAP, over = filmBarsHeight(bars), top = FILM_MAP.top + over, base = top + plot;
  // every piece wide enough for a finger, but not endlessly wide
  const per = Math.max((space - left - right) / map.seconds, Math.min(16 / Math.min(...map.pieces.map(p => p.seconds)), 4000 / map.seconds));
  const width = left + map.seconds * per + right, x = s => left + s * per, y = t => base - t / 10 * plot;
  const svg = filmSvg('svg', { width, height: base + bottom, role: 'img' });
  const levels = map.pieces.map(p => p.tension);
  svg.setAttribute('aria-label', `Tension map: ${quiet} From ${Math.min(...levels)} to ${Math.max(...levels)} of 10. The list below has every value.`);
  for (const t of [0, 5, 10]) svg.append(filmSvg('line', { class: 'film-grid', x1: left, x2: width - right, y1: y(t), y2: y(t) }), filmSvg('text', { class: 'film-tick', x: left - 5, y: y(t) + 4, 'text-anchor': 'end' }, String(t)));
  const step = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200].find(s => s * per >= 56) || 3600;
  for (let s = 0; s <= map.seconds; s += step) svg.append(filmSvg('text', { class: 'film-tick', x: x(s), y: base + 15, 'text-anchor': s ? 'middle' : 'start' }, map.seconds < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`));
  const parts = map.pieces.map((p, i) => {
    const wide = Math.max(1, p.seconds * per - 2), job = filmJob(p.job), g = filmSvg('g', { class: 'film-piece ' + (map.byScene ? 'scene' : job.family) });
    const from = x(p.from) + 1, text = [map.byScene ? p.label : `${p.label} ${job.mark}`, p.label, map.byScene ? '' : job.mark].find(t => t.length * 6.6 <= wide) || '';
    if (i && !map.byScene && map.pieces[i - 1].sceneId !== p.sceneId) g.append(filmSvg('line', { class: 'film-grid', x1: x(p.from), x2: x(p.from), y1: top - 14, y2: base }));
    g.append(filmSvg('rect', { class: 'film-under', x: from, y: y(p.tension), width: wide, height: base - y(p.tension) }),
      filmSvg('rect', { class: 'film-level', x: from, y: y(p.tension) - 2, width: wide, height: 4, rx: 2 }));
    if (map.byScene) g.append(filmSvg('line', { class: 'film-average', x1: from, x2: from + wide, y1: y(p.average), y2: y(p.average) }));
    if (text) g.append(filmSvg('text', { class: 'film-name', x: from + wide / 2, y: y(p.tension) - 7, 'text-anchor': 'middle' }, text));
    return g;
  });
  svg.append(...parts);
  if (bars.length) svg.append(filmSvgBars(bars, x, text => filmSet(mapNote, text)));
  // the piece under the pointer, whatever its height
  const under = e => {
    const s = (e.clientX - svg.getBoundingClientRect().left - left) / per;
    return map.pieces.findIndex(p => s >= p.from && s < p.from + p.seconds);
  };
  svg.onpointermove = e => {
    const i = under(e), p = map.pieces[i];
    parts.forEach((g, k) => g.classList.toggle('on', k === i));
    filmSet(mapNote, p ? filmPieceText(p) : quiet);
  };
  svg.onpointerleave = () => { parts.forEach(g => g.classList.remove('on')); filmSet(mapNote, quiet); };
  svg.onclick = e => { const p = map.pieces[under(e)]; if (p) filmGoPiece(p); };
  if (bars.length) svg.setAttribute('aria-label', `${svg.getAttribute('aria-label')} Above it ${filmPlural(bars.length, 'bar')} for what the viewer wants to know; the Story tab lists them.`);
  box.replaceChildren(svg);
}

const filmPieceText = p => p.shotId
  ? `${p.label} · tension ${p.tension} · ${filmClock(p.seconds)} · ${filmJob(p.job).name}${p.text ? ` · ${p.text}` : ''}`
  : `Scene ${p.label} · highest ${p.tension}, average ${p.average} · ${filmClock(p.seconds)}${p.text ? ` · ${p.text}` : ''}`;

function filmGoPiece(p) {
  if (!p.shotId) {
    filmView.mapScene = p.sceneId;
    filmRemember();
    filmShowScene(p.sceneId);
    return;   // the map of the scene is under the pointer now
  }
  filmGoTo(p.sceneId, p.shotId);
}

function filmMapTable(map) {
  const table = document.createElement('table');
  table.className = 'film-table';
  const row = (tag, cells) => { const tr = document.createElement('tr'); tr.append(...cells.map(c => { const cell = document.createElement(tag); cell.append(c); return cell; })); return tr; };
  table.append(row('th', map.byScene ? ['Scene', 'Highest', 'Average', 'Length', 'Title'] : ['Shot', 'Tension', 'Job', 'Length', 'What happens']),
    ...map.pieces.map(p => row('td', [sheetButton('btn-xs', p.label, () => filmGoPiece(p)), String(p.tension), map.byScene ? String(p.average) : filmJob(p.job).name, filmClock(p.seconds), p.text])));
  return filmBox('film-scroll', table);
}

/* ---------- start ---------- */
// This file draws itself: the app starts while it is still loading.
(async function filmStart() {
  $('filmLanguages').append(...FILM_LANGUAGES.map(x => new Option(x)));
  $('filmFramings').append(...FILM_FRAMINGS.map(x => new Option(x)));
  $('filmCameras').append(...FILM_CAMERAS.map(x => new Option(x)));
  $('filmNewBtn').onclick = filmMake;
  $('filmDeleteBtn').onclick = filmDeleteOpen;
  $('filmFolderBtn').onclick = filmShowFolder;
  $('filmPicker').onchange = e => filmGo(e.target.value);
  try { Object.assign(filmView, JSON.parse(localStorage.getItem(FILM_VIEW_KEY))); } catch {}
  try {
    filmState.db = await filmOpenDb();
    await filmPutUnsaved();
    await filmReadFiles();
    await filmReadTitles();
    const { film, episode } = filmView;
    await filmOpen(filmState.titles.has(film) ? film : [...filmState.titles.keys()][0] || '', episode);
  } catch (err) {
    $('filmBody').replaceChildren(sheetText('div', 'film-empty film-warn', 'Films cannot be stored in this browser: ' + (err?.message || err)));
    return;
  }
  filmReady = true;
  $('filmNewBtn').disabled = false;
  filmRender();
  filmSettle();
  await filmCopyOutdated();
})();
