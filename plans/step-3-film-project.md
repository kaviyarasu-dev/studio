# Step 3: Film project and tension map

**Surukkam (user-ku):** App-la pudhu **Film** tab varum. Oru film-ku pala **episodes** (reels) irukkalaam; characters, places, props, voices ellaam orey library, ella episode-um adhaiye use pannum. Oru character-ku pala dress, oru place-ku pala angle. Script-a kudutha Claude scenes, shots-a pirikkum; neenga ellathaiyum maathalaam. Tension map oru graph-a theriyum. Pala shots-a orey clip-la edukka group pannalaam. Film-oda copy save folder-layum irukkum, browser data ponaalum pogaadhu. Video edukkuradhu step 4-la.

**Status (2026-12-30): Parts A, B and C are built (`?v=15`), Part C tested only with the fake Claude. Parts D and E are open. Read "Result" at the end first: it says what is there now and where it differs from the text below.** The user chose to build without the results of step 2.

Written 2026-12-29 from the code of that day (`?v=11`), changed the same day after comparing the plans with long films and series. Line numbers move; search for the name if a line does not match.

## For Claude: rules for this conversation

- Reply in Tanglish, in simple words. Plan with the user first; write code only after they say yes to the questions below.
- Read `CLAUDE.md` first, also its "Films" part. The user agreed that it is updated at the end of each part.
- Read the "Result" part of `plans/step-2-mini-pilot.md`. It was empty at Parts A and B, and the user said to go on without it. If it is filled now, use it.
- No `git init`, no commits, no files outside this list. The user uploads the folder themselves.
- No paid generations and no real Claude calls. Test with the fake Kie and Claude.
- Raise `?v=` on every `<link>` and `<script>` in `index.html` (now 15).
- Every top-level name is shared by all files: use the prefix `film` and check with `site-check`.
- Run the three checks before the first change, so later failures are yours.

### Decisions the user already made

- The goal is **any length**: a 30 s reel, one story as several reels, a 45-minute anime, a full movie. Short clips are fine, the user joins them in an editor. What must not happen: a character or a background that does not match, or a story that stops halfway. Judge every choice here against all four, and against drawn as well as photographed films.
- A third tab called **Film**, next to Image Studio and Video Studio.
- One film holds one or more **episodes**. Cast, places, props, voices and look belong to the film and serve every episode.
- A character can have several **outfits**, a place several **views**.
- Shots that follow each other may share one generation, or have one each.
- Aspect ratio and speech language are chosen per film.
- No timeline editor, node board, virality score, team or ad features.
- Claude's automatic check runs only for film clips, with a switch per film (built in step 4; store the switch now).

### Ask these first

Answered: A and B first, then a look by the user, then C, then D and E. `CLAUDE.md` may be updated.

## Parts

Each part ends with all checks passing, so the work can stop there.

### Part A: corrections to what exists

