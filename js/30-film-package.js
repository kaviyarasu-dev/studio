'use strict';
/* =========================
   FILM, the edit package: an episode or a scene as files for DaVinci Resolve, Premiere and CapCut. The media
   lies once in the save folder, under films/<film>/media/, and is never written over; every export is a folder
   of small files beside it: a timeline (FCP 7 XML), subtitles, a shot list and a README. Free: nothing is sent.
   ========================= */

/* ===== FILM PACKAGE HELPERS (no page, no storage, no app state: tests/film-check.mjs runs this part after the film helpers) ===== */

/* ---- what an MP4 file holds ---- */
function filmReadMp4(bytes) {                       // bytes: Uint8Array
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const text = (a, b) => String.fromCharCode(...bytes.subarray(a, b));
  const boxes = (s, e) => {
    const out = [];
    while (s + 8 <= e) {
      let n = v.getUint32(s), h = 8;
      if (n === 1) { n = Number(v.getBigUint64(s + 8)); h = 16; } else if (n === 0) n = e - s;
      if (n < h) break;
      out.push({ t: text(s + 4, s + 8), s: s + h, e: Math.min(s + n, e) });
      s += n;
    }
    return out;
  };
  const inside = (box, ...path) => path.reduce((list, t) => list.flatMap(b => boxes(b.s, b.e).filter(x => x.t === t)), [box])[0];
  const moov = boxes(0, bytes.length).find(b => b.t === 'moov');
  if (!moov) return null;
  const found = {};
  for (const trak of boxes(moov.s, moov.e).filter(b => b.t === 'trak')) {
    const mdhd = inside(trak, 'mdia', 'mdhd'), hdlr = inside(trak, 'mdia', 'hdlr');
    const stsd = inside(trak, 'mdia', 'minf', 'stbl', 'stsd'), stts = inside(trak, 'mdia', 'minf', 'stbl', 'stts');
    if (!mdhd || !hdlr || !stsd || !stts) continue;
    const scale = v.getUint32(mdhd.s + (bytes[mdhd.s] === 1 ? 20 : 12));
    const kind = text(hdlr.s + 8, hdlr.s + 12), codec = text(stsd.s + 12, stsd.s + 16);
    let frames = 0, ticks = 0;
    const steps = new Set();
    for (let i = 0; i < v.getUint32(stts.s + 4); i++) {
      const n = v.getUint32(stts.s + 8 + i * 8), d = v.getUint32(stts.s + 12 + i * 8);
      frames += n; ticks += n * d; steps.add(d);
    }
    if (!ticks || !scale) continue;   // a file in fragments says nothing here
    if (kind === 'vide') found.video = { codec, width: v.getUint16(stsd.s + 40), height: v.getUint16(stsd.s + 42), frames, fps: scale * frames / ticks, seconds: ticks / scale, steady: steps.size === 1 };
    if (kind === 'soun') found.audio = { codec, channels: v.getUint16(stsd.s + 32), rate: v.getUint32(stsd.s + 40) >>> 16, seconds: ticks / scale };
  }
  return found;
}
// the same for a file: only `moov` is loaded, not the whole film. Null when it is no MP4 that says how it is.
async function filmMp4Info(blob) {
  try {
    for (let at = 0; at + 8 <= blob.size;) {
      const head = new DataView(await blob.slice(at, at + 16).arrayBuffer());
      let size = head.getUint32(0);
      if (size === 1) size = Number(head.getBigUint64(8));
      else if (size === 0) size = blob.size - at;
      if (head.getUint32(4) === 0x6d6f6f76) {   // "moov"
        const info = filmReadMp4(new Uint8Array(await blob.slice(at, at + size).arrayBuffer()));
        return info?.video ? info : null;
      }
      if (size < 8) break;
      at += size;
    }
  } catch {}
  return null;
}

/* ---- frame rates ---- */
const FILM_RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60];
const filmRateOf = fps => FILM_RATES.find(r => Math.abs(r - fps) < 0.02) ?? Math.max(1, Math.round(fps));
// 23.976 and 29.97 are written as 24 and 30 with `ntsc`
function filmRate(rate) {
  const ntsc = rate % 1 !== 0, timebase = Math.round(rate);
  return { rate, timebase, ntsc, fps: ntsc ? timebase * 1000 / 1001 : timebase };
}
// the rate most of the clips have, counted by seconds
function filmCommonRate(items, infos) {
  const seconds = new Map();
  for (const item of items) {
    const fps = item.take && infos.get(item.take.id)?.video.fps;
    if (fps) seconds.set(filmRateOf(fps), (seconds.get(filmRateOf(fps)) || 0) + item.seconds);
  }
  return [...seconds].sort((a, b) => b[1] - a[1])[0]?.[0] || 24;
}
// a shot is not longer than what its file holds after the cut
function filmFitItems(items, infos) {
  return items.map(item => {
    const length = item.take && infos.get(item.take.id)?.video.seconds;
    if (!length) return item;
    const from = item.from < length ? item.from : 0;
    return { ...item, from, seconds: filmRound(Math.min(item.seconds, length - from)) };
  });
}
function filmSizeOf(film) {
  const short = film.resolution === '4k' ? 2160 : parseInt(film.resolution, 10) || 1080;
  const [a, b] = film.aspect.split(':').map(Number), long = Math.round(short * Math.max(a, b) / Math.min(a, b) / 2) * 2;
  return a >= b ? [long, short] : [short, long];
}

/* ---- numbers and names: given once, and then they stay ---- */
const filmTwo = n => String(n).padStart(2, '0');
// plain letters for file and folder names; '' when nothing is left, as with a Tamil name
const filmSlug = (text, most = 30) => String(text ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9_]+/g, '-').replace(/^-+/, '').slice(0, most).replace(/-+$/, '');
function filmFreeCode(used, make, n) {
  while (used.includes(make(n))) n++;
  used.push(make(n));
  return make(n);
}
// e01 for the episode, s01 for a scene, s01_sh010 for a shot: shots count in tens, so a later one can go between
function filmGiveCodes(film, episode, sceneId = '') {
  episode.code ||= filmFreeCode(film.episodeCodes, n => `e${filmTwo(n)}`, film.episodeIds.indexOf(episode.id) + 1 || 1);
  episode.scenes.forEach((scene, i) => {
    if (sceneId && scene.id !== sceneId) return;
    scene.code ||= filmFreeCode(episode.codes, n => `s${filmTwo(n)}`, i + 1);
    const number = shot => shot.code.startsWith(scene.code + '_sh') ? Number(shot.code.slice(scene.code.length + 3)) : 0;
    let before = 0;
    scene.shots.forEach((shot, k) => {
      if (!shot.code) {
        const after = scene.shots.slice(k + 1).map(number).find(n => n > before);
        const want = after ? Math.max(before + 1, Math.floor((before + after) / 2)) : before - before % 10 + 10;
        shot.code = filmFreeCode(episode.codes, n => `${scene.code}_sh${String(n).padStart(3, '0')}`, want);
      }
      before = number(shot) || before;
    });
  });
}
// s02_sh030-050 for a file with several shots
function filmSpanCode(a, b) {
  if (a === b) return a;
  const [sa] = a.split('_'), [sb, shot] = b.split('_');
  return `${a}-${sa === sb ? shot.slice(2) : b}`;
}
const filmSpeakerName = (film, line) => filmTrim(film.cast.find(m => m.id === line.castId)?.name || line.speaker);
// "2.3": the place of a shot in the episode, as the tab shows it
function filmShotLabel(episode, shotId) {
  const i = episode.scenes.findIndex(s => s.shots.some(x => x.id === shotId));
  return i < 0 ? '?' : `${i + 1}.${episode.scenes[i].shots.findIndex(x => x.id === shotId) + 1}`;
}

