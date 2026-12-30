# Step 4: Takes, Claude check, join check

**Surukkam (user-ku):** Film tab-la irundhe clips edukkalaam: oru shot-ku oru clip, illa pala shots-a orey clip-la. Mudhalla malivaana draft, pidichadhu mattum 1080p. Clip mudinjadhum Claude stills paathu problem irundhaa flag pannum; adhutha clip-oda join-um paakkum. Oru character-oda ella shots-um pakkathula pakkathula theriyum, so 45 min film-layum mugam maarinaa udane theriyum. Kadhaiya still pictures-ave **Play** panni paathutu apparam selavu pannalaam. Mudivu eppavum unga kitta: **Approve, Redo, Ignore**. Neenga press pannaama endha credit-um pogaadhu, neenga vekkura credit limit-a thaandaadhu.

Written 2026-12-29, changed the same day after comparing the plans with long films and series. Needs step 3 finished. Line numbers are from `?v=11` and will have moved.

## For Claude: rules for this conversation

- Reply in Tanglish, in simple words. Ask the questions below first; no code before the user agrees.
- Read `CLAUDE.md`, then the "Result" parts of `plans/step-2-mini-pilot.md` and `plans/step-3-film-project.md`. Where step 3 built something differently from its plan, follow the code.
- No `git init`, no commits, no extras. No paid generations and no real Claude calls by you; use the fake Kie and Claude.
- Raise `?v=` on every tag in `index.html`. Prefix new names with `film`.
- Money rules of this app, never to be weakened: a task is never created twice after an unclear failure; only a 429 refusal is retried; every paid task starts with a press by the user; a finished or pending result is collected, not made again.

### Decisions the user already made

- "Claude flags, you decide": no automatic redo, ever.
- The automatic check runs **only for film clips**, with the film's switch `film.autoCheck`. Other videos keep the button in the viewer.
- One generation may hold several shots (`joinNext`, step 3).
- **Play** (Part E) is part of this step: a scene or a whole episode can be watched as still pictures before anything is spent on video.

### Ask these first

1. Show the result of step 2 in a few lines and confirm the default route and the length of a group (table below).
2. Which Claude model checks the clips? Sonnet 5.6 costs about $0.03 for a 5 s clip, Haiku 5.5 about a twentieth of that. Both are estimates, and nobody has compared how well they find problems. Recommend starting with Sonnet.
3. `CLAUDE.md` says the agent does not look at results to judge them, with `check_video` as the only exception. The film check is a second exception the user has now approved. May that line be updated?

## Which model makes a clip

Prices read on 2026-12-29, credits per second of output.

| Route | Model | When | Credits |
|---|---|---|---|
| Start frame (default) | `kling_45_preview`, Draft on | The first shot has a start frame; also for a group, whose first shot starts on it | 11.8 |
| Reference pictures | `kling_45_ref`, Draft on | No start frame, or faces drift with the first route. Up to 9 pictures | 11.8 |
| Many references | `happywan_vid`, input "Reference files", task `reference` | Several people, outfits and views in one clip: up to 50 pictures, 45 s, and voice samples. **No draft that can be upgraded**: a 480P test and the later 1080P are two different clips | 10 (480P), 20 (720P), 40 (1080P) |
| Named elements, own voice sample | `kling_40_ref` | Up to 7 elements, 3 to 30 s, 720p to 4K. No draft | 28.5 (720p), 42.5 (1080p) |
| Final from a draft | `kling_45_draft` | Within 14 days of an approved draft. Kie bills the draft's seconds at the 1080p rate, again for every conversion ([docs](https://docs.kie.ai/market/kling/v4-5-preview-draft-to-video.md)) | 44.2 |
| Final directly | the first two with Draft off | When step 2 showed that drafts and finals differ | 44.2 |

- HappyWan cannot take a start frame and references together. Reference videos are billed as well. Its half-way time on Kie is 321 s, against 167 s for Kling 4.5 with a start frame.
- Outside tests, one run each and by sites that sell these models, so only a hint: Kling 4.5 kept eight cuts of one 45 s clip in time, with the same faces and clothes; HappyWan won more often on single details such as the character, but left the drawing style of its first frame. For a drawn film follow Q8 of step 2.
- The model can be changed per shot or group, limited to video models that take what is there. Never Seedance as default (not in Kie's docs) and never HDR (mixing HDR and SDR breaks the film's look, and HDR files do not play everywhere).
- **Keep one model for one episode**, at least for shots of the same person. Models differ in skin, line and movement, and Kling 4.5 is still a "Preview": it can change or go, as Kie retired two Veo versions in December 2026. When an episode uses a second model, say so in the scene board; do not block it.

## Parts

### Part A: one way to start a video, without the composer

`runVideoGeneration` (`js/14-video-studio.js:945`) reads the composer, then prepares files, builds the request, runs the job and reports. Split it there:

- Everything after `const files = …` that needs no screen goes into `launchVideo({ m, snapshot, files, count, entry }, onStatus)`. It returns what `runJob` returns.
- `runVideoGeneration` keeps reading the composer, the banner, the timer, the toasts and the `videoRunning` lock, and calls it. Its behaviour must not change: `video-generate`, `resume-after-reload`, `failures` and `agent` must pass without edits.
- The film calls `launchVideo` with its own `snapshot` (`chosen`, `prompt`, `bag`, `subjects`, `voices`, `omni: { voices: [], characters: [] }`, `times: {}`, `shots: []`, `taskId`, `customId: ''`, `extra: {}`, `callbackUrl: ''`) and `foreground: false`. The user's Video Studio stays as it was, and `videoRunning` does not hold film clips back.
- Before launching, `videoWarnings(m, snapshot)` must give no blocking line, and `fitImages` / `checkFiles` run as they do for the composer.

### Part B: takes

```js
take = {                                         // in scene.takes
  id, createdAt, kind: 'draft' | 'final' | 'direct' | 'fixed' | 'lipsync' | 'upload',
  shotIds: [],                                   // one shot, or the shots of a group in order
  cuts: { [shotId]: { in, out, sure } },         // which part of the file is which shot
  modelKey, options, prompt, draftOf: '',        // take id of the draft a final came from
  jobId, histId, taskId, blobId, url, credits,
  seconds,                                       // length of the file
  state: 'waiting' | 'ready' | 'failed', error: '', saved: false,
  check: null, look: ''                          // Claude's answer; the look text it was made with
}
```

A shot uses the take in `approvedTakeId`, with that take's `cuts` for this shot. So shots 1 and 3 can come from a group and shot 2 from a clip of its own.

**Order of writing, so nothing is paid twice or lost:**
1. Save the take in the scene with `state: 'waiting'`.
2. Launch with `entry.film = { filmId, episodeId, sceneId, takeId }`. `runJob` stores the pending job the moment Kie gives a task id.
3. In `saveVideoResult` (line 892) call `filmOnResult(entry)` when `entry.film` is there. It fills the take from the entry. It must work when the film or the episode is not open, when the page was reloaded, and when it is called twice for the same entry.
4. When the Film tab opens, settle every waiting take: result in `vidState.hist` with this `takeId` → fill it; job in `loadJobs()` → still waiting (show `lastError` and "Check again", which calls `resumeJob`); neither → `failed`, "no task was created or it was removed".

**Trap:** `saveJobs` (`js/13-jobs.js:11`) says nothing when `localStorage` is full. With many clips waiting, a paid task could then be forgotten. Let `runJob` also tell the film the task id as soon as it has one, so the take in IndexedDB knows it, and let point 4 collect a take that has a `taskId` but no job.

**The file must be kept.** Kie deletes results after 14 days, and `cacheGeneratedMedia` (`js/14-video-studio.js`) keeps only a link when "cache videos" is off or the download fails. For an entry with `film` always download, whatever the switch says. When it fails: `saved: false`, a clear mark on the take ("only on Kie, 13 days left"), and another try each time the episode opens. Never offer such a take for a final without saying it.

The take copies `blobId`, `url` and `taskId`, so it survives the deletion of its history entry; the `files` store of step 3 must list all takes' files. A shot or group with a waiting take cannot start another one by a double press.

**Length.** One shot: `max(model minimum, ceil(shot.seconds + 1))`. A group: `ceil(sum of seconds + 1)`. At most the model's maximum. The extra second is room for cutting.

**Cuts.** One shot: `in = 0`, `out = shot.seconds`; for `kling_45_ref` `in = 1`, because Kie warns that the clip may open with the reference pictures. A group: the planned times first, then look for the real cuts when the clip is ready: small stills (160 px wide) every 0.1 s from 0.7 s before to 0.7 s after each planned time, and take the place with the largest change between two stills. If no place stands out, keep the planned time with `sure: false` and show "find this cut"; perhaps the model made fewer shots than asked. Free, nothing is sent.
Show the clip with handles for in and out, both also as number fields, and buttons "in here / out here" while it plays; a group shows one strip with the shots as pieces. Changing them costs nothing.

**The prompt** is put together by a plain function `filmClipPrompt(film, scene, shots, model)` between the markers of `js/20-film-data.js`, and shown for editing before the press.

