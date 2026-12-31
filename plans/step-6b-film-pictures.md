# Step 6b: Film pictures through the Image Studio

**Surukkam (user-ku):** Film tab-la People, Places, Things-ku oru oru button. Press panni venum-nra pictures-a tick pannaa, Image tab-la ellaam thaanaa fill aagum (model, shape, prompt, reference pictures); neenga Generate mattum press pannanum. Picture vandhadhum thaanaave film-la andha card-ku pogum. Stage 2-la idhe maadhiri shot-oda start frames-um.

**Status (2026-12-31): both stages built (`?v=31`), not yet tried with real pictures.** The pilot (step 7) comes after that. It takes the place of "Part D" of [step 3](step-3-film-project.md).

## For Claude: rules for this conversation

- Reply in Tanglish, in simple words. Code only after the user has said yes.
- Read `CLAUDE.md` first. No paid generations, no real Claude calls, no git.
- Stop after stage 1 and let the user try it.
- Ask before editing `CLAUDE.md`.

## Decisions the user made (2026-12-31)

| Question | Answer |
|---|---|
| Where does a made picture go? | Back to the film by itself |
| Places and things in "Many" | One kind at a time (people, or places, or things) |
| How to choose | One button for each kind, then a tick list; what has no picture is ticked |
| Pictures of each | Person 3 (front, three-quarter, full body); place 1 for each view, 1 wide view if it has none; thing 1; another outfit 1, full body |
| What needs another picture first | Two rounds: usual people and base views first, outfits and other views after |
| Model, shape, size | Set by the button: Nano Banana 3, 2K; people 3:4, places the film's shape, things 1:1 |
| Start frames | In this plan, both ways: a scene button (all shots in "Many") and a shot button (Scene Frames) |
| Release | Two stages |

## Stage 1: Library (`?v=30`)

### The screen

Each shelf (People, Places, Things) gets **Make pictures**. It opens a tick list under the heading: one line for each picture job, ticked when it has no picture, greyed with the reason when it cannot be made yet. Below it: "N pictures" and **Send to the Image tab**. The price is shown where it is today, at the Generate button.

| Line | Can be ticked when | References | Prompt of the row | Picture goes to |
|---|---|---|---|---|
| Person (usual) | the saved character has notes or a photo | the character's photos, as the list does today | the character's notes; the three pose texts as today | the saved character |
| Another outfit | the usual character has a picture, and the outfit has a description | the character's pictures (up to 3) | same face, hair and build; only the clothes change to `desc`; full body, plain background | `outfit.refs` |
| Base view (the wide one, else the first) | the place has a description or layout | none | name, `desc`, `layout`, side, light, film look; nobody in it | `view.refs` |
| Other view | the base view has a picture | the base view's picture | the same place from `side`, fixed things stay, per `layout` and `light` | `view.refs` |
| Thing | it has a description | none | name, `desc`, plain background | `prop.refs` |

A place without views gets a view "wide" when it is sent. Every prompt ends with "No text".

### What "Send" does

1. Refuses while the Many list is running. Asks before replacing a list that has rows, and before emptying a composer that has a prompt, references or elements: whatever is attached there would be added to every picture.
2. Fills the Many list with the ticked rows. Row names: `Meena`, `Meena · Wedding`, `Living room · Wide`, `Phone`.
3. Sets the composer: Nano Banana 3, the shape of the table above, 2K, 1×, and the prompt box to the photo or anime style, by `film.medium`.
4. Switches to Image Studio → Character Sheet → Many. The user reads the rows, can change any text, and presses the button.

### The Many list (`10b`, `10c`)

This is the code that keeps a picture from being paid twice, so change only this:

- A row may hold `film` (`{ filmId, episodeId, kind, targetId }`) and `poses` (the pictures this row makes). The list holds `film` too.
- A row with `film` is not a character: nothing is saved under Characters, `sheetChar` is null for it, its references are `row.photos`, its prompt is `row.notes` and the prompt box.
- The first picture is per row (`sheetFirst(row)`), so a one-picture row never waits for a "Front".
- In a film list, "Paste a list", "From a story" and "+ Row" are hidden, and the pose ticks show only for people. "New list" brings back the usual three poses.
- At most `SHEET_MAX_ROWS` (30) rows in one send; the tick list says how many are left.

### The way back

- The job's entry carries `filmPic` (the row's `film` and the picture's tag). It is on the job, not on the list, so a picture still arrives after a reload or after the list was replaced, and also when claimed with "I found it".
- `saveImageResult` calls `filmOnPicture(entry)`: `filmChange`, then `entry.filmPicDone = true` in history. `filmSettle` places what is in history without that mark. A picture the user removed from a card does not come back.
- The newest picture goes **first** in `refs` (clips use the first one), and the older ones stay behind it. "Again" and "Use this" replace the row's own picture.
- A card that is gone: the picture stays in Image history, and a message says so.
- The open Library redraws the card's pictures without touching a field that is being typed in.

## Stage 2: start frames (`?v=31`)

References and who is who come from `filmClipPlan(film, scene, [shot], saved, 'kling_45_ref')`, which already picks the outfit's pictures, the shot's view and the things. A shot can be ticked when every person in it has a picture and, when the place has views, its view has one.

Prompt: film still (or `FILM_DRAWN`), "Reference picture 1 is …", `framePrompt` (else framing, action, acting), `ends` of the shot before, `sides`, light, film look, "No text".

- **Scene button "Start frames"** (beside "Make all drafts of this scene"): tick list, then a film list in "Many", one row for each shot. Ticked: shots without a start frame that begin a clip (a shot joined to the one before needs none for its video).
- **Shot button "Make this frame"** (by "Start frame"): fills Scene Frames with the prompt and the references, no characters ticked, no end-frame text. A line at the composer says "Goes to: shot 1.2, start frame ×" until ×, a change of mode, "Clear composer" or another film button. It is kept in the draft (`15b`).
- The result goes into `shot.startFrame` (of several variations, the first). An end frame made in the same press does not. Agent plan steps and an agent's "Apply" ignore or clear the line.

## Also in both stages

- New file `js/31-film-pictures.js`, its tag before `22`. The choice of what can be ticked and the prompts are plain helpers in `20-film-data.js`, so that `film-check.mjs` runs them.
- A line in `AGENT_APP_GUIDE`.
- Tests with the fake Kie: each kind arrives in its place and nothing new appears under Characters for places and things; an outfit picture stays out of the saved character; reload between send and result; list replaced while a task runs; a removed picture stays removed; stage 2: result reaches the shot, end frame does not, draft keeps the target. The `sheet-…` tests pass unchanged.

## Choices made without asking (say if wrong)

- The button replaces the Many list and empties the composer, after asking.
- Making a person's pictures again adds them to the saved character, after the old ones. Remove the old ones under "One" when the new ones should be used.
- Picture costs do not count in the film's credit limit (as today for every Image Studio picture). Use the limit of the Kie key.

## Done when

- On the user's computer: Make pictures → Generate → the pictures are on the cards, for people, places and things (stage 1), and on the shots (stage 2).
- All checks pass; nothing was paid by Claude.
- The user was told which files to upload. `?v=30` carries the edit package of `?v=29` with it.

## Not in this plan

Video, voices and music. Comparing faces or rooms (the user looks). Sending a whole film of more than 30 rows in one press.

## Result (fill in at the end)

- What was built, and where it differs: both stages, stage 2 straight after stage 1 (the user asked). Differences: a repeated name gets a number; a shot with nothing written about its first picture cannot be ticked; a frame's text also names the place when no picture of it goes along; "Make this frame" lets a waiting Many list keep the composer it was going to use, and asks when the list or Kie has that frame.
- What the user saw on the first real pictures:
- New `?v=` number:
