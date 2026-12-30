// Runs the plain helpers of the Film tab (the part of js/20-film-data.js between the two markers) without a page:
// clips made of several shots, hints, lengths, copies, the tension map, a script and Claude's answers as records,
// and one very long film.
import vm from 'node:vm';
import { ROOT, read, report } from './load.mjs';

const text = read('js/20-film-data.js');
const from = text.indexOf('/* ===== FILM HELPERS'), to = text.indexOf('/* ===== END FILM HELPERS');
if (from < 0 || to < 0) throw new Error('js/20-film-data.js: a marker of the film helpers is missing');
let ids = 0;
const site = vm.createContext({ uid: prefix => `${prefix}_${++ids}`, structuredClone });
vm.runInContext(text.slice(from, to), site, { filename: '20-film-data.js' });
const F = name => vm.runInContext(name, site);

const problems = [];
let checks = 0;
const same = (got, want, what) => {
  checks++;
  if (JSON.stringify(got) !== JSON.stringify(want)) problems.push(`${what}: got ${JSON.stringify(got)?.slice(0, 200)}, expected ${JSON.stringify(want)?.slice(0, 200)}`);
};
const shot = more => ({ ...F('filmNewShot')(), ...more });
const quiet = more => shot({ job: 'question', viewer: 'Who?', ...more });   // a shot without hints of its own
const sceneOf = (...shots) => ({ ...F('filmNewScene')(), shots });
const episodeOf = (...scenes) => ({ ...F('filmNewEpisode')('film_x'), scenes });
const film = more => ({ ...F('filmNew')(), ...more });

/* ---------- clips made of several shots ---------- */
// "a+b c" stands for: a and b in one clip, c in one of its own
const scene = plan => sceneOf(...plan.split(' ').flatMap(group => group.split('+').map((id, i, all) => shot({ id, seconds: 4, joinNext: i < all.length - 1 }))));
const plan = s => F('filmGroups')(s).map(g => g.map(x => x.id).join('+')).join(' ');
const act = (start, run) => { const s = scene(start); run(s); return plan(s); };
const move = (id, step) => s => F('filmMoveShot')(s, id, step);
for (const [start, id, step, want] of [
  ['a b c', 'a', 1, 'b a c'], ['a b c', 'c', -1, 'a c b'], ['a b', 'a', -1, 'a b'], ['a b', 'b', 1, 'a b'],
  ['a+b+c d', 'a', 1, 'b+a+c d'], ['a+b+c d', 'c', 1, 'a+b d c'], ['a b+c', 'b', -1, 'b a c'],
  ['a b+c d', 'a', 1, 'b+c a d'], ['a b+c d', 'd', -1, 'a d b+c'], ['a+b', 'b', 1, 'a+b'], ['a+b', 'a', -1, 'a+b']
]) same(act(start, move(id, step)), want, `"${start}", ${id} moved by ${step}`);
for (const [start, id, want] of [['a+b+c d', 'b', 'a+c d'], ['a+b+c d', 'c', 'a+b d'], ['a+b', 'b', 'a'], ['a b+c', 'a', 'b+c']]) same(act(start, s => F('filmRemoveShot')(s, id)), want, `"${start}" without ${id}`);
for (const [start, after, want] of [['a+b c', 'a', 'a+n+b c'], ['a+b c', 'b', 'a+b n c'], ['a b', '', 'a b n'], ['a b', 'a', 'a n b']]) same(act(start, s => F('filmInsertShot')(s, shot({ id: 'n', seconds: 4 }), after)), want, `"${start}", a new shot after "${after}"`);
for (const [seconds, max, want] of [[[4, 4, 4, 4, 4], 15, 'a+b+c d+e'], [[4, 4, 4], 9, 'a+b c'], [[14, 1, 20], 15, 'a b c'], [[20, 20, 4], 99, 'a+b+c'], [[20, 20, 5], 99, 'a+b c'], [[1.5, 1.5, 1.5], 0, 'a b c'], [[0.1, 0.2, 13.7], 15, 'a+b+c']]) {
  const s = sceneOf(...seconds.map((n, i) => shot({ id: 'abcde'[i], seconds: n })));
  F('filmGroupScene')(s, max);
  same(plan(s), want, `clips of up to ${max} s from ${seconds}`);
}
{
  const s = scene('a+b+c');
  same([F('filmRepairGroups')(s), plan(s)], [false, 'a+b+c'], 'a clip that fits is left alone');
  s.shots[1].seconds = 38;   // 4 + 38 + 4 + 1 is more than 45
  same([F('filmRepairGroups')(s), plan(s)], [true, 'a+b c'], 'a clip that became too long');
  s.shots[2].joinNext = true;
  same([F('filmRepairGroups')(s), plan(s)], [true, 'a+b c'], 'the last shot joined with nothing');
}

/* ---------- lengths ---------- */
for (const [seconds, want] of [[0, '0 s'], [7.5, '7.5 s'], [59.96, '60 s'], [60, '1:00'], [95.4, '1:35'], [2700, '45:00'], [5405, '1:30:05']]) same(F('filmClock')(seconds), want, `${seconds} seconds as text`);
for (const [typed, want] of [['1:30', 90], ['90', 90], ['90 s', 90], ['45 min', 2700], ['1.5m', 90], ['1:30:05', 5405], ['45:00', 2700], ['', 0], ['soon', 0]]) same(F('filmParseClock')(typed), want, `"${typed}" as seconds`);
same(F('filmSeconds')([{ seconds: 0.1 }, { seconds: 0.2 }, { seconds: '1.5' }, { seconds: null }, { seconds: -3 }]), 1.8, 'a sum with odd values');

/* ---------- hints ---------- */
const hints = (f, ...scenes) => F('filmHints')(f, episodeOf(...scenes));
const kinds = list => [...new Set(list.map(h => h.kind))].sort().join(' ');
const talk = (castId, line, more = {}) => ({ id: 'l', castId, speaker: '', line, delivery: '', onScreen: true, ...more });
const one = (more, f = film()) => kinds(hints(f, sceneOf(quiet(more))));
same(one({}), '', 'a shot in order has no hint');
same(kinds(hints(film(), sceneOf(shot({ job: '' })))), 'job question', 'an empty shot');
same(one({ job: 'breather', viewer: '' }), '', 'a breather needs no question');
same(one({ seconds: 2, dialogue: [talk('m', 'x'.repeat(30))] }), '', '30 characters in 2 s');
same(one({ seconds: 2, dialogue: [talk('m', 'x'.repeat(31))] }), 'talk', '31 characters in 2 s');
for (const [camera, want] of [['Slow push in', ''], ['Pushes in, then pans to the door', 'camera'], ['tracking while zooming', 'camera'], ['Panning, still panning', ''], ['The pants and the company', ''], ['சற்று அருகில்', ''], ['crane up', ''], ['Tilted down, tracks her', 'camera']]) same(one({ camera }), want, `the camera "${camera}"`);
{
  const levels = list => sceneOf(...list.map(tension => quiet({ tension })));
  same(kinds(hints(film(), levels([5, 5]))), '', 'two shots alike');
  same(hints(film(), levels([4, 5, 5, 5, 5, 3])).map(h => [h.kind, h.label]), [['flat', '1.2']], 'four shots alike give one hint');
  same(kinds(hints(film(), levels([8, 9, 10]))), '', 'three high shots');
  same(hints(film(), levels([8, 9]), levels([10, 8, 2])).map(h => [h.kind, h.label]), [['rest', '1.1']], 'four high shots over two scenes');
  same(F('filmHints')(film(), episodeOf()), [], 'an episode without scenes');
}
same(hints(film(), sceneOf(quiet({ job: 'reveal', tension: 1 })), sceneOf(shot({ job: 'breather', tension: 2 }))).map(h => h.kind), ['closed'], 'a reveal, and nothing new is asked in the next scene');
{
  const place = { id: 'p', name: 'Room', views: [{ id: 'v', name: 'Wide', light: 'Night, one lamp', refs: [] }, { id: 'w', name: 'Wide', light: 'day', refs: [] }] };
  const s = more => ({ ...sceneOf(quiet(more)), placeId: 'p' });
  same([kinds(hints(film({ places: [place] }), s({}))), kinds(hints(film({ places: [place] }), s({ viewId: 'v' }))), kinds(hints(film({ places: [{ ...place, views: [] }] }), s({})))], ['view', '', ''], 'a view that was not chosen');
  const fits = more => F('filmFittingView')(place, { light: '', time: '', ...more })?.id;
  same([fits({}), fits({ time: 'night' }), fits({ light: 'Day' }), fits({ light: 'dawn' })], ['v', 'v', 'w', undefined], 'the view that fits the light');
}
{
  const pair = (a, b) => kinds(hints(film(), sceneOf(quiet({ tension: 1, ...a }), quiet({ tension: 2, ...b }))));
  same([pair({ framing: 'Close-up', castIds: ['m'] }, { framing: 'close-up ', castIds: ['m', 'k'] }), pair({ framing: 'Close-up', castIds: ['m'] }, { framing: 'Close-up', castIds: ['k'] }), pair({ framing: 'Close-up', castIds: ['m'] }, { framing: 'Wide', castIds: ['m'] })], ['size', '', ''], 'the same size twice');
  const talkers = (more = {}, second = {}) => kinds(hints(film(), sceneOf(quiet({ tension: 1, dialogue: [talk('m', 'Hi')] }), quiet({ tension: 2, dialogue: [talk('k', 'Hello', second)], ...more }))));
  same([talkers(), talkers({ job: 'reaction' }), talkers({}, { onScreen: false }), talkers({}, { castId: '', speaker: 'Doctor' })], ['listen', '', '', 'listen'], 'two people talk');
}