/* ---- what lies where, in seconds ---- */
const filmSubtitleText = line => String(line.line).replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();   // without [whispers]
// The lines of one shot, when each is heard, as Play has it. `voice`: the file of our voice to lay there, or
// null when the clip says the line itself or there is none.
function filmShotLines(film, x) {
  if (film.speech === 'none') return [];
  let at = filmRound(x.at + Math.min(x.talkAt, Math.max(0, x.seconds - 0.2)));
  const rows = x.shot.dialogue.filter(line => filmSubtitleText(line) || filmUsesVoice(film, line)).map(line => {
    const take = filmUsesVoice(film, line) ? filmLineTake(x.scene, line) : null;
    const row = { line, shotId: x.shotId, from: at, to: filmRound(at + (take?.seconds || 0)), timed: !!take?.seconds, voice: x.voices.includes(take) ? take : null, missing: filmUsesVoice(film, line) && !take };
    if (row.timed) at = row.to;
    return row;
  });
  // a line whose time is not known (Kling says it, or its voice is not made) is shown over the shot, one after another
  const open = rows.filter(r => !r.timed), letters = open.reduce((n, r) => n + filmSubtitleText(r.line).length, 0) || 1;
  let t = x.at;
  for (const row of open) {
    row.from = t;
    t = filmRound(t + x.seconds * filmSubtitleText(row.line).length / letters);
    row.to = t;
  }
  return rows;
}
// What lies where, from the start of what is exported. `items`: filmPlayItems of the whole episode, because
// music and effects can lie over the edge of a scene; `sceneId` cuts out that scene, or a list of scenes
// that follow each other.
function filmTimeline(film, episode, items, sceneId = '') {
  const only = [].concat(sceneId).filter(Boolean);
  const where = new Map(episode.scenes.flatMap(scene => scene.shots.map(shot => [shot.id, { scene, shot }])));
  let at = 0;
  const all = items.map(item => {
    const x = { ...item, ...where.get(item.shotId), at };
    at = filmRound(at + item.seconds);
    return x;
  });
  const mine = only.length ? all.filter(x => only.includes(x.sceneId)) : all;
  const from = mine[0]?.at || 0, to = mine.length ? filmRound(mine.at(-1).at + mine.at(-1).seconds) : 0;
  const shots = mine.map(x => ({ ...x, at: filmRound(x.at - from) }));
  const sounds = [];
  for (const p of filmSoundPlan(film, episode, items)) {
    const end = Math.min(p.to, to), length = Math.max(0.5, p.take.seconds || p.to - p.from);
    const kind = p.loop ? 'tone' : 'shotId' in p.sound ? 'effects' : 'music';
    let t = Math.max(p.from, from), skip = p.loop ? (t - p.from) % length : t - p.from;
    // a room tone is shorter than its scenes: the file is laid again and again
    while (end - t > 0.02) {
      const seconds = filmRound(p.loop ? Math.min(end - t, length - skip) : end - t);
      // music that is cut into or off by the scene has no fade there
      sounds.push({ kind, sound: p.sound, take: p.take, at: filmRound(t - from), from: filmRound(skip), seconds, gain: p.gain, fadeIn: t - p.from > 0.02 ? 0 : p.fadeIn, fadeOut: p.to - end > 0.02 ? 0 : p.fadeOut });
      if (!p.loop) break;
      t = filmRound(t + seconds);
      skip = 0;
    }
  }
  return { seconds: filmRound(to - from), shots, lines: shots.flatMap(x => filmShotLines(film, x)), sounds };
}

// an episode that is too long for one timeline, in parts of about 20 minutes that are cut between scenes
const FILM_PART_SECONDS = 1200;
function filmPackParts(items, most = FILM_PART_SECONDS) {
  const scenes = new Map(), parts = [];
  for (const x of items) scenes.set(x.sceneId, filmRound((scenes.get(x.sceneId) || 0) + x.seconds));
  let total = 0;
  for (const [id, seconds] of scenes) {
    if (!parts.length || total + seconds > most) { parts.push([]); total = 0; }
    parts.at(-1).push(id);
    total = filmRound(total + seconds);
  }
  return parts;
}
// The loudness of one piece between the seconds `from` and `to` of the timeline, as points to go straight
// between: [second after `from`, loudness]. The fades of the piece, as Play has them.
function filmGainPoints(piece, from, to) {
  const end = piece.at + piece.seconds, { at, fadeIn = 0, fadeOut = 0 } = piece;
  const loud = t => (piece.gain ?? 1) * Math.max(0, Math.min(1, fadeIn ? (t - at) / fadeIn : 1, fadeOut ? (end - t) / fadeOut : 1));
  const turns = [at, at + fadeIn, end - fadeOut, end, ...(fadeIn && fadeOut ? [(at * fadeOut + end * fadeIn) / (fadeIn + fadeOut)] : [])];
  return [from, ...turns.filter(t => t > from && t < to).sort((a, b) => a - b), to].map(t => [t - from, loud(t)]);
}

/* ---- the media files of a package ---- */
const FILM_MEDIA_DIR = { video: 'video', dialogue: 'dialogue', music: 'music', effects: 'effects', tones: 'effects' };
// every take the timeline lays, once, with the start of its file name
function filmMediaList(film, episode, timeline) {
  const found = new Map(), shots = new Map(episode.scenes.flatMap(s => s.shots).map(s => [s.id, s]));
  const add = (take, kind, ...name) => { if (!found.has(take.id)) found.set(take.id, { take, kind, base: name.filter(Boolean).join('_') }); };
  for (const x of timeline.shots) {
    if (!x.take) continue;
    const codes = x.take.shotIds.map(id => shots.get(id)?.code).filter(Boolean);
    add(x.take, 'video', episode.code, filmSpanCode(codes[0] || x.shot.code, codes.at(-1) || x.shot.code));
  }
  for (const l of timeline.lines) if (l.voice) add(l.voice, 'dialogue', episode.code, shots.get(l.shotId).code, filmSlug(filmSpeakerName(film, l.line), 20) || 'line');
  for (const s of timeline.sounds) {
    const name = filmSlug(s.sound.name, 24);
    if (s.kind === 'tone') add(s.take, 'tones', 'tone-' + (name || 'room'));
    else if (s.kind === 'effects') add(s.take, 'effects', episode.code, shots.get(s.sound.shotId)?.code, name || filmSlug(s.sound.prompt, 24) || 'effect');
    else if (film.themes.includes(s.sound)) add(s.take, 'music', 'theme-' + (name || 'music'));
    else add(s.take, 'music', episode.code, 'music-' + (name || 'cue'));
  }
  return [...found.values()];
}
// The address of a media file for the editor. Only the user knows where the save folder lies on that
// computer; without it the name alone is written, and the editor asks for the files.
function filmPathUrl(folder, parts) {
  const base = String(folder || '').trim().split(/[\\/]+/).filter(Boolean);
  const coded = list => list.map(x => encodeURIComponent(x).replace(/%3A/gi, '%3a')).join('/');
  return base.length ? 'file://localhost/' + coded([...base, ...parts]) : coded(parts.slice(-1));
}

