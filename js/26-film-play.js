'use strict';
/* =========================
   FILM, Play: a scene or an episode, shot by shot, with what there is of each shot: its part of a clip,
   else its start frame, else its words. What is made of the sound is heard with it: the lines in our voice,
   music, effects and room tone. Free, and nothing is sent. Two players take turns, so that the next clip is
   loaded while one plays.
   ========================= */
const filmTakeUrl = async take => (take.blobId && await getBlobObjectUrl(take.blobId)) || take.url;

function filmPlay(sceneId = '') {
  const { film, episode } = filmState;
  const all = filmPlayItems(film, episode.scenes), items = sceneId ? all.filter(x => x.sceneId === sceneId) : all;
  if (!items.length) return toast('There are no shots to play yet.', 'warn');
  // where each played shot begins in the episode, for what lies over several shots
  const begins = [];
  let t = all.slice(0, all.indexOf(items[0])).reduce((sum, x) => sum + x.seconds, 0);
  for (const item of items) { begins.push(t); t += item.seconds; }
  const parts = filmSoundPlan(film, episode, all), players = new Map();

  const dialog = document.createElement('dialog');
  dialog.className = 'film-play';
  dialog.setAttribute('aria-label', 'Play');
  const videos = [0, 1].map(() => Object.assign(document.createElement('video'), { playsInline: true, preload: 'auto' }));
  const picture = document.createElement('img'), words = sheetText('div', 'film-stage-text', '');
  picture.alt = '';
  const stage = filmBox('film-stage', ...videos, picture, words);
  stage.style.aspectRatio = film.aspect.replace(':', ' / ');

  // the tension map of what is played: a bar for each shot, the lit one plays now
  const total = items.reduce((sum, x) => sum + x.seconds, 0) || 1;
  let before = 0;
  const bars = items.map(x => {
    const high = Math.max(0.5, x.tension) * 10, from = before;
    before += x.seconds;
    return filmSvg('rect', { x: `${from / total * 100}%`, width: `${x.seconds / total * 100}%`, y: `${100 - high}%`, height: `${high}%` });
  });
  const map = filmSvg('svg', { class: 'film-play-map', role: 'img', 'aria-label': 'Tension of the shots. The lit one plays now.' });
  map.append(...bars);

  let i = 0, front = 0, playing = true, elapsed = 0, turn = 0, muted = false, lines = [], spoken = false;
  // the lines in our voice, one after the other from where the shot has them
  const voice = new Audio();
  const sayNext = async () => {
    const take = lines.shift(), mine = turn;
    if (!take) return;
    const url = await filmTakeUrl(take);
    if (mine !== turn) return;
    voice.src = url;
    if (playing) voice.play().catch(() => {});
  };
  voice.onended = sayNext;
  const load = (video, take) => {
    if (video.dataset.take === take.id) return video.loading;
    video.dataset.take = take.id;
    return video.loading = filmTakeUrl(take).then(url => { if (video.dataset.take === take.id) video.src = url; });
  };
  const here = () => {
    const item = items[i], scene = episode.scenes.find(s => s.id === item.sceneId);
    return { item, scene, shot: scene?.shots.find(s => s.id === item.shotId) };
  };
  const setPlaying = on => {
    playing = on;
    play.textContent = on ? 'Pause' : 'Play';
    const video = videos[front];
    if (!on) [...videos, voice, ...players.values()].forEach(v => v.pause());
    else {
      if (items[i].take) video.play().catch(() => {});
      if (voice.getAttribute('src') && !voice.ended) voice.play().catch(() => {});
    }
  };

  async function show(n) {
    i = n;
    elapsed = 0;
    spoken = false;
    const mine = ++turn, { item, scene, shot } = here(), { take } = item;
    lines = [];
    voice.pause();
    voice.removeAttribute('src');
    if (scene && !scene.played) {
      scene.played = true;
      filmTouch(episode);
    }
    if (take && videos[front].dataset.take !== take.id) front = 1 - front;
    videos.forEach((v, k) => { v.hidden = !take || k !== front; if (v.hidden) v.pause(); });
    picture.hidden = !!take || !item.picture;
    words.hidden = !!take;
    words.textContent = item.text || 'Nothing is written for this shot.';
    picture.removeAttribute('src');
    if (!take && item.picture) {
      const src = (item.picture.blobId && await getBlobObjectUrl(item.picture.blobId)) || item.picture.remoteUrl;
      if (mine !== turn) return;
      if (src) picture.src = src;
    }
    bars.forEach((bar, k) => bar.classList.toggle('on', k === i));
    label.textContent = `Shot ${episode.scenes.indexOf(scene) + 1}.${(scene?.shots.indexOf(shot) ?? 0) + 1} · tension ${item.tension} of 10 · ${i + 1} of ${items.length}`;
    bored.setAttribute('aria-pressed', !!shot?.bored);
    if (take) {
      const video = videos[front];
      await load(video, take);
      if (mine !== turn) return;
      // two shots that follow each other in one file play on without a jump
      if (Math.abs(video.currentTime - item.from) > 0.25) video.currentTime = item.from;
      video.muted = muted || item.quiet;
      if (playing) video.play().catch(() => {});
    }
    lines = [...item.voices];
    const next = items.slice(i + 1).find(x => x.take && x.take.id !== take?.id);
    if (next) {
      const other = videos[take ? 1 - front : front];
      load(other, next.take).then(() => { if (mine === turn) other.currentTime = next.from; });
    }
  }

  // a clip that cannot be loaded is played as if it were not made
  videos.forEach(video => video.onerror = () => {
    const broken = video.dataset.take;
    for (const item of items) if (item.take?.id === broken) item.take = null;
    delete video.dataset.take;
    show(i);
  });

  const label = sheetText('span', 'film-play-label', '');
  const play = sheetButton('btn-primary btn-sm film-play-pause', 'Pause', () => {
    if (!playing && i === items.length - 1) show(0);
    setPlaying(!playing);
  });
  const mute = sheetButton('btn-sm', 'Mute', () => {
    muted = !muted;
    for (const v of videos) v.muted = muted || items[i].quiet;
    for (const v of [voice, ...players.values()]) v.muted = muted;
    mute.textContent = muted ? 'Sound on' : 'Mute';
  });
  const bored = sheetButton('btn-sm film-bored', 'I got bored here', () => {
    const { shot } = here();
    if (!shot) return;
    shot.bored = !shot.bored;
    bored.setAttribute('aria-pressed', shot.bored);
    filmTouch(episode);
  });
  dialog.append(stage, map, label, filmBox('film-play-buttons',
    sheetButton('btn-sm', '← Shot', () => show(Math.max(0, i - 1))), play, sheetButton('btn-sm', 'Shot →', () => show(Math.min(items.length - 1, i + 1))),
    mute, bored, sheetButton('btn-sm film-play-close', 'Close', () => dialog.close())));

  // how far the shot that is shown has played
  const inShot = () => {
    const { take, from, seconds } = items[i], video = videos[front];
    return !take ? elapsed : video.dataset.take === take.id ? Math.min(seconds, Math.max(0, video.currentTime - from)) : 0;
  };
  // music, effects and room tone as they are at this moment of the episode
  const lay = at => {
    for (const part of parts) {
      let player = players.get(part);
      if (at < part.from || at >= part.to) { player?.pause(); continue; }
      if (!player) {
        player = Object.assign(new Audio(), { loop: part.loop, muted });
        players.set(part, player);
        filmTakeUrl(part.take).then(url => { if (dialog.isConnected) player.src = url; });
      }
      if (!player.getAttribute('src')) continue;
      const want = part.loop && player.duration ? (at - part.from) % player.duration : at - part.from;
      if (Math.abs(player.currentTime - want) > 0.4) player.currentTime = want;
      player.volume = filmSoundGain(part, at);
      if (player.paused && !player.ended) player.play().catch(() => {});
    }
  };

  const timer = setInterval(() => {
    if (!playing) return;
    const { take, from, seconds, talkAt } = items[i], video = videos[front], at = inShot();
    lay(begins[i] + at);
    if (!spoken && at >= Math.min(talkAt, Math.max(0, seconds - 0.2))) { spoken = true; sayNext(); }
    const over = take ? video.dataset.take === take.id && (video.ended || video.currentTime >= from + seconds - 0.05)
      : (elapsed += 0.1) >= seconds;
    if (!over) return;
    if (i < items.length - 1) show(i + 1);
    else setPlaying(false);
  }, 100);
  dialog.onclose = () => {
    clearInterval(timer);
    turn++;
    [...videos, voice, ...players.values()].forEach(v => v.pause());
    dialog.remove();
  };
  document.body.append(dialog);
  dialog.showModal();
  show(0);
}
