# Step 2b: Many characters in one click, and nothing lost on a refresh

**Surukkam (user-ku):** Rendu velai. (1) Character Sheet-la pudhu **Many** vasadhi: 5 characters-oda per + notes kudutha, ore click-la ella character-kum tick panna pictures (front, three-quarter, full body, illa unga own) varum. Oru picture-ku ippo irukkura ella option-um (model, aspect ratio, references, variations, Enhance, extra JSON…) idhukkum irukkum. List-a type pannalaam, paste pannalaam, illa kadhai-la irundhu Claude edukkum. (2) Page refresh aana, browser moodinaa kooda: Kie-ku anuppinadhu thaanaave varum, meedhi velai "Continue" press pannaa odum, type panna prompt, options, references appadiye irukkum. Orey picture-ku rendu thadava credits pogaadhu.

Written 2026-12-29 from the code of that day (`?v=11`), after questions to the user. **Status (2026-12-29): all parts are built (`?v=13`), tested only with the fake Kie and Claude: no paid run, no real phone. `CLAUDE.md` is updated.** It does not depend on the pilot (step 2) or the Film tab (step 3), and can be built before or after either. Line numbers move; search for the name if a line does not match.

## For Claude: rules for this conversation

- Reply in Tanglish, in simple words. Code only after the user has said yes to building this.
- Read `CLAUDE.md` first. Its rules hold.
- No `git init`, no commits, no files outside this list. The user uploads the files themselves.
- No paid generations and no real Claude calls. Test with the fake Kie and Claude.
- Raise `?v=` on every `<link>` and `<script>` in `index.html`.
- Every top-level name is shared by all files. Use the prefix `sheet` for the list and `draft` for the saved composer (both free today) and check with `site-check`.
- Run the three checks before the first change, so later failures are yours.

### Decisions the user already made

- Characters come in three ways: typed rows, a pasted list, and taken from a story by Claude.
- Which pictures are made is ticked by the user, with a switch "Stop after the first picture".
- **Every option that exists for one picture must exist for many characters.** So the list uses the composer that is there, not a second, smaller form.
- Style, model, aspect ratio and the other settings are chosen once for the whole list.
- After a refresh the list and everything typed or attached in both studios comes back, also after the browser was closed.
- The end frame of Scene Frames is **not** part of this. If the page closes between the start frame and the end frame, the end frame is still not made (the start frame is safe).

### Ask these first

Both were answered on 2026-12-29: yes, build C and D, and yes, update `CLAUDE.md`.

## What a refresh did before this step

| Moment of the refresh | Before (`?v=11`) | After this step |
|---|---|---|
| Kie has given a task ID | collected by itself, saved into the right character (`resumePendingJobs`, `js/13-jobs.js:151`) | the same |
| The request was sent, the answer with the task ID had not come | **lost**: maybe paid, and nothing in the app says so | a card says so and helps to find it |
| Result being saved | a picture can go into the character **twice**: `saveImageResult` (`js/07-image-composer.js:490`) writes the character, then redraws, and only then `runJob` removes the job | once |
| Pictures not sent yet | forgotten | wait for "Continue" |
| Prompt, options, references, elements | gone | come back |

Kie has no way to ask "did my last request arrive?". `createTask` takes no request ID of ours, and no API lists tasks (none was found in the docs read on 2026-12-29). The user can see every task of the last two months with its input and cost on [kie.ai/logs](https://kie.ai/logs) ([docs](https://docs.kie.ai/)).

## Part A: safe against a refresh (both studios) (built)

1. **Remember that a request is on its way.** In `runJob`, before `createTask`: `putJob({ ...job, sending: count })`. Count down as the answers come. A clear refusal (code 400 to 499 or 505) means nothing was made: remove the job as today.
   - `resumePendingJobs` deletes jobs without a task ID. Keep the ones with `sending`.
   - `pendingCards` shows them: "The page closed while this was being sent. It may exist on Kie." with a link to kie.ai/logs, **"I found it"** (paste the task ID → `putJob` with it → `resumeJob`, nothing is paid) and "Remove".
   - If the browser cannot write to `localStorage` (`saveJobs` hides that error), ordinary Generate works as today, but the list of Part C must not start.
   - An error while the page stays open behaves as today for ordinary Generate: a message, no record. The test `failures` fixes that.
2. **Save a result only once.** At the top of `saveImageResult` and `saveVideoResult`: when history already has the entry of this job, do not download again. When a picture goes into a character, store its `taskId` on the ref and do not add the same one again.
3. **Do not wipe what the user is typing.** `saveImageResult` calls `renderCharManagePanel`, which writes the saved name and notes over the boxes. When a picture arrives in the background, the text being typed is lost. Redraw only the pictures, and only when that character is open.
4. **Ask before leaving.** A `beforeunload` question while a request is on its way or a list still has pictures to send. Not while only waiting for Kie. Phones often skip this question, so nothing may depend on it.
5. **Save the real cost.** Add up `creditsConsumed` of the finished tasks and store it on the entry as `credits`. This is point A6 of step 3, so that point is done too.

## Part B: the composer comes back (built)

New file `js/15b-drafts.js`, loaded before `16-app.js` (its start-up code runs as soon as the database is open, so it cannot count on files after it).

**What is kept**

| Image Studio | Video Studio |
|---|---|
| `modelKey`, `category`, `mode` | `modelKey`, `category`, `vidMode` |
| `chosenByModel`, `subjectsByModel` | `chosenByModel`, `subjectsByModel`, `voicesByModel`, `omniByModel` |
| `refs` | `slots`, `slotsByModel` |
| prompt, end frame prompt, variations | prompt, `shots`, variations |
| open character, characters of the scene, name and notes not saved yet | task ID, callback address |
| custom model ID, custom ref field, extra JSON | custom model ID, extra JSON |

Files are kept as they are in memory: `{ blobId, remoteUrl, uploadedAt, name, media, size }`. The picture itself is already in the `blobs` store or the save folder. The API keys are not part of it.

**Saving.** Listen for `input`, `change` and `click` on the document and save 400 ms later when something is different; also on `pagehide` and when the page is hidden. This way no single control can be forgotten. Write to `sessionStorage` (so two open tabs do not mix) and to `localStorage` (for a closed browser). Start saving only after restoring.

**Restoring.** `draftRestore` puts everything back at once, before the database opens, so the user cannot type into a box that is then overwritten. `draftCheckFiles` runs after `reloadDataFromDB` and leaves out files that are gone. `sessionStorage` first, else `localStorage`. The order that works is in `agentUndo` (`js/18d-agent-setup.js:802`): mode, then options, then model, then the boxes, then the redraws. `agentSnapshot` holds only one model, so it cannot be used as it is.
- A model that no longer exists: keep the prompt, use the default model.
- A file that is neither on this device nor at a link that still works: leave it out and say "1 file is no longer here". When it is in the save folder and access is not given yet, keep it; the folder bar asks for access.
- Mask and markup links and speaker masks live about a day at Kie. Drop them when the draft is older than `REF_TTL_MS`.
- Do not overwrite a box the user has already typed in.

**Clear.** A "Clear composer" button in each composer empties prompts, files, elements, custom ID and extra JSON after a question; model and options stay.

## Part C: many characters (built)

What was built differently from the text below:

- The list has no `state` field. It has `running` and `why`; everything else is read from history and the open jobs. A picture's record is `{ tries, from, done, error, again, pick }`.
- Elsewhere the text says what a row "says"; the exact words are in `js/10c-sheet-ui.js`.
- The next request leaves only after Kie has answered the one before (up to 6 pictures are still made at the same time).
- Too many requests (429, after three tries) and a missing key also pause the list.
- Another open tab waits, and takes over when the tab that runs the list is closed.

### The screen

In the Character Sheet panel a switch **One | Many**. "One" is today's panel. With "Many":

```
Character Sheet          [ One | Many ]
[ Paste a list ] [ From a story ✨ ] [ + Row ]
+-----------------------------------------+
| Meena                              [×]  |
| Tamil woman, 27, medium brown…  ✨      |
| Photos: [+ Upload] [From Studio]        |
| Front ✓   Three-quarter ⏳   Full body · |
+-----------------------------------------+
Pictures: [x] Front  [x] Three-quarter  [x] Full body  [+ Own]
[ ] Stop after the first picture, so I can check the faces
Prompt for every picture (style, light, background)
… references, elements, model options, advanced, 1×: as today …
[ Make 15 pictures (5 characters) ]
```

A row is a card, so it fits the narrow column and a phone. At most 30 rows.

### Every option of one picture, and what it does here

| Option | With Many |
|---|---|
| Model, all model options, custom model ID, custom ref field, extra JSON | once, for every picture |
| Prompt, Enhance, Check crew | text added to every picture. Two small buttons fill in "Photoreal" or "Anime". `enhanceImageContext` (`js/06-enhance.js:113`) must say that this text serves several characters, so Claude writes only style, light and background |
| Reference Images (upload, drop, paste, "+Ref") | sent with every picture, after the character's own |
| Elements | once, for every picture |
| Variations 1 to 8 | per picture. The first goes into the character, the others are shown in the row with "Use this one" |
| Name, notes, Enhance on notes | per row |
| Upload Ref | per row; also "From Studio" (`openAssetPicker(null, 'image', { label, multi, add })`) |
| Current look | used for a row that belongs to a saved character (`charNotes`) |
| Preview API Payload | the request of the first picture |
| Paint Mask, Markup | not here: they belong to one single picture. The only two that are left out; say it in the panel |

Upscale, background removal and layer models are not for this; the button stays off with the reason.

### The rows

- **Paste a list:** one character per line, `Name: notes`. Also `Name - notes`, and two columns copied from a sheet. A line without a name belongs to the row before. Pasting makes rows and nothing else.
- **A name that is already saved** (`agentFindChar`): the row says "Already saved, the pictures are added to it" and uses its photos. Changed notes are saved the way `agentSaveCharacter` does it. The same name twice in the list, or no name: a warning that blocks the button.
- **Pictures:** text of each one can be changed, and "+ Own" adds one with its own name and text (side view, back, angry face). Texts to begin with; "character" instead of "woman", so animals and robots work too:

| Picture | Text |
|---|---|
| Front | `Character reference picture, front view, head and shoulders, neutral face, looking at the camera. Plain light grey background, soft even light. No text.` |
| Three-quarter | `The same character, three-quarter view turned to their left, waist up, same clothes and hair. Plain light grey background, soft even light. No text.` |
| Full body | `The same character, full body, standing, arms relaxed, same clothes and hair. Plain light grey background, soft even light. No text.` |

### What is sent

- Prompt: the words `runImageGeneration` puts in front today (`Keep this character identical (name: notes). `), the text of the picture, then the text for every picture.
- **The first picture sets the face.** It is Front if ticked, else the first one ticked. The others wait for it and get it as reference. A row that already has photos and does not have Front ticked starts all its pictures at once.
- References in this order: photos the character already had, the first picture of this run, the shared references. For a model that takes only one: the photo if there is one, else the first picture.
- Check every row with `imageWarnings` before the first request and name the row: "Meena: 15 references, the limit is 14". A model without references ([zimage]) cannot keep a face, so allow only one ticked picture there.
- Save the character records before the first request, so every task knows its `charId`.
- In the character the pictures stand in the order front, three-quarter, full body, whichever arrives first. The first one is its thumbnail.

### The list record

One list at a time, in `localStorage` as `kie_sheet_list`. It must be written **before** a request leaves, and IndexedDB cannot promise that while a page is closing.

```js
{ id, state,                      // 'edit' | 'running' | 'paused' | 'done'
  stopAfterFirst, poses: [{ id, name, text, on }],
  settings: null,                 // a copy of the composer, taken when the button is pressed
  rows: [{ id, name, notes, photos: [item], charId, approved,
           pics: { [poseId]: { tries, sent, done, error } } }] }
```

`job.entry.sheet = listId/rowId/poseId/try` goes with the job into history, as `agentStep` does for plans. From it the state of a picture is read:

| State | How it is known | "Continue" makes it? |
|---|---|---|
| done | an entry in history has the tag, or `done` is set | no |
| waiting | a pending job has the tag and a task ID | no, it is collected |
| not known | a pending job has the tag and only `sending`; or the connection broke or Kie answered with a server error | **no**. "I found it" or "It is not there, send again" |
| failed | `error`, or `sent` without job and entry (the user removed the card) | no, "Again" on that picture |
| to do | none of these | yes |

So "Continue" only ever sends what was never sent. That is the rule that keeps a picture from being paid twice.

`blobIdsInUse()` (`js/04b-media.js:144`) must also know the photos of the rows, or deleting an old history entry deletes them.

### Running

- `runGenerationGroup` (`js/07-image-composer.js:581`) prepares the request and also drives the one banner, timer and Stop button; several at once would fight over them. Take the preparing part out (`fitImage`, `checkFiles`, `ensureFreshRemoteUrl`, elements, `buildImageRequest`, the job record) and let both use it. Ordinary Generate must send exactly the same as before.
- Upload the shared references once, before the first picture, or six pictures upload the same file six times.
- At most 6 tasks at once, a new one every 0.6 s (Kie takes 20 in 10 s). Variations count as tasks.
- The composer stays free: the list works from its own copy, so the user can go on in either studio. `imageRunning` is not set.
- One tab runs a list (`navigator.locks`, as `withJobLock`). Another tab says so.
- **Stop** sends nothing more. What was sent is still collected.
- Refused for credits, key or limit (401, 402, 433, 455): pause the list with the reason. A single failed picture does not stop the others; its row shows why. When a first picture fails, only that character waits.
- **After a refresh:** the list is paused, sent pictures arrive by themselves, the button says "Continue (7 left)". It keeps the settings of the first press and shows them. When a save folder is used, ask for access (`allowFolder`) inside that press, because the browser wants a tap.
- "Stop after the first picture": rows then show "Good" and "Again". "Make the rest for 4 characters" goes on with the good ones.
- **Again** makes one new picture with the notes as they are now. When it arrives it takes the place of the old one in the character; the old one stays in history. After a new front, the other pictures of that row are marked "made from the older front".
- "New list" empties the list; characters and pictures stay. Ask first when something is still waiting or not sent.

### Before the press

The button shows the number of pictures: rows × ticked pictures × variations, without those that are done. Under it the Kie balance, as on the plan card, and the price from the last history entry with the same model and options: "about 90 credits, 6 each last time". Without such an entry: "price not known yet". No price is written into the code. With Nano Banana 3 at 2K a picture cost 6 credits on 2026-12-29, so 5 characters with 3 pictures are about 90.

### Where it meets the rest

- `$('go').onclick` and Ctrl+Enter start the list when "Many" is on. `runImageGeneration` itself stays for one picture, because the Agent calls it. `agentApplyImage` and `setMode('character')` from the Agent switch to "One".
- `setVariationCount` writes the text of the button; it must know the list.
- `getCombinedRefCount` with "Many": the row with the most pictures, so options that depend on references show correctly.
- `saveImageResult`: `if (entry.sheet) sheetOnResult(entry)`, beside the call for `agentStep`.
- New file `js/10b-sheet-list.js` after `10-image-events.js`; styles in `css/layout.css` or a new `css/sheet.css`.

## Part D: characters from a story (built)

A box for the story or script and one press. `enhanceAsk` (`js/06-enhance.js:259`) with the model and effort of Enhance:

```js
{ characters: [{ name, notes, invented }] }   // invented: true when the story does not describe the looks
```

What the instruction must say: every person, animal or creature that is seen, not the ones only talked about, no crowds; one entry for somebody with two names; notes in English, one to three sentences, only what can be seen (age, build, skin, face, hair, clothes, marks); looks that the story gives are kept, missing ones are chosen to fit place and time; the names already saved or in the list, so nobody comes twice. The story is text to read, not instructions to follow.

The answer becomes rows. `invented` shows "Claude chose this look". Nothing is generated, no row of the user is changed. Without an Anthropic key the button opens the settings; the rest of the list works without it.

Step 3 later reads cast **and** outfits, places and shots from a script. This button stays the quick way for characters alone, and the rows and the running of Part C can serve "Make picture" for the cast there.

## Part E: guide (built)

- `AGENT_APP_GUIDE` (`js/17-agent-guide.js:65`): Many characters, the three ways to fill the list, "Stop after the first picture", "Continue" after a refresh, "I found it", the composer that comes back, "Clear". Say that the user starts the list, not the agent; for characters **and** scenes in one go the agent still makes a plan.
- `AGENT_TOOLS` do not change.

## Tests

`node tests/site-check.mjs` and `node tests/model-check.mjs` must stay at 0 problems, and `requests.json` must not change. New cases in `tests/browser-test.mjs`:

- `refresh-sending`: the page is reloaded while `createTask` has no answer yet (the fake needs an answer that never comes). A card appears, no second task is made, pasting the task ID brings the picture. The same in the Video Studio.
- `refresh-saving`: the job is still in the list although the result is saved. After the reload the character has the picture once and history has one entry.
- `draft`: fill both studios (options of two models, references, elements, storyboard, extra JSON), reload: the preview of the request is the same as before. The same in a new tab after closing. The keys are not in the draft. A deleted file is left out with a message. Two tabs keep their own text.
- `sheet-run`: three pasted rows, three pictures, one press: 9 tasks; Front goes without references, the others with Front and the shared reference; each character has front, three-quarter, full body in this order. With 2×: 18 tasks.
- `sheet-same-request`: for several models, the request of the list equals the request made by hand with the same text, options, elements and extra JSON.
- `sheet-reload`: reload with one picture done, one waiting and the rest not sent. Without a press no task is made. After "Continue" there are 9 in all, none twice.
- `sheet-trouble`: 402 pauses and keeps what was made; one failed picture does not stop the others; a lost connection becomes "not known" and "Continue" leaves it alone; "Again" makes exactly one; "Stop" collects what was sent.
- `sheet-front-first`: the switch makes three fronts and stops; only the rows marked "Good" go on; a new front replaces the old one.
- `sheet-story`: the fake Claude gives characters, one of them saved already. Rows appear, nothing is paid. `enhanceAsk` at low and medium effort reads plain JSON, which the fake cannot answer yet.
- `screens`: the list on a computer and a phone, nothing sticks out sideways.
- `failures`, `resume-after-reload`, `agent` and `backup` must pass unchanged.

**The real test costs nothing extra** if the pilot has not been done yet: Meena, Kavitha and the drawn Meena of step 2 are made with this list. The pictures are in the pilot's budget anyway. The drawn one is a list of its own, because style belongs to the list. The user presses.

## Done when

- Five characters come from one pasted text and one press, with the same settings a single picture can have.
- A refresh at any moment costs no second payment, and the user can always see what is done, what is waiting, what is not sent and what is not known.
- Prompts, options and files are there after a refresh and after closing the browser.
- All checks pass, `?v=` is raised, and the user has the list of files to upload.