For one shot:

```
One continuous shot, no cuts. <framing>. <action> <acting>
<who is on screen: name, outfit text>          ← left out when a start frame is attached
<sides>
Camera: <camera>. / The camera does not move.
<Speaker> says in <language>, <delivery>: "<line>"     ← only lines with onScreen
Sound: <sound>. No music.
<place and light>                               ← left out when a start frame is attached
Look: <film.look>
No text or subtitles on the screen.
```

For a group:

```
<n> shots with hard cuts, one scene without a break. The same people, clothes, room and light in every shot.
<who, sides, place and light>                   ← as above
Shot 1 (0-4s): <framing>. <action> <acting> Camera: … <speech> Sound: …
Shot 2 (4-9s): …
No music. Look: <film.look> No text or subtitles on the screen.
```

- "No music" always: music baked into clips cannot be cut. The score is made in step 5.
- An off-screen line is made in step 5, so write "Nobody speaks" unless step 2 chose native speech for it. A line that gets a new mouth in step 5 needs a clip of its own: do not group it.
- For `kling_45_ref` with Draft on, every attached picture must be named (`@image_1` is …). For HappyWan `Image1`, `Audio1`, without `@`. Say for each what it is: "Image4 is the room seen from the door".
- Which pictures go in, for the reference routes: the outfit of each person on screen, then the views the shots use, then props. Not everything the film has: a picture that is not needed confuses.
- `medium` drawn: begin with the drawn style words of `PROMPT_RULES.style`.
- When a shot changed after the last take, say "the shot has changed since this take".

**Buttons.** "Make draft" on a shot or group. "Make all drafts of this scene": shows the number of clips, total seconds, estimated credits and the balance (`/api/v1/chat/credit`), starts after one press. "Make 1080p" on an approved draft: disabled when a final of this draft exists or is waiting, and when the draft is older than 14 days; show the days left, in the warning colour below three. For a group say what it costs per shot that is really used: when only two of five shots are approved from it, making those two alone in 1080p may be cheaper; show both prices.

Finals from drafts: `kling_45_draft` with `taskId` = the draft's `taskId`.

"Redo only this shot" out of a group: a clip of its own for this shot, with the still at its `in` as start frame, so the room and the light stay.

