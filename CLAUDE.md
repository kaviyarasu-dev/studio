# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Kie Character Studio: a browser-only page for generating images, video and audio through the Kie.ai API, with a Claude prompt enhancer, an Agent chat panel that fills the composer, or runs a plan of generations after the user's OK, and a Film tab that holds the plan of a film, lets Claude make scenes and shots from its script, and makes video clips of the shots, voices for the lines, music and effects. Plain HTML, CSS and JS with no build step, no `package.json` and no git here. The users' API keys are typed into the page and kept in `localStorage`. It must work in Chrome on a Windows computer and on an Android phone.

This folder is the source of the live site: https://kaviyarasu-dev.github.io/studio/

Not part of the site:

- `tests/` holds the checks. They need no packages, and nothing in them reaches the real Kie or Claude.
- `plans/` holds the plan files for features to come. Each has a status line and rules for the conversation that builds it.

## Commands

Run it by opening `index.html`. Opened as `file:`, folder saving is switched off; serve it over `http://localhost` to work on that.

Checks, from this folder:

```powershell
node tests/site-check.mjs                  # load order, duplicate names, undefined names: a second
node tests/model-check.mjs                 # builds the request of every model and option, compares with requests.json: seconds
node tests/film-check.mjs                  # the plain helpers of the Film tab (script, scenes, shots, hints, groups, map), also with 800 shots: a second
node tests/browser-test.mjs                # the real site in headless Chrome with a fake Kie and Claude, as a file and over http: about two minutes
node tests/browser-test.mjs sheet --http   # only the tests with "sheet" in their name, one way
```

All four must end with 0 problems or 0 failed. They do not depend on each other, so run them at the same time. Do not run two whole `browser-test` at once (for example `--file` beside `--http`): that is not faster, and tests that wait for a second tab then fail.

- `model-check` shows which models now send something else. When that was intended: `--update`, and tell the user what changed. It does not ask Kie whether a request is valid.
- `browser-test`: every test has a browser profile of its own. `--shots` saves pictures of the page on a computer and a phone (it prints where); look at them after a change to the screen. `folder` is skipped when opened as a file.
- `tests/fake-kie.mjs` plays Kie and Claude. A test can make it refuse, fail, drop the connection, or never answer. An address it does not know fails the test.
- A new feature gets its test in `TESTS` in `browser-test.mjs`.

The checks depend on this machine: Chrome in `C:/Program Files/` (or `CHROME`), and `eslint-scope`/`espree`/`globals` borrowed from `C:/xampp/htdocs/alumni/app/node_modules` (or `LINT_MODULES`).

## Making and releasing a change

- Bump `?v=N` on every `<link>` and `<script>` tag in `index.html` with each change, or phones keep the old files.
- The user publishes, not Claude: they upload to the `studio` repo on branch `spped-fix` (spelled that way) and merge a pull request into `main`, which Pages serves. Say which files to upload. When asked to check the live site, first check that the merge happened.
- This `CLAUDE.md` is not part of the site and should not be uploaded.
- Do not run paid generations to test; the user ruled it out because of credit cost. Verify with the checks above and Kie's docs, and fix real errors the user pastes.
- Keep test and debug code out of the site files.

## Architecture

### One global scope

`js/` holds classic scripts loaded in the order of the tags in `index.html`. There are no modules or imports: every top-level name is shared, so it must be unique and must not hide a browser global. Code that runs while a file loads cannot use names from later files (function bodies can). A new file needs its own tag.

`init` in `16-app.js` starts before the files after it (17 to 22) are loaded. What it reaches (`setMode`, `setActiveStudio`, `validateLive`, `renderHistory`, `reloadDataFromDB`, `folderConnected`) must not use their names without a `typeof` check.

Helpers are not always where their name suggests (`esc` is in `10-image-events.js`; the result parsers `extractResultUrls` and `resultDetails` are in `07-image-composer.js` and serve both studios; `itemKey` is in `14-video-studio.js`), so search before adding one.

### Models are data

Image models are the `MODELS` table (`02-image-models.js`), video and audio models are `VIDEO_MODELS` (`11-video-models.js`). `12-model-engine.js` turns a table entry plus the user's input into options, warnings and the request body, and the UI is drawn from the same entry. Adding or fixing a model is normally a table edit only.