/* ---------- the tension map ---------- */
{
  const levels = [4, 5, 8, 6, 8, 9, 7, 10, 10];   // "Missed call"
  const map = F('filmMap')(episodeOf(sceneOf(...levels.map(tension => shot({ tension, seconds: 1.5 })), shot({ seconds: 0 }))));
  same([map.byScene, map.seconds, map.pieces.map(p => p.tension), map.pieces[3].from, map.pieces[8].label], [false, 13.5, levels, 4.5, '1.9'], 'the map of nine shots');
  const long = episodeOf(sceneOf(...Array.from({ length: 40 }, () => shot({ tension: 2 }))), sceneOf(...Array.from({ length: 21 }, (_, i) => shot({ tension: i ? 4 : 9 }))));
  const byScene = F('filmMap')(long);
  same([byScene.byScene, byScene.pieces.map(p => [p.label, p.tension, p.average, p.seconds, p.from])], [true, [['1', 2, 2, 120, 0], ['2', 9, 4.2, 63, 120]]], 'the map of 61 shots');
  same([F('filmMap')(long, long.scenes[1].id).pieces.length, F('filmMap')(long, long.scenes[1].id).pieces[1].label], [21, '2.2'], 'the map of one scene of them');
}

/* ---------- copies, records from elsewhere, files ---------- */
{
  const episode = episodeOf({ ...sceneOf(shot({ id: 'a', joinNext: true, code: '010', approvedTakeId: 't', startFrame: { blobId: 'b1', name: 'start.png' }, dialogue: [talk('m', 'Hi')] }), shot({ id: 'b', code: '020' })), takes: [{ blobId: 'b2' }], outfitOf: { m: 'o' } });
  const copy = F('filmCopyEpisode')(episode, 'Again');
  const idsOf = v => { const out = []; JSON.stringify(v, (k, x) => { if (k === 'id') out.push(x); return x; }); return out; };
  same(idsOf(copy).filter(id => idsOf(episode).includes(id)), [], 'ids a copy shares with its source');
  same([copy.title, copy.filmId, copy.scenes[0].takes, copy.scenes[0].shots.map(s => [s.joinNext, s.code, s.approvedTakeId]), copy.scenes[0].outfitOf], ['Again', 'film_x', [], [[true, '', ''], [false, '', '']], { m: 'o' }], 'what a copy keeps');
  copy.scenes[0].shots[0].startFrame.name = 'changed';
  same([[...F('filmFiles')(episode)], [...F('filmFiles')(copy).keys()]], [[['b1', 'start.png'], ['b2', '']], ['b1']], 'the files of an episode and of its copy');
  same(F('filmCopyShot')(episode.scenes[0].shots[0]).joinNext, false, 'a copied shot is not in the clip');
}
{
  const film = F('filmWhole')({ id: 'f', title: null, cast: [{ id: 'c', name: 'Meena', outfits: [] }, null, 'x'], places: 'none', props: [{ id: 'p' }], later: { a: 1 }, story: undefined });
  same([film.id, film.title, film.cast.length, film.cast[0].outfits[0].name, film.places, film.props[0].refs, film.later, film.story, film.groupSeconds], ['f', '', 1, 'Usual', [], [], { a: 1 }, null, 15], 'a damaged film record');
  const episode = F('filmWholeEpisode')({ id: 'e', filmId: 'f', scenes: [{ id: 's', shots: [{ id: 'x', dialogue: [{ line: 5 }], castIds: null, tension: '7' }] }], script: 'old' });
  same([episode.scenes[0].shots[0].castIds, episode.scenes[0].shots[0].tension, episode.scenes[0].shots[0].dialogue[0].line, episode.scenes[0].takes, episode.script], [[], 5, '', [], { text: '', fileName: '' }], 'a damaged episode record');
  same(F('filmHints')(film, episode).length > 0, true, 'hints of a damaged episode');
}
{
  const episode = episodeOf({ ...sceneOf(shot({ castIds: ['m'], viewId: 'v' }), shot({ dialogue: [talk('m', 'Hi')], propIds: ['p'] }), shot({})), placeId: 'r', outfitOf: { m: 'o' } });
  same(['cast', 'view', 'prop', 'place', 'outfit'].map((kind, i) => F('filmUses')(episode, kind, ['m', 'v', 'p', 'r', 'o'][i])), [2, 1, 1, 1, 1], 'how often something is used');
}

/* ---------- a script ---------- */
const lines = text => F('filmLines')(text);
const part = (list, from, to) => F('filmPart')(list, from, to);
{
  const script = 'MISSED CALL\r\n\r\nINT. ROOM - NIGHT\r\n  Meena waits.\r\n';
  same(F('filmNumbered')(lines(script)), '1| MISSED CALL\n3| INT. ROOM - NIGHT\n4|   Meena waits.', 'numbered lines: empty ones are counted, not sent');
  same([part(lines(script), 3, 5), part(lines(script), 1, 2)], ['INT. ROOM - NIGHT\n  Meena waits.', 'MISSED CALL'], 'parts of a script');
  // a story in one paragraph, in three languages: cut after sentences, and whole again when put together
  for (const [name, sentence] of [['English', 'She waited for the call, and “nobody came.” '], ['Tamil', 'அவள் காத்திருந்தாள், யாரும் வரவில்லை. '], ['Japanese', '彼女は電話を待っていた。']]) {
    const story = sentence.repeat(30).trim() + '\nThe end.', cut = lines(story);
    same([cut.length, part(cut, 1, cut.length) === story, part(cut, 2, 2)], [31, true, sentence.trim()], `a long paragraph in ${name}`);
  }
  same(F('filmStarts')([{ first_line: 9 }, { first_line: 1 }, { first_line: 0 }, { first_line: 99 }, { first_line: 9.5 }, null, { first_line: 9, title: 'last' }], 12).map(x => [x.first_line, x.title || '']), [[1, ''], [9, 'last']], 'where parts begin, with odd numbers');
}
for (const [text, want] of [['Episode 1: The call', true], ['EPISODE 12', true], ['## Part two', true], ['பகுதி 3 - அழைப்பு', true], ['எபிசோட் 1', true], ['第3話 電話', true], ['REEL 2', true], ['Part of her wanted to go.', false], ['Episode', false], ['பகுதி முழுவதும் இருட்டு', false], ['She lost part 2 of the letter.', false], ['Ep 1' + 'x'.repeat(100), false]]) {
  same(F('filmEpisodeHeads')(lines(text)).length === 1, want, `"${text.slice(0, 40)}" as the heading of an episode`);
}
for (const [name, text, want] of [
  ['Bamini', 'vd;d Ntz;Lk; cdf;F? mk;kh NghapUf;fhq;f. ehd; tPl;Ly ,y;y. eP vq;f ,Uf;f?', true], ['TAM', 'ªðò˜ ªê£™½ƒè, ï£¡ i†´ô Þ™¬ô. â¡ù «õµ‹ àù‚°? Ü‹ñ£ õó£ƒè', true],
  ['English', 'She waits; nobody comes. He knew it; she did not; and so the evening went on, as all of them did.', false], ['Tanglish', 'Enna da ithu? Naan veetla illa; amma kitta sollu. Seri, naalaikku paakkalaam, bye.', false],
  ['Tamil', 'என்ன வேண்டும் உனக்கு? அம்மா போயிருக்காங்க. நான் வீட்டுல இல்ல.', false], ['French', 'Élodie a été très étonnée: à l’hôtel, où était passée la clé dorée du château?', false], ['a few words', 'a; b; c;', false]
]) same(F('filmOldFont')(text), want, `${name} as text in an old font`);

/* ---------- is every line of the script in the shots? ---------- */
const spoken = (text, names) => F('filmSpoken')(text, names).map(x => `${x.who}=${x.text}`);
same(spoken('INT. ROOM - NIGHT\n\nMEENA (V.O.)\n(whispers)\nWho is there?\nTell me.\n\nShe waits.\n\nRavi: It is me.\nTime: night', ['Meena', 'Ravi']), ['MEENA (V.O.)=Who is there? Tell me.', 'Ravi=It is me.'], 'who says what in a screenplay');
same(spoken('MEENA\nWho is there?\nShe waits.', ['Meena']), ['MEENA=Who is there?'], 'a screenplay without empty lines');
same(spoken('மீனா: யாரு அது?\nRavi : naan dhaan', ['Meena', 'மீனா', 'Ravi']), ['மீனா=யாரு அது?', 'Ravi=naan dhaan'], 'names in Tamil letters, and Tamil in Latin letters');
same(spoken('She said, “Who is there?” and he said 「誰だ」.', ['Meena']), ['=Who is there?', '=誰だ'], 'what is said in a story');
{
  const cast = [{ ...F('filmNewCast')('Meena'), id: 'm', aka: 'மீனா, Akka' }], script = 'Meena: Enna da ithu? Yaaru nee?\nRavi: Naan dhaan... (laughs) Ravi.\nA sign: “Closed today”.';
  const talking = (list, more = {}) => {
    const s = { ...sceneOf(...list.map(line => quiet({ job: 'reaction', viewer: 'x', tension: ids++ % 9, dialogue: [talk('m', line, { onScreen: false, ...more })] }))), text: script };
    return hints(film({ cast }), s).filter(h => ['missing', 'changed'].includes(h.kind)).map(h => `${h.label} ${h.kind}: ${h.text.split('“')[1].slice(0, 12)}`);
  };
  const ravi = { ...cast[0], id: 'r', name: 'Ravi', aka: '' };
  cast.push(ravi);
  same(talking(['Enna da ithu?', 'Yaaru nee?', 'Naan dhaan, Ravi!']), [], 'a line cut into two shots, and other punctuation');
  same(talking(['Enna da ithu? Yaaru nee?']), ['1 missing: Naan dhaan..'], 'a line that is in no shot');
  same(talking(['Enna da ithu? Yaaru nee?', 'Naan Ravi']), ['1 missing: Naan dhaan..', '1.2 changed: Naan Ravi”'], 'a line with other words');
  same(talking(['என்னடா இது? யாரு நீ?'], { original: 'Enna da ithu? Yaaru nee?' }), ['1 missing: Naan dhaan..'], 'Tamil letters, with the words of the script beside them');
  const silent = { ...sceneOf(quiet({ dialogue: [talk('m', 'New words')] })), text: script };
  same([kinds(hints(film({ cast, speech: 'narrator' }), silent)), kinds(hints(film({ cast, speech: 'none' }), silent)), kinds(hints(film({ cast }), { ...silent, text: '' }))], ['speech', 'speech', ''], 'films without dialogue, and a scene without a script');
}

/* ---------- Claude's answers as records ---------- */
const plain = x => JSON.parse(JSON.stringify(x));
const found = {
  title: ' Missed call ', logline: 'A call.',
  cast: [
    { name: 'Meena', script_names: ['MEENA', 'Meena', 'மீனா', 'MEENA'], who: 'A nurse.', looks: '27, long hair.', invented: false, sound: 'Low.', outfits: [{ name: 'Wedding', description: 'Red saree.' }] },
    { name: 'meena', script_names: [], who: 'twice', looks: '', invented: true, sound: '', outfits: [] }, { name: ' ', who: '' },
    { name: 'Ravi', script_names: ['Ravi, the brother'], who: 'Her brother.', looks: '30.', invented: true, sound: '', outfits: [] }],
  places: [{ name: 'Room', description: 'Small.', layout: 'Door on the right.' }, { name: 'Street', description: '', layout: '' }], props: [{ name: 'Phone', description: 'Black.' }],
  scenes: [{ title: 'The call', first_line: 3 }, { title: 'Outside', first_line: 6 }]
};
{
  const script = lines('MISSED CALL\n\nINT. ROOM\nMeena waits.\n\nEXT. STREET\nRavi runs.');
  const outline = F('filmOutline')(script, found), f = film({ cast: [{ ...F('filmNewCast')('Meena', 'char_m'), desc: 'written by the user' }] }), e = F('filmNewEpisode')(f.id);
  same([outline.title, outline.before, outline.cast.map(c => [c.name, c.aka, c.invented]), outline.scenes.map(s => s.text)],
    ['Missed call', 'MISSED CALL', [['Meena', 'MEENA, மீனா', false], ['Ravi', 'Ravi  the brother', true]], ['INT. ROOM\nMeena waits.', 'EXT. STREET\nRavi runs.']], 'what the first answer says');
  const details = { place: 'Room', light: 'one lamp', time: 'night', summary: 'She waits.', turn: 'It rings.', sides: 'Meena left.', cast: [{ name: 'MEENA', outfit: 'Wedding' }, { name: 'Ravi', outfit: 'Usual' }, { name: 'Nobody', outfit: 'Wedding' }] };
  same([F('filmOutlineAdd')(outline, { scenes: [{ number: 1, ...details }, { number: 7, ...details }, null] }), F('filmOutlineAdd')(outline, { scenes: [{ number: 1, ...details, title: 'again' }] }), outline.scenes.map(s => s.done)], [1, 0, [true, false]], 'details of the first scene, and of a scene that is not there');
  F('filmOutlineAdd')(outline, { scenes: [{ number: 2, ...details, place: 'Old bridge', cast: [] }] });
  const added = F('filmUseOutline')(f, e, outline, new Map([['ravi', 'char_r']]));
  same([f.cast.map(m => [m.name, m.charId, m.desc, m.aka, m.outfits.map(o => o.name)]), f.places.map(p => [p.name, p.layout]), f.props.map(p => p.name)],
    [[['Meena', 'char_m', 'written by the user', 'MEENA, மீனா', ['Usual', 'Wedding']], ['Ravi', 'char_r', 'Her brother.', 'Ravi  the brother', ['Usual']]], [['Room', 'Door on the right.'], ['Street', ''], ['Old bridge', '']], ['Phone']], 'the film after the outline: what was there stays');
  same([added.cast.length, added.outfits.length, added.places.length, added.props.length], [1, 1, 3, 1], 'what was added');
  same(e.scenes.map(s => [s.title, s.text.slice(0, 9), f.places.find(p => p.id === s.placeId).name, s.time, F('filmOutfit')(f.cast[0], s).name, Object.keys(s.outfitOf).length]), [['The call', 'INT. ROOM', 'Room', 'night', 'Wedding', 1], ['Outside', 'EXT. STRE', 'Old bridge', 'night', 'Usual', 0]], 'the scenes');
  const again = F('filmUseOutline')(f, F('filmNewEpisode')(f.id), outline);
  same(Object.values(again).flat(), [], 'a second episode with the same people adds nothing');

  // shots
  const raw = {
    seconds: 3.3, job: 'question', in_script: true, action: ' The phone rings. ', acting: 'Still.', framing: 'Close-up', camera: 'Still', sound: 'Buzz', viewer_question: 'Who?', tension: 11,
    dialogue: [{ speaker: 'MEENA (V.O.)', line: 'யாரு?', original: 'Yaaru?', language: 'tamil', delivery: 'low', on_screen: true, suggestion: 'யாரு அது?' }, { speaker: 'A voice', line: 'It is me', original: 'It is me', language: 'English', delivery: '', on_screen: false, suggestion: 'It is me' }, { speaker: 'x', line: ' ' }],
    cast: ['Ravi', 'Nobody'], props: ['phone'], view: 'Toward the door', side: 'right', frame_prompt: 'A phone.', ends: 'She stands.'
  };
  const s = e.scenes[0], made = [], shot1 = F('filmShotFrom')(f, s, raw, made), [m, r] = f.cast;
  same([shot1.seconds, shot1.tension, shot1.action, shot1.extra, shot1.castIds, shot1.propIds, shot1.viewer, shot1.framePrompt, shot1.ends], [3.5, 10, 'The phone rings.', false, [r.id, m.id], [f.props[0].id], 'Who?', 'A phone.', 'She stands.'], 'a shot of Claude');
  same(shot1.dialogue.map(d => [d.castId, d.speaker, d.line, d.original, d.lang, d.suggestion, d.onScreen]), [[m.id, '', 'யாரு?', 'Yaaru?', '', 'யாரு அது?', true], ['', 'A voice', 'It is me', '', 'English', '', false]], 'its lines');
  const views = f.places[0].views;
  same([made, views.map(v => [v.name, v.side, v.light]), shot1.viewId], [[[f.places[0].id, views[0].id]], [['Toward the door', 'right', 'night, one lamp']], views[0].id], 'the view it asks for');
  F('filmShotFrom')(f, s, { ...raw, view: 'toward the DOOR' }, made);
  F('filmShotFrom')(f, { ...s, light: '' }, raw, made);
  same(views.length, 1, 'the same view in the same light');
  F('filmShotFrom')(f, { ...s, time: 'day', light: 'sun' }, raw, made);
  same([views.length, views[1].light, made.length], [2, 'day, sun', 2], 'the same view by day is another one');
  const empty = F('filmShotFrom')(f, { ...s, placeId: '' }, { seconds: 'x', job: 'dance', tension: null, view: 'Wide' }, made);
  same([empty.seconds, empty.job, empty.dialogue, empty.viewId, empty.extra], [3, '', [], '', false], 'an answer with gaps');
  same([F('filmShotFrom')({ ...f, speech: 'none' }, s, raw).dialogue.length, F('filmShotFrom')({ ...f, speech: 'narrator' }, s, raw).dialogue.map(d => d.onScreen)], [0, [false, false]], 'a film without speech, and one with a narrator');
  const back = plain(F('filmShotFrom')(f, s, F('filmShotOut')(f, s, shot1)));
  same({ ...back, id: '', dialogue: back.dialogue.map(d => ({ ...d, id: '' })) }, { ...plain(shot1), id: '', dialogue: plain(shot1).dialogue.map(d => ({ ...d, id: '' })) }, 'a shot sent to Claude and back');

  // changes: 1 new at the start, shot 2 again, two after it, shot 3 goes
  const old = ['a', 'b', 'c', 'd'].map((id, i) => ({ ...F('filmNewShot')(), id, seconds: 4, action: id, joinNext: i < 2, startFrame: { blobId: 'pic_' + id }, dialogue: [talk('m', 'word ' + id, { id: 'line_' + id })] }));
  const fixed = { ...s, shots: old };
  const done = F('filmFixShots')(f, fixed, { remove: [3, 9, 3], shots: [
    { ...raw, place: 'after', number: 0, action: 'first' }, { ...raw, place: 'replace', number: 2, action: 'B', dialogue: [{ speaker: 'Meena', line: 'word b', original: '', language: '', suggestion: '', delivery: '', on_screen: false }] },
    { ...raw, place: 'after', number: 2, action: 'x' }, { ...raw, place: 'after', number: 2, action: 'y' }, { ...raw, place: 'replace', number: 8 }] }, made);
  same([fixed.shots.map(x => x.action).join(' '), plain(done), fixed.shots[2].id, fixed.shots[2].startFrame, fixed.shots[2].dialogue[0].id, F('filmGroups')(fixed).map(g => g.map(x => x.action).join('+')).join(' ')],
    ['first a B x y d', { changed: 1, added: 3, removed: 1 }, 'b', { blobId: 'pic_b' }, 'line_b', 'first a+B+x+y d'], 'changes to the shots of a scene');
  const lone = sceneOf(shot({ id: 'a' }));
  F('filmFixShots')(f, lone, { remove: [1], shots: null });
  same(lone.shots.length, 1, 'the last shot of a scene is not removed');
}
same([600, 0].map(targetSeconds => F('filmShare')({ targetSeconds, scenes: [{ text: 'x'.repeat(30), summary: '' }, { text: ' ', summary: 'y'.repeat(10) }] }, { text: ' ', summary: 'y'.repeat(10) })), [150, 0], 'the part of a scene of the planned length');
same(F('filmCopyEpisode')({ ...episodeOf(sceneOf(shot())), advice: { problems: [] } }, 'copy').advice, null, 'the story check of a copied episode');

