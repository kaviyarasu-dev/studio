'use strict';
/* =========================
   AGENT: the HyperFrames skills, ready-made like the ones in 17b.
   Adapted from HyperFrames (https://github.com/heygen-com/hyperframes: skills/ at commit eedccbb,
   the registry catalogue at commit 6ce8d4c). Copyright HeyGen, Apache License 2.0, see
   HYPERFRAMES-LICENSE.txt. Changed for this app: the instructions are rewritten for a chat that
   has no terminal, the reference files carry a note saying so, and what needs a terminal is left
   out. The video player and preview are in 18f-agent-composition.js and preview.html.
   ========================= */
AGENT_BUILTIN_SKILLS.push(
  {
    name: "hyperframes",
    description: "Make a video, or change one, as a web page rendered to video (HyperFrames): motion graphics, launch and promo films, explainers, charts and maps, title cards, kinetic type, lyric and music videos, vertical reels, captions and cards over footage. Load it before show_composition. For footage that a Kie video model generates, use the studios instead.",
    instructions: `# HyperFrames in this app

HyperFrames turns a web page into a video: the page holds one paused timeline, and the renderer seeks it frame by frame, so every render is the same. Here you write that page and send it with show_composition. The app checks it, runs it once, plays it in the chat, and offers a .zip from which the user makes the MP4 on a computer. It costs no Kie credits.

## What you can and cannot do here
- You cannot run anything: no terminal, no \`npx\`, no Studio, no registry install, no website capture, no HeyGen account. The reference files of this skill were written for people with a terminal. Take their design advice, skip their commands, and never say you ran one. Where they speak of \`compositions/\` files, \`SPEC.md\` or \`REVIEW.md\`, ignore that: here the video is one index.html.
- You cannot see the video. Never describe how it looks as if you had watched it. Check your own numbers before you send: sizes, positions, text lengths, times.
- The MP4 is made only on a computer with Node.js 22.19+ and FFmpeg (the "hyperframes-cli" skill). A phone can watch the preview and download, not render.

## How to work
1. Decide length, size and look from what the video is for. Ask one short question only when the answer changes everything (the words that must appear, which photo). Defaults: 1920×1080 for YouTube and presentations, 1080×1920 for reels, shorts and status, 1080×1080 for a square post; 30 fps; 8 to 20 seconds unless they ask for more.
2. For a film longer than about 15 seconds that tells something: read the file of its kind (\`types/…\`) and \`story.md\`, offer three short storylines in words and wait for their pick, unless they asked for the file straight away.
3. Plan the beats with times: what appears when, what stays, what leaves.
4. Media: use what they already have as asset sources. For new pictures, clips or speech, load the "media-use" skill.
5. Write the page and call show_composition. Fix every error it returns and send the whole file again.
6. Reply briefly: the beats in a line or two, and what they can change.

For a change, send the whole file again with that change only. Build what was asked: no voiceover, captions, music or other aspect ratio unless they ask or the source calls for it.

## The page
Start from this. It has passed \`hyperframes lint\` and renders.

\`\`\`html
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=1080, height=1920">
<script src="https://cdn.jsdelivr.net/npm/gsap@3/dist/gsap.min.js"></script>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  #root { position: relative; width: 1080px; height: 1920px; overflow: hidden; background: #101223; color: #fff; font-family: Montserrat, sans-serif; }
  .scene { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 60px; padding: 120px 90px 320px; text-align: center; }
  h1 { font-size: 110px; font-weight: 800; line-height: 1.15; }
  p { font-size: 56px; }
  img { width: 600px; height: 600px; object-fit: cover; border-radius: 40px; }
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="8" data-width="1080" data-height="1920">
  <section id="hook" class="clip scene" data-start="0" data-duration="4" data-track-index="0">
    <h1 id="hook-title">Your headline here</h1>
    <p id="hook-line">One short supporting line</p>
  </section>
  <section id="offer" class="clip scene" data-start="4" data-duration="4" data-track-index="0">
    <img id="offer-photo" src="assets/photo.png" alt="">
    <h1 id="offer-title">The second beat</h1>
  </section>
</div>
<script>
  window.__timelines = window.__timelines || {};
  const tl = gsap.timeline({ paused: true });
  tl.fromTo('#hook-title', { opacity: 0, y: 70 }, { opacity: 1, y: 0, duration: 0.7, ease: 'power3.out' }, 0.2);
  tl.fromTo('#hook-line', { opacity: 0 }, { opacity: 1, duration: 0.5 }, 0.8);
  tl.fromTo('#hook-title, #hook-line', { opacity: 1 }, { opacity: 0, duration: 0.3, immediateRender: false }, 3.7);
  tl.fromTo('#offer-photo', { scale: 0.85, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.6, ease: 'back.out(1.5)' }, 4.1);
  tl.fromTo('#offer-title', { opacity: 0, y: 50 }, { opacity: 1, y: 0, duration: 0.6, ease: 'power3.out' }, 4.6);
  window.__timelines['main'] = tl;
</script>
</body>
</html>
\`\`\`

## The renderer's rules
1. Every timed element has \`class="clip"\`, \`data-start\`, \`data-duration\` (seconds) and \`data-track-index\`, and shows from start up to, not including, start + duration. What is on top is set by CSS \`z-index\`.
2. One root with \`data-composition-id\`, \`data-start="0"\`, \`data-duration\` (the length of the video), \`data-width\`, \`data-height\`; its CSS size is the same. Only the root has \`data-composition-id\`.
3. One paused GSAP timeline, registered as \`window.__timelines['<the root id>'] = tl\` after its tweens. Prefer \`fromTo\`. Never call \`tl.play()\`.
4. Everything on screen follows from the timeline's time: no \`Date\`, \`Math.random()\`, timers, \`requestAnimationFrame\`, CSS transitions, network requests or \`repeat: -1\` (use a finite repeat).
5. Never tween \`display\`, \`visibility\` or \`autoAlpha\` on a \`.clip\`; animate a child, or \`opacity\`.
6. No CSS \`transform\` on an element GSAP transforms (give the start in \`fromTo\`). Animate transforms and opacity, not left, top, width or height.
7. Media: never play, pause or seek it by script. A \`<video>\` is \`muted\` or has \`data-has-audio="true"\`; time the video itself, not its wrapper. Every \`<audio>\` has an \`id\`; level \`data-volume\`, fades \`data-fade-in\` and \`data-fade-out\`.
8. Files are \`assets/name.ext\`, with no leading slash. Scripts come only from cdn.jsdelivr.net; styles are inline or Google Fonts. Nothing else is fetched from the web.
9. Readable: margins of at least 5% of the width; on vertical video keep words out of the top 12% and the bottom 20%, where the apps draw their buttons. Text at least 40 px at 1920 wide, 44 px at 1080×1920. Make sure long lines wrap inside the frame.

Keep the page compact (usually under 25,000 characters). Write timed elements in the HTML, not by script, each with its own \`id\`.

## Fonts
These work by name: Inter, Montserrat, Outfit, Nunito, Oswald, League Gothic, Archivo Black, Space Mono, IBM Plex Mono, JetBrains Mono, EB Garamond, Playfair Display, Source Code Pro, Noto Sans JP, Roboto, Open Sans, Lato, Poppins. They have no Tamil or Hindi letters: for those add a Google Fonts link and name the family, for example
\`<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Tamil:wght@400;700;900&display=block" rel="stylesheet">\` with \`font-family: Montserrat, 'Noto Sans Tamil', sans-serif\`.

## Assets
Every \`assets/…\` file the page names goes into show_composition's \`assets\`, each with its source: \`chat:1\` (a picture attached in this chat), \`char:Name:1\` (a saved character's picture), \`history:<id>\` (an earlier result, ids from get_history; \`history:<id>:2\` for its second file), \`composer:references\`, or \`user\` for a file only they have. A \`user\` file is left out of the preview; tell them to put it in \`assets/\` before rendering. Name the file by what it is: \`.png\`/\`.jpg\` for pictures, \`.mp4\` for video, \`.mp3\`/\`.wav\` for sound.

## Reference files (read_skill_file)
- \`format.md\`: attributes, timing, scenes, media, lint messages
- \`motion.md\`: eases, titles, cuts, punch-ins, speed, holds (read for anything that should look good)
- \`story.md\`: storylines and structure · \`look.md\`: copying a look · \`film.md\`: places, maps, websites, kinetic type, music-led cuts
- \`types/launch.md\`, \`types/explainer.md\`, \`types/data.md\`, \`types/vertical.md\`, \`types/music.md\`, \`types/character.md\`, \`types/3d.md\`
- \`captions.md\`, \`overlays.md\` (cards over a talking head), \`sound.md\`, \`runtimes.md\` (GSAP, Lottie, 3D, canvas)
`,
    files: [
      { name: "format.md", text: `# Composition format (everything in one file)

## Attributes
| Attribute | Meaning |
| --- | --- |
| \`data-start\`, \`data-duration\` | seconds; the element shows over [start, start + duration), so an end state must land just before the end |
| \`data-track-index\` | the clip's lane; clips that never overlap share one. What is on top is CSS \`z-index\`, not this |
| \`data-media-start\` | where in a video or sound to begin (a trim) |
| \`data-playback-rate\` | constant speed, 0.1 to 10; for speech 0.85 to 1.15 |
| \`data-has-audio="true"\` | a \`<video>\` keeps its own sound; without it the video must be \`muted\` |
| \`data-volume\`, \`data-fade-in\`, \`data-fade-out\` | gain (1 = 0 dB, up to 3.98) and fades in seconds |
| \`data-automation\` | volume envelope: \`'{"version":1,"lanes":[{"target":"volume","points":[{"t":0,"v":1},{"t":2.5,"v":0.35}]}]}'\`, \`t\` from the clip's start |
| \`data-no-timeline\` | on the root of a still composition |
| \`data-motion-blur="on"\` | on the root: the render smears fast moves (not shown in the chat preview) |

## Timing
- \`data-start="intro + 0.5"\` starts half a second after the clip with id \`intro\` ends (the spaces are needed). A typo becomes 0.
- A \`<video>\` or \`<audio>\` without \`data-duration\` plays its full length; an \`<img>\` without one lasts 3 seconds.
- A clip inside another timed element still counts its \`data-start\` from the beginning of the video, and shows only while that element shows.
- Raise the root's \`data-duration\` if something ends after it, or it is cut.

## Scenes
- A scene is a \`<section class="clip scene">\` with its own \`data-start\` and \`data-duration\`. Animate its children, or its \`opacity\`.
- Back-to-back scenes share a track. For a crossfade, overlap two scenes on different tracks and fade the incoming one.
- Use \`fromTo\`, not \`from\`: the renderer seeks back and forth. A second tween of the same property needs \`immediateRender: false\`.
- Draw an SVG line on: \`pathLength="100"\`, CSS \`stroke-dasharray: 100 120; stroke-dashoffset: 110\`, then \`tl.to(path, { strokeDashoffset: 0, autoRound: false })\`.
- A background that is always there is not a clip: \`position: absolute; inset: 0\`.

## Pictures and video
- Full frame: \`position: absolute; left: 0; top: 0\`, width and height equal to the canvas, \`object-fit: cover\` (or \`contain\` when nothing may be cut).
- Footage: \`<video class="clip" src="assets/a.mp4" muted playsinline data-start="0" data-duration="6" data-track-index="0">\`.

## Messages of \`hyperframes lint\` on the computer
| Message | Fix |
| --- | --- |
| \`video_missing_muted\` | give the \`<video>\` \`muted\` or \`data-has-audio="true"\` |
| \`gsap_css_transform_conflict\` | set the start in \`gsap.fromTo\`, not with a CSS \`transform\` |
| \`gsap_animates_clip_element\` | animate a child of the \`.clip\`, or its opacity |
| \`video_nested_in_timed_element\` | time the \`<video>\` itself; its wrapper has no timing |
| \`media_missing_id\`, \`media_crossorigin_breaks_preview\` | give each \`<audio>\` an id; drop \`crossorigin\` |
| \`clip_ends_past_root_duration\` | raise the root's \`data-duration\` |
| \`sweep_static\` | a video of 3 s or more where nothing changes: spread the motion |
| \`nested_structure_needs_subcomposition\` | only about editing in Studio; the render is not affected |
` },
      { name: "motion.md", text: `> From the HyperFrames skills (Apache 2.0). Written for a terminal: take the advice, skip the commands. In this app the video is one index.html sent with show_composition.

# Motion

## Motion craft

Measured frame by frame from the official HyperFrames launch films. These are defaults: a reference the person gave, or a Moment that does otherwise on purpose, wins for its own beat.

- **Moves**: a fast move takes 0.3–0.6 s and carries motion blur on its own ease, peaking at its fastest frame: 6–12 px on text-sized elements, 15–20 px full-frame, horizontal-only on a horizontal move. One move is one tween.
- **Render-time blur**: for fast 2D movers, \`data-motion-blur="on"\` on the composition root smears them along their real path in preview and render (opt-in; also \`data-motion-blur-shutter\` for a longer smear, 360 is strong; \`-events="on"\` when the motion is set from a timeline callback such as a \`render(t)\` function). Suggest it when the person asks for blur or a filmic look and the piece moves fast. It draws with a per-element filter that works over WebGL and in any Chrome (cost varies by film; on two real films it cost more than capture) (spins and zooms soften rather than streak); \`data-motion-blur-tier="capture"\` opts into the truer capture, which loses anything in front of a mover and ignores blend modes. It is off for HDR renders and renders that use the engine's own sub-frame blur; distributed and \`--start\`/\`--end\` range renders blur like a whole render, and \`hyperframes render --page-motion-blur off\` renders without it. Opt a subtree out with \`data-motion-blur="off"\`, e.g. a seam that already carries its own blur. After adding it run \`hyperframes check\`. Guide: /guides/motion-blur.
- **Arrive slow, leave clean**: long-tailed ease-outs on arrivals; landing takes longer than leaving. An exit is one smooth motion, never slide, stop, then leave. Entrances that are too snappy read as glitches; slowing the whole video by about a second often fixes it.
- **Ease by role**: an arrival lands on a long tail (\`expo.out\`, \`power4.out\`), a camera move or a colour flood eases both ways (\`power2.inOut\`), a zoom through or an exit accelerates (\`power3.in\`). The same \`power2.out\` at 0.5 s on everything is the flat default that makes a film feel generated. Linear only for rotation, progress and constant speed that is the point.
- **Springs** are named by damping ratio: 1.0 never bounces, 0.7-0.85 reads premium, 0.4-0.6 playful, under 0.3 a cartoon. Position and size may bounce; opacity and colour never do. GSAP's \`elastic.out(1, 0.5)\` and \`back.out(1.4)\` are the nearest built-ins; a closed-form spring of \`t\` keeps any frame renderable on its own.
- **Exits** are 40-50% shorter than their entrances. **Overlap**: the next element starts when the previous is 30-50% done; fully sequential looks robotic, all at once looks cheap. **Stagger**: letters a frame apart, words 60-120 ms, list items 40-80 ms.
- **Beat grid**: frames per beat = fps × 60 / BPM; compute each beat from its index and round it, never add a rounded beat repeatedly (at 128 BPM and 30 fps that drifts 2 frames in 32 beats). Cut on the beat, change the layout on the bar.
- **Cuts**: cut at the fastest frame of a move, with matching direction and speed on both sides. A click into a new screen is a match cut on the click's rebound; the new screen comes in slightly large and settles.
  - Optional softer hard cut between two shots of footage: a style choice, not from the launch films, whose zoom reverses
    across the cut on purpose. On the shots' wrappers (blur sizes at 1080p; scale them with the frame), the outgoing shot
    goes to scale 1.04 and \`blur(15px)\` over its last 0.18 s (\`power2.in\`), then the incoming one starts at scale 1.075 and
    \`blur(10px)\` and settles sharp at 1 in 0.5 s (\`expo.out\`). An HDR render drops the blur from HDR clips, and iPhone
    footage is often HDR: render with \`--sdr\` to keep it.
- **Titles**: a landed title is dead still; the motion moves to the next element, the camera or the world behind. Vary the entrance within a film, never a fade and slide-up for each:
  - per word: \`blur(6px)\` → 0 and opacity 0 → 1 in 0.13 s, 0.067 s apart, no translate;
  - per word from light grey to ink, 0.07–0.1 s apart, no position change;
  - the whole line blurring in, 8 px → 0 in 0.13–0.2 s;
  - per letter for a name, 0.1 s apart, opacity 0.3 → 1 with a slight blur; never for Arabic, Persian or Urdu, whose
    letters join only inside one element: split those by word or animate the whole line;
  - behind the subject: the title between the plate and a matte of the person;
  - one word of the sentence rolling through options like a slot machine, about 0.1 s a roll.
- **Holds**: a line the viewer must read holds about 0.5 s plus 0.3 s a word, the film's last line at least 2 s; a one- or two-word chapter line may hold 0.4 s. Then exit with a blur-out and fade of 0.13–0.25 s, word by word, or with the scene's move.
- **Title size**: 4–9% of the frame height, one or two lines; quiet lines at 2.5–4% against hero words that fill 60–90% of the width. One highlighted word in the accent colour, which carries meaning.
- **Rhythm**: contrast speeds. Montages cut every 0.13–0.8 s; a demo holds one framing for 7–10 s while the UI acts; shots average 1.8–3 s with motion inside them. Hold 0.3–0.75 s before the payoff, which plays at normal speed.
- **Continuous motion that works**: the product's UI working, footage playing, a character acting, a 3D world turning, a slow orbit of a background stage (3–5° a second).
- **Defaults that look generated**: breathing, floating or pulsing loops standing in for motion on titles and UI; titles that keep sliding or scaling after they land; a slow creeping scale on a title or a slow push late in a scene; bounce on UI; click rings; every scene entering the same way; every element fading and sliding up. A character's idle and overshoot are acting, not these (\`types/character.md\`).

## Transitions with a cause

Use 3–5 kinds in a film, each caused by something on screen. Hard cuts belong inside a scene (punch-ins); at most a third of the seams between beats are hard cuts, and worlds never crossfade into each other. Measured on the official films:

| Transition               | How it is built                                                                                                                                                                     |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Zoom through a button    | the camera tracks to the button with blur (0.6 s), then the button scales from ~8% to ~250% of the frame in 0.35 s, strong ease-in; its fill becomes the next frame                 |
| Object becomes the world | a pill or card grows past the frame in 0.65 s, ease-in-out, its radius shrinking; what was around it blurs ~15 px and fades in 0.3 s; the new content fades in while it still grows |
| Morph                    | one container widens into the next (icon card → prompt box, ~110 → ~880 px in 0.2 s \`power3.out\`) with a horizontal blur 12 → 0                                                     |
| Carry across             | the result shrinks 1 → 0.6 with blur peaking at 6 px mid-move and lands inside the next app as it builds around it                                                                  |
| Colour flood             | the hero object stays while the whole ground changes colour in ~0.4 s \`power2.inOut\`                                                                                                |
| Whip                     | a horizontal or vertical smear of 0.13–0.3 s; the arriving element lands blurred and sharpens in ~0.13 s                                                                            |
| Iris from the click      | \`clip-path: circle()\` opens from the clicked point onto the next world in 0.15 s                                                                                                    |
| Dip cut                  | the outgoing frame darkens ~40% for 3 frames before a hard cut, so the cut reads as meant                                                                                           |
| Blur swap on one stage   | out: opacity → 0 with ~8 px blur in 0.13–0.2 s; in: blur → 0 in 0.13 s; the ground never cuts                                                                                       |

Registry versions: \`npx hyperframes catalog --tag transition --json\`.

| The person says        | Change                                                                                                                                       |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| "too fast"             | Slow every zoom and pan to 0.7× of its speed, nothing else                                                                                   |
| "speed this up"        | Speed the content and shorten the beat by the same amount; later beats move up; speech within 0.85–1.15, past that cut a pause or regenerate |
| "the titles move"      | Land them, then hold them dead still until they leave                                                                                        |
| "it feels like slides" | Enter the next scene through an object on screen; cut a move mid-flight                                                                      |

## The right mechanism

| Request                                 | Mechanism                                                                                                                                                                                                                |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Punch-in, zoom, pan, Ken Burns, reframe | Tween \`scale\` and \`x\`/\`y\` on a wrapper inside the clip, never on the timed media element; chain the states on one timeline                                                                                               |
| Crop or mask reveal                     | Tween \`clip-path\` or a mask on an inner wrapper; source time is untouched                                                                                                                                                |
| Constant speed change                   | \`data-playback-rate\` on the media, 0.1–10 (picture and pitch-preserved sound). Speech stays within 0.85–1.15: a spoken take that misses its slot moves the slot's edge, loses a pause or is regenerated, never stretched |
| Speed ramp                              | A \`rate\` lane in \`data-automation\` on the media (\`t\` in clip seconds, \`v\` 0.1–10, speech 0.85–1.15); it overrides the constant rate                                                                                      |
| Hold or freeze                          | Hold a final frame or a finished scene; a freeze mid-source needs a still exported first and placed as its own clip                                                                                                      |

Ready-made moves: \`npx hyperframes catalog --tag camera --json\`, or \`catalog --query "<the move>" --tag motion-primitive --json\`.

## Seeing motion

The whole-film pass (beat sheet, cuts, phone width, the craft warnings) is \`review.md\`. For one move:

- \`npx hyperframes keyframes --json [--selector '#id'] [--runtime all]\` lists keyframes and motion paths (GSAP, CSS, anime.js): property, time, value, ease.
- \`npx hyperframes keyframes --shot motion.png --selector '#id'\` draws the real element's samples over time with its path (9 samples; \`--samples N\`). \`--layout strip\` for motion in place, \`--from\`/\`--to\` for one stretch, \`--angle iso|top|side|'yaw,pitch'\` for 3D, \`--ghost\` for a \`<canvas>\`.
- \`npx hyperframes snapshot --range 2,4 --frames 8\` samples one stretch; \`--composition <id>\` samples one scene; \`--at <t,…>\` exact instants; \`--zoom '#id'\` a sharp crop; \`--angle iso\` depth and overlap.
- Against a reference video: \`snapshot --at <t,…> --against ref.mp4\` writes a side-by-side sheet.
- Assert intent instead of eyeballing it: a \`<name>.motion.json\` next to the composition makes \`check\` verify it on the seeked timeline, as errors (\`motion_appears_late\`, \`motion_out_of_order\`, \`motion_off_frame\`, \`motion_frozen\`):

\`\`\`json
{
  "assertions": [
    { "kind": "appearsBy", "selector": "#headline", "bySec": 0.5 },
    { "kind": "before", "a": "#headline", "b": "#cta" },
    { "kind": "staysInFrame", "selector": ".card" },
    { "kind": "keepsMoving", "withinSelector": ".scene" }
  ]
}
\`\`\`

## Common faults

| Symptom                            | Usual cause                                                                                                                                                                                                |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Blank or frozen scene              | Timeline registered before an async build finished, \`visibility\` tweened on a \`.clip\`, or a host id that differs from its scene's timeline key                                                             |
| Stutter or drift between renders   | Layout measured in \`onUpdate\`, \`requestAnimationFrame\` or clock time; two timelines on one property                                                                                                        |
| Jump at a cut                      | Outgoing and incoming states differ at the seam: snapshot just before and after it                                                                                                                         |
| Layer left over after a scrub back | A layer gets its first \`visibility\` tween at or after one on a layer around it, so it keeps the value it inherited there; show and hide nested layers with \`autoAlpha\` (\`check\`: \`gsap_nested_visibility\`) |
| Ease looks off at a handoff        | Speeds don't match across the seam: mirror the ease (\`power3.in\` out, \`power3.out\` in)                                                                                                                     |

Studio's keyframe diamonds and motion-path handles rewrite the GSAP script in the composition file, so the person may have changed motion since you wrote it.
` },
      { name: "story.md", text: `> From the HyperFrames skills (Apache 2.0). Written for a terminal: take the advice, skip the commands. In this app the video is one index.html sent with show_composition.

# Story

Read before building any video that tells something over about 15 s: a launch or promo, an explainer, a pull-request or changelog video, a recap, a music video with a narrative. Most weak films are good motion around no story: a list of features, three cards in a row, a logo, a URL.

Skip it for an edit to an existing project, captions or overlays on footage, and a short single-idea piece (one kinetic line, a map move, a highlight on an image), where the request is the story. When the person gave a script, a storyboard or a reference film, follow theirs. The shape of each kind of film (launch, explainer, music, data, vertical, 3D, character) is in \`types/\`.

## 1. The one thing

- **What it is**, in one line: "You can now …" for a launch, the one idea the viewer must understand for an explainer, what changed and why it matters for a pull request. A whole release ("2.0", "what's new") is not one thing: take its headline.
- **The one thing to remember** after the film ends, in the viewer's words, not the brand slogan.
- **One viewer doing one real task**, from the moment they need it to the result. That task is the spine, and one real piece of data (a query, a file, a prompt, a number) travels through it from the hook to the payoff. An explainer's spine is one concrete example worked through.
- Keep facts (what it does, real numbers, real labels) apart from creative choices (angle, tone, look). Every claim on screen traces to the source: the site, the PR, the docs or the person's words. Use the person's own copy verbatim.
- What the source does not say stays unsaid: never derive a claim it did not make ("40 min to 2 min" is not "20× faster"), mark an example number as illustrative, and show a screen you cannot get as a labelled placeholder, not a drawn one.

## 2. Three storylines, then one

Write three. They are three different films, not three titles on one film: each has its own **world** (where it happens and what it looks like), its own **device** (what the story is) and its own **form** (how the camera and the cuts carry it). Sketch five or more ideas first, a line each pairing a device with a form (tables below); drop those the subject cannot carry well, and of the rest keep the three that differ most. Make one of the three the bold one you would not have picked first. Each says:

- its name, its device and form in a few words, and in two sentences what the viewer sees and feels;
- the first two seconds, exactly;
- its beats in one line (\`hook → … → end card\`);
- its look in one line: ground, type, the one material or treatment, taken from the subject or the brand (\`look.md\`);
- its sound in one line (\`sound.md\` §1).

The storylines are words: build nothing for any of them before one is picked. Pick a storyline for its story: the one a stranger would follow and remember, with people or a situation they know, ahead of the most striking picture. Picking a storyline picks its look and its sound. Then write the picked one as \`SPEC.md\`.

Put your recommendation first, with the reason in one clause, and save all three in the project as \`STORYLINES.md\` so a later turn can switch.

- **The person is there to answer:** show the three and stop once until they pick. A mix ("A's opening with C's middle") is one storyline. Ask nothing else unless only they can answer it (real screens you cannot capture, narrated or music only). State everything else in one assumption line: the length as a range, the aspect, music or voice, and every paid item (a HeyGen voice, an avatar, catalog music) with the free option beside it.
- **They asked for the file or for no stops:** take your recommendation, build it, and name the other two in one line each in your reply.
- With a storyboard (\`storyboard.md\`), the picked storyline becomes the board's frames.

| Device                        | What the viewer sees                                                                    |
| ----------------------------- | --------------------------------------------------------------------------------------- |
| A moment in someone's day     | a person, a time stamp, the message that creates the need ("launch is tomorrow")        |
| A character does the work     | a mascot or a cursor carries, drags, draws and reacts; every cut has a cause            |
| The feature as the hook       | the feature happening to a recognisable image in the first half second                  |
| The result first              | the finished output plays, then the camera pulls back to show where it came from        |
| One object across apps        | the thing being made travels from one app into the product, which keeps working on it   |
| Life before and after         | the old way as a scene (one person drowning in tabs), then the new way                  |
| Type carries the argument     | giant kinetic type, colour fields and grids that cut on the beat                        |
| A number lands                | one real number earned by a scene, then made physical                                   |
| A question with the input     | "What if you could make a video from your ⟨website⟩?", the blank filled by a real input |
| The object is the explanation | a machine or model whose working is the idea; the camera tours through it               |

| Form                       | What the viewer sees                                                                         |
| -------------------------- | -------------------------------------------------------------------------------------------- |
| One continuous take        | the camera never cuts; it pushes, pulls and travels from one world into the next             |
| Object-to-object chain     | every shot ends on the thing that opens the next: a button becomes a card becomes a phone    |
| An endless zoom            | the camera dives into a detail that turns out to be the next world, again and again          |
| A flight through one world | a 3D set, a map or a desk the camera travels across; each idea is a stop on the route        |
| Cut on the beat            | hard cuts on the music, type and colour fields changing every half beat                      |
| Match cuts                 | one shape holds while everything around it changes: a circle becomes a lens, a wheel, a logo |
| Split screen to one        | several panes play at once, then collapse into the one that matters                          |
| One frame that rebuilds    | a single composition keeps rearranging itself and never leaves the frame                     |

A pitch where all three are plain cuts between scenes has not tried the forms. Before and after: the new side moves calmly while the old side churns; never mock a named competitor. A recap asks one question first so each piece answers it.

## 3. The hook

The first two seconds are the densest of the film, and frame 0 is the thumbnail: never black, never a logo alone. Open on the feature working on something recognisable, a real moment that creates the need, a question with the input inside it, a sentence whose last word becomes the picture, or the bug itself. Then let the old way fail on screen (the wait, the wall of text, the wrong result) before the product brings relief; the proof is often the same shot improved in front of the viewer. Typing into a prompt box as the opener, with nothing else on screen, is the tell of a generated film; as a story step a few seconds in, it is fine.

## 4. Beats

A common shape for a launch of about 35 s; scale it, let the device bend it, and take another type's shape from its file in \`types/\`:

| Beat     | Share | Job                                                                                       |
| -------- | ----- | ----------------------------------------------------------------------------------------- |
| Hook     | ~8%   | the world and the need, or the feature already working                                    |
| Tension  | ~12%  | the old way failing on screen, or a gag                                                   |
| Reveal   | ~8%   | the product or idea named as a title, about 20–30% in                                     |
| Proof    | ~40%  | the real task in the real UI as 3–6 verbs (_paste, pick, watch it build, ship_), one each |
| Payoff   | ~20%  | the output arrives, already moving: the biggest visual moment, once, 60–80% in            |
| Claim    | ~8%   | the one thing, in one line                                                                |
| End card | ~8%   | the mark carried in, the name and the call to action land and hold 2–3 s                  |

In each verb beat keep only what the cursor touches and what proves the line; delete the rest of the screen. The process runs fast; the payoff plays at normal speed. Length follows the story (a feature launch is usually 20–45 s); a length in the request is a range, never padded.

## 5. Worlds

A film visits several worlds, each with its own background, light and scale (a desktop, the product on a brand gradient, a white void with a character, live action), never one dark canvas with small UI floating in it. Enter each world through an object already on screen: the thing clicked becomes the next shot. Keep one home stage to return to, one carrier the eye follows, and the palette and type constant across worlds.

## 6. Copy and voice

- Titles take at most 6 words a line, one line on screen at a time, no trailing periods; an explainer's lines may run to about 10. A line holds about 0.3 s a word plus 0.5 s, and the last line at least 2 s.
- Show, don't list: no bullet slides or three-card rows. When similar things repeat, each gets its own idea and layout.
- Real numbers only, from the source. The first line is never "Introducing", "Meet" or the logo; after the pain, "Introducing X" is fine. Never "unlock", "seamless", "supercharge", "game-changer", "revolutionize", "effortless", or "in seconds" unless measured.
- Read the lines alone: a stranger gets the pitch. Watch the pictures alone: they tell the same story.
- No voiceover unless the request or the source calls for one; then the screen never repeats the spoken sentence word for word. Without a voice, large titles and the product's own text carry the words, over music and effects (\`sound.md\`).

## 7. The brand

The mark lands once, with weight, usually on the end card; before it the brand shows only inside the product and the story, never docked small in a corner. The end card is built, not a still: the mark is carried in, typed or wiped in. The accent colour is rationed: one highlighted word, the payoff, the end card.

## 8. Tells of a generated film

The defaults a film falls into when nothing is decided are banned by name in \`spec.md\` ("BANNED by default"): a dark void with small things floating in it, glow and particles, the cream-paper-serif-mono-label look, everything fading and sliding up, three cards in a row, the docked logo. Beyond those, for a story:

- every scene entering the same way, or the same move beat after beat;
- side-by-side panels and floating cards standing in for a scene;
- titles that keep sliding or shrinking after they land; breathing or floating loops standing in for motion on titles and UI (a character's idle breath is acting, \`types/character.md\`).

When a first render shows any of them, name which, take the replacement from the subject, the brand or the medium, and add it to the BANNED line of \`SPEC.md\`.
` },
      { name: "look.md", text: `> From the HyperFrames skills (Apache 2.0). Written for a terminal: take the advice, skip the commands. In this app the video is one index.html sent with show_composition.

# The look

Left alone, the same brief comes out with the same look run after run, and banning that look only moves it to the next default. Outside input breaks it, in this order: the project's design spec, a real brand, a reference image or film the person gave you, the subject's own world. Settle it before the first scene, as numbers in the LOOK line (below).

## The project's design spec

Read the first of \`frame.md\`, \`design.md\`, \`DESIGN.md\` at the project root that exists; ignore the rest.

- **Frontmatter is normative**: \`colors\`, \`typography\`, \`spacing\`, \`components\`. Quote hex values, families and weights exactly; never round or invent them.
- **The prose is intent**: what the look is for, Do's and Don'ts. Follow it for judgment, not values.
- **Brand, not layout**: hex, fonts, weight relationships and Do's and Don'ts are strict; type sizes, spacing, border weight and decoration are yours to scale for video. A 1px border or a 6% shadow from a web page vanishes on screen.

## From a brand

- A website: \`npx hyperframes capture <url> --json\` writes screenshots, the copy (\`extracted/visible-text.txt\`), images, logos, \`extracted/tokens.json\` (colours, fonts) and \`extracted/design-styles.json\` under its output folder. Look at the screenshots before choosing anything. A capture that exits non-zero, prints \`ok: false\` or writes \`BLOCKED.md\` failed: take no brand data from its partial files.
- Figma: \`npx hyperframes figma tokens <fileKey>\` (\`/figma\`).
- Images the person attached: take palette and type from what you see.

Use the brand's own fonts when the capture shipped their files or they are bundled (\`format.md\`); otherwise download the family's \`.woff2\` into \`assets/fonts/\` with an \`@font-face\`, or pick the closest bundled family and say so.

## From a reference

A reference film or image gives its grammar, never its content: shot lengths, how titles enter and leave, the transitions, the palette roles, the type's scale and weight. Snapshot it next to yours (\`snapshot --at <t,…> --against ref.mp4\`) and write the grammar down, marking what you measured apart from what you guessed.

## Presets

The presets are slide-deck looks: use one when the person names it, or for a deck (\`/slideshow\`), never as the fallback for a film without a brand. Each folder in \`../assets/frame-presets/\` holds a \`FRAME.md\` spec, a \`caption-skin.html\` and a \`frame-showcase.html\` contact sheet. To use one, copy its \`FRAME.md\` to the project root as \`frame.md\`, then read it as above; its fonts that aren't bundled need \`@font-face\` files. The two HTML files are reference code: read them for treatments, never mount them.

| Preset              | Look                                                                                           |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| \`biennale-yellow\`   | Museum catalogue: parchment, deep indigo ink, solar-yellow blooms, Instrument Serif, hairlines |
| \`blockframe\`        | Loud neobrutalist: 4px black borders, hard shadows, candy pastels, Inter 900 caps              |
| \`blue-professional\` | Consulting restraint: cream canvas, one cobalt accent, Space Grotesk + Inter, tinted cards     |
| \`bold-poster\`       | Vintage editorial poster: Shrikhand tilted display, Baskerville, tomato red, double borders    |
| \`broadside\`         | Protest poster: ink-black and fire-orange planes, giant lowercase Barlow 900, mono chrome      |
| \`capsule\`           | Friendly editorial: every container a pill, cream, nine candy accents, Bodoni Moda             |
| \`cartesian\`         | Quiet catalogue: warm-stone palette, Playfair + Inter, taupe hairline grid, compass rings      |
| \`cobalt-grid\`       | Two-colour risograph: cream paper, cobalt ink, graph-paper grid, Newsreader serif              |
| \`code-editorial\`    | Developer brand book: warm paper, scarce terracotta, EB Garamond, navy code surface            |
| \`coral\`             | Bold magazine: coral, ink and cream planes at hard edges, Bebas Neue, giant numerals           |
| \`creative-mode\`     | Sparse neobrutalist: cream, 4px ink borders, Archivo Black caps, rationed accents              |
| \`daisy-days\`        | Picture book: charcoal outlines, sunny pastels, Fredoka One, hand-drawn ornaments              |
| \`editorial-forest\`  | Literary: green, pink and cream, Source Serif display, mono chrome, flat paper                 |

## The LOOK line

With no design spec, the look is the LOOK line of \`SPEC.md\` (\`spec.md\`), taken from the brand, the reference or the subject itself: its era, its materials, where it would be shown. Every part is a number (hex, px, %, a named face and weight), the ground and the hero come from a medium rather than from effects, and the BANNED line keeps it off the defaults. Inter, Space Grotesk, Instrument Serif, Geist and JetBrains Mono are where generated design lands; use them when the brand does, not by default. Copy the palette and the faces into the root variables below.

## Video facts

- Full-screen linear gradients on dark grounds band under H.264; use a radial gradient, a solid fill or a solid plus a local glow.
- An accent at 5% opacity disappears in compression: 15–25% for atmosphere, full saturation for the focal element.

## Make it re-brandable

Declare palette and fonts as variables on the root \`<html>\` and use them everywhere, so the person can re-brand from Studio's Variables panel:

\`\`\`html
<html
  data-composition-variables='[
  {"id":"color-ground","type":"color","label":"Background","default":"<ground from the plan>"},
  {"id":"color-ink","type":"color","label":"Text","default":"<ink from the plan>"},
  {"id":"color-accent","type":"color","label":"Accent","default":"<accent from the plan>"},
  {"id":"font-display","type":"string","label":"Display font","default":"<display face from the plan>"}
]'
></html>
\`\`\`

Reference them as \`var(--color-accent)\`; point a registry item's colour and font variables at the same values.
` },
      { name: "film.md", text: `> From the HyperFrames skills (Apache 2.0). Written for a terminal: take the advice, skip the commands. In this app the video is one index.html sent with show_composition.

# Films from a source: measured facts

What is specific to HyperFrames, or was measured on shipped films, when one video is made from a website, a script, a pull request, a music track, a real place or a short motion brief. The story comes first, from \`story.md\`; the shape of each kind of film is in \`types/\`. Motion craft is in \`motion.md\`, look in \`look.md\`, sound in \`sound.md\`, captions in \`captions.md\`.

## Script and pacing

- TTS reads about 2.2 words a second. Keep a scene to about 19 words (9 s); at most two scenes may reach 26 words (12 s). 30–90 s is about 155 words or fewer; a whole film about 400 at most.
- A voiceover longer than its visuals makes the visuals pad with idle drift. Trim the script; never stretch the motion.
- Everything on screen in the first quarter of a scene, then frozen, reads as a slideshow. Reveal each piece when the voiceover names it, across the back half of the scene; write the voiceover as separate phrases so it has cue points.
- Up to about six short scenes, build them yourself in one context (about 9 min for five, against about 21 min split across sub-agents). Beyond that, give each worker two or three scenes and start them all at once; a second wave nearly doubles the time.

## From a website

- \`npx hyperframes capture <url> --json\` writes \`screenshots/full-page.png\`: a 1x plate of the whole page, taken after the scroll pass with sticky and fixed elements made static, pixel-exact for a 1920-wide viewport travelling down it. It is skipped above 16384 px tall (use \`scroll-*.png\`); pushing in past 1:1 needs its own 2x capture of that region.
- To show the site as it is, use its screenshots. Rebuilding the page in HTML drifts from the real layout; rebuild only the part that moves, or overlay captured assets at measured positions.
- \`--capture-budget\` (default 120000 ms) bounds work after navigation; \`--timeout\` bounds navigation only. Videos are not downloaded: \`capture --video <dir> --list\`, then \`--index N\`. \`asset-descriptions.md\` has vision captions only when \`OPENROUTER_API_KEY\`, \`GEMINI_API_KEY\` or \`GOOGLE_API_KEY\` is set.
- "very little text content" with an empty asset catalog means the capture is unusable even when it says \`ok: true\`. A \`logo-*.svg\` name is a guess from page structure, not proof.
- Brand tokens: link blue \`#0000EE\` and status reds and greens are never the accent; the accent is the colour that recurs across the most roles. Icon fonts (Font Awesome, icomoon, webflow-icons) are never the display or body face; a captured monospace goes to the mono role. Use only weights the brand font ships, or 600/700 render as fake bold. Every preset has a light ground: for a dark brand, swap ground and ink.
- Capture keeps each \`@font-face\` rule, \`unicode-range\` subsets included, in \`extracted/page.html\`; copying the font files alone loses which characters each covers. Name copied fonts by family, weight and style, or an upright and an italic "Regular" collide.

## From a pull request

- \`gh pr view --json files\` stops at about 100 files: page \`gh api repos/{owner}/{repo}/pulls/N/files\`.
- The PR author only opened it: credit commit authors, by commit count (\`commits[].authors[]\`); skip bots, lockfiles and \`dist/\`. Reviewers come as logins; names via \`gh api users/<login> --jq .name\`. TTS reads \`@handles\` aloud, so speak names.
- Never invent a version. Use the first non-draft release published at or after the merge; else the default branch's \`package.json\` version as "unreleased"; else only the PR URL.
- Length from size (additions + deletions), as a ceiling: ≲50 lines 20–40 s, 50–200 40–70 s, 200–600 70–110 s, ≳600 lines or 25+ files 110–180 s.
- Show 2–4 hunks of 4–12 lines; counts like +N/−M go on a stat card, not into the voiceover.
- The \`code-*\` registry blocks (\`npx hyperframes catalog --query code --json\`) are 1920×1080 scenes driven by \`window.__TOKENS\` (Shiki tokens, \`github-dark\`; \`fontStyle\` bit 1 italic, bit 2 bold) and \`window.__BLOCK\` (\`{id, effect, seq, line?, duration}\`). \`code-diff\` and \`code-morph\` need at least two states; \`code-highlight\` counts lines from 0 and \`code-scroll\` from 1; \`code-typing\` types at a fixed speed, so check characters × speed against the scene's duration. They reserve no caption band: inset the panel when captions are on.

## On music

- Library music, HeyGen's included, comes as 15–30 s loops: loop the bed to the film with a 0.4 s fade-in and a 1.5 s fade-out. A track whose opening is a quiet build drains a short film: start from a stronger later section.
- Trust beat times only on rhythmic stretches; on calm music the tracker invents a metronome, often at double tempo (\`npx hyperframes beats\` reports \`bpmConfidence\`). Cut there on phrase and energy changes; \`npx hyperframes audio --only sections,onsets,moments --json\` finds them.
- A move that must land on a hit starts 40–190 ms early; a reaction starts 0–45 ms after. The hit itself is a 0 ms \`tl.set\`: easing a hit kills it. Scenes tile the track with no gaps.
- A word meant to be read holds at least one beat. Any single treatment goes stale after about 6 s: lengthen a section with a hold or a new treatment, never by slowing tweens. On rhythmic sections give footage one clip per strong beat; on calm ones one slow push from 1.0 to 1.08.

## Maps and real places

- A real place (a city, a building, a route, a zoom from the globe to a street) is shown on real imagery. Vector outlines from Natural Earth or GeoJSON read as a diagram and lose the place; keep them for borders and labels drawn on top.
- Live tiles change between renders, so bake the camera move to video with \`scripts/bake-basemap.mjs\` (MapLibre over Esri satellite or Carto tiles; writes an all-intra MP4 and \`<NAME>-coords.json\`). From space down to a street: \`PROJECTION=globe FROM="lng,lat" CENTER="lng,lat" ZSTART=1.85 ZEND=16\` (Earth in a starfield turns from FROM to CENTER, then dives); \`--help\` lists the rest. It loads \`puppeteer-core\` only from the person's own install (their home folder, npm's global folder, or an absolute \`HYPERFRAMES_PUPPETEER_CORE\`); when it is missing, install it from the home folder with \`cd ~ && npm install --global puppeteer-core\`, never with \`npm install\` in the project. It needs network for the tiles and takes well under a second a frame, so bake once, keep the MP4, and run one bake at a time. Draw borders, pins and labels as a live SVG from those coordinates, animating them only while the camera holds.
- Credit the imagery on screen ("Esri, Maxar, Earthstar Geographics" or "© CARTO, © OpenStreetMap") in small type on a soft dark backing, so it holds contrast over bright tiles; mark it \`data-layout-ignore\` so the type floor in \`check\` skips it.

## Short motion pieces

- Kinetic type takes 3–7 English words or 4–12 Chinese characters per scene. A count-up runs 1.2–1.6 s, then holds, landing on a downbeat or a hard stop.
- A highlighter that wraps across lines: tween a custom property on a \`background-size\` band with \`box-decoration-break: clone\`. \`getTotalLength()\` can return 0 before layout; give line draw-ons a fallback.
- Hide a round-capped line with a gap longer than the path (\`stroke-dasharray="100 120"\`, \`stroke-dashoffset="110"\` on \`pathLength="100"\`), not dash = gap = offset: that leaves a dot at the end on some curves. With the hidden offset in CSS, draw the line with \`tl.to\` (see \`format.md\`).
- A point in an image guessed directly misses by 16–24% of the frame. \`scripts/locate.mjs\` narrows it with a numbered 9×9 grid, then 6×6 on the crop, then a check render (about 2% error).
` },
      { name: "captions.md", text: `> From the HyperFrames skills (Apache 2.0). Written for a terminal: take the advice, skip the commands. In this app the video is one index.html sent with show_composition.

# Captions

## Words and timings

- \`npx hyperframes transcribe <file> --json\` and a HeyGen voiceover (\`/media-use\`) give every word's start and end. Work from those as \`[{ "id": "w0", "text": "Hello", "start": 0.0, "end": 0.5 }, …]\`.
- \`npx hyperframes transcribe\` defaults to the \`small.en\` whisper model, which **translates** non-English speech into English. Pass the model: \`npx hyperframes transcribe <file> --model small.en\` for English, \`--model small --language <code>\` otherwise, \`--model medium.en\` for speech over music. It writes \`assets/transcript.json\` (its JSON names the path) and overwrites it on the next run; \`--to srt\` or \`--to vtt\` writes a sidecar.
- For Chinese, Japanese and other unspaced scripts, local transcription returns a whole sentence as one "word", sometimes in the other script (Traditional for Simplified speech). Split each segment's text into short phrases and spread its time across them by character count; check the characters against what is said.
- Whisper invents "Thank you." over silence and repeats lines over a silent tail: drop words that start inside a final silence (\`silencedetect=noise=-35dB:d=0.6\`; real speech sits around −16 to −26 dB).
- Never put two words in one timed entry, and match transcript words to caption words by position, not text, or a repeated word takes the wrong time.
- Read the transcript before using it. More than 20% \`♪\` or \`�\` tokens, or nonsense words, means it failed: retry with a larger model, or take lyrics from the person. Drop non-word tokens before building groups.

## Structure

- One sub-composition host with \`data-track-kind="captions"\` holds every caption group, so Studio shows them on one captions track and \`check\` does not time its lines against the reading floor (\`line_unread\`), as speech sets their length.
- Ready-made styles: \`npx hyperframes catalog --tag caption-style --json\`. An installed one is source you can restyle.

## Groups

- 2–3 words for high energy, 3–5 conversational, 4–6 calm. Break at a sentence end, a pause of 150 ms or more, or the word limit.
- One group visible at a time. A group opens at or before its first word's start and closes at or after its last word's end. A caption at exactly 0 s looks pre-existing: start 0.1–0.3 s in.
- Every group ends with a hard kill after its exit, or a stale group can stay on screen:

\`\`\`js
tl.to(group, { opacity: 0, duration: 0.12, ease: "power2.in" }, end - 0.12);
tl.set(group, { opacity: 0, visibility: "hidden" }, end);
\`\`\`

\`tl.set\` is an instant flip, so setting \`visibility\` on the group is fine; never tween it on a \`.clip\`.

## Fit and place

- Size each group to fit: \`window.__hyperframes.fitTextFontSize(text, { fontFamily, fontWeight, maxWidth })\` returns \`{ fontSize }\`. Defaults: \`maxWidth\` 1600 landscape, 900 portrait; base 78, minimum 42, step 2. When a word scales up for emphasis, divide \`maxWidth\` by that scale.
- A full-width absolute container, centred with text alignment. Never \`left: 50%; transform: translateX(-50%)\`, which clips at the frame edges.
- \`overflow: visible\`, not \`hidden\`, which cuts off scaled words and glows.
- Landscape: 80–120 px from the bottom. Portrait (1080×1920): the bottom edge of the caption at least 672 px from the bottom (y 1248), the lowest every 9:16 safe area allows. Never over the speaker's face; inside the 80% title-safe box.
- Position each group absolutely. In a flex column a group hidden with \`visibility: hidden\` still takes space, so the next one lands lower. In a stack that accumulates, groups in one block share one exit time, or the stack reflows.
- Fade the group or its words, not both: the opacities multiply and read as a pop. A gradient or \`background-clip: text\` fill goes on the inner text span, not the transformed container.
- Over footage, choose the blend by the brightness (0–255) behind the text: under 60 \`screen\`, 60–180 \`overlay\`, over 180 \`normal\` with opaque colour. Plain subtitles above brightness 60 get a scrim sized to the text (30–40%), never a full-width bar.
- Footage may already carry burned-in subtitles only mid-clip: scan a 1 fps contact sheet before placing captions.

## Text behind the speaker

- Stack the video, then the captions, then a cutout of the person from \`npx hyperframes remove-background\` (\`/media-use\`), ordered by \`z-index\`. Shake or punch in the video and the cutout together in one wrapper.
- \`check\` treats a \`<video>\` as opaque across its whole box, so a WebM cutout fails every caption behind it with \`text_occluded\`: put \`data-layout-allow-occlusion\` on the cutout and judge from \`snapshot\`.
- A big word behind the head reads best 30–55% covered: under about 15% it floats, over about 65% it is eaten. Re-lay out when a content word is 80% covered, or two adjacent words 50% each. Measure the rendered word boxes against the matte over each caption's own time window (heads move: one clip went from y=224 to y=96 in 8 s); estimates from character widths were wrong both ways.
- The matte model drops mic arms, lets large rigs near the body leak in, and flickers on held objects. Its first run downloads 168 MB, and it runs at about 2 fps at 1080p on CPU.
` },
      { name: "overlays.md", text: `> From the HyperFrames skills (Apache 2.0). Written for a terminal: take the advice, skip the commands. In this app the video is one index.html sent with show_composition.

# Cards over talking-head footage

Designed cards, lower thirds and split layouts over a person speaking. Placement numbers are for 1920×1080 and 1080×1920; scale others.

## Where the video sits

| Layout                       | Landscape (x, y, w×h) | Portrait (x, y, w×h) |
| ---------------------------- | --------------------- | -------------------- |
| Split, video beside the card | 960, 0, 960×1080      | 0, 960, 1080×960     |
| Stack, video above           | 14, 14, 1892×548      | 0, 0, 1080×844       |
| Overlay                      | full frame            | full frame           |

Picture-in-picture, 28 px from the edges (bottom-right: y = H − h − 28):

| Canvas    | Source | Rectangle         |
| --------- | ------ | ----------------- |
| Landscape | 16:9   | 1432, 28, 460×258 |
| Landscape | 9:16   | 1644, 28, 248×440 |
| Portrait  | 16:9   | 690, 28, 360×203  |
| Portrait  | 9:16   | 738, 28, 312×555  |

- Card zones: a lower third is the bottom 30%; a side panel the right 42% (landscape) or bottom 40% (portrait). Glass card slots: 48, 460, 660×540 landscape; 24, 1280, 1032×564 portrait.
- Portrait type is landscape × 1.3 (titles × 1.35, stats × 1.4); padding drops from 40–64 px to 24–36 px.
- Size a rectangle to its source's aspect: \`object-fit: cover\` crops a portrait source in a landscape box.

## Timing

- Cards fade in over 0.4 s (\`power2.out\`) and out over 0.35 s (\`power2.in\`). Re-frame the video (0.5–0.7 s) only in a gap between cards; move it with transforms on a wrapper, not \`left\`/\`top\`/\`width\`/\`height\`.
- A static card goes dead after about 8 s; past about 15 s it needs a staged reveal. As a starting density: one card per 6–8 s under a minute, 8–12 s up to 3 min, 12–20 s up to 10 min.
- A transcript's last word can end past the media: clamp card ends and the root \`data-duration\` to the file's ffprobe length, or the render ends in black.

## Pitfalls

- Lower-third, overlay and picture-in-picture scenes need a transparent root, or they hide the speaker.
- Glass over bright footage goes white on white: put a dark scrim behind it (about \`rgba(0,0,0,.55)\` fading out from the top, \`.72\` at the bottom) and a dark glass base such as \`rgba(15,16,22,.78)\` with \`backdrop-filter: blur(22px)\`.
- More than 3 timed elements in one file, whatever their lanes, gets an info note, \`timeline_track_too_dense\`. It is about readability, not a fault to fix; a sub-composition per chapter clears it.
- Footage with keyframes more than about 1 s apart freezes on seek: re-encode with \`-g <fps>\`.

Text behind the speaker (a caption between the footage and a cutout of the person): \`captions.md\`.
` },
      { name: "sound.md", text: `> From the HyperFrames skills (Apache 2.0). Written for a terminal: take the advice, skip the commands. In this app the video is one index.html sent with show_composition.

# Sound

Sound is half of how a film feels, and the viewer notices a silent one before any frame. Every judge of frames misses it, so plan it on purpose.

## 1. The default

- **A film over about 15 s that tells something** (launch, explainer, recap, PR video) gets a music bed and sounds on its visible actions, unless the person asked for silence or it is made to play muted (a looping background, a feed that autoplays without sound: then the type and the pictures carry it alone).
- **A voiceover** only when the request or the source calls for one (\`SKILL.md\`).
- **Each storyline says its sound** in one line (\`story.md\` §2): the bed's feel and tempo, the one moment the music changes, which actions get effects, or silence and why.
- **Short pieces** (a title card, a sting under 10 s, captions or overlays on footage that has its own sound) follow the request and the footage.

## 2. The clock

- **Narrated**: the voice is the clock. Time each beat's start to its anchor word; text lands on the word that says it.
- **Music only**: the music is the clock. Land the payoff and the mark on its strong beats (\`npx hyperframes beats\`, then \`film.md\` "On music"); cuts follow the motion, not the drums.
- Let the sound act out the story when it fits: the old way sits near silence, the music opens when the product appears; the music holds back until the payoff.

## 3. Music

The person's own track first, as given. Else search the catalog (\`/media-use\`, \`bgm\`) with the film's feel and tempo, not its subject ("tense minimal pulse building to a bright drop, 120 bpm"), and read a few results before keeping one. Enter at the track's strongest bar, not a quiet intro; end on a bar line with a short fade under the end card.

With no music source (no \`heygen\` sign-in and no local model), deliver silent and say so in one line with how to add one. Do not spend the run building an audio chain or writing music in code: nobody can hear whether it is good.

## 4. Effects

Few and exact: every effect has a cause on screen, and too many read as a template.

| Sound             | Only on                                        |
| ----------------- | ---------------------------------------------- |
| click             | a real cursor click on screen                  |
| whoosh            | a scene cut, or a large card moving fast       |
| soft key tick     | text arriving letter by letter or line by line |
| pop               | a badge, chip or number landing                |
| riser into impact | the payoff or the mark, once in the film       |

- Place an effect so its first strong transient lands one frame after its picture (light arrives before sound; a sound early feels wrong sooner than one late). \`npx hyperframes audio <file> --json\` lists transients in \`onsets.events\`: line up the first with a \`strength\` of 0.5 or more, and cut any quieter lead-in before it with \`data-media-start\`. Not \`moments.peak\`: in a long sound the peak comes late (0.64 s into one explosion, 1.5 s into a sub drop), so lining it up plays the hit early. A riser into impact is the exception: it builds into its moment, so its peak is the hit.
- Each hit sits 3-6 dB over the bed; a bed with most of its energy under 150 Hz plays as nothing on a phone speaker.
- Put every effect on one lane (\`format.md\` Lanes).
- Rotate two or three takes of a repeated sound; the same whoosh on every cut is the most common tell.
- Over strong music, a typing-heavy film can drop the clicks and keys. No synthesised tones, chimes or dings.

## 5. Levels

Music under a voice sits around 0.14 volume; nothing clips (AI audio often does). Keep each file's true peak at −1 dBTP or lower and the mix around −16 to −14 LUFS for social, \`npx hyperframes normalize-audio\` to match levels (\`/media-use\`). Check the rendered file with \`npx hyperframes audio <video> --json\`: sound present, hits where the picture hits, loudness in range. Say in the delivery note that it was measured, not heard (\`review.md\` §4).
` },
      { name: "runtimes.md", text: `> From the HyperFrames skills (Apache 2.0). Written for a terminal: take the advice, skip the commands. In this app the video is one index.html sent with show_composition.

# Animation runtimes

HyperFrames seeks each frame on its own, so motion must be a function of time, never of the previous frame. Full GSAP reference: \`npx hyperframes docs gsap\`.

## GSAP facts that bite

- Register the timeline last. Building inside \`document.fonts.ready.then(…)\` or another async callback is fine if you register at the end of it; registering first renders blank (\`gsap_timeline_registered_before_async_build\`).
- Place tweens at absolute seconds (\`tl.to(el, {…}, 2.4)\`). Set start states in the tween (\`fromTo\`), not in CSS.
- A \`fromTo\` shows its from-state from 0 s, not from its position (GSAP's \`immediateRender: true\`). That hides an entrance, but a later \`fromTo\` whose from-state is visible (a montage layer, a white flash, an exit) covers everything before it, and only a snapshot shows it: give that tween \`immediateRender: false\`.
- Measure layout once before building tweens, never inside \`onUpdate\`.
- Finite repeats only: \`repeat: Math.max(0, Math.floor(duration / cycle) - 1)\`.
- Seed randomness with a small PRNG (mulberry32).
- A scene's timeline can't reach elements outside its file, and two timelines must not animate the same property of one element.
- Transforms on a \`<span>\` need \`display: inline-block\` or \`block\`.
- Text that must fit a width: \`window.__hyperframes.fitTextFontSize(text, { fontFamily, fontWeight, maxWidth })\` returns \`{ fontSize }\`; \`window.__hyperframes.pretext\` measures text without a reflow.

## Other runtimes

| Runtime                      | Use for                           | How HyperFrames drives it                                                                        |
| ---------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------ |
| CSS \`@keyframes\`             | Simple loops and decoration       | Found automatically; finite iterations, \`animation-fill-mode: both\`, \`data-start\` on the element |
| WAAPI                        | Native keyframes                  | \`element.animate(…, { fill: "both" })\` then \`pause()\`; times are document time, so use \`delay\`   |
| Lottie / dotLottie           | After Effects exports, characters | \`autoplay: false\`, always set \`loop\`, push the instance to \`window.__hfLottie\`                   |
| anime.js v4                  | Existing anime code               | \`autoplay: false\`, push to \`window.__hfAnime\`, \`anime.createSeededRandom\`                        |
| Three.js, WebGPU, p5, canvas | 3D and generative                 | Draw from \`e.detail.time\` in an \`hf-seek\` listener; set \`data-duration\` on the root              |

A WAAPI animation already running when the runtime finds it is anchored at composition 0, and a \`currentTime\` set on it before then is not kept. Start it later with \`delay\`; a paused animation keeps the \`currentTime\` you set.

Charts and map overlays: drive them from a GSAP tween's \`onUpdate\`, not the library's own transitions. A real place is shown on baked imagery, not drawn (\`film.md\` "Maps and real places"). Heavy setup (big meshes, shader compiles) registers a \`window.__hf.buildReady["<key>"]\` promise. Setup awaits library promises such as \`renderer.compileAsync(...)\`, never \`requestAnimationFrame\`, the clock, its own timers or \`scheduler.yield()\` (\`path-tracing.md\`).

For lottie-web, load the light build by default; a captured or downloaded animation is never played with expressions running. When layer effects are needed, load the full build and pass \`rendererSettings: { runExpressions: false }\`.

## dotLottie browser setup

Copy \`dist/index.js\` and \`dist/dotlottie-player.wasm\` from the same pinned
\`@lottiefiles/dotlottie-web\` release (for example, 0.81.0) into the project's
\`lib/dotlottie-web/\` directory. Its CommonJS entry cannot run as a classic
browser script. Import the ESM entry and set the local WASM URL before creating
the player, so rendering loads the SDK, WASM and animation from project files.

\`\`\`html
<canvas id="anim" style="width:100%;height:100%"></canvas>
<script type="module">
  import { DotLottie } from "./lib/dotlottie-web/index.js";

  DotLottie.setWasmUrl(new URL("./lib/dotlottie-web/dotlottie-player.wasm", import.meta.url).href);
  const player = new DotLottie({
    canvas: document.getElementById("anim"),
    src: "assets/hello.lottie",
    autoplay: false,
    loop: false,
    renderConfig: { autoResize: false, freezeOnOffscreen: false },
  });
  window.__hfLottie = window.__hfLottie || [];
  window.__hfLottie.push(player);
</script>
\`\`\`

## The seek protocol

\`\`\`html
<script>
  function renderAt(t) {
    /* draw the frame for t seconds from state derived from t alone */
  }
  window.addEventListener("hf-seek", (e) => {
    renderAt(e.detail.time);
    // async work (GPU submit, image decode): e.detail.waitUntil(promise), called synchronously
  });
  renderAt(0);
</script>
\`\`\`

No \`requestAnimationFrame\` loop or timer as the clock. Never give \`waitUntil\` a promise that needs a timer (\`setTimeout\`, a sleep helper, a delay after \`seeked\`): in a render, timers run on film time and the next frame waits for the promise, so the render stalls. Draw from \`e.detail.time\` right away.
` },
      { name: "types/launch.md", text: `> From the HyperFrames skills (Apache 2.0). Written for a terminal: take the advice, skip the commands. In this app the video is one index.html sent with show_composition.

# Launch, promo and feature films

The shape is \`../story.md\` §4 (hook → tension → reveal → proof → payoff → claim → end card), usually 20–45 s. What a viewer shares is real people and real output: in the official films, effects-heavy pieces drew about a tenth of the views of ones built on a real result.

## Real UI, never a mockup

Everything that claims to be the product is the product. One invented button loses everyone who uses it.

1. Where it comes from, best first: the person's recording or screenshots (ask, naming the screen per beat, when the proof needs one you cannot capture); Figma frames, rebuilt as states of one app so the change between two frames is a real click (\`/figma\`); walking the flow yourself when no sign-in is needed; \`npx hyperframes capture\` of the feature's own page; the product's code, PR or docs to confirm today's labels.
2. Missing a screen: a clearly labelled placeholder ("Screenshot: Settings → Motion"), said in the reply. A feature with nothing visible (speed, an API): the real UI that exposes it, a real analogue the viewer knows, real terminal output, or a checklist of real facts. Never a made-up dashboard.
3. Logo, icons and fonts are the brand's own files (\`/media-use\` for logos); never redrawn from memory, never a coloured square for an app icon.

## The product on screen

Captured screens establish what is real; they are not a shot list. A launch film can rearrange verified pieces to explain a result. For a launch, do not substitute a sequence of full-page screenshots with titles for showing what the product does.

Plan the relationship between the product and its parts:

1. **Establish the workspace.** Show enough of the real navigation and surrounding interface to locate the task. A whole-product view supplies context; the viewer does not need to read every control.
2. **Isolate the action.** Bring the relevant chart, field or result forward. Keep its real labels, values and state; rebuild only the piece the beat uses and show it at 1.6–2× its real size. Text stays at least 26 px at 1080p after any push. Never a small window in the middle of an empty canvas, never product UI tilted in 3D. Let a trace draw, a result populate or a panel open before advancing. A camera move over a frozen screenshot is not the product performing an action.
3. **Return the result.** Carry the same component back into its place in the interface, or pull back to show where the output is used. When the result plays inside the product, pull back to reveal its player or zoom through the player until the result fills the frame. A film made only of floating close-ups loses the system they belong to. Do not imply that a rearranged component is an interaction the product actually supports.

Keep a short explanation where the action needs one: a phrase naming the change, the relevant label or the meaning of a number. "Less text" does not mean removing the context needed to understand the evidence. Reveal supporting elements across the beat instead of showing everything at its start and extending the hold. Review the transition's intermediate frames as well as its endpoints; carried labels and values must not jump or get covered on the way back into the workspace.

For a background or palette revision, update the root, scene surfaces and timeline color tweens together; a later tween can restore the old background. Adjust text, chart strokes and axes for contrast on the new ground, then check frames from every affected scene and transition. Preserve the product's meaningful status colors.

- The camera cycles between the window on its ground, one pane, and a punch-in on one control. Moves take 0.4–0.6 s with motion blur, arrive at the control the cursor needs, then hold while the UI acts.
- Containers morph instead of cutting: the button becomes the menu, the message becomes the bubble.
- The cursor is big (4–7% of the frame), enters from off-screen, and its click causes the next thing on the same frame.

## Worlds and transitions

Visit several worlds (\`../story.md\` §5) and enter each through an object on screen, with 3–5 kinds of transition in a film (\`../motion.md\` "Transitions with a cause").

## The end card

The mark lands in the last 5–10% of the film, centred, the lockup 15–30% of the frame width, performed rather than faded in: the cursor clicks the mark and a fill rises through it, or a character carries it in, then the wordmark wipes in beside it. Then the call to action (a real button, the command to type), held 1.5–3 s.

## Tells for this type

Typing into a prompt box as the opener; a feature list as three cards; a title over a dimmed screenshot; an invented dashboard; the logo docked in a corner.
` },
      { name: "types/explainer.md", text: `> From the HyperFrames skills (Apache 2.0). Written for a terminal: take the advice, skip the commands. In this app the video is one index.html sent with show_composition.

# Explainers, tutorials and "how it works"

One idea the viewer understands by the end (\`../story.md\` §1). The spine is one concrete example worked through, start to finish, not a tour of facts. Usually 30–90 s.

## Ground it first

Start where the viewer already is: a person, a place or a situation they know, and a question they would ask about it ("why does the astronaut come home younger than her twin?"). The abstract device (a light clock, a graph, a field) enters inside that situation, as the thing that answers the question, and the film returns to the person at the end with the answer. A film that opens on the device alone is a diagram, not an explainer.

## Devices that explain

- **The object is the explanation.** Build a thing whose working is the idea: a machine, a model, a map, a light clock, drawn so it reads as what it is (its material, its mount, where it sits in the scene). Every number on screen comes from it, and the camera tours through it: cutaways, an exploded view, a dive into the part that matters.
- **One diagram that grows.** Start from the simplest true picture and add one part per beat, each appearing when it is named; never a finished diagram dropped on screen at once.
- **Continuous transformation.** Each step morphs out of the last (a bar becomes an axis, a dot becomes a population), so the viewer never loses the thread to a cut.
- **The worked example.** One real input (a sentence, a number, a photo) travels through every step to the answer.

## Shapes of information

Most explainable lines are one of a few shapes, and each has its own picture: a number that lands (\`data.md\`); a myth turned over (the wrong idea struck through, the right one printed over it); before and after; many things converging into a few groups; a network that densifies; one chosen out of many; steps in order; a real screenshot with the detail circled; a quote set as a poster; a chapter card. Pick the shape first, then the picture, so similar lines get different pictures and every line gets the one that shows it.

## Words

- Narrated: the voice is the clock (\`../sound.md\` §2). Reveal each part when the voice names it, across the back half of the scene; keep a scene to about 19 spoken words (\`../film.md\` "Script and pacing").
- Not narrated: large lines carry it, up to about 10 words, each held 0.5 s + 0.3 s a word.
- Labels sit on the part they name, with a leader line when needed, and appear with it. No legends, no bullet slides.

## Getting it right

- Every claim, value and step traces to the source; a number the source did not give is left out or marked illustrative. One data module drives every figure so the numbers agree with each other.
- Check the science or the logic of each step before animating it; a beautiful wrong diagram is worse than none.
- End on the one idea in one line. No brand end card unless asked.

## Tells for this type

A slide of bullets; icons in circles; three cards in a row; the whole diagram at once; a narrator repeating the text on screen word for word.
` },
      { name: "types/data.md", text: `> From the HyperFrames skills (Apache 2.0). Written for a terminal: take the advice, skip the commands. In this app the video is one index.html sent with show_composition.

# Numbers, charts and data stories

## One number at a time

- A number is earned by the scene before it, then made physical: a count that becomes a skyline, a share that becomes a crowd.
- The number is the biggest thing on screen. Tabular figures (\`font-variant-numeric: tabular-nums\`) so a count-up does not jitter; a count-up runs 1.2–1.6 s, then holds.
- Real data only, from the source, rounded the same way everywhere, with a small source line on screen. One data module drives every figure in the film.

## Charts as pictures

- Build a chart in reading order: the frame and axis, a reference line, then the data drawing in, then one annotation on the point that matters. Annotate on the mark; no legends.
- Highlight one series, grey the rest. A chart with one thing to say says it in its title.
- The same object carries across beats: a bar becomes the ground of the next scene, a line becomes the road the camera follows.
- The camera can dive into the one value that matters, then the rest falls away.
- Registry charts first (\`npx hyperframes catalog --query chart --json\`); drive any chart library from a GSAP tween's \`onUpdate\`, never its own transitions (\`../runtimes.md\`).

## Tells for this type

A grid of KPI cards; a dashboard; a pie chart; every number counting up at once; numbers with no source.
` },
      { name: "types/vertical.md", text: `> From the HyperFrames skills (Apache 2.0). Written for a terminal: take the advice, skip the commands. In this app the video is one index.html sent with show_composition.

# Vertical and social clips (9:16)

Made at 1080×1920 when the request or the platform says vertical; a landscape film is not squeezed into it but recomposed.

## The platform's own UI

The app draws over the frame. On 1080×1920 every word and the product stay inside the area TikTok, Instagram Reels and YouTube Shorts all leave clear, the one \`npx hyperframes check\` warns about (\`outside_safe_zone\`): from 288 to 1248 px down and 120 to 888 px across, narrowing to 780 px below 840 px where TikTok's action rail widens. Outside it (status and search bar above, caption, handle and buttons below, the action rail on the right) only texture or decoration. Ads and some apps reserve more at the bottom; for a clip made for one platform, \`--safe-zone tiktok\`, \`reels\` or \`shorts\` checks only that one. Burned-in captions sit at the bottom of the band (\`../captions.md\`).

## The first second

- Frame 0 is the thumbnail and the hook: a face, the result, or one bold line already on screen. Never black, never a logo.
- The viewer decides in about a second whether to stay: the change or the question arrives in the first beat.
- Many viewers watch muted: speech is captioned, and the picture carries the hook without sound.

## Layout

- One subject, centred, stacked vertically; landscape layouts (side-by-side panels, wide charts) are rebuilt as a vertical sequence.
- Type is larger than in landscape (titles about ×1.35, \`../overlays.md\`); nothing meant to be read under 28 px, and a fixed word limit per line (about 8 Chinese characters or 5 English words for a claim): cut words, never shrink.
- Talking heads: punch-ins on emphasis, B-roll cut on the sentence, the face never under a card (\`../overlays.md\`).

## Pacing

Faster than landscape: shots of 1–2 s, a new beat every 2–4 s, the payoff before the swipe. A loop that cuts from the last frame back to the first is a choice, not a default.
` },
      { name: "types/music.md", text: `> From the HyperFrames skills (Apache 2.0). Written for a terminal: take the advice, skip the commands. In this app the video is one index.html sent with show_composition.

# Music videos and films cut to a track

The song is the structure. Timing facts (hits, beat trust, loops) are in \`../film.md\` "On music"; this file is the shape.

## Song structure becomes edit structure

- Find the sections first: \`npx hyperframes audio <track> --only sections,onsets,moments --json\`. Each section is a chapter: intro, verse, chorus, bridge, outro.
- Cut density follows energy: slower shots in verses, one picture per strong beat in the chorus, a held image on a breakdown.
- The chorus returns to one home stage and escalates each time it comes back; the ending rhymes with the opening.
- Chapter breaks land on section boundaries, with a transition that belongs to the film's medium (a brush wipe, a paper tear, a match cut).

## Pictures for the words

- Each lyric line or phrase gets its own picture (shots of about 1.4–4 s): show what the line means, not the line itself. Lyrics on screen only when asked; then each line holds at least a beat and is set as type, not subtitles.
- Something happens in every shot, and every cut has a cause on screen.
- A song about something real gets real material (footage, photos, places); an abstract track gets one world with a strong medium.

## The look

A physical medium carries a music film further than effects: watercolour with ink outlines, cut paper, risograph print, film grain on footage. Characters, if any, act (\`character.md\`).

## Tells for this type

The same treatment for more than about 6 s; a spectrum bar or waveform as the main picture; every cut on every beat; words about the music rather than the song's own world.
` },
      { name: "types/character.md", text: `> From the HyperFrames skills (Apache 2.0). Written for a terminal: take the advice, skip the commands. In this app the video is one index.html sent with show_composition.

# Characters, mascots and story shorts

A character gives every transition a cause and gives the film its jokes: it carries the result into the player, rejects its own first try, reads the manual. After Effects characters come in through Lottie (\`../runtimes.md\`).

## Acting

- Mood changes go through a take: anticipation, a squash, the new face, a settle. A face never snaps from one state to the next.
- Squash and stretch, anticipation, overshoot and follow-through belong to the character. Here an idle breath or blink is life, not a tell; the tells about breathing and bounce in \`../motion.md\` are about titles and UI.
- Code moves every part at once, on one curve, by the same amount. Offset the parts (head leads, arms follow), vary the amounts, and never move both arms, both eyes or a crowd in unison.
- Contact sells it: feet on the ground, props held by the hand, eyes on what they look at.

## Reads

Each action is one read. Lead the eye to where it will happen, play the action fast, and let its meaning land slowly: hold the reaction. A sign or caption that repeats what the action already shows is the classic failure.

## Build

- A rig is a set of parameters over time: position, squash, arm angles, an eye state and a mouth state per moment. Write mood changes as keyed states (\`[[t0,"normal"],[t1,"scared"]]\`) the rig eases between.
- Hand-drawn life: redraw the outlines about 12 times a second with a jitter seeded by \`Math.floor(t * 12)\`, so the line boils while the character holds still, and every render matches.
- A long piece is one chapter per sub-composition, all drawing from the same rig and helpers.
` },
      { name: "types/3d.md", text: `> From the HyperFrames skills (Apache 2.0). Written for a terminal: take the advice, skip the commands. In this app the video is one index.html sent with show_composition.

# 3D, simulations and generative pieces

Use 3D when the film earns it: an object or a set as the payoff, a product, a simulation that explains. Loading Three.js, WebGPU, p5 or canvas and the seek protocol are in \`../runtimes.md\`; path-traced light (soft shadows, bounced light, reflections between objects) with a fast raster preview is in \`../path-tracing.md\`.

## Deterministic by construction

- Draw every frame from timeline time in the \`hf-seek\` listener; frames render out of order.
- Simulate once at load (physics, agents, particles) into arrays, then look up the state at \`t\`: \`render(t)\` stays a pure function. Heavy setup (meshes, shader compiles, the simulation) registers a \`window.__hf.buildReady\` promise.
- Seed every random choice; a seeded hash of the index, never \`Math.random()\`.

## Camera and story

- One hero object beats a crowd. Fly through or into it rather than orbiting it: one dive is worth ten turns.
- Cutaways, exploded views and chapters with one caption line each, plus labels with real numbers, turn a simulation into an explanation instead of eye candy.
- Product UI is never tilted into 3D; only generated content tilts.

## Light and materials

- Light it with a warm key, a cool rim and a dark environment with two or three soft strips; turn the environment, not the object, so highlights sweep across it; a contact shadow under the object.
- Bloom eats detail: keep it to the brightest points. Glossy metal under a low light gives white streaks: roughness about 0.45 or more, environment intensity about 0.5.
- One NaN pixel turns a whole frame black through bloom: clamp values that can divide by zero.

## Check it

Snapshot the dive and the payoff (\`../review.md\`); a frame that takes too long to draw slows every render, so profile the heaviest moment once.
` }
    ]
  },
  {
    name: "hyperframes-registry",
    description: "About 450 ready-made HyperFrames blocks and components (transitions, overlays, titles, captions, charts, maps, 3D, camera moves): look here for ideas for a named effect, or to tell the user which one to add on a computer.",
    instructions: `# The HyperFrames registry

The registry holds ready-made blocks (scenes with their own timeline) and components (effects merged into a scene): transitions, overlays, lower thirds, title cards, kinetic type, caption styles, charts, maps, social cards, 3D and camera moves. Their names and what they do are in \`catalog-blocks.md\` and \`catalog-components.md\` (read_skill_file).

In this app nothing can be installed and you cannot read their code. Use the catalog for two things:
1. Ideas: what a good transition, caption style, chart or overlay can look like. Then write your own version in the page.
2. Tell the user when a ready-made one is better than anything you can write. On a computer, inside the unzipped folder, they run \`npx hyperframes@0.10.82 add <name>\`: it writes the source under \`compositions/\` and prints how to mount it (a block goes in with \`data-composition-src\`; a component's markup, style and script are pasted into the page). The chat preview cannot show their change; \`npx hyperframes@0.10.82 preview\` can.

If \`add\` says the registry is unreachable, their network blocks GitHub's raw file server (seen on some networks). The same catalog comes from jsDelivr: the command has made a \`hyperframes.json\` in the folder; set its \`registry\` to \`https://cdn.jsdelivr.net/gh/heygen-com/hyperframes@main/registry\` and run \`add\` again.

Name only items that are in the catalog.
`,
    files: [
      { name: "catalog-blocks.md", text: `# Blocks of the HyperFrames registry

- ai-answer-rank: Is your brand in the AI answer? A question types into a chat card, the assistant answers…
- ai-chat-reveal: A question is typed on a rising keyboard, sent, and answered by an AI that streams its…
- app-showcase: Fitness app product showcase with three floating smartphone screens
- apple-money-count: Apple-style finance counter that counts from $0 to $10,000, flashes green, and bursts…
- aurora: Green and violet aurora curtains ripple across a night sky. A WebGPU shader from the…
- avatar-match-cut: One avatar stays fixed at the same point and size while six app scenes hard-cut around…
- bar-chart-race: Ranked bars grow and overtake each other as a time series advances, with the axis…
- beat-freeze-cut: A beat-driven speed ramp, freeze-frame hit, and hard-cut sequence for music-led promos…
- blob: A soft coral and pink blob with a warm highlight slowly changes shape on black. A WebGPU…
- blue-sweater-intro-video: Warm AI creator intro sequence that resolves into an X follow card for @_blue_sweater_.
- camcorder-hud: Responsive REC, battery, editable date placeholder, and timeline-driven counter overlay…
- camera-dolly-zoom: Camera tracks toward or away from the subject while the field of view changes the…
- canopy-part-title: Leaves sweep through the frame and part to reveal the headline.
- carousel-circle-1: Image cards ride a circle with a size gradient by depth angle, sweeping in fast-slow-fast…
- carousel-circle-2: Image cards ride a circle with a size gradient by depth angle, sweeping in fast-slow-fast…
- carousel-circle-3: Image cards ride a circle with a size gradient by depth angle, sweeping in fast-slow-fast…
- carousel-circle-4: Image cards ride a circle with a size gradient by depth angle, sweeping in fast-slow-fast…
- carousel-circle-5: Image cards ride a circle with a size gradient by depth angle, sweeping in fast-slow-fast…
- carousel-orbit-1: Image cards on a spinning 3D Fibonacci sphere, billboarded to the camera, sized by camera…
- carousel-orbit-2: Image cards on a spinning 3D Fibonacci sphere, billboarded to the camera, sized by camera…
- carousel-orbit-3: Image cards on a spinning 3D Fibonacci sphere, billboarded to the camera, sized by camera…
- carousel-orbit-4: Image cards on a spinning 3D Fibonacci sphere, billboarded to the camera, sized by camera…
- carousel-orbit-5: Image cards on a spinning 3D Fibonacci sphere, billboarded to the camera, sized by camera…
- carousel-path-1: Image cards ride an open bezier path (arc, V, diagonal, wave, S-curve) with depth scaling…
- carousel-path-2: Image cards ride an open bezier path (arc, V, diagonal, wave, S-curve) with depth scaling…
- carousel-path-3: Image cards ride an open bezier path (arc, V, diagonal, wave, S-curve) with depth scaling…
- carousel-path-4: Image cards ride an open bezier path (arc, V, diagonal, wave, S-curve) with depth scaling…
- carousel-path-5: Image cards ride an open bezier path (arc, V, diagonal, wave, S-curve) with depth scaling…
- carousel-text-circle-1: A headline mask-reveals word by word while a circle carousel converges from off-frame and…
- carousel-text-circle-2: A headline mask-reveals word by word while a circle carousel converges from off-frame and…
- carousel-text-circle-3: A headline mask-reveals word by word while a circle carousel converges from off-frame and…
- carousel-text-circle-4: A headline mask-reveals word by word while a circle carousel converges from off-frame and…
- carousel-text-circle-5: A headline mask-reveals word by word while a circle carousel converges from off-frame and…
- carousel-vision-1: A ring of large image cards tilted into a row under a 3D camera, each card turning toward…
- carousel-vision-2: A ring of large image cards tilted into a row under a 3D camera, each card turning toward…
- carousel-vision-3: A ring of large image cards tilted into a row under a 3D camera, each card turning toward…
- carousel-vision-4: A ring of large image cards tilted into a row under a 3D camera, each card turning toward…
- carousel-vision-5: A ring of large image cards tilted into a row under a 3D camera, each card turning toward…
- chatgpt-exchange: A portrait ChatGPT-style exchange types and sends a prompt, streams an answer, assembles…
- chromatic-radial-split: Shader transition with chromatic aberration radial split
- chrome-orb: A mirror-chrome orb reflects a bright studio light, on black. A WebGPU shader from the…
- cinemagraph: A still photograph with one living region: the frame is frozen while a single feathered…
- cinematic-zoom: Cinematic Zoom is a free transition for HyperFrames videos: the first scene blurs outward…
- claude-exchange: A portrait Claude-style exchange types a prompt, works through search and reasoning…
- code-3d-extrude: Syntax-highlighted code on a lit, beveled 3D slab that rotates through real space and…
- code-diff: An edit shown as a colored diff — removed lines collapse in red, added lines expand in…
- code-highlight: A highlight band sweeps across a target line while the surrounding context dims — draws…
- code-morph: One snippet transforms into another — tokens glide between positions, leavers fade out,…
- code-particle-assemble: Thousands of GPU points scatter through space and fly to the exact glyph pixels of the…
- code-scroll: The camera scrolls a long file to bring a target line to center and spotlights it — for…
- code-shader-dissolve: The code compiles into existence: a GPU fragment shader resolves it out of seeded noise…
- code-slice-hero: A tiled headline surface flips cell by cell under a sweeping depth field to reveal the…
- code-snippet-apple-terminal-pro: Apple Terminal Pro profile: black background with grey text and lime green cursor,…
- code-snippet-dark-2026: VS Code workbench with per-character typing animation in the Dark 2026 theme. Full editor…
- code-snippet-dark-modern: VS Code workbench with per-character typing animation in the Dark Modern theme. Full…
- code-typing: Token-streamed typing reveal with a caret that tracks the frontier — deterministic, no…
- color-wheel: A wide gradient slides slowly through the colours of the rainbow. A WebGPU shader from…
- converge-to-mark: A workspace of windows, a command palette and dock icons drifts, then every piece…
- cosmic-orb: An iridescent soap-bubble planet: a slowly spinning sphere of nebula bands, dust lanes…
- cross-warp-morph: Shader transition with cross-warped morphing
- cuboid-carousel: A chain of bevelled cuboids rides a travelling wave as a content carousel.
- data-chart: Animated bar + line chart with staggered reveal, NYT-style typography, and value labels
- domain-warp-dissolve: Shader transition with fractal noise domain warping
- editorial-flash-overlay: Finite neutral-warm light layers for a seek-safe camera-flash cut or social reveal
- exploded-stack: Isometric layer plates explode apart with a label beside each layer, hold, then collapse…
- extruded-logo: Beveled 3D letters flip up one by one, the word swings so light runs across the bevels,…
- falling-lines: White lines fall down the frame at varied speeds, each fading into a trail. A WebGPU…
- flash-through-white: Shader transition with white flash crossfade
- flowchart: Animated decision tree with SVG connectors, sticky-note nodes, cursor interaction, and…
- flowchart-vertical: Portrait animated decision tree with SVG connectors, sticky-note nodes, cursor…
- flowing-gradient: Bands of orange and violet flow across the frame in a smooth gradient. A WebGPU shader…
- fractal-noise: Soft grey fractal noise drifts across the frame like slow clouds. A WebGPU shader from…
- freeze-frame-dressing: Timeline-driven paper, tape, and flash dressing for a freeze-frame or background-removed…
- frost: A frozen blue orb with frost creeping in from its edge, on black. A WebGPU shader from…
- frost-sequence-camera-orbit: An orbiting camera follows an ice logo as it breaks apart, reforms into two text moments,…
- gabor-noise: Grey streaky noise drifts across the frame like a moving fingerprint. A WebGPU shader…
- gallery-tunnel: An infinite corridor of panels: a square tunnel receding to a vanishing point, its floor,…
- glass-hero: A solid glass object rises in front of a giant headline and keeps turning, so the type…
- glass-shard-title: Glass shards fly in through fog and tile themselves into the headline.
- glitch: Shader transition with digital glitch artifacts
- godrays: Rays of light fan out from a corner and drift across a deep blue field. A WebGPU shader…
- goo: A glossy green liquid ball whose surface bulges and ripples like wet goo, centred on…
- gooey-split: A dot splits into a three-dot menu with a gooey metaball neck, spins into a swirl mark…
- gravitational-lens: Shader transition with gravitational lensing distortion
- halftone-field: A full-bleed halftone light field: a grid of dots whose size and colour track a slow…
- heatmap: Thermal colours flow through a glowing orb, on black. A WebGPU shader from the Shaders…
- heygen-avatar-promo-card: A portrait HeyGen offer card pairs a moving avatar mosaic with bold promotional…
- hologram: A pale blue holographic orb with scan rings and flicker, on black. A WebGPU shader from…
- holographic: An iridescent foil orb with a shifting rainbow sheen, centred on black. A WebGPU shader…
- hw-frame: Media in a hand-drawn border with corner doodles and a handwritten caption; the unit…
- hw-path-text: Handwriting flowing along any SVG path with a per-character reveal; the path is the only…
- hw-pipeline: Wobbled boxes with handwritten labels joined by curved connectors, drawing on in sequence…
- hw-scribble-transition: Overlay transition: scribble bands accumulate to cover the frame with a solid backstop,…
- hw-text-cloud: Hand-drawn speech bubble with a positionable tail: outline draws on, paper fill fades in,…
- hw-title: Handwritten display text with a scalar-driven word-by-word highlight sweep and a seeded…
- hw-write-title: True glyph write-on: filled Caveat letterforms revealed by baked per-glyph centerline…
- instagram-follow: Animated Instagram follow overlay with profile card and follow button
- ios26-liquid-glass: 3D iPhone with a normal iOS 26 home screen, liquid glass app icons, shader wallpaper,…
- lens-flare: A camera lens flare: a bright star burst and a faint rainbow halo that slowly shimmer on…
- light-edge: Purple and cyan light races around the edge of an orb on black. A WebGPU shader from the…
- light-leak: Shader transition with cinematic light leak overlay
- liquid-glass-notification: Frosted glass notification cards floating over an aurora shader background
- liquid-glass-widgets: Frosted glass stat cards, showcase panel and pill chips over an aurora shader background
- liquid-metal: A chrome sphere ripples and flows like molten metal on black. A WebGPU shader from the…
- logo-outro: Cinematic logo reveal with piece-by-piece assembly, glow bloom, tagline fade-in, and URL…
- lottie-character-walk: A jointed flat character walks in on planted feet, stops and points at a card; the body…
- lower-third-bild: News-style lower third with tight-fit text boxes: white headline bar with red…
- lt-accent-underline: Cardless lower third for footage overlay: name rises, an accent rule draws left-to-right,…
- lt-bold-block: High-energy podcast lower third: solid dark block wipes in, uppercase name slams up,…
- lt-clean-bar: Minimal white-card lower third for podcasts/interviews: accent tab, name + role,…
- lt-color-block: High-energy lower third: bold accent-color block slides in with overshoot, condensed name…
- lt-dark-card: Charcoal card lower third for bright footage: name, drawn accent underline, role;…
- lt-kicker-name: Cardless lower third with an accent eyebrow/kicker tag, heavy name, and a drawn baseline;…
- lt-mask-reveal: Cardless lower third: an accent sweep crosses and clip-path-reveals a heavy name, role…
- lt-neon-border: Two arcs of light travel the edge of a rounded panel and snap corner to corner, trailing…
- lt-side-rule: Cardless lower third with a vertical accent bar; condensed display name + mono role,…
- lt-soft-pill: Rounded white pill lower third for podcasts/interviews: status dot, name + role,…
- lt-stack-bars: Two stacked bars: a dark name bar wipes from the left, an accent role bar wipes from the…
- macos-notification: Animated macOS-style notification banner with app icon and message
- macos-tahoe-liquid-glass: 3D MacBook with a macOS Tahoe-style desktop, glass menu bar, Finder window, dock, and…
- marble: Ink-dark veins wind through white in a marbled pattern that slowly shifts. A WebGPU…
- mark-to-wordmark: A tilted product window pushes in on its tiny sidebar logo, which hands off to a large…
- mesh-gradient: Soft coral, orange and violet fields blend and drift in a mesh gradient. A WebGPU shader…
- message-thread-reveal: A full text conversation plays out on a phone - bubbles popping in, typing indicators, a…
- mk-background: Procedural soft-blob gradient backdrop in a minimalist presentation style: two radial…
- mk-callout-highlight: A sentence whose word-by-word emphasis is driven by a single scalar — tween it to sync…
- mk-clone-wall-transition: Overlay transition: a tiled word wall covers the frame, inverts via difference blending,…
- mk-line-graph: One or two SVG series draw on with dots popping and value labels riding the draw front;…
- mk-placeholder-grid: N-up rounded-corner media grid (2-up, 3-up, 4-up, 3x2, hero plus two): per-cell…
- mk-progress-stat: Big-numeral statistic with count-up, label, thin progress track filling to value/max, and…
- mk-specs-list: Left-aligned specs/traits checklist over footage or a board: rows slide in staggered with…
- nebula: A small world of pink and blue gas swirls inside a sphere on black. A WebGPU shader from…
- news-ticker: Premium broadcast-style lower-third ticker with live label, headline ribbon, and…
- north-korea-locked-down: Realistic map zoom into North Korea with a red scribble circle, locked-down pop-up label,…
- notes-reveal: A personal note is typed character by character in a notes app - caret riding every…
- notification-cascade: Phone notifications land one after another and stack up the screen, each banner pushing…
- nyc-paris-flight: Apple-style realistic map animation with a plane flying from New York to Paris, marker…
- obsidian: A dark glass orb catches pink and cyan iridescent light on black. A WebGPU shader from…
- orbit-card: A single feature card orbits a dot sphere on approved Blender camera motion.
- organic-light-leak-overlay: Finite CSS light-leak overlay for memory beats and motivated transitions
- oscilloscope-trace: CRT oscilloscope beam sweeping a waveform across a 10x8 graticule, with closed-form…
- plasma: Deep violet plasma folds and churns across the whole frame. A WebGPU shader from the…
- plastic: A glossy white plastic orb with soft studio reflections, on black. A WebGPU shader from…
- prism: A white beam of light splits into a slowly turning rainbow. A WebGPU shader from the…
- product-turntable: A product turns a full revolution on a studio plinth in a seamless loop. Drop in a GLB or…
- rack-focus: A focus pull with real aperture bokeh: the focal plane travels from a near subject to a…
- reddit-post: Animated Reddit post card overlay with upvotes and comments
- ridged-burn: Shader transition with ridged turbulence burn effect
- ripple-waves: Shader transition with concentric ripple wave distortion
- ripples: Concentric rings ripple outward from the centre, white on black. A WebGPU shader from the…
- sdf-iris: Shader transition with signed distance field iris reveal
- share-sheet-carousel: A share sheet springs up from the bottom of the phone and cycles previews inside its card…
- sine-wave: A glowing white sine wave travels across a black frame. A WebGPU shader from the Shaders…
- slack-notification-ad: A portrait lock screen fills with escalating Slack video requests before HeyGen delivers…
- snow: Seek-safe falling-snow overlay: sparse or dense flakes drift down with size, speed and…
- spain-map: Animated Spain choropleth by autonomous community with staggered reveals and gradient…
- spiral: A bold black and white spiral turns in the frame. A WebGPU shader from the Shaders…
- spiral-galaxy: A spiral galaxy seen from outside, turning with real differential rotation: inner stars…
- split-flap-board: Solari-style departure board: every cell walks its drum forward through the intervening…
- spotify-card: Animated Spotify now-playing card with album art and progress bar
- starfield: Seek-safe night-sky overlay: sparse or dense stars in three size tiers that twinkle and…
- strands: Thin ribbons of pink and blue light weave across a black field. A WebGPU shader from the…
- stripes: Bold black and white diagonal stripes slide across the frame. A WebGPU shader from the…
- sun-burst: Cream and black rays fan out from the centre and slowly turn. A WebGPU shader from the…
- swirl: Orange and blue color fields swirl and flow into each other across the whole frame. A…
- swirl-vortex: Shader transition with swirling vortex distortion
- thermal-distortion: Shader transition with heat haze thermal distortion
- thin-film: An orb's rim shimmers with soap-bubble iridescence on black. A WebGPU shader from the…
- thread-message-stack: A source-owned editable conversation stack with arbitrary incoming and outgoing messages
- tiktok-follow: Animated TikTok follow overlay with profile card and follow button
- transitions-3d: Showcase of 3D perspective flip and rotate transitions
- transitions-blur: Showcase of blur-based transitions between scenes
- transitions-cover: Showcase of cover/uncover slide transitions
- transitions-destruction: Showcase of destructive break-apart transitions
- transitions-dissolve: Showcase of dissolve and fade transitions
- transitions-distortion: Showcase of warp and distortion transitions
- transitions-grid: Showcase of grid-based tile transitions
- transitions-light: Showcase of light-based glow and flash transitions
- transitions-mechanical: Showcase of mechanical shutter and iris transitions
- transitions-other: Showcase of miscellaneous creative transitions
- transitions-push: Showcase of push and slide transitions
- transitions-radial: Showcase of radial wipe and reveal transitions
- transitions-scale: Showcase of scale and zoom transitions
- ui-3d-reveal: Perspective 3D reveal animation for UI elements
- us-map: Animated US choropleth map with staggered state reveals, value labels, and gradient…
- us-map-bubble: Animated US bubble map with proportional city markers, value callouts, and connection…
- us-map-flow: Animated connection arcs between US cities over a base map — composable…
- us-map-hex: Animated hexagonal tile grid map — each state as an equal-weight hex with data fill and…
- vfx-anamorphic-flare: A drifting field of bright points, each one throwing the long horizontal blue-violet…
- vfx-iphone-device: Real GLTF iPhone 15 Pro Max and MacBook Pro models with live HTML-in-Canvas screen…
- vfx-liquid-background: Organic liquid simulation with vertex displacement on a subdivided plane. HTML content…
- vfx-liquid-glass: VFX composition block
- vfx-magnetic: VFX composition block
- vfx-portal: VFX composition block
- vfx-shatter: VFX composition block
- vfx-text-cursor: Dramatic text reveal with cursor glow, chromatic shadow rays, and directional lighting on…
- voronoi: Magenta cells with glowing blue centres shift and reshape across the frame. A WebGPU…
- vpn-youtube-spot: Snappy Apple-style YouTube insert showing a phone finding and installing a friendly VPN…
- water: A sphere of wind-rippled water reflecting a blue sky, on black. A WebGPU shader from the…
- waveform: Equalizer bars in a blue to pink gradient pulse across the middle of the frame, like an…
- week-in-merges: Each author's avatar bounces across their row at a speed set by how many pull requests…
- weight-wave: A crest of thickness travels along a headline: each character swells from light to black…
- whip-pan: Shader transition simulating a fast camera whip pan
- wireframe-portal-title: A wireframe portal bursts open, the title comes through, then its letters swap into a…
- world-map: Animated world choropleth with country-by-country reveal, tooltip labels, and rotating…
- worley-noise: A field of drifting cells, light at their centres and dark at their edges. A WebGPU…
- x-post: Animated X/Twitter post card overlay with engagement metrics
- yt-comment-card: Social comments typing on over footage: avatar pop, username and time, per-character…
- yt-lcd-background: Textured paper board: scanlines with slow drift, optional pixel grid, static grain, and…
- yt-logo-intro: Logo stamp pops on a lined board, a kicker line gives way to the title with an accent…
- yt-lower-third: Animated YouTube subscribe lower third with avatar and channel info
- yt-prism-title: Display title on a transparent root: blur-focus entrance, red/blue fringe that settles…
- yt-vertical-fill: Portrait media filling a widescreen frame via blurred-scale, mirror, or copy side fills;…
` },
      { name: "catalog-components.md", text: `# Components of the HyperFrames registry

- agent-cursor: An AI agent operating a UI: a cursor with an accent name label that types out each step,…
- animated-bar-chart: A compact data card with deterministic bar growth and value callouts.
- arc-motion-path: A GSAP MotionPath primitive that flies a callout along a curved arc with autorotation.
- ascii-render-pass: A slotted scene renders as live ASCII: a canvas samples the source's luminance grid…
- ascii-trail-reveal: An authored S-curve sweeps through a deterministic ASCII grid, flipping cells away to…
- aurora-drift: Three soft accent-derived aurora fields drift in an exact ambient loop over a deep base…
- avatar-cloud: Lettermark avatars populate a loose elliptical cloud while fine SVG links draw between…
- avatar-group-hover: A distance-falloff avatar group lift with bouncy hover return
- badge-pop: A transitions.dev-inspired notification badge pop with elastic scale and count reveal
- beat-accent: A single music-hit sting: impact flash, micro scale-pulse on the subject, immediate decay.
- beat-pulse-background: An accent-derived backdrop pulses its glow intensity and saturation on a deterministic,…
- beat-timeline: A paused master-timeline orchestration spine that pins titled beat rows to evenly spaced…
- before-after-wipe: Two full-bleed content slots compare before and after states as a persistent divider…
- blur-in: An Operator Black word-level content reveal that resolves its own text from controlled…
- blur-out-up: Words arrive clean and depart upward with increasing blur for airy exits.
- bottom-up-letters: Splits text into letters and reveals each glyph from below with deterministic staggered…
- browser-device-stage: A generic app surface in token-native device chrome (browser, window, or phone). The…
- camera-rig-depth-stack: A 3D camera-rig-style card stack with depth, parallax, and focus shift.
- camera-scan-gate: A camera and QR recognition moment with a viewfinder sweep, bracket lock, confirmation…
- camera-shake: Procedural handheld, telephoto and rig camera shake for any wrapper: nine measured…
- caption-blend-difference: Auto-inverting text using mix-blend-mode: difference — flips between white and black…
- caption-camera-follow: One sentence written across a world far larger than the frame. Each word is sized against…
- caption-clip-wipe: Left-to-right clip-path wipe reveal per word
- caption-editorial-emphasis: Dual-font system with dramatic size contrast for emphasis words
- caption-emoji-pop: Emoji integration with stroked text and horizontal squeeze entrance
- caption-glitch-rgb: RGB chromatic aberration with CRT scanline overlay
- caption-gradient-fill: Gradient-clipped text with elastic bounce entrance
- caption-highlight: Red background sweep behind each active word, TikTok-style
- caption-kinetic-slam: Full-screen single-word display with alternating entrance directions
- caption-matrix-decode: Character scramble animation before text reveal
- caption-neon-accent: Multi-color neon glow accents with wiggle drift animation
- caption-neon-glow: Cyan and magenta neon glow with keyword accent colors
- caption-parallax-layers: Behind-subject 3D text layering with vertical stretch effect
- caption-particle-burst: Keyword words trigger colored particle explosions
- caption-pill-karaoke: Pill-shaped container with per-word karaoke color highlight
- caption-texture: Flowing texture mask over large uppercase text — ships with 6 textures (lava, marble,…
- caption-weight-shift: Elegant font-weight transition between caption lines
- card-resize: A transitions.dev-inspired card resize primitive that expands a compact card into a…
- caret-swap: A gradient caret expands over one phrase, collapses to the left, then types its…
- char-slam-explode: Headline glyphs hold in a deterministic scatter, then reassemble with an overshooting…
- chart-story: One chart builds from data in reading order and lands the exact supplied values:…
- chat-message: One message arrives on the measured entry - scale 0.75, 0.12s, growing from its sender's…
- chat-thread: The measured conversation as one mountable scene at full fidelity: status bar, back…
- chromatic-aberration-wipe: A fast slide wipe with RGB channel split on peak frames.
- code-terminal-run: A token-chrome terminal panel runs one command: the prompt line types deterministically…
- colorama-wipe: Headline reveal through a feathered, leaning wipe front that is blurred and colour-mapped…
- comparison-split: Two full-bleed panels compare before and after states as a persistent divider wipes the…
- confetti: A deterministic celebration burst with seeded particles and gravity.
- conic-progress-ring: A token-driven conic progress ring whose angular fill and center count settle together…
- constellation-hub: Feature nodes brighten in narration order as real-length SVG connectors draw outward from…
- count-up: A token-native stat counter that eases between values, counting up or down, and lands…
- cta-close: A display-scale action line lands per word and fills the frame with air, one generous CTA…
- cta-lockup: A canonical closing lockup that reveals an action line, pops in an accent CTA capsule,…
- cursor-annotate: A marker pen glides onto the frame and hand-draws a loose loop, an underline, or an arrow…
- cursor-context-menu: A cursor right-clicks a file, a context menu blooms from its tip, the hover highlight…
- cursor-drag-drop: A cursor grabs a task card, lifts and tilts it into its motion, carries it in lockstep to…
- cursor-glyph-trail: A tutorial cursor path: on a settings screen the arrow clicks through three steps,…
- cursor-marquee-select: A cursor drags a selection rectangle across a photo grid; each tile rings and pops a…
- cursor-text-select: An arrow turns into an I-beam over a document, drags a selection across a phrase…
- cursor-zoom-follow: Screen-recording auto-zoom: the camera pushes in toward each upcoming click, trails the…
- curtain-reveal: Two pleated stage curtains gather outward from center, the way real velvet bunches at the…
- cut-the-curve: A velocity-matched directional hard cut: the outgoing subject accelerates with power4.in,…
- dart-cursor: A bold outlined arrowhead that dives in from camera depth, flies nose-first with motion…
- decline-chart: A metric line draws downward as its value counts down and the ambient background darkens…
- device-frame-stage: A phone or tablet mockup staged as a physical scene prop with a screen slot for arbitrary…
- directional-wipe: A directional scene push that slides one panel over another.
- drift-hold: A centered content card stays subtly alive through loop-exact rotation, scale breathing,…
- dynamic-grid: A responsive animated grid background driven by CSS variables for SaaS, code, and data…
- echo-smear: Distance-adaptive streak — records each element's real trajectory (position, rotation,…
- echo-trail: A moving element renders with N ghosted copies of itself at t minus i times delta,…
- extended-keyframe: The never-fully-lands arrival: an element covers most of its move in the first fifth of…
- facet-morph: A faceted low-poly mass of 36 triangles continuously reshapes between three authored…
- fade-through: A calm transition primitive that fades one layer out, passes through a wash, and reveals…
- filmed-screen: Your scene, filmed off a screen: perspective, depth of field that follows an element you…
- focus-blur-resolve: A premium focus pull from heavy blur to crisp text, then a soft blur-out exit.
- focus-rack: Focus shifts once between two cards at different apparent depths through synchronized…
- focus-swap: Moves attention between two side-by-side cards as one recedes with scale, blur, and…
- gesture-tap: A contact circle taps a mobile pill button, releases it into a new labeled accent state,…
- gloss-sweep: A card lands with a restrained slam, catches one diagonal specular gloss, and holds…
- grade-split-reveal: The same picture twice, one flat and one finished, with a hard edge sweeping between…
- grain-field: A clearly visible accent-tinted dot field drifts over a subtle luminance gradient in an…
- grain-overlay: Animated film grain texture overlay using CSS keyframes — adds warmth and analog…
- grid-card-assemble: N capability cards (thin-line icon that draws on, mono label, optional muted body)…
- grid-pixelate-wipe: Transition effect where the screen dissolves into a grid of squares that fade out with…
- halftone-dissolve: Scene A dissolves into scene B through a growing halftone dot field: accent ink dots pop…
- headline-slam: A heavyweight headline scales down into frame, lands with a deterministic three-frame…
- hw-arrow: Wobbled draw-on arrow with straight, gentle, and swoop curve poses, a four-way stroke…
- hw-boil: Hand-drawn jitter that re-poses every N frames, as seek-safe helpers: pose derives from…
- hw-box-label: Wobbled rounded rectangle draws on — across the authored stroke matrix…
- hw-callout-circle: Wobbled ellipse draws around a target with optional scribble fill and curved connector;…
- hw-underline: Hand-drawn squiggle underline, double-pass strikethrough, and bracket marks that draw on
- icon-morph-beat: An icon morphs between authored state silhouettes, shifts to an accent color, and marks…
- icon-swap: A scale-and-blur icon swap primitive for toolbar and action state changes
- ink-bleed-reveal: Liquid ink blooms through paper under a gooey blur-plus-threshold filter, merges, then…
- inline-highlight: A clean marker-style inline highlight that animates behind text using a CSS scale variable
- input-feedback: A transitions.dev-inspired input feedback primitive with shake, clear affordance, and…
- iris-reveal: A circle clip-path opens from an authored origin revealing state B over state A in one…
- keyframe-scrub-stack: A keyframe-sequenced stack of cards with offset timing and easing presets.
- kinetic-center-build: Words enter from the right and push the growing phrase left until the final line locks…
- kinetic-type-swap: A held sentence keeps its fixed text in place while one widest-word masked slot rolls…
- light-sweep-pass: A traveling key light re-shades a slotted scene: a soft diagonal gradient band crosses…
- line-by-line-slide: Each line enters from the left with staggered slide and exits to the right.
- line-swap: A masked full-line beat replacement: line A holds center then exits up through an…
- locked-nucleus-orbit: A fixed center nucleus anchors deterministic satellite orbits that settle into a composed…
- logo-brand-close: A display-scale wordmark cascades letter by letter into a centered lockup, the accent…
- logo-sting: A wordmark slams into its final scale, fires one accent ring and one white impact frame,…
- logo-wall: A trusted-by wall of placeholder lettermark logos that fades and scales into place with a…
- magnetic-cursor: A soft dot pointer glides across an editor toolbar, is pulled into each button and morphs…
- marker-checklist-card: A hand-lettered paper card: marker headline with an underline and a drawn ellipse around…
- marker-highlight: Display text settles in, then one hand-drawn marker stroke (highlight, circle, underline,…
- mascot-rig: A speech-bubble mascot built as a layered SVG rig that changes expression and pose on cue…
- match-cut: A circle accelerates into a hard single-frame scene swap, matches the incoming circle…
- matrix-decode: Random scramble resolves left-to-right into the target text.
- menu-morph: A transitions.dev-inspired hamburger and plus-menu morph primitive for compact action…
- mesh-gradient-bg: A render-safe mesh gradient using animated radial layers.
- micro-transitions: A transitions.dev-inspired pack of badge, dropdown, modal, tabs, tooltip, and…
- mk-emphasis-type: Oversized low-contrast background word drifting slowly behind the subject — typography as…
- mk-usage-arc: Thin circular gauge that draws on while its percentage counts up; one helper call drives…
- modal-morph: A small card expands into a full panel, shared-element style: both layouts measured once…
- morph-swap: Two slotted siblings stacked at one shared center: A holds, then condenses or reshapes…
- morph-text: Gooey text morph — cycles through an editable word list using SVG threshold + GSAP-driven…
- motion-blur: After Effects-style motion blur — integrates each element over a shutter window (shutter…
- multi-device-splay: Phone, tablet, and desktop product mockups fan from a centered stack into a proud splayed…
- multiplayer-cursors: Labeled collaborator cursors with token-derived colors and soft glows drift from spread…
- native-notification-pop: One system-faithful notification banner (iOS or macOS) drops in over any scene on an…
- notes-typing: The notes-app confession as a mountable scene: a bold title, then body lines typed…
- notification-pileup: Mobile notification cards arrive faster and faster, each new alert pushing the existing…
- notification-stack: 1 to 5 token notification cards slide-settle into a vertical stack on cues, newest on…
- number-pop-in: A transitions.dev-inspired digit pop-in with blur, lift, and staggered value reveal
- number-wheel: A rolling digit counter primitive for metrics, prices, counts, and scoreboards
- offset-path-traveler: A slotted traveler follows an authored path with tangent rotation, curved entry, and…
- onboarding-stepper-flow: A composed onboarding flow with milestone rail, active step card, and next-action button
- ordered-dither-pass: Bayer-matrix ordered dithering quantizes a slotted scene (rasterized once at mount): the…
- outline-draw: A rounded outline that proves a callout by drawing clockwise as a hollow conic-gradient…
- oversized-cursor: The look-here pointer for a video: the macOS arrow at 3.5x its normal size lands its tip…
- overwhelm-surround: Tasks, tabs, pings, and notification bubbles accelerate inward around a calm central…
- page-slide: A transitions.dev-inspired page slide primitive with outgoing and incoming panels
- pan-stations: A lateral camera move across a continuous row of labeled feature stations, with a steady…
- panel-reveal: A panel reveal primitive with height expansion and content fade
- paper-collage-reveal: A scrapbook patchwork of torn paper scraps, each with its own texture and tilt, flutters…
- parallax-device-dive: A canonical phone rises into view before the camera pushes through its screen and layered…
- parallax-unzoom: Reveal transition — focus card scales down from full frame as siblings parallax in to…
- parallax-zoom: Center card scales up to fill the frame while siblings parallax outward — inspired by the…
- particle-image-reveal: A seeded deterministic particle field converges and settles while a slotted image reveals…
- particle-text-dissolve: Text assembles from a seeded particle cloud (or dissolves into it): per-particle targets…
- pendulum-swing: Content hangs from a fixed pivot and swings into rest with gravity-damped oscillation,…
- per-word-crossfade: Words gently fade into place with a short vertical drift for calm keynote rhythm.
- per-word-rise: Words or characters rise into place in a controlled blur-to-sharp cascade, settle softly…
- perspective-marquee: A 3D tilted marquee with depth feel as items roll toward the horizon.
- physical-exit: A card exits with physical momentum in toss, drop, or slide mode, carrying acceleration…
- press-ripple: A cursor decel-arrives from off-stage, lands slightly off-center on a caller-positioned…
- pull-back-reveal: A tight stat detail holds, then one decelerating camera pull-back reveals the headline…
- pull-to-refresh: A mobile list pulls through nonlinear rubber-band resistance, arms at a threshold,…
- push-in: A centered headline gains focus through one slow, continuous camera push and a gentle…
- radial-surround: Labeled hairline chips assemble around a centered subject on an elliptical ring, then…
- rgb-glitch-text: RGB-offset text copies jitter briefly for a controlled glitch window.
- rubber-band-bumper: An outgoing panel pulls against increasing resistance, holds at tension, then snaps past…
- scan-band: A diagonal distortion band sweeps once across a clean wordmark, revealing clipped red and…
- scramble-reveal: A deterministic hacker-style text reveal that cycles fixed glyph rows and locks the…
- screen-flow-carousel: Two to five app screens ride a horizontal rail: one primary at center, neighbors receded,…
- scroll-camera-story: A compressed forced-scroll cinematic pass: a tall scene of slotted sections travels past…
- scroll-feed: A loop-friendly column of varied skeleton post cards scrolls upward with subtle motion…
- segmentation-flood: Machine-vision read of a slotted subject: translucent accent segmentation masks flood on…
- separator: A one-pixel structural separator with horizontal and vertical variants plus a seek-safe…
- settings-toggle-flow: A composed settings flow with preference rows, toggle switches, and active-state feedback
- shared-axis-y: Per-word vertical shared-axis transition for sharp editorial swaps.
- shared-axis-z: Scale-based shared-axis transition for focus shifts and context depth.
- sheet-spring-up: A bottom sheet rushes up from below the frame on a real spring sampled frame by frame…
- shimmer-sweep: Animated light sweep across text or elements using a CSS gradient mask — ideal for AI…
- shutter-slam: One word thrown through six single-property beats under integrated shutter blur — two…
- signup-flow: A composed signup flow with social action, email field, password field, and submit button
- skeleton-reveal: A skeleton loader transition that pulses, then cross-fades into content
- slit-scan-reveal: The frame's rows sample an authored subject at offset times: a canvas painter draws row…
- slot-machine-roll: A vertical reel scrolls characters from one value to another.
- social-proof-card: The app-store close as one mountable scene: wordmark, five stars, a proof line, three…
- soft-blob-touch: A granular soft blob idles with slow internal drift; a scripted touch dot decel-arrives,…
- soft-blur-in: A soft opacity, blur, and lift reveal for headlines, captions, and product UI callouts
- split-tilt-cards: Two equal-weight cards arrive from opposite wings with mirrored rotateY book-open tilts…
- spotlight-card: A card with a scripted cursor spotlight and lit border.
- spring-pop: A badge pops in from a visible near-rest scale, overshoots full size once, and settles…
- spring-stack-shuffle: A stack of 3 to 5 slotted cards reshuffles on cues: the back card throws over the top and…
- stagger-cascade: A responsive grid of tile cards that fades and travels into place with an evenly spaced…
- stagger-lattice: A staggered grid reveal inspired by Anime.js v4 stagger utilities, implemented with GSAP…
- staggered-fade-up: Words fade in and slide up one after another with configurable delay.
- star-rating-fill: A token-driven star row whose colored layer sweeps to a rating, preserves the fractional…
- state-chip-rail: A rail of mono status chips advances a seek-safe data-state snap machine on a cue…
- sticky-mock-swap: A pinned product mock cross-fades through accent-tinted feature states while matching…
- stitched-text-draw: Text drawn as thread stitches: a single-stroke display alphabet draws via…
- stop-motion-cadence: The stepped-time law as a demo primitive: one driver quantizes timeline time to floor(t *…
- store-badge-lockup: Settles a short headline above equal-size App Store and Google Play badges as a…
- streaming-text: Words arrive the way an AI answer streams - in uneven bursts on a measured token rhythm,…
- strikethrough-replace: Draw a strike line across old text, then reveal the replacement.
- success-check: A success check primitive with ring pop, path draw, and subtle rotate blur
- svg-line-draw-loader: An Anime.js-style path drawing loader implemented as a seekable GSAP stroke timeline.
- svg-mask-reveal: A soft token-colored sweep reveals media only through an editable SVG wordmark mask.
- svg-stroke-trace: An authored SVG path draws from its measured length, holds with subtle drift, and…
- swipe-rail: A contact circle leads a horizontal card rail through a fast drag, momentum carry, and…
- tabs-slide-indicator: A pill indicator transition that slides between active tabs
- telemetry-hud: Quiet mono debug-HUD readouts frame a slotted subject: corner brackets draw on,…
- terminal-simulator: A terminal window types commands and streams log output.
- testimonial-card: Reveals a customer quote at reading pace, then settles its avatar, author name, and…
- testimonial-proof-card: A quote card whose testimonial reveals per-line through a soft mask, with an avatar disc…
- text-match-cut: This free text match cut template turns one line of type into another mid-move: the first…
- text-shimmer: A static headline receives one clean specular gradient sweep through its glyphs, then…
- text-stagger: A transitions.dev-inspired text stagger primitive with enter, shimmer, and exit-ready…
- text-state-swap: A text state swap primitive with outgoing blur and incoming lift
- texture-mask-text: CSS luminance masks that cut holes through letterforms - 66 pre-built texture masks from…
- three-orbiting-cards: A Three.js-powered orbit scene driven by a paused GSAP timeline for deterministic renders.
- ticker-takeover: A mono ticker rolls through options, locks on a final word with an accent flash, and…
- tilt-card: A transitions.dev-inspired tilt card primitive with depth layers and hover-style parallax
- titlecard-calm: A restrained title card where a mono kicker and generous grotesque headline fade upward,…
- titlecard-lockup: The calm breather titlecard: an optional mono kicker fades up, the wordmark settles…
- toggle-flip: An oversized UI toggle switch that flips with real physicality: thumb overshoot, track…
- top-down-letters: Letters descend from above in a pronounced staircase with zero blur.
- torn-paper-rip: A fibrous paper tear runs across the frame: the torn sheet shows its white paper core…
- touch-indicator: A translucent contact-circle gesture actor for mobile UI scenes: it touches the glass on…
- tracing-beam: A glowing dash follows one SVG path through three UI elements, lifting and brightening…
- tracking-in: A precise letter-spacing reveal for premium headings and interface labels
- trust-strip: A monochrome trust row of wide-tracked mono wordmarks that fade in with an opacity-only…
- type-match-cut: A headline splits vertically around an incoming panel, which grows from the negative…
- typed-prompt: A prompt line types itself in chunked human cadence behind a deterministic blinking…
- typewriter: Character-by-character text reveal with a deterministic blinking cursor.
- typing-indicator: The three-dot chat bubble that says someone is writing: it pops in at the thread's edge…
- ui-focus-zoom: A full app surface establishes with one settle, then the camera zooms and pans to an…
- variable-axis-type: A locked one-line headline whose weight or width axis morphs into a decisive emphasis…
- variable-font-flex: A word lands while its variable-font weight and width axes flex from hairline-condensed…
- vector-editor-rig: A dark design-tool app chrome with a live vector pen path, sequential anchor points,…
- velocity-throw-snap: A five-shot rail whips past on a fast decaying curve, then overshoots and snaps the…
- vignette: Cinematic radial vignette overlay using a pure-CSS gradient — darkens the edges to pull…
- vox-annotate: The Vox-style annotate gesture: a keyword in a held sentence gets a hand-drawn marker…
- whip-pan-cut: A full-frame whip pan: scene A whips off laterally with capped directional motion blur…
- whiteboard-ink: A whiteboard sketch draws one measured stroke at a time while a pen nib follows the…
- wordmark-tiles: A wordmark resolves from deterministic color noise into correctly cropped glyph tiles…
- x-follow-card: A social follow card with avatar, handle, and follower motion.
- yt-camera-move: Dynamic zoom, slide, and 3D tilt-pan helpers for any wrapper (video, include, card) with…
- yt-circle-pointer: Draw-on annotation ellipse around a target plus a countdown chip that pulses each tick
- yt-feather-highlight: Dims the frame except a feathered ellipse; the hole's position and size are CSS…
- yt-screen-warp: Grid, scanline, vignette, and sheen overlay plus a 3D-warp wrapper class that makes…
- zoom-through-transition: A transition that zooms through a focal card into the next scene.
` }
    ]
  },
  {
    name: "hyperframes-cli",
    description: "What the user does on their computer to turn a composition's .zip into an MP4 or to present a deck: Node.js and FFmpeg, the render and preview commands, and errors. Load it when they ask how to export or make the MP4, or a command fails.",
    instructions: `# HyperFrames on the user's computer

You cannot run commands. The user runs them on their own computer (Windows, Mac or Linux; a phone cannot render). This is what to tell them. Give one step at a time when they are not used to a terminal.

## Once
1. Node.js 22.19 or newer: https://nodejs.org, or on Windows \`winget install OpenJS.NodeJS.LTS\`.
2. FFmpeg: on Windows \`winget install Gyan.FFmpeg\`, on Mac \`brew install ffmpeg\`, on Ubuntu \`sudo apt install ffmpeg\`.
3. Open a new terminal. \`npx hyperframes@0.10.82 doctor\` says what is still missing.

The first render downloads HyperFrames and a Chrome to draw with, so it takes a while.

## Each video
1. Press "Download .zip" on the card in the chat and unzip it.
2. Open a terminal in that folder (Windows: open the folder, click the address bar, type \`cmd\`, press Enter).
3. Put any files the card asks for into \`assets/\`.
4. \`npx hyperframes@0.10.82 render -o video.mp4\`

Options of \`render\`: \`--quality draft\` (quick test), \`--quality delivery\` (final), \`--fps 60\`, \`--format webm\` (keeps a transparent background), \`--format gif --fps 15\`, \`--resolution portrait-4k\` (also \`landscape-4k\`, \`square-4k\`; same shape as the video), \`--workers 1\` (when memory runs out).

Other commands: \`preview\` (watch and edit in the browser; Ctrl+C stops it), \`present .\` (slide decks), \`lint\` and \`check\` (find problems), \`browser ensure\` (get the rendering Chrome), \`telemetry disable\` (HyperFrames sends anonymous usage data by default).

## When something fails
Ask them to paste the whole message.
- "FFmpeg not found": not installed, or the terminal was not reopened.
- \`node\` is not recognised, or the version is too old: install Node.js 22.19 or newer.
- No browser: \`npx hyperframes@0.10.82 browser ensure\`.
- A lint error in the page: fix it with show_composition and download again.

Do not invent options: \`npx hyperframes@0.10.82 render --help\` lists them.
`,
    files: []
  },
  {
    name: "media-use",
    description: "Pictures, video clips, voice and music for a HyperFrames composition in this app: where each file comes from (the chat, saved characters, earlier results, Kie models, the user's own files) and mixing. Load it when a composition needs media.",
    instructions: `# Media for a HyperFrames video, in this app

Every picture, clip and sound of a composition is a file under \`assets/\`, listed in show_composition's \`assets\` with its source. There is no media library and no HeyGen account here; there are the user's own files and the app's Kie models.

## Where a file comes from, in this order
1. What they already have: pictures attached in this chat (\`chat:N\`), saved characters (\`char:Name:N\`), earlier pictures, videos and sound (\`history:<id>\`, ids from get_history), files attached in the composer (\`composer:references\`).
2. New media from the Kie models, which costs their credits: pictures with an image model, clips with a video model, speech with an audio model. Propose it with propose_plan (or a setup). After the user has run it, find the result with get_history and use \`history:<id>\`. A background can be cut off a picture with the image model \`recraft_rmbg\`.
3. Files only they have: source \`user\` (their music, logo, screen recording). The preview leaves these out; they put them in \`assets/\` before rendering.

## Rules
- The composition is free; new media is not. Say which of the two something is, and plan only what the video really needs.
- **Music:** this app has no music model. Use \`assets/music.mp3\` with source \`user\`, say what mood, tempo and length to look for, and that they need a licence that allows their use; or make the video without music.
- **Voice and sound effects:** the audio models make speech (the exact words in quotes), with sound around it if the prompt describes it. They refuse effects alone and music. For Tamil check with get_model_details that the model speaks it. Make the voice first and time the pictures to it; you cannot hear it, so ask how long it runs, and let the \`<audio>\` play its own length (no \`data-duration\`).
- Show real things from their source: the product's own screens, the brand's own logo. Do not redraw a logo.
- Music under a voice: keep it low (\`data-volume\` about 0.15). Level and envelopes are in \`mixing.md\` (read_skill_file); it was written for a terminal, so skip its commands.
`,
    files: [
      { name: "mixing.md", text: `> From the HyperFrames skills (Apache 2.0). Written for a terminal: take the advice, skip the commands. In this app the video is one index.html sent with show_composition.

# Mixing in HyperFrames

Preview and render run the same Web Audio graph, so what plays while scrubbing is what renders. Everything lives in attributes on the \`<audio>\` or \`<video>\` element.

## Level and fades

| Attribute                       | Meaning                                                                                                     |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| \`data-volume\`                   | Track gain, 1 = 0 dB                                                                                        |
| \`data-fade-in\`, \`data-fade-out\` | Edge fades in seconds                                                                                       |
| \`data-playback-rate\`            | Constant speed, 0.1–10, pitch preserved, speech 0.85–1.15; give a video and its paired audio the same value |

A crossfade is two clips on different tracks that overlap, each with a fade.

## \`data-automation\`: envelopes

\`\`\`html
<audio
  id="music"
  data-automation='{"version":1,"lanes":[{"target":"volume","points":[{"t":0,"v":1},{"t":2.5,"v":0.35}]}]}'
  …
></audio>
\`\`\`

- \`target\` is \`volume\`, \`rate\` (a speed ramp, 0.1–10, speech 0.85–1.15, overrides \`data-playback-rate\`) or \`fx.<nodeId>.<param>\`.
- \`t\` is seconds from the start of the clip, not of the composition. \`v\` is in the parameter's unit: 0..1 for volume, dB for a gain, Hz for a frequency.
- A \`volume\` lane multiplies \`data-volume\` in preview and render, so write the level in one of them: \`data-volume="0.5"\` under a lane at \`0.5\` plays at \`0.25\`.
- A lane holds its first value back to the clip's start and its last value to its end, so a bed that starts before the voice needs an explicit full-level point at \`t: 0\`.
- \`curve\` (-1..1) bends the segment leaving a point. 512 points per lane at most.
- Don't also tween \`volume\` with GSAP on a track that has a volume lane or a \`data-volume\`; lint flags both.

## \`data-fx-chain\`: effects

\`\`\`json
{
  "version": 1,
  "nodes": [
    { "type": "highpass", "id": "n1", "label": "Remove rumble", "params": { "frequency": 80 } },
    {
      "type": "peaking",
      "id": "n2",
      "label": "Clarity",
      "params": { "frequency": 3000, "gain": 2.5, "q": 1 }
    },
    { "type": "limiter", "id": "n3", "params": { "limit": -1 } }
  ]
}
\`\`\`

- Write the attribute double-quoted with the JSON's quotes as \`&quot;\`.
- Order is signal order. \`id\` is what automation targets (\`fx.n2.gain\`); give every node one, and a \`label\` when it does a named job. \`enabled: false\` bypasses a node.
- Effects: \`gain\`, \`highpass\`, \`lowpass\`, \`peaking\`, \`lowshelf\`, \`highshelf\`, \`compressor\`, \`limiter\`, \`gate\`, \`saturate\`, \`delay\`, \`reverb\`, \`chorus\`, \`phaser\`, \`bitcrush\`.
- \`compressor\`, \`limiter\`, \`gate\` and \`bitcrush\` can't be automated; a lane on them does nothing. Automate a \`gain\` before them instead.
- Never set \`fromCarve\` by hand.
- \`reverb\` and \`delay\` make the rendered track longer than its source; that is expected.

| It sounds like              | Reach for                                   |
| --------------------------- | ------------------------------------------- |
| Hum, rumble, handling noise | \`highpass\` at 80 Hz                         |
| Boomy, too close            | \`peaking\` 200 Hz, −4 dB                     |
| Muffled                     | \`peaking\` 250 Hz, −3 dB                     |
| Words hard to make out      | \`peaking\` 3 kHz, +2.5 dB, or duck the music |
| Harsh                       | \`peaking\` 3.2 kHz, −3 dB                    |
| Peaks clipping              | \`limiter\` last in the chain                 |

## Music under a voice

Duck the bed with a \`volume\` lane on the music: full level before the voice, down to about 0.3–0.4 while anyone speaks (word timings from \`npx hyperframes transcribe\` or the voiceover give the times), back up after. Then carve the bed, which dips only the bands the voice uses: \`node <SKILL_DIR>/audio/scripts/carve.mjs --comp index.html\` (needs \`ffmpeg\`; \`--dry-run\` to see the plan). It is the same analysis as Studio's carve panel. It decodes only media files inside the composition's folder, so copy an outside track into the project first. It reads only double-quoted attributes (JSON quotes as \`&quot;\`), so write the bed's chain and lanes that way or it overwrites them. Never put a carve on a voice track.

## Group buses

Give clips the same \`data-audio-group="<id>"\` to treat them as one group. An \`<hf-audio-group id="<id>"></hf-audio-group>\` element with that id (closed like that: \`/>\` does not close it) makes the group a submix bus with one \`data-fx-chain\`, one volume and one automation clock for every member. Keep one role per group: \`voiceover\`, \`music\`, \`sfx\`.
` }
    ]
  },
  {
    name: "slideshow",
    description: "A slide deck or presentation made as a web page (HyperFrames slideshow): slides, points revealed one click at a time, branches, speaker notes and a presenter view. Load it when the user wants slides or a deck, not a video.",
    instructions: `# Slide decks (HyperFrames slideshow)

A deck is one page presented live on a computer with \`npx hyperframes@0.10.82 present .\`: the presenter clicks through the slides, points appear one click at a time, and the presenter view has notes and a timer. It is not a video: never offer an MP4 of a deck (rendering keeps only the first slide).

Send it with show_composition. Take the page from \`template.md\` (read_skill_file) and keep its script as it is: the player moves the deck only that way. Fonts and assets work as in the "hyperframes" skill; its video rules about clips and tweens do not apply to a deck.

## Rules
- Each slide is a top-level \`<section class="slide">\` with \`id\`, \`data-composition-id\`, \`data-start\`, \`data-duration\`, \`data-label\`, \`data-width="1920"\`, \`data-height="1080"\`. The slides follow each other in time. Nothing wraps them all.
- One JSON island near the top of \`<body>\`: \`<script type="application/hyperframes-slideshow+json">\` with \`slides\`, in order: \`{ "sceneId", "notes", "fragments": [seconds], "hotspots": [{ "id", "label", "target", "region": { "x", "y", "w", "h" } }] }\` (region in percent).
- Branches: \`slideSequences: [{ "id", "label", "slides": [{ "sceneId" }] }]\`. A branch slide is a \`<section>\` placed after the main ones in time and listed only there; a hotspot's \`target\` is the sequence's id.
- A point that appears on a click has \`data-at="seconds"\`, and the same number is in that slide's \`fragments\`. These are times of the whole deck, not of the slide.
- The script registers the timeline under the first slide's \`data-composition-id\`, written out: \`window.__timelines['cover'] = tl;\`.
- One claim per slide, with one picture or number that proves it. Headlines 90 to 120 px, other text at least 40 px. Speaker notes on every slide.
`,
    files: [
      { name: "template.md", text: `# A deck that works

This page has passed \`hyperframes lint\` (one warning about its timer is expected) and runs in \`hyperframes present\`.

\`\`\`html
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=1920, height=1080">
<script src="https://cdn.jsdelivr.net/npm/gsap@3/dist/gsap.min.js"></script>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { width: 1920px; height: 1080px; overflow: hidden; background: #101223; color: #fff; font-family: Inter, sans-serif; }
  .slide { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; padding: 140px; display: flex; flex-direction: column; justify-content: center; gap: 48px; opacity: 0; visibility: hidden; pointer-events: none; }
  h1 { font-size: 110px; } p { font-size: 56px; }
  /* entrances: a class switched on by the script starts them */
  .on h1 { animation: rise .5s ease-out both; }
  [data-at] { opacity: 0; }
  [data-at].in { opacity: 1; animation: rise .35s ease-out both; }
  @keyframes rise { from { transform: translateY(30px); opacity: 0; } to { transform: none; opacity: 1; } }
</style>
</head>
<body>
<script type="application/hyperframes-slideshow+json">
{ "slides": [ { "sceneId": "cover", "notes": "Say hello." }, { "sceneId": "why", "notes": "Two points, one at a time.", "fragments": [6, 7] } ] }
</script>

<section id="slide-cover" class="slide" data-composition-id="cover" data-start="0" data-duration="5" data-label="Cover" data-width="1920" data-height="1080">
  <h1>Kie Studio</h1>
  <p>One claim per slide.</p>
</section>
<section id="slide-why" class="slide" data-composition-id="why" data-start="5" data-duration="5" data-label="Why" data-width="1920" data-height="1080">
  <h1>Why it works</h1>
  <p data-at="6">First point</p>
  <p data-at="7">Second point</p>
</section>

<script>
(function () {
  var total = 0;
  var scenes = Array.prototype.map.call(document.querySelectorAll('.slide'), function (el) {
    var start = Number(el.dataset.start), duration = Number(el.dataset.duration);
    total = Math.max(total, start + duration);
    return { id: el.getAttribute('data-composition-id'), start: start, duration: duration, el: el };
  });
  // shows the slide at time t, and the points whose data-at the playhead has reached
  function show(t) {
    scenes.forEach(function (s) {
      var on = t >= s.start && t < s.start + s.duration;
      s.el.classList.toggle('on', on);
      s.el.style.opacity = on ? 1 : 0;
      s.el.style.visibility = on ? 'visible' : 'hidden';
      s.el.style.pointerEvents = on ? 'auto' : 'none';
      s.el.querySelectorAll('[data-at]').forEach(function (p) { p.classList.toggle('in', t >= Number(p.dataset.at) - 0.001); });
    });
  }
  var tl = gsap.timeline({ paused: true });
  tl.to({}, { duration: total });
  tl.eventCallback('onUpdate', function () { show(tl.time()); });
  // under the first slide's data-composition-id: that is the timeline \`hyperframes present\` moves
  window.__timelines = window.__timelines || {};
  window.__timelines['cover'] = tl;
  show(0);
  // tells \`hyperframes present\` where each slide is
  window.addEventListener('load', function () {
    setTimeout(function () {
      parent.postMessage({ source: 'hf-preview', type: 'timeline', durationInFrames: Math.round(total * 30),
        scenes: scenes.map(function (s) { return { id: s.id, start: s.start, duration: s.duration }; }) }, '*');
    }, 300);
  });
})();
</script>
</body>
</html>
\`\`\`
` }
    ]
  }
);