/* ---- the timeline as FCP 7 XML, which Resolve and Premiere open ---- */
const filmXmlText = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const filmRateXml = r => `<rate><timebase>${r.timebase}</timebase><ntsc>${r.ntsc ? 'TRUE' : 'FALSE'}</ntsc></rate>`;
// `media`: take id -> { name, url, channels, seconds, and for a clip rate, frames, width, height, sampleRate }.
// What has no entry there is left as a gap. Returns the XML and what each track holds.
function filmXml({ name, rate, width, height, timeline, media }) {
  const frame = seconds => Math.round(seconds * rate.fps);
  const groups = [
    { name: 'sound of the clips', channels: 2, least: 1, lanes: [] },
    { name: 'dialogue', channels: 1, least: 2, lanes: [] },
    { name: 'music', channels: 2, least: 1, lanes: [] },
    { name: 'effects', channels: 2, least: 1, lanes: [] },
    { name: 'room tone', channels: 2, least: 0, lanes: [] }
  ];
  const [clips, dialogue, music, effects, tones] = groups, video = [];
  let ids = 0;
  // one use of a file: at `at` seconds of the timeline, from the second `from` of the file
  const item = (m, type, at, from, seconds, more) => {
    const own = m.rate || rate, start = frame(at);
    let end = frame(filmRound(at + seconds));
    const most = m.frames ?? Math.round(m.seconds * own.fps), length = Math.round((end - start) / rate.fps * own.fps);
    const first = Math.max(0, Math.min(Math.round(from * own.fps), most - length));
    if (!m.frames) end = Math.min(end, start + most - first);   // a sound is never longer than its file
    return end > start ? { id: `clipitem-${++ids}`, m, type, own, most, start, end, in: first, out: Math.min(most, first + length), enabled: true, gain: 1, channel: 1, ...more } : null;
  };
  // on the first track of the group that is free there
  const place = (group, items) => {
    let lane = group.lanes.find(l => l.at(-1)[0].end <= items[0].start);
    if (!lane) group.lanes.push(lane = []);
    lane.push(items);
  };
  for (const x of timeline.shots) {
    const m = x.take && media.get(x.take.id);
    const picture = m && item(m, 'video', x.at, x.from, x.seconds);
    if (!picture) continue;
    const heard = Array.from({ length: Math.min(2, m.channels) }, (_, c) => item(m, 'audio', x.at, x.from, x.seconds, { channel: c + 1, enabled: !x.quiet }));
    const link = [picture, ...heard];
    for (const one of link) one.link = link;
    video.push(picture);
    if (heard.length) place(clips, heard);
  }
  const lay = (group, at, from, seconds, take, gain) => {
    const m = media.get(take.id);
    if (!m) return;
    const items = Array.from({ length: group.channels }, (_, c) => item(m, 'audio', at, from, seconds, { channel: c + 1, gain })).filter(Boolean);
    if (!items.length) return;
    if (items.length > 1) for (const one of items) one.link = items;
    place(group, items);
  };
  for (const l of [...timeline.lines].sort((a, b) => a.from - b.from)) if (l.voice) lay(dialogue, l.from, 0, l.voice.seconds, l.voice, 1);
  for (const s of [...timeline.sounds].sort((a, b) => a.at - b.at)) lay({ music, effects, tone: tones }[s.kind], s.at, s.from, s.seconds, s.take, s.gain);

  const tracks = [], told = ['V1: the clips', 'V2: empty, for patches'];
  for (const group of groups) {
    const lanes = Math.max(group.least, group.lanes.length), first = tracks.length + 1;
    for (let l = 0; l < lanes; l++) {
      for (let c = 0; c < group.channels; c++) tracks.push({ items: (group.lanes[l] || []).map(x => x[c]).filter(Boolean), output: group.channels > 1 ? c + 1 : 0 });
    }
    if (lanes) told.push(`A${first}${tracks.length > first ? '-A' + tracks.length : ''}: ${group.name}`);
  }
  video.forEach((one, i) => Object.assign(one, { track: 1, clip: i + 1 }));
  tracks.forEach((t, k) => t.items.forEach((one, i) => Object.assign(one, { track: k + 1, clip: i + 1 })));

  const files = new Map();   // a file is written in full once; later uses name its number
  const file = one => {
    const { m, own } = one;
    if (files.has(m)) return { no: files.get(m), xml: `<file id="file-${files.get(m)}"/>` };
    const no = files.size + 1;
    files.set(m, no);
    const picture = one.type === 'video' || m.frames != null ? `<video><samplecharacteristics><width>${m.width}</width><height>${m.height}</height></samplecharacteristics></video>` : '';
    const sound = m.channels ? `<audio><samplecharacteristics><depth>16</depth><samplerate>${m.sampleRate || 48000}</samplerate></samplecharacteristics><channelcount>${m.channels}</channelcount></audio>` : '';
    return { no, xml: `<file id="file-${no}"><name>${filmXmlText(m.name)}</name><pathurl>${filmXmlText(m.url)}</pathurl>${filmRateXml(own)}<duration>${one.most}</duration><media>${picture}${sound}</media></file>` };
  };
  const clipItem = one => {
    const f = file(one), stereo = one.link?.filter(o => o.type === 'audio').length > 1;
    const level = one.gain === 1 ? '' : '<filter><effect><name>Audio Levels</name><effectid>audiolevels</effectid><effectcategory>audiolevels</effectcategory><effecttype>audiolevels</effecttype><mediatype>audio</mediatype>'
      + `<parameter><parameterid>level</parameterid><name>Level</name><valuemin>0</valuemin><valuemax>3.98109</valuemax><value>${one.gain}</value></parameter></effect></filter>`;
    return `<clipitem id="${one.id}"><masterclipid>masterclip-${f.no}</masterclipid><name>${filmXmlText(one.m.name)}</name><enabled>${one.enabled ? 'TRUE' : 'FALSE'}</enabled>`
      + `<duration>${one.most}</duration>${filmRateXml(one.own)}<start>${one.start}</start><end>${one.end}</end><in>${one.in}</in><out>${one.out}</out>${f.xml}`
      + (one.type === 'audio' ? `<sourcetrack><mediatype>audio</mediatype><trackindex>${one.channel}</trackindex></sourcetrack>` : '') + level
      + (one.link || []).map(o => `<link><linkclipref>${o.id}</linkclipref><mediatype>${o.type}</mediatype><trackindex>${o.track}</trackindex><clipindex>${o.clip}</clipindex>${stereo && o.type === 'audio' ? '<groupindex>1</groupindex>' : ''}</link>`).join('')
      + '</clipitem>';
  };
  const track = (items, output = 0) => `<track>\n${items.map(one => clipItem(one) + '\n').join('')}${output ? `<outputchannelindex>${output}</outputchannelindex>` : ''}</track>`;
  const marker = x => `<marker><name>${filmXmlText([x.shot.code, x.shot.framing].filter(Boolean).join(' '))}</name><comment>${filmXmlText([x.shot.action, x.shot.viewer && 'Viewer asks: ' + x.shot.viewer, 'Tension ' + x.shot.tension].filter(Boolean).join(' | '))}</comment><in>${frame(x.at)}</in><out>-1</out></marker>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4">
<sequence id="sequence-1">
<name>${filmXmlText(name)}</name><duration>${frame(timeline.seconds)}</duration>${filmRateXml(rate)}
<media>
<video>
<format><samplecharacteristics>${filmRateXml(rate)}<width>${width}</width><height>${height}</height><anamorphic>FALSE</anamorphic><pixelaspectratio>square</pixelaspectratio><fielddominance>none</fielddominance></samplecharacteristics></format>
${track(video)}
<track></track>
</video>
<audio>
<numOutputChannels>2</numOutputChannels>
<format><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics></format>
${tracks.map(t => track(t.items, t.output)).join('\n')}
</audio>
</media>
<timecode>${filmRateXml(rate)}<string>00:00:00:00</string><frame>0</frame><displayformat>NDF</displayformat></timecode>
${timeline.shots.map(marker).join('\n')}
</sequence>
</xmeml>
`;
  return { xml, tracks: told };
}

/* ---- subtitles ---- */
// rows of at most `most` letters; a longer word is cut
function filmWrapText(text, most = 42) {
  const rows = [];
  for (const word of text.split(' ')) {
    for (const part of word.match(new RegExp(`.{1,${most}}`, 'gu')) || []) {
      if (rows.length && rows.at(-1).length + 1 + part.length <= most) rows[rows.length - 1] += ' ' + part;
      else rows.push(part);
    }
  }
  return rows;
}
function filmSrtTime(seconds) {
  const ms = Math.round(seconds * 1000);
  return `${filmTwo(Math.floor(ms / 3600000))}:${filmTwo(Math.floor(ms / 60000) % 60)}:${filmTwo(Math.floor(ms / 1000) % 60)},${String(ms % 1000).padStart(3, '0')}`;
}
// two rows at most, on screen at least 1 s and at most 7 s, never two at once
function filmSrt(lines) {
  const cues = [];
  for (const { line, from, to } of [...lines].sort((a, b) => a.from - b.from)) {
    const rows = filmWrapText(filmSubtitleText(line)), parts = [];
    for (let i = 0; i < rows.length; i += 2) parts.push(rows.slice(i, i + 2).join('\n'));
    const letters = parts.reduce((n, p) => n + p.length, 0);
    let at = from;
    for (const text of parts) {
      const end = at + (to - from) * text.length / letters;
      cues.push({ from: at, to: end, text });
      at = end;
    }
  }
  let free = 0;
  return cues.map((c, i) => {
    const from = Math.max(c.from, free);
    free = Math.min(Math.max(c.to, from + 1), from + 7, Math.max(cues[i + 1]?.from ?? Infinity, from + 1));
    return `${i + 1}\n${filmSrtTime(from)} --> ${filmSrtTime(free)}\n${c.text}\n`;
  }).join('\n');
}

/* ---- the shot list ---- */
const filmTimecode = (frames, base) => [frames / base / 3600, frames / base / 60 % 60, frames / base % 60, frames % base].map(n => filmTwo(Math.floor(n))).join(':');
// a cell that starts like a formula gets a ', so that a spreadsheet does not run it
function filmCsvCell(value) {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
// with a BOM, so that Excel shows Tamil
const filmCsv = rows => '\uFEFF' + rows.map(r => r.map(filmCsvCell).join(',') + '\r\n').join('');
function filmShotList({ film, episode, timeline, media, rate }) {
  const time = seconds => filmTimecode(Math.round(seconds * rate.fps), rate.timebase);
  const rows = [['episode', 'scene', 'shot', 'start', 'end', 'seconds', 'file', 'in', 'out', 'fps', 'action', 'camera', 'dialogue', 'viewer question', 'tension', 'model', 'prompt', 'credits']];
  for (const x of timeline.shots) {
    const m = x.take && media.get(x.take.id);
    const said = x.shot.dialogue.filter(d => d.line.trim()).map(d => `${filmSpeakerName(film, d) || 'Somebody'}: ${d.line.trim()}`).join(' | ');
    rows.push([episode.code, x.scene.code, x.shot.code, time(x.at), time(filmRound(x.at + x.seconds)), x.seconds,
      ...(m ? [m.name, x.from, filmRound(x.from + x.seconds), m.rate?.rate] : ['', '', '', '']),
      x.shot.action, x.shot.camera, said, x.shot.viewer, x.shot.tension, ...(m ? [x.take.modelKey, x.take.prompt, x.take.credits] : ['', '', ''])]);
  }
  return filmCsv(rows);
}

/* ---- what changed since the last export of the same scene or episode ---- */
// the shots that did not move: the longest row that stands in the same order in both lists
function filmKeptOrder(before, now) {
  const place = new Map(before.map((id, i) => [id, i])), rows = [];
  const longest = list => list.reduce((a, b) => b.ids.length > a.length ? b.ids : a, []);
  for (const id of now) rows.push({ at: place.get(id), ids: [...longest(rows.filter(r => r.at < place.get(id))), id] });
  return new Set(longest(rows));
}
// `before`, `now`: [[shot id, its number, its file, its first second, its seconds, its part or 0]], of all parts together
function filmWhatIsNew(before, now) {
  if (!before) return ['This is the first export of it.'];
  const old = new Map(before.map(x => [x[0], x])), here = new Set(now.map(x => x[0]));
  const kept = filmKeptOrder(before.map(x => x[0]).filter(id => here.has(id)), now.map(x => x[0]).filter(id => old.has(id)));
  const out = before.filter(x => !here.has(x[0])).map(x => `Removed: ${x[1]}`);
  for (const [id, code, file, from, seconds, part] of now) {
    const was = old.get(id);
    if (!was) out.push(`Added: ${code}${file ? ` (${file})` : ' (no clip yet)'}`);
    else if (was[2] !== file) out.push(`Another take: ${code}: ${was[2] || 'no clip'} -> ${file || 'no clip'}`);
    else if (was[3] !== from || was[4] !== seconds) out.push(`Cut changed: ${code}`);
    if (was && !kept.has(id)) out.push(`Moved: ${code}`);
    if (was?.[5] && part && was[5] !== part) out.push(`Now in part ${part}: ${code}`);
  }
  return out.length ? out : ['Nothing in the shots changed.'];
}

/* ---- the README of a package ---- */
function filmReadme({ title, what, date, base, rate, seconds, shots, tracks, fades, news, warnings, located, subtitles, long = false, muted = [], gaps = [], parted = false }) {
  const list = lines => lines.map(x => '- ' + x);
  const capcut = [
    'Put a piece of the clip for every row of shot-list.csv, in that order, trimmed from its "in" to its "out". Rows of one file can stay one piece only where the "out" of one is the "in" of the next.',
    ...(gaps.length ? [`Where there is no clip, put any still picture for exactly that long, or all that follows comes early: shot ${gaps.join(', ')}.`] : []),
    long ? 'Put capcut/dialogue.wav, capcut/music.wav and capcut/effects.wav at 0:00. If the clips are not trimmed, the sound will not fit.'
      : 'For the sound, write the package again with “Long sound files for CapCut”: without them it is not known here where each sound starts.',
    ...(long && muted.length ? [`Mute the own sound of the clip at shot ${muted.join(', ')}: a voice of the app stands in for it.`] : [])
  ];
  const find = located ? 'If clips show as missing' : 'The clips show as missing at first';
  return [
    `${title} - ${what}`,
    `Written ${date}. ${shots} shots, ${filmClock(seconds)}, ${rate.rate} frames a second.`,
    '',
    'DAVINCI RESOLVE',
    `1. Make a new project. BEFORE anything is imported, set Project Settings > Master Settings > Timeline frame rate to ${rate.rate}. It cannot be changed afterwards.`,
    `2. File > Import > Timeline (older versions: File > Import Timeline), and choose ${base}.xml from this folder.`,
    `3. ${find}: point Resolve to the "media" folder that lies beside this folder.`,
    subtitles ? `4. Subtitles: File > Import > Subtitle, choose ${base}.srt, and put it at the start of the timeline.` : 'There are no lines, so there is no subtitle file.',
    '',
    'PREMIERE PRO',
    `File > Import, and choose ${base}.xml. ${find}: choose Locate and point to the "media" folder.${subtitles ? ` Import ${base}.srt and drag it to the start.` : ''}`,
    '',
    'CAPCUT',
    'CapCut opens no timeline file, so every cut has to be made by hand:',
    ...capcut.map((text, i) => `${i + 1}. ${text}`),
    subtitles ? `Subtitles: Captions > Add captions, choose ${base}.srt.` : 'There are no subtitles.',
    'For more than about 40 shots use another editor, or export scene by scene.',
    '',
    'TRACKS',
    ...tracks,
    'Music, effects and room tone have the volume they have in the app. Fades are not in the file.',
    ...(fades.length ? ['Set these yourself:', ...list(fades)] : []),
    '',
    parted ? 'NEW SINCE THE LAST EXPORT (of the whole episode)' : 'NEW SINCE THE LAST EXPORT',
    ...list(news),
    ...(warnings.length ? ['', 'PLEASE LOOK AT', ...list(warnings)] : []),
    ''
  ].join('\r\n');
}

/* ---- what the user should know before and after writing ---- */
// `timeline`, `infos` (take id -> filmMp4Info), `read`: ids of the takes whose file was read
function filmPackWarnings(film, episode, timeline, infos, read, rate) {
  const out = [], some = ids => {
    const labels = [...new Set(ids)].map(id => filmShotLabel(episode, id));
    return labels.slice(0, 10).join(', ') + (labels.length > 10 ? ` and ${labels.length - 10} more` : '');
  };
  const shots = timeline.shots, inScope = new Set(shots.map(x => x.shotId)), clips = shots.filter(x => x.take);
  const say = (list, text) => { if (list.length) out.push(`${text}: shot ${some(list.map(x => x.shotId))}`); };
  say(shots.filter(x => !x.take), 'No clip, so there is a gap of the right length');
  say(clips.filter(x => x.take.id !== x.shot.approvedTakeId), 'Not approved; the newest ready clip is used');
  say(timeline.lines.filter(l => l.missing), 'A line without its voice');
  say(timeline.lines.filter(l => film.speech === 'dialogue' && l.line.onScreen && !l.line.way), 'Nobody was chosen to say a line; its subtitle is timed over the shot');
  say(clips.filter(x => x.take.shotIds.length > 1 && !x.take.cuts[x.shotId].sure), 'A cut inside a clip that was never confirmed');
  const video = x => infos.get(x.take.id)?.video;
  say(clips.filter(x => read.has(x.take.id) && !video(x)), 'The clip is not an MP4 that could be read; its length and frame rate are assumed, and its sound is left out');
  say(clips.filter(x => video(x) && filmRateOf(video(x).fps) !== rate.rate), `Another frame rate than ${rate.rate}; the editor converts it, which may look less smooth`);
  say(clips.filter(x => video(x) && !video(x).steady), 'Uneven frame times');
  say(clips.filter(x => ['hvc1', 'hev1'].includes(video(x)?.codec)), 'HEVC video, which not every editor plays');
  say(clips.filter(x => video(x) && Math.min(video(x).width, video(x).height) < Math.min(...filmSizeOf(film)) * 0.95), `Smaller than the ${film.resolution} of the film`);
  const silent = [...episode.audio.music.map(c => [film.themes.find(t => t.id === c.themeId) || c, c.fromShotId, 'music']), ...episode.audio.effects.map(e => [e, e.shotId, 'effect'])]
    .filter(([sound, shotId]) => inScope.has(shotId) && !filmPickedTake(sound));
  for (const [sound, shotId, kind] of silent) out.push(`The ${kind} "${filmTrim(sound.name) || 'no name'}" at shot ${filmShotLabel(episode, shotId)} has no sound yet`);
  return out;
}
/* ===== END FILM PACKAGE HELPERS ===== */

/* ---------- gathering ---------- */
// the approved clip of a shot, and nothing else
const filmApprovedTake = (scene, shot) => scene.takes.find(t => t.id === shot.approvedTakeId && t.state === 'ready' && t.cuts[shot.id]) || null;
// an episode of the film: the open one, else as it is stored
const filmPackEpisode = async id => filmState.episode?.id === id ? filmState.episode : filmLoadEpisode(id);
// Changes the film and one of its episodes, open or not, and saves them; false when that failed. The answer
// has to be that of this write: a conflict loads the film again only a moment later.
async function filmPackKeep(film, episodeId, change) {
  if (!await filmSave()) return false;
  const episode = await filmPackEpisode(episodeId);
  if (filmState.film !== film || !episode) return false;
  change(film, episode);
  filmState.dirty.add(film).add(episode);
  return filmSave();
}
// a take by its id: of a scene, or of a sound of the film or the episode
const filmPackTake = (film, episode, id) => [...episode.scenes.flatMap(s => [...s.takes, ...s.voices]), ...filmSounds(film, episode).flatMap(s => s.takes)].find(t => t.id === id);

// Everything the package of one episode is made of. `gaps`: 'gap' or 'newest', for a shot without an approved
// clip. `fetch`: a file that is only on Kie is downloaded now.
async function filmPackLoad(film, episode, sceneId, gaps, fetch) {
  const file = async take => (fetch ? await resolveOutputBlob(take) : take.blobId ? await getBlobRecord(take.blobId) : null);
  // a sound whose length was never read would be left out without a word
  for (const take of [...episode.scenes.flatMap(s => s.voices), ...filmSounds(film, episode).flatMap(s => s.takes)]) {
    if (take.state !== 'ready' || take.seconds) continue;
    const blob = await file(take);
    if (blob) take.seconds = await filmDecode(blob).then(s => filmRound(s.duration), () => 0);
  }
  const pick = gaps === 'gap' ? filmApprovedTake : filmShownTake;
  // chosen once: a clip can arrive from Kie while the files are being read
  const chosen = new Map(episode.scenes.flatMap(scene => scene.shots.map(shot => [shot.id, pick(scene, shot)])));
  const blobs = new Map(), infos = new Map(), lost = new Set(), extra = [];
  for (const scene of episode.scenes) {
    if (sceneId && scene.id !== sceneId) continue;
    for (const shot of scene.shots) {
      const take = chosen.get(shot.id);
      if (!take || blobs.has(take.id) || lost.has(take.id)) continue;
      const blob = await file(take), no = filmShotLabel(episode, shot.id);
      if (blob) {
        blobs.set(take.id, blob);
        infos.set(take.id, await filmMp4Info(blob));
      } else if (take.url && !fetch) extra.push({ shotId: shot.id, text: `The clip of shot ${no} is only on Kie; it is downloaded when the package is written` });
      else {
        lost.add(take.id);
        extra.push({ shotId: shot.id, text: `The file of the clip of shot ${no} is gone, so there is a gap` });
      }
      const shots = filmShotsOf(scene, take.shotIds), source = filmSourceTake(scene, take);
      if (shots.length !== take.shotIds.length) continue;
      const now = filmClip(film, scene, shots, { frame: source.frame, route: source.modelKey });
      if (take.base && now.prompt !== take.base) extra.push({ shotId: shot.id, text: `Shot ${no} has changed since its take` });
      else if (source.pictures.length && filmPictureKeys(now.plan.start ? [now.plan.start] : now.plan.pictures.map(p => p.item)).join() !== source.pictures.join()) {
        extra.push({ shotId: shot.id, text: `The pictures of shot ${no} (a person, the place, a thing or the start frame) have changed since its take` });
      }
    }
  }
  const items = filmFitItems(filmPlayItems(film, episode.scenes, (scene, shot) => {
    const take = chosen.get(shot.id);
    return take && !lost.has(take.id) ? take : null;
  }), infos);
  // for the list before writing; writing says it itself for what it could not get
  if (!fetch) {
    const timeline = filmTimeline(film, episode, items, sceneId);
    const used = new Map([
      ...timeline.lines.filter(l => l.voice).map(l => [l.voice, `the voice at shot ${filmShotLabel(episode, l.shotId)}`]),
      ...timeline.sounds.map(s => [s.take, `the ${{ tone: 'room tone', effects: 'effect', music: 'music' }[s.kind]} “${filmTrim(s.sound.name) || 'no name'}”`])
    ]);
    for (const [take, what] of used) if (!take.url && !await file(take)) extra.push({ text: `The file of ${what} is gone` });
  }
  return { items, blobs, infos, extra };
}

/* ---------- writing ---------- */
// the samples of a sound at 48,000 a second as a WAV file; this also drops the silence an MP3 starts with
async function filmWavOf(blob, stereo) {
  const sound = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await blob.arrayBuffer());
  const left = sound.getChannelData(0), right = sound.numberOfChannels > 1 ? sound.getChannelData(1) : left;
  const channels = stereo ? [left, right] : left === right ? left : left.map((v, i) => (v + right[i]) / 2);
  return new Blob([filmWavBytes(channels, 48000)], { type: 'audio/wav' });
}
// One long sound file for CapCut: `pieces` ({ take, at, from, seconds, gain, fadeIn, fadeOut }) mixed a minute
// at a time, so that a whole episode is never in memory. Returned as { size, stream() }, as a Blob has them.
function filmMixFile(pieces, seconds, channels, blobs) {
  const rate = 48000, frames = Math.round(seconds * rate), minute = rate * 60;
  return {
    size: 44 + frames * channels * 2,
    stream() {
      const decoded = new Map();
      let at = -1;
      return new ReadableStream({
        async pull(out) {
          if (at < 0) { at = 0; return out.enqueue(new Uint8Array(filmWavHead(frames, channels, rate))); }
          if (at >= frames) return out.close();
          const length = Math.min(minute, frames - at), from = at / rate, to = (at + length) / rate;
          const context = new OfflineAudioContext(channels, length, rate);
          for (const piece of pieces) {
            if (piece.at >= to || piece.at + piece.seconds <= from) continue;
            const id = piece.take.id;
            if (!decoded.has(id)) decoded.set(id, await context.decodeAudioData(await blobs.get(id).arrayBuffer()));
            const source = context.createBufferSource(), gain = context.createGain();
            source.buffer = decoded.get(id);
            source.connect(gain).connect(context.destination);
            const [first, ...points] = filmGainPoints(piece, from, to);
            gain.gain.setValueAtTime(first[1], 0);
            for (const [time, loud] of points) gain.gain.linearRampToValueAtTime(loud, time);
            const begin = Math.max(0, piece.at - from), skip = Math.max(0, from - piece.at);
            const span = Math.min(piece.seconds - skip, to - from - begin);
            if (span > 0) source.start(begin, piece.from + skip, span);
          }
          const sound = await context.startRendering();
          out.enqueue(new Uint8Array(filmWavBytes(Array.from({ length: channels }, (_, c) => sound.getChannelData(c)), rate), 44));
          at += length;
          // a sound that is not heard any more is let go
          for (const id of decoded.keys()) if (!pieces.some(p => p.take.id === id && p.at + p.seconds > to)) decoded.delete(id);
        }
      });
    }
  };
}
async function filmDirAt(root, parts) {
  let dir = root;
  for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true });
  return dir;
}
const filmSizeIn = (dir, name) => dir.getFileHandle(name).then(h => h.getFile()).then(f => f.size, () => -1);
// streamed, so that a long clip is not held in memory; done only when it is there with its size
async function filmPutFile(dir, name, blob, signal) {
  const handle = await dir.getFileHandle(name, { create: true });
  try {
    await blob.stream().pipeTo(await handle.createWritable(), { signal });
    if ((await handle.getFile()).size !== blob.size) throw new Error('the written file has another size');
  } catch (e) {
    // on a busy computer the writer holds the file a moment longer, and then it cannot be removed yet
    for (let i = 0; i < 30; i++) {
      if (await dir.removeEntry(name).then(() => true, x => x.name !== 'NoModificationAllowedError')) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw e;
  }
}

// Where a package goes: the save folder, or one ZIP file when there is none. Paths are lists, from
// films/<folder>/ on: size (-1 when not there), put, taken (a package folder of that name), done.
async function filmFolderTarget(folder, signal) {
  const home = await filmDirAt(folderState.handle, ['films', folder]);
  await filmPutFile(home, 'UNFINISHED.txt', new Blob(['An edit package was being written and is not finished. Press “Write package” again: what is here already is not copied twice.\r\n']), signal);
  const dirOf = path => filmDirAt(home, path.slice(0, -1));
  return {
    size: async path => filmSizeIn(await dirOf(path), path.at(-1)),
    put: async (path, data) => filmPutFile(await dirOf(path), path.at(-1), data, signal),
    taken: name => home.getDirectoryHandle(name).then(() => true, () => false),
    done: async () => {
      await home.removeEntry('UNFINISHED.txt').catch(() => {});
      return `${folderState.handle.name}/films/${folder}`;
    }
  };
}
const FILM_ZIP_MOST = 1.5e9;   // it is put together in the browser, which has a limit
async function filmCrc(blob) {
  let crc = 0;
  for (const reader = blob.stream().getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) return crc;
    crc = crc32(value, crc);
  }
}
// inside as in the save folder, so that the folder path means the same: the place where it is unzipped
function filmZipTarget(folder, name, signal) {
  const entries = [];
  return {
    size: async () => -1,
    put: async (path, data) => {
      // Chrome says "Failed to fetch" for any stream that breaks, which tells the user nothing
      const blob = data instanceof Blob ? data : await new Response(data.stream()).blob().catch(() => { throw new Error('the sound could not be mixed'); });
      entries.push({ name: ['films', folder, ...path].join('/'), data: blob, crc: await filmCrc(blob) });
      signal.throwIfAborted();
    },
    taken: async () => false,
    done: async () => {
      triggerDownloadBlob(buildZipBlob(entries), name);
      return name;
    }
  };
}