**The queue.** Kie has no limit on tasks that run at the same time; it takes 20 new ones in 10 seconds ([limits](https://docs.kie.ai/common-api/rate-limits-and-concurrency.md)). With three at a time the drafts of a 45-minute film would run for about 38 hours, with twenty for about 6 (Kie's half-way time, three drafts a shot; calculated).
- "Running at once": 1 to 20, chosen by the user, 6 to begin with. Start a new one at most every 0.6 s.
- What keeps the money safe is not the small number but `film.budget.credits`. Before every start: spent (takes with `credits`, their sum kept per episode in the `files` store) + estimate of all that wait + this one. Over the limit → stop and ask, never raise it by itself. Recommend a limit on the Kie key as well; it holds even when the app is wrong.
- Stop starting new ones after the first refusal (402 no credits, 433 key limit, 455 maintenance, 422) and after three failed clips in a row. A failed clip does not stop the others that already run. Stop leaves running tasks to be collected later.
- The page must stay open to start the rest of the queue. After a reload running tasks are collected; the rest waits for a press.

**Scene board.** One line per scene of the episode: shots with a start frame, a draft, an approved draft, a final; the nearest day on which a draft runs out; credits. For a long film, say in the tab: finish scene by scene. Drafts of the whole film first would run out after 14 days before their finals are made.

### Part C: the Claude check

**Stills.** `videoStills(blob)` (`js/06-crew.js`) takes at most 12, too few for a long clip. Give it a second argument for the number and keep 12 as default, so "Check crew on this video" does not change. For films: 2 per second of the part that is used, at least 6, at most 90. Limits: 100 pictures per request on models with a 200k context, 600 on others, and a stricter size limit above 20 pictures; stills are at most 1024 px on the long side, which should be under it, but no real call has tested that. Tell the user to watch for an error on the first clip over 10 s.

A still costs `ceil(w/28) × ceil(h/28)` tokens: 558 for 854×480, 777 for 1024×576. That gives about $0.03 for a 5 s clip and $0.13 for 30 s with Sonnet 5.6, thinking included. These are calculated, not measured; replace them with the numbers from `onUsage`.

**What Claude gets:** the shots of the clip (time in the file, action, acting, framing, camera, who, outfit, props, place, light, `sides`), one photo per cast member on screen in the outfit of the scene, the picture of the view, the start frame, the stills with their times. **What it answers:**

```
{ seen,    // one sentence: what happens in the clip
  flags: [{ kind, at, sure, problem, fix }] }
kind: face | hands | clothes | object | place | light | movement | camera | text | action | missing_shot | other
sure: clear | maybe
```

The app puts each flag on its shot by `at` and `cuts`.

System prompt, built from `PROMPT_RULES.goal`, `.video`, `.style` and `crewResult`, plus:

> You check one clip of a film before the director decides. The photos show how the people, the place and the start of the shot should look. Report only what a viewer could notice at normal speed: a face that turns into another person, extra or melted fingers, clothes, hair or jewellery that change, objects that appear or vanish, a door or person that is on the wrong side, a person who is there twice, light that jumps, writing that was not asked for, an action that does not happen, an unwanted cut or a planned shot that is missing. In a drawn film also: lines that thicken, blur or lose detail, and a drawing style that turns into another one. Give the second. Write "clear" only when you can point at it in a still, otherwise "maybe". An empty list is a good answer. You cannot hear the clip: say nothing about voice, sound or lip-sync. Do not judge the acting.

Rules around it:
- Runs once by itself when a take becomes ready, `film.autoCheck` is on and an Anthropic key is saved. The answer is stored in `take.check` (with model, time and cost) and never bought again unless the user presses "Check again". The old `resultChecks` map is lost on reload; do not use it here.
- One check at a time, after the clip is saved. An error is shown on the take with "Check again"; it is not retried by itself.
- A take collected after a reload is checked too. A take the user has already approved is not.
- Model and effort: the `film` choice of step 3.

**Buttons on a take.** Approve, per shot (the earlier approved take goes back to ready); for a group also "Approve all shots". Redo: opens the prompt with the ticked flags as fixes; Claude may rewrite the prompt with `PROMPT_RULES.fixOnly`, the user reads it and presses "Make draft" again; the old take stays. Ignore, per flag: the flag is greyed out and does not come back on "Check again" if kind and second match. Approving with open "clear" flags is allowed; show the number, do not ask.

After the third draft of a shot without an approval say: "Change the shot, not only the words: a simpler action, two shorter shots, another angle, or hide the hard part." The makers of long AI films report the same way out.

### Part D: does it stay the same film?

**Joins.** For two neighbouring shots of the same scene, both with an approved or at least one ready take:
- Always and free: show the last picture (at `out` of the first) and the first picture (at `in` of the second) side by side.
- With the check on: send two stills before the cut, two after it, and what both shots say. Answer `{ flags: [{ kind, sure, problem, fix, whichShot }] }` with kind: clothes, hair, prop, side of the screen, looking direction, light, colour, place. Tell Claude that a change of angle and size at a cut is normal. Two shots out of the same take are not sent; the clip check has seen them.
- Save in `episode.joins[shotA.id + '>' + shotB.id] = { takeA, takeB, inOut, flags }`. When a take, its in or its out changes, mark it out of date; check again only after both sides are approved, or by press.
- The first shot of a scene that goes on in the same place with the same light and outfits as the one before is compared like a neighbour. Otherwise scenes are not joined.

**The wall.** Neighbours can each be a little different until the person at the end is someone else. So, for a chosen character: one still (the middle of the used part) of **every** approved shot with them, in the order of the film and across episodes, with the picture of their outfit on top; the same for a chosen place, grouped by view. Free, and loaded a page at a time. The user marks what does not fit; a mark opens the shot.
On a press Claude looks too: the outfit pictures and up to 40 stills, `{ odd: [{ number, sure, problem }] }`, "which of these would a viewer take for another person, another room or another drawing style?" Show the cost first. Say in the tab: look at the wall after every scene, and before any final.

"Use the last frame as the next start frame" on a shot: takes the picture at `out` as the next shot's `startFrame`. Offer it only when the next shot continues the same view; for a new angle it makes things worse, and a long chain of last frames drifts, so go back to the saved pictures at each new scene.

### Part E: Play

One black box with the film's aspect ratio. Plays a scene or a whole episode in order, each shot for its `seconds` (or `out - in`): the approved take, else the newest ready one, else the start frame, else the picture of its view with the action text, else a card with the text. Preload the next clip in a second `<video>` and swap, so there is no gap; two shots that follow each other in the same file play on without a jump. Shows the shot number and the point on the tension map. Sound of the clips can be muted; lines, music and effects come with step 5. A button "I got bored here" marks the shot while it plays. No export, no editing.

Before "Make all drafts" of a scene that nobody has played yet, say once: "Play it with the still pictures first. A change is free now." Do not block.

## Tests

`node tests/site-check.mjs`, `node tests/model-check.mjs`, `node tests/browser-test.mjs`. The existing ones first, unchanged, after Part A.

New browser tests, with the fake Kie and Claude:
- `film-takes`: one press makes one paid task; a double press too; a reload in the middle still fills the right take, also in an episode that is not open; the same result arriving twice makes one take; a failed task leaves a message and no second task; with `localStorage` full the take is still collected.
- `film-saved`: with "cache videos" off a film clip is still downloaded; a failed download is marked and tried again on the next opening, without a new task.
- `film-group`: three shots make one task with three timed shots in the prompt; the cuts are found in the test clip; one shot is redone alone and the other two keep the group's take; the approved parts are the right seconds.
- `film-final`: the draft id is sent as `draft_task_id`; a second press does nothing; a 15 day old draft is refused before anything is sent.
- `film-check`: the answer is saved and survives a reload with no second Claude call; Redo makes no task until the user presses; with the switch off no Claude call happens; without an Anthropic key the take is still usable.
- `film-scene`: "Make all drafts" keeps to the number running at once, stops after a 402 and keeps what was made, and stops at the film's credit limit counting those that still wait.
- `film-join`: changing an out point marks the join out of date. The wall shows approved shots of two episodes in order.
- In node, next to the helpers of step 3: `filmClipPrompt` for a start frame shot, a reference shot, a group, a shot with an off-screen line, a Tamil line, a drawn film; the cut finder on made-up picture differences, with a missing cut.

Headless Chrome cannot record video; `tests/clip.mjs` builds the clip the tests play (160×90, 2 s). Extend it for the group test: a longer one with hard changes of colour at known times.

Then break five things on purpose in a scratch copy (`SITE=<folder>`), among them: launch before the take is saved, call the check twice, drop the `film` mark from the job, count only finished takes against the limit. The tests must notice each.

## Done when

- A scene can go from shots to approved takes without leaving the Film tab.
- An episode can be played from start to end with nothing but still pictures.
- All checks pass and no paid or real Claude call was made by you.
- The user has made the three pilot shots again from the Film tab, once alone and once as a group (they press, they pay) and looked at what Claude flagged. Write down: right flags, wrong flags, things it missed, cost per check, whether the cuts were found. If more than half of the flags are wrong, improve the instructions before going to step 5.
- `AGENT_APP_GUIDE` describes takes, groups, Approve, Redo, Ignore, the credit limit, the wall, Play, the check switch and what the check cannot see (sound, lip-sync, acting).
- Tell the user which files to upload.

## Not in this step

Voice, music and effects (5), export (6), changing one moment of a clip (8), the cost screen (8).

## Result (fill in at the end)

**Stage 1 built on 2026-12-30** (clips, takes, Approve and Redo, groups and cuts, credit limit, "Make all drafts", scene board, Play). **Stage 2 built on 2026-12-30** (Claude's check of clips, the cuts between shots, the wall, the last picture as a start frame).

- What was built, and where it differs from this plan:
  - Step 2 was not run by the user and step 3 Part D ("Make picture") is not built, so start frames and pictures are attached by hand.
  - Kling 4.5 only; HappyWan and Kling 4.0 are not offered.
  - The credit limit is needed for "Make all drafts"; a single clip can be sent without one, with its estimate on the button.
  - What was spent is one counter, `film.spent`, not a sum per episode in `files`: it survives deleting.
  - The check prompt leaves out `crewResult`: its answer fields contradict the flag list.
  - "Redo" takes every flag that is not ignored; there are no ticks.
  - What Claude said about a wall is kept in `film.wall`.
  - Takes made in stage 1 are not looked at by themselves, so that opening a film spends nothing; "Check with Claude" does it.
  - Switching the check off also stops it for clips that are on their way.
  - The tests are `film-clip-check`, `film-cuts`, `film-wall` and `film-why`.
  - With more than 40 approved shots, Claude gets 40 stills of the wall, spread from the first to the last.
- Default route and why: start frame (`kling_45_preview`), else reference pictures. Not measured on real clips.
- Groups: best length, and how often the cuts were found: not known; "Group this scene" starts at 15 s. Cut finding was tested only on a made-up clip.
- Check quality on real clips (right, wrong, missed) and real cost per clip: not known; no real call was made. The user has to try (see "Done when").
- Not tried with the real API: a request with more than 20 pictures has a smaller size limit for each picture. A clip longer than 10 s is the first to reach it.
- New `?v=` number: 22.
- Open points for step 5: an off-screen line is not in the clip. Whether Kling speaks Tamil well is not tested.