/* ---------- the Story room ---------- */
{
  const whole = F('filmWhole')({ id: 'f', story: { start: 'idea', premise: { who: 'Meena' }, people: 'x', ledger: [{ text: 'q', reminders: null }], versions: [null] } }).story;
  same([whole.premise.who, whole.premise.ending, whole.people, whole.ledger[0].reminders, whole.ledger[0].kind, whole.versions, whole.size], ['Meena', '', [], [], 'question', [], 'reel'], 'a story with gaps');
  same(F('filmWholeEpisode')({ id: 'e', scenes: [{ id: 'a', pages: { ledger: 'x' } }, { id: 'b', pages: { text: 'INT.', ledger: [null, { do: 'open' }] } }] }).scenes.map(s => s.pages && [s.pages.text, s.pages.sent, s.pages.ledger.length]), [null, ['INT.', [], 1]], 'pages from elsewhere');
}
{
  // what the viewer wants to know, over the scenes a b c
  const story = F('filmNewStory')(), order = ['a', 'b', 'c'], texts = () => story.ledger.map(e => [e.text, e.kind, e.opens, e.reminders.join(), e.closes]);
  const open = (text, more) => ({ do: 'open', number: 0, kind: 'question', knows: 'nobody', text, ...more });
  F('filmLedgerApply')(story, 'a', [open('Who calls?'), open('The key', { kind: 'thing', knows: 'all' }), open('who calls? '), open(' ')]);
  same(texts(), [['Who calls?', 'question', 'a', '', ''], ['The key', 'question', 'a', '', '']], 'two new lines: none twice, none empty, no kind that does not exist');
  const sent = story.ledger.map(e => e.text);
  F('filmLedgerApply')(story, 'b', [{ do: 'remind', number: 2 }, { do: 'close', number: 1 }, { do: 'close', number: 9 }], sent);
  same(texts().map(x => x.slice(3)), [['', 'b'], ['b', '']], 'one answered, one brought back');
  same(['a', 'b', 'c'].map(id => F('filmOpenAt')(story, order, id).map(e => e.text).join()), ['Who calls?,The key', 'Who calls?,The key', 'The key'], 'what is open in each scene');
  F('filmLedgerApply')(story, 'b', [{ do: 'remind', number: 1 }], sent);
  same(texts().map(x => x.slice(3)), [['b', ''], ['', '']], 'the scene written again takes back what it did before');
  same(F('filmOpenAt')(story, ['b', 'c'], 'c'), [], 'lines of a deleted scene are not asked any more');
  const pages = (keep, do_ = 'close') => ({ sent, ledger: [{ do: do_, number: 1, keep }] });
  const ahead = keep => F('filmLedgerAhead')(story, [{ id: 'c', pages: pages(keep) }, { id: 'x' }]).ledger[0].closes;
  same([ahead(true), ahead(false), story.ledger[0].closes], ['c', '', ''], 'the ledger as it will be with the pages that wait; the ledger itself stays');
}
{
  // going back keeps the shots
  const story = F('filmNewStory')();
  story.promise = 'Before';
  const kept = sceneOf(shot()), bare = sceneOf();
  Object.assign(kept, { id: 'kept', text: 'old page', title: 'One' });
  Object.assign(bare, { id: 'bare', text: '', title: 'Two' });
  const episode = episodeOf(kept, bare);
  F('filmKeepVersion')(story, 'the pages', episode, ['kept']);
  kept.text = 'new page';
  story.promise = 'After';
  F('filmRestoreVersion')(story, story.versions[0], episode);
  same([story.promise, kept.text, kept.stale, kept.shots.length, episode.scenes.length, story.versions.map(v => v.note)], ['Before', 'old page', true, 1, 2, ['going back', 'the pages']], 'the text goes back, the shots stay');
  F('filmKeepVersion')(story, 'the scenes', episode, null);
  const added = { ...sceneOf(shot()), id: 'late' }, empty = { ...sceneOf(), id: 'empty' };
  episode.scenes = [added, empty];
  F('filmRestoreVersion')(story, story.versions[0], episode);
  same(episode.scenes.map(s => [s.id, s.title]), [['kept', 'One'], ['bare', 'Two'], ['late', '']], 'the list of scenes goes back; a new scene without shots goes, one with shots stays');
  F('filmRestoreVersion')(story, story.versions[0], episodeOf());
  same(story.promise, 'Before', 'a version of another episode brings back the story only');
  for (let i = 0; i < 15; i++) F('filmKeepVersion')(story, 'v' + i);
  same(story.versions.length, 10, 'ten versions are kept');
}
{
  const old = (at, key) => F('filmStoryOld')({ at }, key);
  same([old({ premise: 1, people: 2 }, 'people'), old({ premise: 3, people: 2 }, 'people'), old({ premise: 3 }, 'people'), old({ 'beats:a': 5, 'scenes:a': 4 }, 'scenes:a'), old({ 'beats:b': 5, 'scenes:a': 4 }, 'scenes:a'), old({ beats: 5, 'scenes:a': 4 }, 'scenes:a')],
    [false, true, false, true, false, true], 'written for an older version of what stands above it');
}
{
  const meena = { ...F('filmNewCast')('Meena'), id: 'm' }, f = film({ cast: [meena] });
  same(F('filmSceneRough')(f, { ...sceneOf(), text: 'MEENA\n' + 'x'.repeat(30) + '\n\nShe waits.', extraSeconds: 4 }), 6, 'a page: 30 letters spoken, and quiet seconds');
  same(F('filmSceneRough')(f, sceneOf(shot({ seconds: 7 }))), 7, 'a scene with shots');
}
{
  const idea = (level, raw) => F('filmIdea')(level, raw);
  same(idea('premise', { who: ' Meena ', more: 1 }), { promise: '', who: 'Meena', wants: '', against: '', stake: '', ending: '' }, 'a premise');
  const people = idea('people', { people: [{ name: 'Meena', wrong_belief: 'nobody cares' }, { name: ' ' }, null] });
  same(people.map(p => [p.name, p.wrongBelief, p.speech, p.use]), [['Meena', 'nobody cares', '', '']], 'people');
  const beats = idea('beats', { beats: [{ name: 'a', tension: 99 }, { name: 'b', tension: 'x', episode: 2 }, {}] });
  same(beats.map(b => [b.name, b.tension, b.episode]), [['a', 10, 1], ['b', 5, 2]], 'beats');
  const take = F('filmTake');
  same(take('premise', { who: 'mine', wants: 'mine' }, { who: 'theirs', wants: 'theirs' }, 'wants'), { who: 'mine', wants: 'theirs' }, 'one field of a proposal');
  const ravi = { ...people[0], name: 'Ravi' }, meena = { ...people[0], name: 'MEENA', who: 'new' };
  same(take('people', [people[0], ravi], [meena], 0).map(p => [p.name, p.who]), [['MEENA', 'new'], ['Ravi', '']], 'a person takes the place of the one with the name');
  same(take('people', [ravi], [meena], 0).map(p => p.name), ['Ravi', 'MEENA'], 'and else comes after the others');
  const more = idea('beats', { beats: [{ name: 'x' }, { name: 'y' }] });
  same([take('beats', beats, more, 1).map(b => b.name), take('beats', [], more, 1).map(b => b.name), take('beats', take('beats', [], more, 1), more, 1).length], [['a', 'y'], ['y'], 1], 'a beat at its position, and none twice');

  // planned scenes and beats become records
  const story = F('filmNewStory')(), f = film({ cast: [F('filmNewCast')('Meena'), F('filmNewCast')('Ravi')] }), episode = F('filmNewEpisode')(f.id);
  story.beats = [{ ...F('filmNewBeat')(), episodeId: 'two', name: 'kept' }];
  F('filmUseBeats')(story, beats, ['one', 'two']);
  same(story.beats.map(b => [b.episodeId, b.name]), [['one', 'a'], ['two', 'b']], 'beats go to their episodes, and replace what was there');
  F('filmUseBeats')(story, idea('beats', { beats: [{ name: 'c', episode: 9 }] }), ['one', 'two']);
  same(story.beats.map(b => [b.episodeId, b.name]), [['one', 'a'], ['two', 'c']], 'an episode that is not there is the last one, the others stay');
  const plan = idea('scenes', { scenes: [{ title: 'The call', place: 'Room', place_layout: 'Door right.', wants: 'sleep', turn: 't', tension: 8, beat: 1, cast: [{ name: 'meena', outfit: 'Usual' }, { name: 'Nobody' }] }, { title: 'Street', place: 'Street', beat: 7 }, {}] });
  const added = F('filmUsePlan')(f, episode, plan, story.beats);
  same([episode.scenes.map(s => [s.title, f.places.find(p => p.id === s.placeId).name, s.castIds.length, s.tension, s.wants, s.beatId === story.beats[0].id, s.text]), f.places[0].layout, added.places.length, added.cast.length],
    [[['The call', 'Room', 1, 8, 'sleep', true, ''], ['Street', 'Street', 0, 5, '', false, '']], 'Door right.', 2, 0], 'the scenes of a plan');
}
{
  const s = { ...sceneOf(quiet({})), stale: true };
  same([kinds(hints(film(), s)), kinds(hints(film(), { ...s, stale: false })), kinds(hints(film(), { ...s, shots: [] }))], ['stale', '', ''], 'shots that are older than their pages');
}