// The packages of the open episode, of one of its scenes, or of every episode of the film.
// `say(text, done, of)`: how far it is.
async function filmPackWrite({ sceneId, gaps, fps, whole, parts, long, zip }, say, signal) {
  const { film, episode } = filmState, lost = [], cannot = 'the film could not be saved';
  say('Reading the files…');
  const loads = [], empty = [];
  for (const id of whole ? film.episodeIds : [episode.id]) {
    // the numbers are given first, and remembered
    if (!await filmPackKeep(film, id, (f, e) => {
      f.folder ||= `${filmSlug(f.title) || 'film'}_${f.id.slice(-6)}`;
      filmGiveCodes(f, e, sceneId);
    })) throw new Error(cannot);
    const one = await filmPackEpisode(id);
    const load = await filmPackLoad(film, one, sceneId, gaps, true);
    signal.throwIfAborted();
    if (filmTimeline(film, one, load.items, sceneId).shots.length) loads.push({ episode: one, load });
    else empty.push(`${one.code}: No shots, so there is no package of it`);
  }
  if (!loads.length) throw new Error('there are no shots');
  // one frame rate for all of it: an editor keeps one in a project
  const infos = new Map(loads.flatMap(l => [...l.load.infos]));
  const rate = filmRate(Number(fps) || filmCommonRate(loads.flatMap(l => filmTimeline(film, l.episode, l.load.items, sceneId).shots), infos));

  const packs = loads.flatMap(({ episode: one, load }) => {
    const list = parts && !sceneId ? filmPackParts(load.items) : [sceneId];
    return list.map((only, i) => ({ episode: one, load, only, part: list.length > 1 ? i + 1 : 0, parts: list.length, timeline: filmTimeline(film, one, load.items, only) }));
  });
  const needs = new Map();   // take id -> the file of it
  for (const pack of packs) {
    const list = filmMediaList(film, pack.episode, pack.timeline);
    pack.ids = new Set(list.map(n => n.take.id));
    for (const need of list) {
      if (needs.has(need.take.id)) continue;
      need.pack = pack;
      need.blob = need.kind === 'video' ? pack.load.blobs.get(need.take.id) : await resolveOutputBlob(need.take);
      if (!need.blob) lost.push({ id: need.take.id, text: `The file of a sound is gone: ${need.base}` });
      needs.set(need.take.id, need);
    }
  }
  const blobs = new Map([...needs].map(([id, need]) => [id, need.blob]));
  if (zip) {
    const sounds = [...needs.values()].filter(n => n.kind !== 'video' && n.blob).reduce((sum, n) => sum + n.take.seconds * 96000 * (n.kind === 'dialogue' ? 1 : 2), 0);
    const size = [...needs.values()].filter(n => n.kind === 'video' && n.blob).reduce((sum, n) => sum + n.blob.size, sounds)
      + (long ? packs.reduce((sum, p) => sum + p.timeline.seconds * 96000 * 5, 0) : 0);
    if (size > FILM_ZIP_MOST) throw new Error(`it would be about ${(size / 1e9).toFixed(1)} GB, too large for a ZIP (up to ${FILM_ZIP_MOST / 1e9} GB). Export scene by scene, or use a computer with a save folder`);
  }

  const now = new Date();
  const stamp = `${now.getFullYear()}-${filmTwo(now.getMonth() + 1)}-${filmTwo(now.getDate())}_${filmTwo(now.getHours())}-${filmTwo(now.getMinutes())}`;
  const zipName = `${film.folder}_${whole ? 'film' : loads[0].episode.code}_${stamp}.zip`;
  const target = zip ? filmZipTarget(film.folder, zipName, signal) : await filmFolderTarget(film.folder, signal);

  // a file in `media` is never written over: a take keeps its name, and a new name is one nothing has had
  const used = [...needs.values()].filter(n => n.blob), names = new Set(film.mediaNames);
  for (const need of used) {
    need.path = name => ['media', FILM_MEDIA_DIR[need.kind], name];
    let name = need.take.fileName, size = name ? await target.size(need.path(name)) : -1;
    if (!name || need.kind === 'video' && size > 0 && size !== need.blob.size) {
      let n = 1;
      // a server does not always say what it sends: a clip is an .mp4 unless it is clearly something else
      const said = inferExt(need.blob.type, need.take.url);
      const ext = need.kind !== 'video' ? 'wav' : !infos.get(need.take.id) && ['webm', 'mov'].includes(said) ? said : 'mp4';
      do name = `${need.base}_v${filmTwo(n++)}.${ext}`; while (names.has(name) || await target.size(need.path(name)) > 0);
      need.take.fileName = name;
      names.add(name);
      size = -1;
    }
    need.there = size > 0;
  }
  // the names have to be remembered before a file is written under them
  for (const { episode: one } of loads) {
    if (!await filmPackKeep(film, one.id, (f, e) => {
      for (const need of used) {
        const take = filmPackTake(f, e, need.take.id);
        if (take) take.fileName = need.take.fileName;
      }
      f.mediaNames = [...new Set([...f.mediaNames, ...names])];
    })) throw new Error(cannot);
  }

  // a failure says which file it was
  const named = (name, work) => work().catch(e => {
    if (signal.aborted) throw e;
    throw new Error(`${name}: ${e.message}`);
  });
  const todo = used.filter(n => !n.there);
  for (const [i, need] of todo.entries()) {
    signal.throwIfAborted();
    say(`File ${i + 1} of ${todo.length}: ${need.take.fileName}`, i, todo.length);
    await named(need.take.fileName, async () => target.put(need.path(need.take.fileName), need.kind === 'video' ? need.blob : await filmWavOf(need.blob, need.kind !== 'dialogue')));
  }

  const media = new Map(used.map(({ take, kind, pack }) => {
    const name = take.fileName, url = filmPathUrl(film.editPath, ['films', film.folder, 'media', FILM_MEDIA_DIR[kind], name]);
    if (kind !== 'video') return [take.id, { name, url, seconds: take.seconds, channels: kind === 'dialogue' ? 1 : 2 }];
    const info = pack.load.infos.get(take.id), [width, height] = filmSizeOf(film);
    if (!info) return [take.id, { name, url, rate, frames: Math.round(Math.max(...Object.values(take.cuts).map(c => c.out)) * rate.fps), width, height, channels: 0 }];
    const { video, audio } = info;
    return [take.id, { name, url, rate: filmRate(filmRateOf(video.fps)), frames: video.frames, width: video.width, height: video.height, channels: audio?.channels || 0, sampleRate: audio?.rate }];
  }));

  // what each episode holds now, all its parts together: a shot that goes to another part is not "removed"
  const key = sceneId || 'episode';
  const held = new Map(loads.map(({ episode: one }) => [one.id, packs.filter(p => p.episode === one).flatMap(p =>
    p.timeline.shots.map(x => [x.shotId, x.shot.code, x.take && media.get(x.take.id)?.name || '', x.from, x.seconds, p.part]))]));
  const warnings = [...empty], folders = [], order = [], unsaved = 'The package is written, but the film could not be saved, so the next export cannot say what is new since this one';
  for (const [i, { episode: one, load, part, parts: of, timeline, ids }] of packs.entries()) {
    say(packs.length > 1 ? `Timeline ${i + 1} of ${packs.length}…` : 'Writing the timeline…', i, packs.length);
    const scene = one.scenes.find(s => s.id === sceneId);
    const base = scene ? `${one.code}_${scene.code}` : part ? `${one.code}_p${part}` : one.code;
    let folder = `${base}_${stamp}`;
    for (let n = 2; await target.taken(folder); n++) folder = `${base}_${stamp}-${n}`;
    const inPack = new Set(timeline.shots.map(x => x.shotId));
    const mine = [...new Set([...load.extra.filter(x => inPack.has(x.shotId)).map(x => x.text), ...filmPackWarnings(film, one, timeline, load.infos, new Set(load.blobs.keys()), rate)])];
    const what = (scene ? `scene ${one.scenes.indexOf(scene) + 1}${filmTrim(scene.title) ? ': ' + filmTrim(scene.title) : ''}` : filmTrim(one.title) || 'the whole episode')
      + (part ? `, part ${part} of ${of}` : '');
    const [width, height] = filmSizeOf(film);
    const { xml, tracks } = filmXml({ name: `${filmTitle(film)} ${base}`, rate, width, height, timeline, media });
    const fades = timeline.sounds.filter(s => s.kind === 'music' && (s.fadeIn || s.fadeOut))
      .map(s => `${media.get(s.take.id)?.name || s.sound.name} at ${filmTimecode(Math.round(s.at * rate.fps), rate.timebase)}: fade in ${s.fadeIn} s, fade out ${s.fadeOut} s`);
    const spoken = timeline.lines.filter(l => filmSubtitleText(l.line));
    const readme = filmReadme({
      title: filmTitle(film), what, date: now.toLocaleString('en-GB'), base, rate, seconds: timeline.seconds, shots: timeline.shots.length,
      tracks, fades, news: filmWhatIsNew(one.exports[key], held.get(one.id)), parted: of > 1,
      warnings: [...mine, ...lost.filter(x => ids.has(x.id)).map(x => x.text)],
      gaps: timeline.shots.filter(x => !(x.take && media.get(x.take.id))).map(x => `${filmShotLabel(one, x.shotId)} (${x.seconds} s)`), located: !!filmTrim(film.editPath), subtitles: spoken.length > 0,
      long, muted: timeline.shots.filter(x => x.take && x.quiet).map(x => filmShotLabel(one, x.shotId))
    });
    for (const [name, text] of [[`${base}.xml`, xml], ...(spoken.length ? [[`${base}.srt`, filmSrt(spoken)]] : []),
      ['shot-list.csv', filmShotList({ film, episode: one, timeline, media, rate })], ['README.txt', readme]]) {
      await named(name, () => target.put([folder, name], new Blob([text])));
    }
    if (long) {
      const own = list => list.filter(p => blobs.get(p.take.id));
      const files = [
        ['dialogue', 1, timeline.lines.filter(l => l.voice).map(l => ({ take: l.voice, at: l.from, from: 0, seconds: l.voice.seconds, gain: 1 }))],
        ['music', 2, timeline.sounds.filter(s => s.kind === 'music')],
        ['effects', 2, timeline.sounds.filter(s => s.kind !== 'music')]
      ];
      for (const [name, channels, pieces] of files) {
        signal.throwIfAborted();
        say(`${name}.wav for CapCut…`);
        await named(`capcut/${name}.wav`, () => target.put([folder, 'capcut', `${name}.wav`], filmMixFile(own(pieces), timeline.seconds, channels, blobs)));
      }
    }
    warnings.push(...mine.map(w => whole ? `${one.code}: ${w}` : w));
    folders.push(folder);
    order.push(`${i + 1}. ${folder} - ${what}, ${filmClock(timeline.seconds)}`);
  }
  // the order of a film of several timelines
  if (whole && packs.length > 1) {
    let name = `film_${stamp}.txt`;
    for (let n = 2; await target.size([name]) >= 0; n++) name = `film_${stamp}-${n}.txt`;
    await target.put([name], new Blob([[`${filmTitle(film)} - the whole film`, `${rate.rate} frames a second in every timeline: one Resolve project takes them all.`, '', ...order, ''].join('\r\n')]));
  }
  const place = await target.done();
  // remembered only now that the package is out: a ZIP that failed was never given to the user
  for (const { episode: one } of loads) {
    if (!await filmPackKeep(film, one.id, (f, e) => { e.exports[key] = held.get(one.id); })) warnings.push(unsaved);
  }
  const unique = [...new Set([...warnings, ...lost.map(x => x.text)])];
  if (warnings.includes(unsaved)) unique.sort((a, b) => (b === unsaved) - (a === unsaved));
  return { place: zip || folders.length > 1 ? place : `${place}/${folders[0]}`, packages: folders.length, written: todo.length, kept: used.filter(n => n.there).length, warnings: unique };
}