1. **New model `kling_45_ref`** in `js/11-video-models.js`, right after `kling_45_preview` (line 213). Checked schema ([docs](https://docs.kie.ai/market/kling/v4-5-preview-reference-to-video.md)):
   - id `kling-4.5-preview/reference-to-video`; `prompt` required, at most 20,000 characters.
   - `image_urls` required, 1 to 9, PNG or JPEG, at most 30 MB, each side at least 300 px, ratio 0.40 to 2.50. In the prompt: `@image_1` … `@image_9`. The underscore is needed; `@image1` is read as plain text.
   - `aspect_ratio` 16:9 (default), 9:16, 1:1, 21:9, 4:3, 3:4. No `auto`.
   - `resolution` 480p or 1080p (default), `duration` whole number 3 to 45, `draft`.
   - With `draft: true`: resolution must be 480p, and **every** attached picture must be named in the prompt. Make that a blocking warning in `validate`.
   - Kie warns that the clip **may open with the reference pictures** for a few frames. Say so in `desc`; step 4 leaves room to cut the start.
   - No sound switch; sound is always made.
   - Use `refTags: { imageRefs: '@image_' }`, `slotDef(..., { asArray: true, required: true, types: IMG_JPG_PNG, maxMB: 30 })`, as in `kling_40_ref` (line 291).
2. `kling_45_draft.sources` (line 250) accepts only `kling_45_preview`. Let it accept `kling_45_ref` too.
3. Prompt length of `kling_45_preview`: the app allows 22,000 characters for non-English text; the docs say 20,000, and for mixed text (English ÷ 52,000) + (other ÷ 20,000) must be 1 or less. Correct `validate`.
4. `js/06-enhance-rules.js:50` says Kling lists five speech languages. Kie's Kling 4.5 page lists 26: Chinese, English, Japanese, Korean, Spanish, German, Portuguese, Hindi, French, Arabic, Indonesian, Italian, Thai, Vietnamese, Russian, Turkish, Bengali, Urdu, Persian, Malay, Polish, Dutch, Swedish, Greek, Tamil, Filipino. Keep the five-language note for the other Kling versions, whose Kie pages do not list languages.
5. `js/17-agent-guide.js`: add `kling_45_ref` to "Same character across a clip" and to story way A. Name [happywan_vid] there for scenes with many references (up to 50 pictures, 45 s).
6. **Save what each task cost.** `recordInfo` returns `creditsConsumed` and `costTime`. In `runJob` (`js/13-jobs.js:75`) add up `creditsConsumed` of the finished tasks and put it on the entry as `credits` (and seconds as `costTime`). Count into a local variable, because a resumed job asks for every task again. Showing the numbers is step 8; without saving them now, the cost of the pilot in step 7 is lost.
7. Known flaw: after "Apply" in the Agent panel the toast covers the Send button for 3 to 4 seconds. Move toasts away from the panel while it is open.
8. Run `node tests/model-check.mjs`, read the differences, and only when they are exactly these changes run it with `--update`.

### Part B: the project, the tab and the tension map (all by hand, no Claude yet)

**Storage.** A new database `kie_studio_film`, version 1, with three stores (key `id`):

| Store | Holds | Why apart |
|---|---|---|
| `films` | the film: title, look, cast, places, props, order of episodes | small, read by every episode |
| `episodes` | script, scenes, shots, takes of one episode, with `filmId` | a 45-minute film with five takes a shot is about 10 MB as one record (estimate); writing all of it after every change would be slow, above all on a phone |
| `files` | `{ id: film or episode id, blobIds: [] }`, written together with its record in one transaction | deleting needs to know every file of every film without loading them |

Do not add a store to `kie_character_studio_v2`; its version must not change. Copy the pattern of `agentOpenDb` / `agentStore` (`js/19-agent-chat.js:22` and `:33`). Save 400 ms after the last change and when the page is hidden, and only the record that changed. Each record has `rev`; before writing, read the stored `rev`. If another tab wrote meanwhile, do not overwrite: load the stored one and tell the user.

**Shapes.** `item` is the app's usual file object `{ blobId, remoteUrl, uploadedAt, name, media, size }`.

```js
film = {
  id, rev, createdAt, updatedAt, title, logline, kind: 'single' | 'series',
  language: 'Tamil', aspect: '16:9', resolution: '1080p',
  medium: 'photo' | 'drawn',   // decides the style rules, see Part C
  look: '',                    // one plain text, added to every prompt; step 8 turns it into a panel
  autoCheck: true, budget: { credits: 0 },      // both used from step 4; 0 = no limit
  cast:   [{ id, name, charId, desc, voice: null, outfits: [outfit] }],      // charId = saved character
  places: [{ id, name, desc, layout, views: [view] }],
  props:  [{ id, name, desc, refs: [item] }],
  episodeIds: [],              // their order; a single film has one episode
  story: null                  // step 3b
}
outfit = { id, name, desc, refs: [item] }        // "Usual", "Wedding", "Wet from the rain", "Age 8"
view   = { id, name, side: 'wide' | 'reverse' | 'left' | 'right' | 'detail', light, refs: [item] }

episode = {
  id, filmId, rev, updatedAt, title, logline, targetSeconds: 0,
  script: { text: '', fileName: '' },
  scenes: [scene], joins: {}, audio: null        // steps 4 and 5
}
scene = {
  id, title, placeId, light, time, summary, turn,
  sides: '',                   // who and what is screen-left and screen-right, for the whole scene
  outfitOf: {},                // castId -> outfit id; missing = the first outfit
  shots: [shot], takes: []     // takes: step 4
}
shot = {
  id, code: '',                // "010", given at the first export (step 6), never changed after that
  seconds,                     // time on screen, may be 1.5; not the length of the generated clip
  job: 'question' | 'clue' | 'danger' | 'reveal' | 'reaction' | 'breather' | '',
  action, acting, framing, camera, sound,
  dialogue: [{ id, castId, speaker, line, delivery, onScreen }],
  viewer,                      // the question in the viewer's head
  tension,                     // 0 to 10
  castIds: [], propIds: [], viewId: '',
  framePrompt: '', startFrame: null, endFrame: null,
  joinNext: false,             // true = made in one generation with the next shot
  modelKey: '', approvedTakeId: ''   // step 4
}
```

- `seconds` and clip length differ on purpose: Kling 4.5 makes nothing shorter than 3 s, but a good shot can last 1.5 s. Step 4 makes a longer clip and keeps an in and out point per shot; step 6 cuts there.
- `acting` is what the body and eyes do: where the character looks, what they want, what they hide. It is kept apart from `action`, because it is what makes a face watchable and it is the first thing lost in a rewrite.
- **Takes belong to the scene, not to the shot**, because one take can hold several shots. A shot only says which take it uses.

**Steps 7 and 8 were written before this change.** Where they say `take.in` / `take.out`, read `take.cuts[shotId]`; `film.joins` is `episode.joins`; `film.audio` is `episode.audio`; `cast.wardrobe` is `cast.outfits`.

**Cast.** A cast member always points to a saved character (`state.chars`). Creating a cast member creates or links one, so the Image Studio, the agent and Kling elements all use the same photos. The first outfit, "Usual", has no pictures of its own: it uses the character's photos, and `charNotes(c)` (`js/06-enhance.js`) gives the text. Pictures of the other outfits stay in the film and are **not** added to the character, or the next picture of the character would mix the clothes. In a prompt use the outfit's `desc` instead of the character's note, never both.

**Places.** `layout` says in one or two sentences where the fixed things are, always as seen from the wide view ("door on the right wall, barred window beside it, photo on the left wall, sofa in the middle"). A view has one light ("day", "night, one lamp"); the same side at another time of day is another view. A shot takes its `viewId`; without one the app offers the first view whose light fits the scene.

**Groups.** Shots with `joinNext` form one generation with the shot after them. Rules, checked in code: same scene, next to each other, same outfits, together at most 45 s including one second of room, and the last shot of a scene never joins. "Group this scene" joins neighbours up to a length the user sets (start with the best length of step 2, or 15 s if there is no result). Moving, deleting or splitting a shot repairs the groups. Show a group as a bracket around its cards.

**The copy in the save folder.** The film would otherwise exist only inside one browser: nothing in the app asks for permanent storage today, and "clear browsing data" deletes all of it.
- When a save folder is ready, write the film with all its episodes as text to `films/<name>_<end of id>.a.json`, next time to `.b.json`, in turn: at most once a minute after a change, and when the page is hidden. Two names, because `writeFolderFile` (`js/03b-folder.js`) **removes the file when writing fails**, so writing over the only copy could destroy it.
- `folderFile` splits a path into exactly two parts, which `films/<file>` fits.
- Beside the records, put in: the saved characters of the cast, and for every used file `{ id, path, mime, mediaType, size }` from its `blobs` record. Files that are not in the folder go into a list the user can see ("4 files are only in this browser").
- "Open a film from the folder" lists them, newest first, and reads the newest file that parses. Missing `blobs` records are made again from the `path`. If the film already exists here, show both dates and let the user choose; never merge.
- Ask once for `navigator.storage.persist()` when the first film is made; its answer goes into the storage line in Settings. It is a request, the browser may refuse.
- This is also how a film moves to another computer or another person: copy the whole folder.

**Files.** `js/20-film-data.js` (database, shapes, folder copy, plain helpers), `js/21-film-claude.js` (part C), `js/22-film-ui.js` (the tab), `css/film.css`. Put the plain helpers (new ids, totals, tension hints, groups, prompt parts) between two marker comments and keep them free of page, storage and app state, so a node check can run them like `model-check.mjs` runs the engine.

**The tab.**
- `index.html`: a third `.studio-btn` with `data-studio="film"`, a `<section id="filmWorkspace" hidden>` next to `imgWorkspace` (line 76) and `vidWorkspace` (331), and the new tags.
- `setActiveStudio` (`js/14-video-studio.js:77`) turns everything that is not `video` into `image`. Teach it `film`: hide both workspaces and both mode switches.
- **Trap:** `16-app.js` calls `setActiveStudio(savedStudio)` while files 17 and later are not loaded. With "film" saved, a direct call to a function of file 22 would stop the start of the app. Let `setActiveStudio` only show the section, and let file 22 draw itself at its own end, the way `agentInit` does in file 19. The line in `16-app.js` that maps the saved value must accept `film` too.
- Header on a phone: three studio buttons must fit in 412 px without sideways scrolling.

**Layout.** Top: film picker, new, rename, delete, language, aspect ratio, resolution, photographed or drawn, look. Then two places to work:
- **Library**: Cast (with outfits), Places (with views), Props.
- **Episodes**: a list with title, length, number of scenes and shots; add, copy, delete, move. Open one to see its script, its tension map and its scenes, each with shot cards. A film of kind "single" opens its only episode straight away and does not show the list.

Shot card: number, seconds, job, tension, action, acting, framing, camera, sound, dialogue, viewer question, cast and props chips, view, start frame, "in one clip with the next shot". Add, copy, delete, move up and down, move to another scene. On a computer the shot list gets the full width; under 980 px everything is one column and all editing still works by touch (buttons for moving, not only dragging). Draw only the open scene's cards in full and the others as one line each: an episode of 45 minutes has 500 to 800 shots.

**Tension map.** An SVG drawn by the app (no library): across is time in seconds, up is tension 0 to 10, each shot is a flat piece as long as its `seconds`, coloured by `job`, with its number. Tap a piece to jump to the shot. For an episode with more than about 60 shots, draw one piece per scene (its highest shot, with the average as a line) and open a scene's own map by tapping. Give the SVG a text version for screen readers and do not rely on colour alone. Show total seconds per scene, episode and film, next to `targetSeconds`.

Hints counted by the app itself, free, shown as advice and never blocking:

| Hint | When |
|---|---|
| Shot has no job | `job` is empty: "Cut it, or say what it does" |
| No question | `viewer` is empty and the job is not breather |
| Flat | three shots in a row with the same tension |
| No rest | more than three shots in a row at 8 or higher |
| A question closes and nothing opens | a reveal is followed by a shot with an empty `viewer` |
| Too much talk for the time | spoken characters ÷ seconds is over 15 (a rough limit; step 5 measures the real line) |
| Two camera moves | `camera` names more than one of push, pull, pan, tilt, track, orbit, zoom, crane |
| No view | the place has views but the shot names none |
| Same size twice | two neighbouring shots of the same person with the same `framing`: the cut will look like a jump |
| Two people talk, nobody listens | a scene with lines of two on-screen speakers has no reaction shot |

**Do not lose the files.** Three places delete files that nothing refers to:
- `blobIdsInUse()` (`js/04b-media.js:144`, called at `:206`) must also know the files of all films. It answers at once, without waiting, so read the small `files` store at the start, keep it up to date, and until it is read treat deletion as "keep". Without this, deleting a picture in the gallery deletes it from the film.
- Deleting a film or an episode asks first, then removes only files that nothing else uses.
- `clearCachedVideoBlobs()` (`js/16-app.js`) removes browser copies of video and audio. It must leave files a film uses, and say how many it left.

**Backup** (`js/09-image-gallery.js:219`): add `films` and `episodes` to the export and import; a backup without them must still import. There is an old limit that films will hit: the whole backup becomes one text, and the browser cannot hold a text above 536,870,888 characters (measured in Node, which uses the same engine as Chrome), which is about 390 MB of media. Before building it, add up the sizes; above 350 MB leave the videos out and say so in the message that already reports skipped files ("they are in your save folder").

### Part C: script in, scenes and shots out (Claude) (built)

Built with changes, after more questions to the user: see "Part C" under "Result".

Buttons in the Film tab, sent with `enhanceAsk(system, content, schema, onUsage)` (`js/06-enhance.js`). Not new agent tools: `AGENT_TOOLS` must keep its order and text, and an agent plan stops at 30 steps, which a film passes quickly. Give `enhanceAsk` a fifth argument for the `claudeChoice` to use, default `'enhance'`, and add the use `film` with its own two selects in the film bar; steps 3b and 4 use it too.

**Reading the script** (one per episode). Paste, or a file:
- `.txt`, `.md`, `.fountain`: text as it is.
- `.docx`: `agentZipEntries` and `agentInflate` (`js/18b-agent-skills.js:173–219`) already read zip files; take `word/document.xml`, parse it with `DOMParser`, one line per `w:p`, text from `w:t`, tabs and breaks kept. Look at the limits in those two functions first; they were written for small skills.
- `.pdf`: send it to Claude as a `document` block (base64, at most 600 pages) and ask for the plain text once; show it for checking and keep the text. A long PDF passes the reply limit below, so ask for a range of pages at a time.
- Old `.doc` and scans without text: say it cannot be read and ask for paste.
- One script for several episodes: "Split into episodes" asks for the line numbers where each starts (see call 1a) and makes one episode per part.

**The reply limit decides the calls.** `enhanceAsk` gives 16,000 tokens at low and medium effort, thinking included, and stops with "The reply was cut off" when that is not enough. The full outline of 120 scenes is about 15,000 tokens before thinking (estimate), so a movie cannot be outlined in one call.

**Call 1a, the skeleton.** Send the script with a number in front of every line, and the film's existing cast, places and props ("use these names when it is the same person, place or thing; list only new ones"). Schema (all fields required, `additionalProperties: false`; no `minimum`, `maximum` or `minItems` above 1, the API refuses those):

```
{ title, logline,
  cast:   [{ name, description, voice, outfits: [{ name, description }] }],
  places: [{ name, description, layout }],
  props:  [{ name, description }],
  scenes: [{ title, first_line }] }
```

Only the first line of each scene: the last one is the line before the next scene. Check in code: numbers in range and rising. If even this is cut off, send the script in halves.

**Call 1b, the scenes, 15 at a time.** Send those lines only, plus the names from 1a and the summary of the scene before:

```
{ scenes: [{ number, place, light, time, summary, turn, sides, cast: [{ name, outfit }] }] }
```

Names must exist. Run the parts one after another with Stop; keep what is finished and go on from there. Show the result as a preview; the user presses "Use this". Never overwrite an episode that already has scenes without asking.

**Call 2, the shots, one scene per call.** Send: the scene's script text, cast with outfits, the place with its layout and views, props, `sides`, the last two shots of the scene before, the summary of the next scene, target seconds if the user gave them, and from step 3b the open questions of the ledger. Schema per shot: `seconds, job, action, acting, framing, camera, sound, dialogue: [{ speaker, line, delivery, on_screen }], viewer_question, tension, cast, props, view, frame_prompt`. Scenes one after another with Stop; keep what is finished.

Rules for the system prompt, next to `SHOT_RULES` (`js/06-enhance-rules.js:8`):

> Every shot has one job: it opens a question, plants a clue, brings danger closer, reveals, shows a reaction, or lets the viewer breathe. Leave out a shot without a job. Open the next question before the last one is answered; the place where both are answered is where viewers leave. Tension rises and falls; let it drop before the highest point. Let the viewer know something the character does not. One camera move at most in a shot; speed comes from cuts and sound. Go quiet before a big reveal. Shots last 1.5 to 8 seconds unless a line needs longer. Dialogue stays word for word as in the script, in its own language and script. Everything else is written in English. A character is on screen speaking only when we need to see the mouth; prefer the listener's face, a back, a phone or a voice from outside where the story allows it. No text to be read inside the picture, except what the story needs; subtitles are added later.
>
> When two people talk: start with a shot that shows both and where they stand. Then keep the camera on one side of the line between them, so each keeps looking the same way. Go back and forth with over-the-shoulder shots and single close-ups, one speaker per shot, closer as it gets tenser. Give the listener's face at the line that hurts. Change the size or the angle at every cut.
>
> In "acting" write what the eyes, breath, hands and shoulders do and what the person is trying to hide, not the name of a feeling.

Then the film's language, aspect ratio (for 9:16: "faces and hands, few wide shots"), look, and one of these:
- `medium` photo: nothing more.
- `medium` drawn: "This is a drawn film. Prefer held poses, small movements, moving backgrounds and cuts over long complicated motion. No lens names. Fast fights are several short shots, not one long one." This follows `PROMPT_RULES.style`; tests of late 2026 also saw lines smear in fast frames.

**Call 3, "Check the story"**, for one scene or one episode (scene summaries, shots as one line each). Three roles in a new list `FILM_ROLES`; leave `CREW_ROLES` alone, since "Check crew" and the agent's system prompt are built from it.
- Editor: order, length and rhythm; which shot can go; where two shots do the same job.
- Script Doctor: questions opened and closed, what the viewer knows, whether the scene turns, whether lines sound spoken.
- Composer: where music enters and leaves, where silence is stronger, one idea for a theme.

Answer: `{ problems: [{ scene, shot, role, problem, suggestion }] }`. The user ticks and edits, then "Fix the ticked": a call that returns only the changed shots (same schema plus the shot number). Keep the scene as it was for one Undo.

Show the Claude cost of each call through `onUsage` and `CLAUDE_MODELS` rates, and add it up in the film as `claudeCost`.

### Part D: pictures for cast, places, props and start frames

- Attach by hand: upload with `makeUploadItem` (`js/12b-subjects.js:28`), or from earlier results with `openAssetPicker(null, 'image', { label, multi, add })` (`js/14-video-studio.js:753`).
- "Make picture": call `runGenerationGroup(prompt, refQueue, plan, count)` (`js/07-image-composer.js:581`) with a `plan` built by the film. It already takes everything as arguments, so the user's Image Studio stays untouched. Set `imageRunning` and call `syncGoButtons()` around it as `runImageGeneration` does. Add `film: { filmId, episodeId, kind, targetId }` to the job's `entry`, and in `saveImageResult` (line 482) call `filmOnResult(entry)` when it is there. Because the mark is on the pending job, a picture that finishes after a reload still reaches its place.
- Default Nano Banana 3, the film's aspect ratio (3:4 for people), 2K, at most 14 references.

| Picture | References, in this order | What the prompt says |
|---|---|---|
| Character, usual | none, or the user's photos | front, three-quarter, full body; plain background, soft even light |
| Another outfit | the character's front, three-quarter and full body | "the same person, same face, hair and build; only the clothes change to …" |
| Place, wide | none | the `layout`, empty, no people |
| Place, other side | the wide view | "the same room, camera now at …"; what must be seen and what is behind the camera, taken from `layout` |
| Same side, other light | that view | "only the light changes to …; nothing moves" |
| Start frame | the outfit's pictures (or the character's), one front face, the view of the shot, props | framing, action at second 0, acting, looks, `sides`, light, look, "No text" |

- Image models often get the opposite side of a room wrong. Show the new view beside the wide one with the `layout` text, and let the user approve it before a start frame uses it. The same for an outfit beside the character's face.
- "What is missing?": a list per episode of outfits, views and start frames that the shots need and that have no picture yet, with the count and the price of making them. Everything made here once is used in the whole film, so this is the cheapest place to buy quality.
- Before a paid press show the count and the price; nothing starts by itself. One press makes one picture, or the user picks 2 or 4 to choose from.
- The app cannot tell whether two pictures show the same face. Show cast photo and start frame next to each other so the user can.

### Part E: agent, guide, tests

- `AGENT_APP_GUIDE` (`js/17-agent-guide.js:65`): a "Film" section: episodes, outfits, views, groups, the copy in the folder. New chats only see it.
- `get_studio_state` (`agentStudioState`, `js/18-agent-tools.js:363`): add a short summary of the open film and episode (title, scenes, shots, hints). No new tools and no change to tool texts.
- The agent does not start, change or delete a film in this step.

## Tests

```
node tests/site-check.mjs
node tests/model-check.mjs
node tests/browser-test.mjs            # or a name part, --http, --file, --shots
```

- `site-check` needs new files only through their tags in `index.html`.
- `browser-test.mjs`: the `screens` test loops over `['image', 'video']`; add `film`. New tests:
  - `film-edit`: make a film by hand with two episodes, an outfit and a view, reload, everything is there; two tabs do not overwrite each other; a change in one episode does not write the other.
  - `film-script`: fake Claude answers calls 1a, 1b (two parts) and two of call 2; the scenes and shots appear; a second episode reuses the cast and adds no double; a broken answer in the second part keeps the first part.
  - `film-pictures`: a start frame is made once, one paid task, and still arrives after a reload in between; an outfit picture does not appear in the saved character.
  - `film-keep`: deleting the gallery entry keeps the film's picture; clearing cached videos keeps film files, also for an episode that is not open.
  - `film-folder` (http only, with the browser's private folder as in the `folder` test): the copy is written, a failed write leaves the older copy readable, and after emptying the film database the film opens again from the folder with its pictures.
  - films in `backup`.
- **Trap in the fake Claude** (solved in step 2b; it now answers plain JSON when the request has no `stream: true`): `tests/fake-kie.mjs` always answers as an event stream, but `enhanceAsk` asks for plain JSON at low and medium effort. Answer with `{ content: [{ type: 'text', text }], stop_reason: 'end_turn', usage }` when the request has no `stream: true`.
- New plain check for the helpers between the markers: put it into `tests/model-check.mjs` or a small `tests/film-check.mjs`: hints, totals, groups after moving and deleting shots, line cutting, prompt parts.
- One large film in that check: 60 scenes, 800 shots. Hints, groups and totals must stay under a tenth of a second; look at the tab with it once in the browser.
- Break three things on purpose in a scratch copy (`SITE=<folder>`) and see that the tests notice.
- Look at the tab yourself with `--shots`, computer and phone, dark and light.

## Done when

- The "Missed call" script can be pasted, split, edited and reloaded, and the map shows 4, 5, 8, 6, 8, 9, 7, 10, 10 for its nine shots after the user sets the numbers.
- A second episode uses the same Meena in another outfit and the same room from the other side, without entering either again.
- The film opens again from the save folder in a browser that has never seen it.
- All checks pass, with no paid task and no real Claude call made by you.
- The user has tried it with a real script and said OK. Ask them to compare the Claude shot list with what they would have written.
- Tell the user which files to upload: `index.html`, `css/film.css`, the new and changed `js/` files, `tests/`. Not `CLAUDE.md`.

## Not in this step

Writing the story itself (step 3b), making video (4), voices and music (5), export (6), the look panel and cost screen (8). Two people working in one film at the same time.

## Result (fill in at the end)

### Parts A and B (2026-12-29, `?v=14`)

Built: everything in Part A and Part B. New files: `js/20-film-data.js`, `js/22-film-ui.js`, `css/film.css`, `tests/film-check.mjs`. `js/21-film-claude.js` is free for Part C. No paid task and no real Claude call was made, and it was not tried on a real phone, only in Chrome at phone size.

Where it differs from the text above:

- **A6 (credits) was there already**, from step 2b.
- **The map has three colours and gray, not one per job.** Six colours cannot be told apart by people who do not see all colours. The colours say what kind of job it is (asks: question, clue; hits: danger, reveal; rests: reaction, breather; gray: none), and a mark beside the number says which: `? + ! ★ ○ ~ –`. There is also a list of the map.
- **A fourth store, `unsaved`.** A page that closes gets no more answers from the database, so it cannot look at `rev` first. It puts what is left there in one go, and the next start writes it with the look at `rev`.
- A record in `files` is `{ id, filmId, blobIds, updatedAt }`: the film it belongs to, and the date, to see which copies in the folder are too old.
- The film has one more field, `groupSeconds`: the length last used for "Group this scene".
- **Attaching pictures by hand** (outfits, views, things, start frame) is here already, because the protection of the files needs it. "Make picture" stays in Part D.
- In the Film tab Ctrl+Enter, Ctrl+K and pasting a picture do nothing, so that nothing paid starts from a hidden composer.
- The agent's guide has its "Film" part already. The summary in `get_studio_state` is still open (Part E).

Default length of a group: 15 s, because step 2 has no result yet. It is `FILM_GROUP_SECONDS`; the user can change it at each scene.

Speed with 60 scenes and 800 shots, in Chrome: drawing the tab 0.2 s, what changes while typing 6 ms, saving 41 ms.

Tests: `film-edit`, `film-reload` (reload, episodes, two tabs, deleting), `film-screens`, `film-large`, `film-keep`, `film-folder`, films in `backup`, `film` in `screens`. Twelve mistakes were made on purpose in copies; all were noticed.

Open for later parts:

- `story`, `budget`, `autoCheck`, `takes`, `joins` and `audio` are stored and unused.
- Step 4: `kling_45_ref` names its pictures `@image_1`; with `draft` every picture must be named.
- The hint "too much talk for the time" uses 15 characters a second. That number is a guess until step 5 measures real lines; Tamil may need another one.
- Two people or two computers with the same save folder: the newest copy wins when a film is opened from it, and the user is asked with both dates. Nothing is merged.

### Part C (2026-12-30, `?v=15`)

Built: `js/21-film-claude.js`, more helpers and hints in `js/20-film-data.js`, the bar with model, effort, cost, Stop and Undo, and the parts of the tab that show Claude's work. No real Claude call was made, so **how good the scenes and shots are, and what they really cost, is not known yet**. The first real script of the user shows it.

What the user decided before it was built:

- Script: paste, Word (.docx) or PDF. `.txt`, `.md` and `.fountain` work too; `.fdx` was left out.
- Speech is a choice of each film: dialogue, no speech, or only a narrator. The language can differ from line to line.
- Lines and story stay as written. Claude may add silent shots, marked "Not in the script", and may put other words beside a line; they count only when the user presses "Use it".
- Opus 5.6 with high effort at the start, with its own two selects in the film bar.
- The shots of one scene first. After a look, all the other scenes with one press.
- Descriptions are always in English.

Where it differs from the text above:

- **No halving of a long script.** Requests for films are streamed and may answer with 128,000 tokens, so the outline of a movie fits into one answer. The details of the scenes still come 15 at a time and go on after a failure.
- **The part of the request that every scene shares** (people, places, things, list of scenes) is marked for the cache of the API, which makes it cheap from the second scene on.
- **Looks are written once.** Claude gives the looks of a new person to the saved character; when the script does not describe them, the list says that Claude chose them.
- **Same name as a saved character:** the user must say whether it is the same person before "Use this" works.
- **Views of a place are made from the shots.** Claude names the direction and the side; a view that is not there yet is added without a picture. Part D makes the pictures.
- **Each shot has `ends`**: where everybody is and what they hold when it ends. The next shot begins like that. Step 4 can use it for start and end frames.
- **A line has `lang`, `original` and `suggestion`.** The app itself counts whether every line of the script is in a shot, word for word, and says so in two new hints. It finds lines by the names in the script, so a script in prose without names gives fewer of these hints.
- **A PDF costs money**, so the price is shown before it is sent; 15 pages for each answer. The app counts the pages itself where it can.
- **Old Tamil fonts** (Bamini and others) are noticed, and the user is told to convert the text.
- **Split into episodes** is free when the script names its episodes; otherwise Claude looks for the places to cut.
- **The Composer's advice cannot be ticked**, because it changes no shot; it is there to read. Music is step 5.
- The price of the other scenes is counted from the scenes written so far, by the length of their text.
- "Undo" is for the last thing Claude did, and only until the page is closed.

Tests: `film-script`, `film-script-files`, `film-check`, more in `film-screens`, and the new helpers in `film-check.mjs`. Nineteen mistakes were made on purpose in copies; all were noticed.

Open for later parts:

- The numbers in the rules (12 letters a second for a line, 1.5 to 8 seconds for a shot, 15 scenes in one answer) are guesses until a real script has gone through.
- The computer or phone must stay awake while Claude writes. A scene that is cut off is written again with the same button and paid again; finished ones are safe.
- Step 3b can use `filmClaude`, `filmAsk` and `filmChange` as they are.