{
  // the hints of the story, each with a story that has the fault and one that does not
  const scenes = (letters, more = {}) => [...letters].map((id, i) => ({ ...F('filmNewScene')(), id, text: 'Page.', tension: [2, 4, 6, 3][i % 4], ...more[id] }));
  const line = (opens, closes = '', more = {}) => ({ ...F('filmNewEntry')(), id: 'line' + ++ids, text: 'Line ' + ids, opens, closes, ...more });
  const tell = (ledger, { kind = 'single', size = 'short', target = 0, episodes = [{ scenes: scenes('abc') }] } = {}) =>
    F('filmStoryHints')(film({ kind }), { ...F('filmNewStory')(), size, targetSeconds: target, ledger }, episodes).map(h => `${h.kind} ${h.sceneId}`);
  const only = (kind, list) => list.filter(x => x.startsWith(kind + ' '));
  const through = (more = {}) => line('a', 'c', { reminders: ['b'], ...more });
  same(tell([through()]), [], 'a story without a fault');
  same(tell([line('a', 'b')]), ['emptied b', 'quiet c'], 'everything answered at once, and then nothing is asked');
  same(tell([line('a', 'b'), line('b', 'c')]), [], 'a new question in the scene that answers one');
  same(tell([line('a', 'c')]), ['quiet b', 'forgotten a'], 'a question that a scene does not touch: one of three is more than a quarter');
  same(tell([through({ kind: 'setup' })]), ['quiet a', 'quiet b', 'quiet c'], 'a thing that is set up is no question');
  same(tell([line('a', '', { reminders: ['b', 'c'] })]), ['unanswered a'], 'a single film that ends open');
  same(tell([line('a', '', { reminders: ['b', 'c'] })], { kind: 'series', size: 'episode' }), [], 'an episode of a series that ends open');
  same(tell([line('b', 'a')]).filter(x => x.startsWith('early')), ['early a'], 'answered before it is asked');
  same(only('forgotten', tell([line('a', 'h')], { episodes: [{ scenes: scenes('abcdefgh') }] })), ['forgotten a'], 'a line nobody touches');
  same(only('forgotten', tell([line('a', 'h', { reminders: ['c', 'e', 'g'] })], { episodes: [{ scenes: scenes('abcdefgh') }] })), [], 'a line that is brought back');
  same(only('forgotten', tell([line('a')], { episodes: [{ scenes: scenes('abcdefgh') }] })), ['forgotten a'], 'a line that is opened and left');
  same(tell([through(), line('a', '', { kind: 'setup', reminders: ['b', 'c'] })]), ['unused a'], 'a setup that is never used');
  same(tell([through(), line('a', 'c', { kind: 'setup', reminders: ['b'] })]), [], 'a setup that is used');
  const two = [{ scenes: scenes('ab') }, { scenes: scenes('cd') }];
  same(tell([line('a', 'b'), line('c', '', { reminders: ['d'] })], { kind: 'series', size: 'episode', episodes: two }), ['closed b'], 'an episode that ends with nothing open');
  same(tell([line('a', 'd', { reminders: ['b', 'c'] })], { kind: 'series', size: 'reels', episodes: two }), [], 'one story in two reels, answered in the last');
  same(tell([line('a', '', { reminders: ['b', 'c', 'd'] })], { kind: 'series', size: 'reels', episodes: two }), ['unanswered a'], 'one story in reels that never answers');

  const levels = list => ({ episodes: [{ scenes: scenes('abcd'.slice(0, list.length), Object.fromEntries(list.map((tension, i) => ['abcd'[i], { tension }]))) }] });
  same([tell([], levels([5, 5, 5])), tell([], levels([5, 5, 4]))], [['flat a'], []], 'no climb');
  same([tell([], levels([8, 9, 10, 8])), tell([], levels([8, 9, 10, 2]))], [['rest a'], []], 'no breath');
  const long = seconds => [{ targetSeconds: 10, scenes: scenes('abc', { a: { readSeconds: seconds } }) }];
  same([tell([], { episodes: long(12) }), tell([], { episodes: long(11) })], [['long a'], []], 'longer than planned, by more than a tenth');
  same(tell([], { target: 10, episodes: [{ scenes: scenes('abc', { a: { readSeconds: 12 } }) }] }), ['long a'], 'the planned length of the story, when the episode has none');

  // what cannot be judged yet, and scenes that are gone
  same(tell([line('a', '', { reminders: ['b'] })], { episodes: [{ scenes: scenes('abc', { c: { text: '' } }) }] }), [], 'the end is judged when every scene is written');
  same(tell([]), [], 'a list that is empty');
  same(tell([line('zz', 'c'), through()]), [], 'a line whose first scene was deleted');
  same(tell([line('a', 'zz', { reminders: ['b', 'c'] })]), ['unanswered a'], 'a line whose answer was deleted');
  same(tell([through({ text: ' ' })]), [], 'a line without words');

  // the lines as bars: scene c has no place in the picture
  const order = ['a', 'b', 'c', 'd'], spans = new Map([['a', [0, 1]], ['b', [1, 2]], ['d', [2, 4]]]);
  const bars = F('filmBars')({ ledger: [line('c'), line('a', 'b'), line('b', 'd', { reminders: ['c', 'd'] }), line('zz', 'a'), line('a', '', { text: '' })] }, order, spans);
  same(bars.map(b => [b.from, b.to, b.open, b.row, b.marks]), [[0, 2, false, 0, []], [1, 4, false, 1, [3]], [2, 4, true, 0, []]], 'bars, and rows without overlap');
}
{
  // what Claude says about the whole story, taken on nothing
  const problems = F('filmProblems')({ problems: [{ scene: 2, kind: 'voice', problem: ' p ', suggestion: 's' }, { scene: 0, kind: 'nonsense', problem: 'q' }, { scene: 9, problem: ' ' }, null] }, ['a', 'b']);
  same(problems.map(x => [x.sceneId, x.kind, x.problem, x.suggestion, x.on]), [['b', 'voice', 'p', 's', false], ['', 'logic', 'q', '', false]], 'problems');
  same(F('filmProblems')({ problems: Array.from({ length: 14 }, () => ({ problem: 'x' })) }, []).length, 10, 'at most ten');
  const scene = { ...F('filmNewScene')('T'), id: 'a', summary: 'S' }, as = { number: 1, title: 'T', summary: 'S', wants: '', turn: '', learns: '', tension: 5 };
  same(F('filmFixScenes')({ scenes: [as, { ...as, title: '', summary: 'New', tension: 7 }, { ...as, number: 4, summary: 'x' }] }, [scene]).map(x => [x.sceneId, x.title, x.summary, x.tension, x.on]), [['a', 'T', 'New', 7, true]], 'only scenes that differ');
  const cold = F('filmColdRead')({ retelling: [' a ', '', 'b'], scenes: [{ scene: 1, expected: 'x' }, { scene: 5, expected: 'y' }, { scene: 2, expected: ' ' }], stopped_at: 2, why: ' w ' }, ['a', 'b']);
  same([cold.retelling, cold.scenes, cold.stopped, cold.why], [['a', 'b'], [{ sceneId: 'a', expected: 'x' }], 'b', 'w'], 'the cold reader');

  // outfits a plan names, leads, and a time that was read aloud
  const meena = F('filmNewCast')('Meena'), f = film({ cast: [meena] }), episode = F('filmNewEpisode')(f.id);
  meena.outfits[0].name = 'Everyday';
  const wears = outfit => ({ title: 'x', cast: [{ name: 'meena', outfit }] });
  const added = F('filmUsePlan')(f, episode, F('filmIdea')('scenes', { scenes: [wears('Red saree'), wears('red saree'), wears('Usual')] }), []);
  same([meena.outfits.map(o => o.name), added.outfits.length, episode.scenes.map(s => s.outfitOf[meena.id] === meena.outfits[1]?.id)], [['Everyday', 'Red saree'], 1, [true, true, false]], 'a new outfit is made once');
  same(F('filmIdea')('people', { people: [{ name: 'a', lead: true }, { name: 'b', lead: 'yes' }] }).map(p => p.lead), [true, false], 'who is a lead');
  same([F('filmSceneRough')(f, { ...sceneOf(), text: 'x', readSeconds: 9, extraSeconds: 4 }), F('filmSceneRough')(f, { ...sceneOf(shot({ seconds: 7 })), readSeconds: 9 })], [9, 7], 'the time read aloud, until there are shots');
}