/* ---------- the button ---------- */
function filmPackOpen(sceneId = '') {
  const { film, episode } = filmState, scene = episode?.scenes.find(s => s.id === sceneId);
  const shots = (scene ? [scene] : episode?.scenes || []).flatMap(s => s.shots.map(shot => [s, shot]));
  // on the list of episodes, or in an episode without shots, the whole film is what is left
  if (!shots.length && (scene || film.episodeIds.length < (episode ? 2 : 1))) return toast('There are no shots to export yet.', 'warn');
  const choice = { gaps: 'newest', fps: '', whole: shots.length ? '' : 'whole', parts: '', long: '' };
  // another tab changed the film, and it was loaded again: this dialog still holds the older one
  const old = () => filmState.film !== film || filmState.episode !== episode;
  const unallowed = () => !!folderState.handle && !folderState.ready;
  let busy = null, turn = 0;

  const dialog = document.createElement('dialog');
  dialog.className = 'film-play film-package';
  dialog.setAttribute('aria-label', 'Edit package');
  const choose = (label, key, options) => filmField(label, choice, key, film, { options, after: () => look() });
  const gaps = choose('Shots without an approved clip', 'gaps', [['newest', 'Newest ready clip'], ['gap', 'A gap as long as the shot']]);
  const fps = choose('Frame rate of the film', 'fps', [['', 'Automatic'], ...FILM_RATES.map(r => [String(r), `${r} frames a second`])]);
  const whole = choose('What to export', 'whole', [['', 'This episode'], ['whole', `The whole film: ${film.episodeIds.length} episodes`]]);
  whole.hidden = !!scene || !shots.length || film.episodeIds.length < 2;
  // another episode may need it, when the whole film can be chosen
  gaps.hidden = whole.hidden && !choice.whole && shots.every(([s, shot]) => filmApprovedTake(s, shot));
  const parts = choose('A long episode', 'parts', [['', 'One timeline'], ['parts', 'Parts of about 20 minutes, cut between scenes']]);
  parts.hidden = true;
  const long = choose('Long sound files for CapCut', 'long', [['', 'Not needed'], ['long', 'Write them too']]);
  const path = filmField('Folder path on the editing computer: where the save folder lies there, or where you unzip', film, 'editPath', film, { placeholder: 'D:\\Films', wide: true });
  const list = sheetText('ul', 'film-package-list', ''), status = sheetText('div', 'film-package-status', ''), bar = document.createElement('progress');
  status.setAttribute('role', 'status');
  const note = sheetText('div', 'film-warn', '');

  const show = warnings => list.replaceChildren(...warnings.map(w => sheetText('li', '', w)));
  // what would be in the package now; reads only the start of each file
  const look = async () => {
    const mine = ++turn;
    if (old()) return paint();
    if (unallowed()) {   // without it every file in the folder would look gone
      show([]);
      return filmSet(status, 'Allow access to the save folder to see what would be in the package.');
    }
    try {
      const loads = [];
      for (const id of choice.whole ? film.episodeIds : [episode.id]) {
        const one = await filmPackEpisode(id);
        if (one) loads.push({ one, load: await filmPackLoad(film, one, sceneId, choice.gaps, false) });
      }
      if (mine !== turn || !dialog.isConnected || busy) return;
      const all = loads.map(x => ({ ...x, timeline: filmTimeline(film, x.one, x.load.items, sceneId) }));
      const common = filmCommonRate(all.flatMap(x => x.timeline.shots), new Map(all.flatMap(x => [...x.load.infos])));
      const rate = filmRate(Number(choice.fps) || common);
      fps.querySelector('option').textContent = `Automatic (${common})`;
      parts.hidden = !!scene || !all.some(x => x.timeline.seconds > FILM_PART_SECONDS);
      show(all.flatMap(({ one, load, timeline }, i) => (timeline.shots.length
        ? [...new Set([...load.extra.map(x => x.text), ...filmPackWarnings(film, one, timeline, load.infos, new Set(load.blobs.keys()), rate)])]
        : ['No shots, so there is no package of it']).map(w => choice.whole ? `Episode ${i + 1}: ${w}` : w)));
      const total = all.reduce((sum, x) => sum + x.timeline.shots.length, 0);
      filmSet(status, `${filmPlural(total, 'shot')}, ${filmClock(all.reduce((sum, x) => sum + x.timeline.seconds, 0))}${choice.whole ? `, ${filmPlural(all.filter(x => x.timeline.shots.length).length, 'episode')}` : ''}.`);
    } catch (e) { filmSet(status, 'The files could not be looked at: ' + e.message); }
  };

  const run = async zip => {
    if (old()) return paint();
    busy = new AbortController();   // before anything is waited for, so that a second press does nothing
    turn++;
    paint();
    const say = (text, done, of) => {
      filmSet(status, text);
      if (of) Object.assign(bar, { max: of, value: done });
      else bar.removeAttribute('value');
    };
    const locked = lock => {
      if (!lock) throw new Error('another tab is writing a package');
      return filmPackWrite({ ...choice, sceneId, zip }, say, busy.signal);
    };
    try {
      if (!zip && !folderState.ready) await allowFolder();   // needs this tap
      if (!zip && !folderState.ready) return say('Allow access to the save folder, then press “Write package” again.');
      const done = await (navigator.locks ? navigator.locks.request('kie-film-package', { ifAvailable: true }, locked) : locked(true));
      say(zip ? `Downloaded “${done.place}”. Unzip it on the editing computer and open the README.txt in it.`
        : `${done.packages > 1 ? `${done.packages} packages written into` : 'Written into'} “${done.place}”: ${filmPlural(done.written, 'new media file')}, ${done.kept} there already. Open README.txt in ${done.packages > 1 ? 'each' : 'it'}.`);
      show(done.warnings);
    } catch (e) {
      say(busy.signal.aborted ? `Stopped.${zip ? '' : ' Press “Write package” to go on: what is written is not copied again.'}` : 'Not finished: ' + e.message);
    } finally {
      busy = null;
      paint();
    }
  };
  const write = sheetButton('btn-primary btn-sm film-package-write', 'Write package', () => run(false));
  const zip = sheetButton('btn-primary btn-sm film-package-zip', 'Download as ZIP', () => run(true));
  const stop = sheetButton('btn-sm film-package-stop', 'Stop', () => busy?.abort());
  const folder = sheetButton('btn-soft btn-sm', 'Choose a save folder', async () => { await chooseFolder(); paint(); });
  const close = sheetButton('btn-sm film-package-close', 'Close', () => dialog.close());
  const paint = () => {
    filmSet(note, old() ? 'The film was changed somewhere else and loaded again. Close this and open “Edit package” again.'
      : folderState.handle ? '' : !folderSupported() ? 'This page cannot write into a folder, so the package comes as one ZIP file (up to 1.5 GB).'
        : 'No save folder is chosen. Choose one, or download the package as a ZIP (up to 1.5 GB).');
    note.hidden = !note.textContent;
    folder.hidden = !folderSupported() || !!folderState.handle;
    write.hidden = old() || !folderState.handle;
    zip.hidden = old() || !!folderState.handle;
    write.disabled = zip.disabled = close.disabled = !!busy;
    stop.hidden = bar.hidden = !busy;
    for (const el of [gaps, fps, whole, parts, long, path]) el.querySelector('select, input').disabled = !!busy || old();
  };
  dialog.append(
    sheetText('h3', 'film-h', scene ? `Edit package of the scene “${scene.title.trim() || 'No title'}”` : episode ? 'Edit package of the episode' : 'Edit package of the film'),
    sheetText('div', 'muted', 'The clips, the sound, a timeline for DaVinci Resolve and Premiere, subtitles and a shot list. Free: nothing is sent.'),
    filmBox('film-fields', whole, gaps, fps, parts, long, path),
    sheetText('div', 'muted', 'With the path empty, the editor shows the clips as missing once, and you point it to the “media” folder.'),
    list, note, status, bar, filmBox('film-play-buttons', write, zip, stop, folder, close));
  dialog.oncancel = e => { if (busy) e.preventDefault(); };
  dialog.onclose = () => { turn++; busy?.abort(); dialog.remove(); };
  document.body.append(dialog);
  paint();
  dialog.showModal();
  filmSet(status, 'Looking at the files…');
  // asked now, while the press on “Edit package” still counts
  Promise.resolve(unallowed() && allowFolder()).then(() => { paint(); look(); });
}