- Audio models may have no file slot (`eleven_v4`, `music_v6`, `sound_v6`). A music answer has its tracks in `data.response.data` and no result links; `resultTracks` (`07`) reads them.
- An option's `values`, `def` and `showIf` may be functions of `{ o, n }` (current option values, attached file counts). `ui: true` options are not sent; `field` renames; `int`/`num` cast.
- State keeps only what the user actually picked, per model. A choice that is not allowed right now falls back to the default and returns later.
- Video entries also declare file `slots`. `validate` blocks Generate, `finish` adjusts the input (or `input` builds all of it).
- A warning blocks Generate unless it starts with `Note:`.
- Seedance IDs are not in Kie's model list, so those entries are marked `unverified`.

The catalogs and engine must stay free of DOM, storage and app state, because `model-check.mjs` evaluates them on their own. It cuts them out of the source using these markers, which must stay: `const CATEGORIES = [` in `02`, `const VIDEO_CATEGORIES` in `11`, and `const pick` up to `/* ===== END MODEL ENGINE` in `12`.

### Two studios, one task pipeline

Image (`state`, files 05 and 07–10) and video (`vidState`, 14–15) have separate composers and history. `16-app.js` boots the app. Both studios generate through `runJob` in `13-jobs.js`: write a record to `localStorage` (`sending`), create the task, add its ID to the record, poll, save the files, write history, drop the record. A reload or another tab resumes from that record.

A task is never created again after an unclear failure, because that could charge twice. Only a rate-limit (429) refusal is retried. Codes 400 to 499 and 505 are a clear no (`kieRefused`); a server error, a lost connection or a page closed in that moment is not. Kie cannot be asked whether a request arrived, so such a record becomes `unsure`: its card asks the user to look on kie.ai/logs, and "I found it" (`claimTask`) collects the task without paying again.

Saving can run twice for one job (the page closed before the record was dropped), so `saveImageResult` and `saveVideoResult` look for their entry first. What the tasks cost is kept on the entry as `credits`.

Kie's uploaded files expire after about a day, so pass attachments through `ensureFreshRemoteUrl`, which uploads the local copy again.

`runImageGeneration` and `runVideoGeneration` serve both the Generate buttons and the Agent's plans; they return `{ entry }` or `{ error }`. A plan's `tag` is stored as `agentStep` on the pending job and the history entry. A picture whose format or size a model refuses is converted to a copy on the way (`fitImage`, `07-image-composer.js`).

### Drafts

`15b-drafts.js` brings back what was typed, chosen and attached in both studios after a reload or a closed browser. `draftNow` lists what is kept: **a new composer field goes in there and into the restore function.** API keys are not kept. Files are only named; the bytes are in `blobs`.

### Many characters

Character Sheet has "One" and "Many" (`state.charMany`). "Many" is a list of characters and one press for all their pictures. `10b-sheet-list.js` holds the list, the checks and the running; `10c-sheet-ui.js` the rows, pasting and "From a story"; styles are in `css/sheet.css`. `sheetOn()` says whether the composer shows the list. It uses the composer that is there, so every option of a single picture exists for the list too; a new option needs no second form. `sheet-same-request` checks that both send the same.

- Every picture has a tag `list/row/pose/try`. It goes with the job into history (`entry.sheet`) and onto the character's picture (`ref.sheet`). `sheetPic` reads the state of a picture from there: to do, waiting, idle, not known, failed or made.
- "Continue" sends only what was never sent. A picture is sent again only by its own "Again" or "It is not there, send again".
- The record is written before a request leaves (`strict` and `onSend` in `runJob`). When it cannot be written, nothing is sent. The next request leaves only after Kie has answered the one before, so nothing follows a refused or lost one.
- The settings are copied at the first press (`sheet.settings`), so the user can go on working in the composer.
- One tab runs a list; it holds the Web Lock `kie-sheet`.
- While something is typed or a picture arrives, only `sheetPaint` runs. `sheetRender` is for rows that come or go.

### Films