/* ---------- a whole movie: 60 scenes, 800 shots ---------- */
{
  const movie = episodeOf(...Array.from({ length: 60 }, (_, s) => sceneOf(...Array.from({ length: s < 20 ? 14 : 13 }, (_, i) => shot({
    seconds: 1.5 + i % 5, tension: (s * 3 + i) % 11, framing: 'Close-up', camera: 'Slow push in, then a pan', castIds: ['m'], action: 'She waits. '.repeat(20),
    dialogue: [talk('m', 'இங்க யாரும் இல்ல, நீ எங்க இருக்க?')]
  })))));
  for (const s of movie.scenes) s.text = 'Meena: இங்க யாரும் இல்ல, நீ எங்க இருக்க?\n\nShe waits, and nobody comes. '.repeat(20);
  same(movie.scenes.flatMap(s => s.shots).length, 800, 'shots in the movie');
  const time = {};
  for (const [name, run] of Object.entries({
    hints: () => F('filmHints')(film(), movie), map: () => F('filmMap')(movie), sum: () => F('filmSum')(movie),
    groups: () => movie.scenes.forEach(s => { F('filmGroupScene')(s, 15); F('filmRepairGroups')(s); F('filmMoveShot')(s, s.shots[3].id, 1); }), files: () => F('filmFiles')(movie)
  })) {
    const start = performance.now();
    run();
    time[name] = Math.round(performance.now() - start);
    checks++;
    if (time[name] >= 100) problems.push(`${name} of the movie took ${time[name]} ms, and may take 100`);
  }
  console.log(`The movie, in ms: ${Object.entries(time).map(([k, v]) => `${k} ${v}`).join(', ')}.`);
}

/* ---------- clips: the prompt, the pictures, the cuts and the price ---------- */
{
  const meena = { ...F('filmNewCast')('Meena', 'c1'), id: 'm' };
  const place = { ...F('filmNewPlace')('Living room'), id: 'p', desc: 'green walls' };
  const f = film({ cast: [meena], places: [place], language: 'Tamil', look: 'one lamp' });
  const saved = () => ({ look: 'a yellow kurta', refs: [{ blobId: 'face' }] });
  const clip = (shots, more = {}, on = f, route) => {
    const sc = { ...sceneOf(...shots), placeId: 'p', ...more };
    const plan = F('filmClipPlan')(on, sc, shots, saved, route ?? shots[0].modelKey);
    return { plan, text: F('filmClipPrompt')(on, sc, shots, plan) };
  };
  const has = (text, parts, what) => same(parts.filter(x => !text.includes(x)), [], what);
  const hasNot = (text, parts, what) => same(parts.filter(x => text.includes(x)), [], what);
  const line = (more = {}) => ({ ...F('filmNewLine')(), castId: 'm', line: 'யாரு இது?', ...more });

  const start = clip([shot({ action: 'She looks up', castIds: ['m'], startFrame: { blobId: 's' }, dialogue: [line()] })]);
  same([start.plan.model, !!start.plan.start, start.plan.missing], ['kling_45_preview', true, []], 'a shot with a start frame');
  has(start.text, ['One continuous shot, no cuts.', 'She looks up.', 'Meena says in Tamil: "யாரு இது?"', 'The camera does not move.', 'No music.', 'Look: one lamp.'], 'the prompt with a start frame');
  hasNot(start.text, ['a yellow kurta', 'green walls', '@image'], 'who and where are left to the start frame');

  const refs = clip([shot({ action: 'She looks up', castIds: ['m'] })], {}, f, 'kling_45_ref');
  same([refs.plan.model, refs.plan.pictures.length], ['kling_45_ref', 1], 'a shot from reference pictures');
  has(refs.text, ['@image_1 is Meena.', 'Meena: a yellow kurta.', 'Living room, green walls.', 'Nobody speaks.'], 'the prompt with reference pictures');

  const group = clip([shot({ action: 'One', seconds: 4 }), shot({ action: 'Two', seconds: 5, dialogue: [line({ onScreen: false })] })]);
  has(group.text, ['2 shots with hard cuts', 'Shot 1 (0-4s): One.', 'Shot 2 (4-9s): Two.'], 'the prompt of a group');
  hasNot(group.text, ['யாரு'], 'a line off the screen is not in the clip');
  has(clip([shot({ action: 'x', startFrame: {} })], {}, film({ medium: 'drawn' })).text, ['Hand-drawn 2D animation'], 'a drawn film');

  same(clip([shot({ castIds: ['m'] })]).plan.missing, [], 'a person with a photo needs no start frame');
  same(F('filmClipPlan')(f, sceneOf(), [shot({ castIds: ['m'] })], () => ({ refs: [] }), '').missing, ['a photo of Meena'], 'a person without a picture');
  same(F('filmClipPlan')(f, sceneOf(), [shot({ castIds: ['m'] })], saved, 'kling_45_preview').missing, ['a start frame for the first shot of this clip'], 'the start frame route without one');
  same(F('filmClipPlan')(f, sceneOf(), [shot()], saved, '').missing, [], 'nobody in the shot: from the words');

  same([F('filmClipSeconds')([shot({ seconds: 1 })]), F('filmClipSeconds')([shot({ seconds: 4.5 })]), F('filmClipSeconds')([shot({ seconds: 60 })])], [3, 6, 45], 'the seconds of a clip');
  same([F('filmCreditsFor')(5, true), F('filmCreditsFor')(5, false)], [59, 221], 'the price of 5 s');

  const diffs = values => values.map((diff, i) => ({ at: i / 10, diff }));
  same([F('filmFindCut')(diffs([2, 3, 90, 2, 3])).sure, F('filmFindCut')(diffs([2, 3, 4, 2, 3])).sure, F('filmFindCut')([])], [true, false, null], 'a cut, no cut, no stills');
  const three = [shot({ id: 'a', seconds: 3 }), shot({ id: 'b', seconds: 3 }), shot({ id: 'c', seconds: 3 })];
  const cuts = F('filmFoundCuts')(three, F('filmPlannedCuts')(three, 'kling_45_preview'), [{ at: 3.4, sure: true }, { at: 6.2, sure: false }], 10);
  same(three.map(x => [cuts[x.id].in, cuts[x.id].out, cuts[x.id].sure]), [[0, 3.4, true], [3.4, 6, false], [6, 9, false]], 'one cut found and one missing');
  same(F('filmPlannedCuts')([shot({ id: 'a', seconds: 3 })], 'kling_45_ref').a, { in: 1, out: 4, sure: true }, 'a clip from references starts later');
}

/* ---------- does it stay the same film: stills, flags, cuts, the wall ---------- */
{
  const stills = (cuts, length) => F('filmStillTimes')(cuts, length);
  same([stills({}, 5).length, stills({ a: { in: 0, out: 1 } }, 5).length, stills({ a: { in: 0, out: 60 } }, 60).length], [10, 6, 90], 'how many stills: two a second, 6 to 90');
  const two = stills({ b: { in: 6, out: 9 }, a: { in: 0, out: 3 } }, 10);
  same([two.length, two.filter(t => t <= 3).length, two.filter(t => t >= 6 && t <= 9).length], [12, 6, 6], 'stills of the used parts only');

  const take = { shotIds: ['a', 'b'], cuts: { a: { in: 0, out: 3 }, b: { in: 4, out: 7 } } };
  same([0, 2.9, 3, 3.9, 4, 99].map(at => F('filmFlagShot')(take, at)), ['a', 'a', 'a', 'b', 'b', 'b'], 'the shot that is on screen, else the nearest');
  take.check = { flags: [{ at: 1, sure: 'clear' }, { at: 5, ignored: true }] };
  same([F('filmShotFlags')(take, 'a').length, F('filmShotFlags')(take, 'b').length], [1, 0], 'the flags of a shot, without the ignored');
  const before = [{ kind: 'hands', at: 1, ignored: true }];
  same(F('filmKeepIgnored')(before, [{ kind: 'hands', at: 1.8 }, { kind: 'hands', at: 2.5 }, { kind: 'face', at: 1 }]).map(f => f.ignored), [true, false, false], 'what stays ignored');

  const meena = { ...F('filmNewCast')('Meena', 'c1'), id: 'm' };
  const room = { ...F('filmNewPlace')('Room'), id: 'p' };
  const f = film({ cast: [meena], places: [room] });
  const at = (ids, more = {}) => ({ ...sceneOf(...ids.map(id => shot({ id }))), placeId: 'p', ...more });
  const keys = (...scenes) => F('filmJoinPairs')(f, episodeOf(...scenes)).map(x => x.key);
  same(keys(at(['a', 'b']), at(['c'])), ['a>b', 'b>c'], 'cuts inside a scene, and into one that goes on');
  same(keys(at(['a']), at(['c'], { placeId: 'other' })), [], 'another place: no cut to check');
  same(keys(at(['a']), at(['c'], { placeId: '' }), at([], {})), [], 'a scene without a place or a shot');

  const ta = { id: 't1', cuts: { a: { in: 0, out: 2 } } }, tb = { id: 't2', cuts: { b: { in: 1, out: 3 } } };
  const sides = { ta, tb, inOut: [2, 1] }, entry = { takeA: 't1', takeB: 't2', inOut: [2, 1] };
  same([F('filmJoinOld')(entry, sides), F('filmJoinOld')(entry, { ...sides, inOut: [1.5, 1] }), F('filmJoinOld')(entry, { ...sides, tb: { id: 't3' } })], [false, true, true], 'a checked cut that changed');

  const views = [{ id: 'wide' }, { id: 'door' }];
  const hall = { ...room, views };
  const made = (id, view, more = {}) => shot({ id, viewId: view, castIds: ['m'], approvedTakeId: 'k_' + id, ...more });
  const taken = (id, more = {}) => ({ id: 'k_' + id, state: 'ready', blobId: 'b_' + id, cuts: { [id]: { in: 1, out: 3 } }, ...more });
  const one = { ...sceneOf(made('a', 'door'), made('b', 'wide'), made('c', 'wide'), made('d', 'wide', { approvedTakeId: '' })), placeId: 'p' };
  one.takes = [taken('a'), taken('b'), taken('c', { blobId: '' }), taken('d')];
  const wall = (kind, id) => F('filmWallShots')(film({ cast: [meena], places: [hall] }), [episodeOf(one)], kind, id);
  same(wall('cast', 'm').map(x => [x.shotId, x.label, x.at]), [['a', '1.1', 2], ['b', '1.2', 2]], 'approved shots with a file, in the order of the film');
  same(wall('place', 'p').map(x => x.shotId), ['b', 'a'], 'the wall of a place goes view by view');

  const drafts = n => { const sc = sceneOf(quiet({ id: 'a' })); sc.takes = Array.from({ length: n }, (_, i) => ({ id: 'd' + i, kind: 'draft', state: 'ready', shotIds: ['a'] })); return sc; };
  const all = sc => JSON.stringify(hints(f, sc));
  same([all(drafts(2)).includes('Change the shot'), all(drafts(3)).includes('Change the shot')], [false, true], 'three drafts and none approved');
  const kept = drafts(3); kept.shots[0].approvedTakeId = 'd1';
  same(all(kept).includes('Change the shot'), false, 'no such hint once one is approved');
}

/* ---------- voices ---------- */
{
  const meena = { id: 'm', name: 'Meena', voice: { voice: 'Sarah', stability: 0.5, similarity: 0.75, preset: '' }, outfits: [{ id: 'usual', name: 'Usual', voice: null }, { id: 'child', name: 'Age 8', voice: { voice: 'Lily' } }] };
  const f = film({ cast: [meena], voices: { 'voice on the phone': { voice: 'Adam', preset: 'phone' } } });
  const line = more => ({ ...F('filmNewLine')(), castId: 'm', line: 'Yaaru?', ...more });
  const way = F('filmLineWay'), uses = F('filmUsesVoice'), voiceOf = F('filmLineVoice'), takeOf = F('filmLineTake');

  same([way(f, line()), way(f, line({ way: 'native' })), way(f, line({ onScreen: false, way: 'native' })), way({ ...f, speech: 'narrator' }, line())], ['', 'native', 'offscreen', 'offscreen'], 'who says a line');
  same([uses(f, line()), uses(f, line({ way: 'native' })), uses(f, line({ way: 'lipsync' })), uses(f, line({ onScreen: false })), uses(f, line({ onScreen: false, line: ' ' })), uses({ ...f, speech: 'none' }, line({ onScreen: false }))],
    [false, false, true, true, false, false], 'which lines need our voice');
  same([F('filmVoiceCredits')('a'.repeat(1000)), F('filmVoiceCredits')('a'), F('filmSpokenText')(line({ spoken: ' [sighs] Yaaru? ' })), F('filmSpokenText')(line())], [11.2, 0.02, '[sighs] Yaaru?', 'Yaaru?'], 'price and words of a voice');

  const usual = F('filmNewScene')(), young = { ...F('filmNewScene')(), outfitOf: { m: 'child' } };
  same([voiceOf(f, usual, line()).voice, voiceOf(f, young, line()).voice, voiceOf(f, young, line()).stability, voiceOf(f, usual, line({ castId: '', speaker: ' Voice on the Phone ' })).voice, voiceOf(f, usual, line({ castId: '', speaker: 'Raju' }))],
    ['Sarah', 'Lily', 0.5, 'Adam', null], 'the voice of who speaks, also of another age');

  const said = line({ id: 'l', onScreen: false }), take = (id, more = {}) => ({ ...F('filmNewVoiceTake')(), id, lineId: 'l', state: 'ready', seconds: 2, prompt: 'Yaaru?', options: { voice: 'Sarah' }, ...more });
  const scene = { ...sceneOf(shot({ id: 's', seconds: 2, dialogue: [said] })), voices: [take('a', { seconds: 4 }), take('b'), take('c', { state: 'waiting' }), take('x', { lineId: 'other' })] };
  same([takeOf(scene, said).id, takeOf(scene, { ...said, approvedTakeId: 'a' }).id, takeOf(scene, { ...said, approvedTakeId: 'c' }).id], ['b', 'a', 'b'], 'the take of a line: the chosen one, else the newest that is ready');
  const old = (more, voice) => F('filmVoiceOld')(take('a', more), said, voice || { voice: 'Sarah', preset: '' });
  same([old({}), old({ prompt: 'Who?' }), old({}, { voice: 'Lily' }), old({}, { voice: 'Sarah', preset: 'phone' })], [false, true, true, true], 'a take that is older than the words or the voice');

  const needs = seconds => F('filmShotNeeds')(f, scene, { ...scene.shots[0], seconds });
  same([needs(2), needs(2.3), needs(2.4), needs(3)], [2.5, 2.5, 0, 0], 'the seconds a shot needs for a voice of 2 s');
  const talk = s => hints(f, s).some(h => h.text.includes('The voice takes'));
  same([talk(scene), talk({ ...scene, shots: [{ ...scene.shots[0], seconds: 3 }] })], [true, false], 'the hint about the made voice');
  same(F('filmBoard')({ ...scene, voices: [take('a', { credits: 3 }), take('b', { credits: 4 })] }, Date.now()).credits, 7, 'voices count on the board');

  // Play: our voice is heard, and a clip is silent only where our voice stands in for its mouth
  const seen = line({ id: 'l', way: 'lipsync' }), made = { ...F('filmNewTake')(), id: 'k', state: 'ready', cuts: { s: { in: 0, out: 2 } }, shotIds: ['s'] };
  const played = d => F('filmPlayItems')(f, [{ ...scene, takes: [made], shots: [{ ...scene.shots[0], dialogue: [d] }] }])[0];
  same([played(seen).voices.map(t => t.id), played(seen).quiet, played(said).quiet, played(line({ id: 'l', way: 'native' })).voices.length], [['b'], true, false, 0], 'voices and clip sound in Play');

  // Claude writes the shots again: the same words keep their take, other words do not
  const before = [said, line({ id: 'z', line: 'Gone.' })];
  const again = { ...scene, shots: [shot({ dialogue: [line({ id: 'new1', onScreen: false, approvedTakeId: '' }), line({ id: 'new2', line: 'Another.' })] })] };
  F('filmCarryLines')(again, [{ ...said, way: 'lipsync', approvedTakeId: 'a' }, before[1]]);
  same(again.shots[0].dialogue.map(d => [d.id, d.way, d.approvedTakeId]), [['l', 'lipsync', 'a'], ['new2', '', '']], 'lines after the shots are written again');

  const copy = F('filmCopyScene')(scene);
  same([copy.voices.length, copy.shots[0].dialogue[0].id === 'l', copy.shots[0].dialogue[0].approvedTakeId], [0, false, ''], 'a copy has no paid takes');
  const filled = F('filmWholeEpisode')({ scenes: [{ shots: [] }, { voices: [{ id: 'v' }] }] });
  same([filled.scenes[0].voices, filled.scenes[1].voices[0].state], [[], 'waiting'], 'films from before the voices');
}