The third tab, "Film", holds a film as data and makes video clips from its shots, voices for its lines, music and effects, and writes an edit package for a video editor; the pictures of its Library and the start frames are made through the Image Studio. The plans are in `plans/`: steps 6 and 6b are built; steps 7 and 8 are to come. Files: `20-film-data.js` (shapes, helpers, storage, the copy in the folder), `21-film-claude.js` (what Claude does with a script), `23-film-story.js` (the Story room), `24-film-takes.js` (sending and collecting clips), `25-film-clips.js` (the clips on the screen), `26-film-play.js` (Play), `27-film-checks.js` (Claude's look at clips and cuts, the wall), `28-film-voice.js` (the voices of the lines, lip-sync), `29-film-music.js` (music and effects), `30-film-package.js` (the edit package), `31-film-pictures.js` (pictures and start frames), `22-film-ui.js` (the tab), `css/film.css`. New top-level names start with `film`. The tags of `23` to `31` stand before `22`, because `22` draws the tab from its own start.

- A film has people, places and things once; every episode uses them. A person of a film always points to a saved character (`charId`); other outfits, and the views of a place, keep their own pictures in the film. A short film has one episode, which opens by itself.
- `filmNew…` in `20` list every field. **A new field goes in there**: `filmFill` gives it to films saved before.
- The helpers between `/* ===== FILM HELPERS` and `/* ===== END FILM HELPERS` must stay free of DOM, storage and app state, because `film-check.mjs` runs them on their own.
- After a change of a record call `filmTouch(record)` with the film or the episode, whichever holds the field. Only that one is written. An episode can hold 800 shots.
- `filmRender` draws the tab, `filmPaint` only what changes while the user types. Redrawing a field that is being typed in loses the cursor. Only the open scene has shot cards.
- Shots with `joinNext` are one clip with the next shot. After moving, deleting or changing lengths, `filmRepairGroups` keeps the groups possible (45 s with a second of room).
- Ctrl+Enter, Ctrl+K and pasting a picture do nothing while the Film tab is open, because they would act on a composer nobody sees.

Claude in a film (`21-film-claude.js`): the script becomes an outline (`episode.outline`), "Use this" puts it into the film, then shots are written one scene per call, and "Check the story" leaves `episode.advice`.

- The rules Claude gets are the `FILM_…_RULES` texts at the top, the shapes of its answers the `FILM_…_SCHEMA`. Keep both free of names from the film, or the API prepares each one anew and the cache is lost. `filmSharedPart` is what every scene of an episode sends alike; anything that changes from scene to scene goes into `filmScenePart`.
- An answer becomes records only in the helpers of `20` (`filmOutline`, `filmUseOutline`, `filmShotFrom`, `filmFixShots`), which take nothing on trust: names, numbers and choices that do not exist are dropped.
- **Lines of the script stay word for word.** `line.original` is the line as it stands in the script (empty when it is the same), `line.line` what is spoken (Tamil typed in Latin letters is put into Tamil letters), `line.suggestion` waits for the user. `filmScriptCheck` compares the shots with `scene.text` and gives the hints "missing" and "changed". A shot that Claude added has `extra`.
- Work runs in `filmClaude` (one at a time, Web Lock `kie-film-claude`), each question in `filmAsk`. The user may open another film meanwhile, so an answer is stored with `filmChange(filmId, episodeId, change)` and never through a record that was read before the question. What is finished is stored at once and survives Stop and a reload.
- Only refusals that cost nothing (429, 503, 529) are asked again by themselves.
- `filmWork.undo` takes back the last thing Claude did, until the page is closed. What Claude added goes only when nothing uses it and it has no pictures.
- The text box writes into `episode.script`: change that object, do not put a new one in its place.

Pictures through the Image Studio (`31-film-pictures.js`; plan `step-6b`, built, not yet tried with real pictures):

- "Make pictures" on a Library shelf and "Start frames" on a scene open a tick list; its lines come from `filmPictureJobs` and `filmFrameJobs` (helpers in `20`). "Send to the Image tab" fills Character Sheet → Many, and "Make this frame" on a shot fills Scene Frames. These buttons send nothing: the user presses the button in the Image Studio.
- A person in the usual outfit is a row of the saved character, without a copy of the notes (the list would write an old copy back over a later change). Every other row holds `film` and `poses` (its one picture): it is not a character (`sheetChar` is null), its notes are the whole text and its photos the references. Such a list holds `sheet.film`.
- **The way back:** the job's entry carries `filmPic` (`filmId`, `kind`, `targetId`, and `episodeId` for a shot). `saveImageResult` calls `filmOnPicture`, which places the picture once (`filmPicDone` in history); `filmSettle` places what is left. The mark is on the job, so a reload or a replaced list loses nothing. A card takes the newest picture first; a shot has one `startFrame` (of several variations the first); an end frame carries no mark.
- **Money:** a picture that Kie has or may have is not ticked (`filmAtKie`), and the film is saved before a list is made. "Make this frame" asks when Kie or the list has that frame, lets a waiting list keep the composer it was going to use (`sheet.settings`), and forgets a step the agent filled in (`agentNextTag`).
- `state.filmShot` is the line "Goes to: shot …" of Scene Frames (`setFilmShot` in `07`, kept in the draft). **Whatever else rewrites the image composer must clear it**, or an unrelated picture lands on the shot. A change of mode, "Clear composer", "Reuse settings" and the agent's Apply do.

Clips (`24` to `27`; plan `step-4`, built):

- A take is one paid task for the shots of one group, kept in `scene.takes`; `shot.approvedTakeId` and `take.cuts[shotId]` say which part of which file is the shot. Kling 4.5 only (`FILM_CREDITS`, plan and prompt in `filmClipPlan` and `filmClipPrompt`, both helpers in `20`).
- **Money:** `filmPay` is the only way a film pays, for clips (`filmSend`) and voices (`filmSendLine`). It adds the take and checks the limit in one `filmChange`, saves the film, then calls `launchVideo` (`14`, the same path as the Video Studio) with `strict`, so nothing is sent when the job cannot be recorded. `film.spent` counts every estimate at once, takes it back only when Kie made nothing, and is never lowered by deleting. An unclear failure leaves the take waiting; its card in the Video Studio asks for the task ID.
- The job carries `entry.film`, the mark of its take. `saveVideoResult` calls `filmOnResult`, which may run twice and for a film that is not open. `filmSettle` (on opening) finds results in the history, fails takes without a task, and collects a take whose job record is lost by its `taskId`.
- Clips are always downloaded, whatever "cache videos" says.
- `filmPaintClip` paints the box below the last shot of a group; like the rest it must not redraw a field or a playing video.
- **Claude flags, the user decides** (`27`): nothing is made again by itself. A new take is looked at once (`take.toCheck`, saved as false before the question leaves), a cut once both sides are approved (`episode.joins`), both only with `film.autoCheck` on; anything more needs a press. The wall (`film.wall`, `shot.odd`) asks only after a `confirm` that shows the price. Claude gets still pictures, so nothing it says may be about sound.

Voices and lip-sync (`28-film-voice.js`; plan `step-5`, built):

- A voice take says one line (`eleven_v4`). It is kept in `scene.voices` with its `lineId`, not on the line, so that writing the shots again loses no paid file; `filmCarryLines` keeps the id, way and chosen take of a line that stays word for word.
- A mouth that is not seen (or a narrator) always needs our voice. A seen mouth has `line.way`: '' until the user chooses `native` or `lipsync`. There is no default, and '' sends nothing.
- A take's mark has a `lineId`; that is how `filmTakeChange`, `filmOnResult` and `filmKeepFile` tell a voice from a clip. `take.seconds` is measured from the file, and `filmShotNeeds` offers the longer shot.
- The voice of a line: `member.voice` (an outfit that is not the first may have its own), else `film.voices[filmKey(speaker)]`.
- Lip-sync is a further take of the clip (`kind: 'lipsync'`, `draftOf` the 1080p take, the same cuts). `filmLipWhy` allows one shot with one person; a draft gets none. The sound that is sent is a WAV of exactly the clip's length with the lines from `shot.talkAt` on, because the model makes its result as long as the sound. `take.length` is measured on arrival and a difference is said on the take. `filmSourceTake` leads back to the Kling take (prompt, route, stale check). It is refused while the clip says a seen line of its own, because the result has only the sound that was sent.
- `take.clipSound`: '' means Play mutes the clip where our voice is heard, unless the clip says a line of that shot; 'on' and 'off' are the user's choice.

Music and effects (`29-film-music.js`):

- Themes are in `film.themes`, the room tone in `place.tone`, cues and effects in `episode.audio`. Cues and effects hang on shot IDs, never on a time. When Claude writes the shots again, `filmCarryCues` moves those of a shot that is gone. **Whatever else moves or removes shots goes through `filmKeepCues(episode, change)`**, so a cue still lies between its two shots.
- A sound has takes like a line and is paid through `filmPay` with a `soundId` in the mark. One music request gives several versions: the further ones become takes that cost nothing (`filmFillSound`). A file of one's own is a take with `modelKey: 'file'`.
- `filmSoundPlan` (a helper in `20`) says when everything but the lines is heard; Play uses it. Nothing is mixed into one file.
- "Suggest sound" only fills `episode.soundIdeas`; "Add the ticked" makes the cues and effects, and nothing is generated by that.

Edit package (`30-film-package.js`; plan `step-6`, built, not yet tried in an editor):

- One press writes into the save folder: `films/<film.folder>/media/` (every clip, voice, music and effect once; sound as 48 kHz WAV) and a new folder per export with the XML timeline (FCP 7, for Resolve and Premiere), SRT, `shot-list.csv` and `README.txt`. A scene, an episode or every episode of the film; nothing is paid or sent.
- Without a save folder the same files go into one ZIP (`filmZipTarget`, up to `FILM_ZIP_MOST`). `filmPackWrite` writes through a target (`size`, `put`, `taken`, `done`), so both ways make the same package.
- The long sound files for CapCut (`filmMixFile`) are mixed a minute at a time and handed on as `{ size, stream() }`, never as one piece in memory. Their loudness is that of Play (`filmGainPoints`, checked against `filmSoundGain`).
- `filmPackKeep` saves what an export changes in an episode, open or not, and answers for that very write.
- "The pictures have changed" compares `take.pictures` (set by `filmRequest`) with what a press would send now; takes made before it have none and are not warned.
- What an editor already uses keeps its meaning: a media file is never written over, `take.fileName` is kept, and the numbers of episodes, scenes and shots (`code`, with every number ever used in `film.episodeCodes` and `episode.codes`; file names in `film.mediaNames`) are given at the first export and never change or come back. `episode.exports` holds what the last export of each scope held, for "what is new": the key is the scene ID or `episode` (all parts together), and it is saved only after the whole package is out.
- The part between `/* ===== FILM PACKAGE HELPERS` and `/* ===== END FILM PACKAGE HELPERS` stays free of DOM, storage and app state; `film-check.mjs` runs it after the helpers of `20`. Lengths and frame rates are read from each MP4 (`filmMp4Info`), never assumed from the model.
- `tests/mp4.mjs` makes MP4 files that say what they hold and cannot be played (`tests/clip.mjs` makes WebM, which the reader does not read).

The Story room (`23-film-story.js`, plan `step-3b`, built): from an idea to scenes, script pages and the checks of the story, in `film.story` (null until the user starts it).

- **Nothing Claude writes enters the story before "Use this".** It waits in `story.ask[key]` (questions, proposals, the user's draft) and in `scene.pages`. `key` is `premise`, `people`, `beats`, `beats:<episode>` or `scenes:<episode>`; `story.at[key]` says when it was decided, for the mark "written for the older version".
- The scenes are those of the episode, with more fields (`castIds`, `wants`, `learns`, `tension`, `beatId`, `stale`, `pages`). There is no second list.
- A page has the form `filmSpoken` reads: the name on a line of its own, the words below, an empty line between blocks. Pages are joined into `episode.script.text` (`script.joined` is what was put there); a box with other words is replaced only after a question, and `script.own` remembers a no.
- `filmKeepVersion` runs before every "Use this". Versions hold text only, and going back never removes a scene that has shots.
- The ledger (`story.ledger`) is what the viewer wants to know. Claude gets the lines with numbers; `pages.sent` keeps them, so that an answer finds its line later. A line the user added can be empty: whatever reads the ledger skips it.
- `filmStoryHints` and `filmBars` are helpers in `20`. The room and the bars above the tension map need the scenes of every episode: `filmStoryScenes` takes the open one as it is, the others as `filmFindScenes` read them.
- "Check the whole story" (`story.ask.whole`), "Fix the ticked" (`story.ask.fix`, nothing changes before "Use this") and "Cold reader" (`story.ask.cold`). The cold reader gets the pages and nothing else: never add notes, the premise or the writer's rules to that question.
- `scene.writtenFor` keeps what the page was written from (`filmBehind`), `scene.readSeconds` the time read aloud (used until there are shots), `film.twoRead` that two readers were asked for once.
- `filmPaintRoom` redraws a part only when its key changes, never because something was typed.

### Content Security Policy

`index.html` allows only script files from the site itself (`script-src 'self'`). Inline `<script>` tags, `onclick="…"` attributes and `eval` are blocked, so bind events in JS. A script from another host would need the policy changed.

### The Agent panel

A chat that calls the Claude API straight from the browser. The user picks the model and effort, once for the chat, once (in Settings) for Enhance and Check crew and once (in the Film tab) for films: `CLAUDE_MODELS`, `CLAUDE_EFFORTS` and `claudeChoice` in `05-state-ui.js`. Files:

- `17-agent-guide.js`: `AGENT_GUIDE` (which model for which job) and `AGENT_APP_GUIDE` (how the app works).
- `17b-agent-skill-library.js`: the ready-made skills.
- `18-agent-tools.js`: the tools, the system prompt, and what the agent can read (composer, warnings, history).
- `18b-agent-skills.js`, `18c-agent-skills-ui.js`: the skill library, SKILL.md/.zip files and the "/" menu.
- `18d-agent-setup.js`: checks a proposed setup or plan, and applies and undoes it on the composer.
- `18e-agent-run.js`: the plan card and the running of its steps.
- `19-agent-chat.js`: chats, memory, the request and the panel. Styles are in `css/agent.css`.

Rules that are easy to break:

- **A new or changed app feature needs a line in `AGENT_APP_GUIDE`**, or the agent does not know about it.
- The agent never starts a generation by itself. It proposes a setup (the user presses Apply, then Generate) or a plan, whose steps run only after the user presses its button. It cannot delete or clear anything, or touch API keys, backup or folder settings.
- A setup is checked in code before its card is shown (required fields, composer warnings, file type and size), and problems go back to the agent to fix, so the user does not meet them at Generate. A new composer field goes into the tool schema (`18`), into the check, Apply and Undo (`18d`), and into the draft (`15b`).
- A plan step must never pay twice: one whose result is in history is done, one whose task is pending is collected, and a failed one runs again only when the user presses the button.
- Skills are text only; nothing in them is run. A skill the agent writes is saved only when the user presses Save.
- Keep the order and text of `AGENT_TOOLS` the same between requests (prompt cache and thinking blocks).
- The system prompt is written once when a chat starts, so guide and memory changes reach new chats only.
- Prompt writing rules are shared with Enhance (`promptRulesForAgent` in `06-enhance-rules.js`).
- The user allowed the agent to read composer warnings and both histories. It does not look at generated results to judge them (the user said no). The user approved two exceptions: `check_video`, one video at a time, and Claude's check of film clips and cuts (`27-film-checks.js`, with its switch in the Film tab).

### Storage

- The IndexedDB `kie_character_studio_v2` is shared with the older single-file studios when opened as a file. Do not bump its version or change record shapes incompatibly.
- A `blobs` record holds either the bytes (`blob`) or a `path` inside the user's chosen folder. Read through `getBlobRecord` / `getBlobObjectUrl` and write through `saveBlob`, never `rec.blob` directly.
- `localStorage` holds the API keys, the open jobs (`kie_pending_jobs`), the draft (`kie_draft`, also in `sessionStorage` so that two tabs do not mix) and the list of characters (`kie_sheet_list`). They are there because they must be written before a page closes, which IndexedDB cannot promise.
- A new place that holds files must be added to `blobIdsInUse` (`04b-media.js`), or deleting an old result deletes them too. Files inside a film are found by themselves (`filmFiles` looks for every `blobId`).
- Films are in a database of their own, `kie_studio_film`: `films`, `episodes`, `files` (which blobs each of them uses, so that deleting need not read every episode; when it cannot be read, nothing is deleted) and `unsaved` (what a closing page could not write any more; the next start puts it in place).
- A record of a film has a `rev`. `filmWrite` writes only over the `rev` this tab has read; otherwise another tab wrote, and its version is loaded.
- With a save folder, every film also goes to `films/<title>_<end of its id>.a.json` and `.b.json` in turn, because `writeFolderFile` removes a file when writing it fails.
- The folder handle lives in a second database, `kie_studio_folder`.
- Storage access can throw (a page opened from a phone's file manager), so reads are wrapped.
- The Agent has its own databases: `kie_studio_agent` (chats, files, memory) and `kie_studio_skills`. Full Backup carries skills and films, but not chats or memory. It becomes one text, which a browser limits, so above 350 MB the videos are left out first.