/* ---------- lip-sync ---------- */
{
  const meena = { id: 'm', name: 'Meena', voice: { voice: 'Sarah' }, outfits: [{ id: 'usual', name: 'Usual', voice: null }] };
  const f = film({ cast: [meena] });
  const line = more => ({ ...F('filmNewLine')(), id: 'l', castId: 'm', line: 'Yaaru?', way: 'lipsync', ...more });
  const voice = { ...F('filmNewVoiceTake')(), id: 'v', lineId: 'l', state: 'ready', seconds: 2, prompt: 'Yaaru?', options: { voice: 'Sarah' } };
  const clip = more => ({ ...F('filmNewTake')(), id: 'k', kind: 'direct', state: 'ready', blobId: 'b', shotIds: ['s'], cuts: { s: { in: 0, out: 4 } }, ...more });
  const scene = (shotMore = {}, more = {}) => ({ ...sceneOf(shot({ id: 's', seconds: 4, castIds: ['m'], dialogue: [line()], ...shotMore })), voices: [voice], ...more });
  const why = (s, t) => F('filmLipWhy')(f, s, t);

  same([why(scene(), clip()), why(scene(), clip({ kind: 'final' }))], ['', ''], 'a 1080p clip of one person can be lip-synced');
  same([why(scene({ dialogue: [line({ way: 'native' })] }), clip()), why(scene(), clip({ kind: 'lipsync' })), why(scene(), clip({ state: 'waiting' }))], [null, null, null], 'no lip-sync where none is wanted');
  same([
    why(scene(), clip({ kind: 'draft' })).includes('1080p'),
    why(scene({ castIds: ['m', 'other'] }), clip()).includes('Two people'),
    why(scene({ dialogue: [line(), line({ id: 'l2', castId: '', speaker: 'Ravi', way: 'native' })] }), clip()).includes('Two people'),
    why({ ...scene(), shots: [...scene().shots, shot({ id: 't' })] }, clip({ shotIds: ['s', 't'], cuts: { s: { in: 0, out: 4 }, t: { in: 4, out: 7 } } })).includes('several'),
    why(scene({}, { voices: [] }), clip()).includes('voice of the line first'),
    why(scene(), clip({ blobId: '' })).includes('Save the clip')
  ], [true, true, true, true, true, true], 'what a lip-sync refuses');

  // where the line starts decides how long the shot has to be
  const needs = talkAt => F('filmShotNeeds')(f, scene({ seconds: 3, talkAt }), scene({ seconds: 3, talkAt }).shots[0]);
  same([needs(0.4), needs(1), needs(1.5)], [0, 0, 3.5], 'the start of the line counts for the length of the shot');

  const takes = [clip({ id: 'draft', kind: 'draft' }), clip({ id: 'final', kind: 'final', draftOf: 'draft' }), clip({ id: 'lips', kind: 'lipsync', draftOf: 'final' })];
  same(F('filmSourceTake')({ takes }, takes[2]).id, 'draft', 'the clip a lip-sync goes back to');

  const play = kind => F('filmPlayItems')(f, [scene({ approvedTakeId: 'k' }, { takes: [clip({ kind })] })])[0];
  same([play('direct').voices.length, play('direct').quiet, play('lipsync').voices.length, play('lipsync').quiet], [1, true, 0, false], 'a lip-synced clip says its line itself');

  const bytes = Buffer.from(F('filmWavBytes')([0, 1, -1, 2], 44100));
  same([bytes.length, bytes.toString('latin1', 0, 4), bytes.toString('latin1', 8, 16), bytes.readUInt32LE(24), bytes.readUInt32LE(40), bytes.readInt16LE(46), bytes.readInt16LE(48), bytes.readInt16LE(50)],
    [52, 'RIFF', 'WAVEfmt ', 44100, 8, 32767, -32767, 32767], 'the WAV file that is sent');
}

/* ---------- music and effects ---------- */
{
  const ready = (id, seconds) => ({ ...F('filmNewVoiceTake')(), id, state: 'ready', seconds });
  const sound = (id, seconds, more = {}) => ({ ...F('filmNewSound')(), id, takes: [ready(id + '1', seconds)], ...more });
  const theme = sound('th', 60), tone = sound('tone', 5);
  const f = film({ themes: [theme], places: [{ ...F('filmNewPlace')('Room'), id: 'room', tone }, { ...F('filmNewPlace')('Street'), id: 'street' }] });
  const e = episodeOf(
    { ...sceneOf(shot({ id: 'a', seconds: 4 }), shot({ id: 'b', seconds: 3 })), id: 's1', placeId: 'room' },
    { ...sceneOf(shot({ id: 'c', seconds: 5 })), id: 's2', placeId: 'street' },
    { ...sceneOf(shot({ id: 'd', seconds: 2 })), id: 's3', placeId: 'room' });
  e.audio = {
    music: [{ ...F('filmNewCue')(), id: 'cue', themeId: 'th', fromShotId: 'b', toShotId: 'c', offset: 1 },
      { ...F('filmNewCue')(), ...sound('short', 2), fromShotId: 'a', toShotId: 'b', fadeOut: 1 }],
    effects: [{ ...F('filmNewEffect')(), ...sound('door', 1.5), shotId: 'c', offset: 2 }]
  };
  const items = F('filmPlayItems')(f, e.scenes);
  const laid = F('filmSoundPlan')(f, e, items).map(p => [p.take.id, p.from, p.to]);
  same(laid, [['th1', 5, 12], ['short1', 0, 2], ['door1', 9, 10.5], ['tone1', 0, 7], ['tone1', 12, 14]], 'where music, effects and room tone are heard');
  e.scenes[0].shots.reverse();
  same(F('filmSoundPlan')(f, e, F('filmPlayItems')(f, e.scenes)).map(p => [p.take.id, p.from, p.to])[2], ['door1', 9, 10.5], 'an effect stays on its shot');
  same(F('filmSoundPlan')(f, e, F('filmPlayItems')(f, e.scenes))[0].from, 1, 'a cue moves with its shot');
  e.scenes[0].shots.reverse();

  const part = { from: 10, to: 20, gain: 0.5, fadeIn: 2, fadeOut: 4 };
  same([10, 11, 12, 18, 20, 21].map(t => F('filmSoundGain')(part, t)), [0, 0.25, 0.5, 0.25, 0, 0], 'the volume of a fade');
  same([...F('filmCueOverlaps')(e)], ['short'], 'two cues at the same shot');
  same(F('filmCueShots')(e, e.audio.music[0]).map(s => s.id), ['b', 'c'], 'the shots of a cue');

  // Claude writes the shots of a scene again: what hung on them hangs on the new ones; a shot that stays keeps its own
  const carried = () => ({ music: [{ fromShotId: 'a', toShotId: 'b' }], effects: [{ shotId: 'b' }, { shotId: 'c' }] });
  const one = carried(); F('filmCarryCues')(one, [{ id: 'a' }, { id: 'b' }], [{ id: 'x' }]);
  same(one, { music: [{ fromShotId: 'x', toShotId: 'x' }], effects: [{ shotId: 'x' }, { shotId: 'c' }] }, 'cues after the shots are written again');
  const two = carried(); F('filmCarryCues')(two, [{ id: 'b' }, { id: 'a' }], [{ id: 'a' }, { id: 'n' }, { id: 'b' }]);
  same(two, carried(), 'a shot that is still there keeps its cues');

  same([F('filmSoundPrompt')('cue', { prompt: 'Low drone.' }), F('filmSoundPrompt')('theme', { prompt: 'Flute, no vocals' }), F('filmSoundPrompt')('effect', { prompt: ' A latch ' }), F('filmSoundPrompt')('cue', { prompt: ' ' })],
    ['Low drone, instrumental, no vocals', 'Flute, no vocals', 'A latch', ''], 'what is sent for a sound');
  same([0, 4, 61.2, 900].map(F('filmMusicSeconds')), [60, 10, 62, 360], 'the length that is asked for');

  const whole = F('filmWhole')({ themes: [{ id: 't', takes: [{ id: 'v' }] }], places: [{ tone: { id: 'n' } }, {}] });
  same([whole.themes[0].takes[0].state, whole.places[0].tone.takes, whole.places[1].tone], ['waiting', [], null], 'sounds of a film from storage');
  const old = F('filmWholeEpisode')({ scenes: [], audio: null });
  same([old.audio, F('filmWholeEpisode')({ audio: { effects: [{ shotId: 'x' }] } }).audio.effects[0].gain], [{ music: [], effects: [] }, 0.8], 'an episode from before the sounds');
  same(F('filmCopyEpisode')(e, 'Copy').audio, { music: [], effects: [] }, 'a copy has no cues');
  same(F('filmUses')(e, 'theme', 'th'), 1, 'where a theme is used');
}

report(problems, `Checked ${ROOT}: ${checks} checks of the film helpers.`);
