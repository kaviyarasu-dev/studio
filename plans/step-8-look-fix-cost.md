# Step 8: Film look, fixing one moment, real cost

**Surukkam (user-ku):** Moonu chinna velai: (A) film muzhukka ore look vara oru panel, (B) oru clip-la 2-3 second mattum thappu irundhaa adha mattum sari panradhu, (C) ovvoru clip, scene, film evlo credits aachu nu kaattaradhu. Moonum thani thani; orey conversation-la pannalaam, illa moonu conversation-la pannalaam. Step 7 result paathu endhadhu mudhalla nu mudivu pannunga.

Written 2026-12-29. Needs steps 3, 4 and 6; the numbers of step 7 help. Line numbers are from `?v=11` and will have moved.

## For Claude: rules for this conversation

- Reply in Tanglish, in simple words. Ask first, then code.
- Read `CLAUDE.md`, then the "Result" parts of steps 2 to 7. If step 7 named bigger problems than these three, say so before starting.
- No `git init`, no commits, no extras. No paid generations by you. Raise `?v=` on every tag.
- Parts A, B and C do not depend on each other. Finish and test one before the next.

### Ask these first

1. Which part first? Recommend C, then A, then B: C is small and its numbers show whether B is worth its price.
2. For B: is "make the moment again" (way 1 below) enough, or are the edit models wanted too?

---

## Part A: the look panel

**Now:** `film.look` is one plain text that goes into every prompt (step 3). The panel helps to write it well and keeps it the same in all shots.

```js
film.lookParts = { genre, era, camera, lens, light, colour, mood, texture, avoid }
film.look       // the text made from the parts, or written by hand
```

- Each part is a short list of choices plus own words. Every choice stands for a fixed English phrase of 4 to 12 words that says what is **visible**: not "cinematic", but "deep shadows, one warm lamp as the only light". Suggested lists, to be agreed with the user:
  - genre: suspense, family drama, romance, comedy, village story, crime, horror, documentary
  - era: today, 1990s Tamil Nadu, 1970s, period
  - camera: hand-held and close, locked and still, slow dolly, documentary shoulder camera
  - lens: 24 mm wide, 35 mm natural, 50 mm normal, 85 mm portrait
  - light: one practical lamp at night, soft window light, hard noon sun, tube light, street light and rain
  - colour: warm amber and teal shadows, washed out, rich and dark, near black and white
  - mood: uneasy and quiet, tender, tired, hopeful, menacing
  - texture: clean digital, fine film grain, 16 mm grain
  - avoid: words for what must not appear
- Order in the prompt: light, colour, lens, texture, mood. Keep it under about 60 words; long look texts push the action out of the model's attention. Show the count.
- A scene may change light and mood (day and night), not lens, colour and texture. `scene.lookChange` holds the difference.
- It is only words. Tell the user in the panel: no real lens is simulated, and models follow camera, lens and grain words only roughly. The start frames carry the look far better than the video prompt, so change the look **before** the start frames are made.
- "Try the look": makes one start frame with it (6 credits, on a press), next to the old one.
- After a change, mark frames and takes made with another look (`take.look` from step 4). Nothing is made again by itself.
- "Suggest a look": Claude reads the story and proposes three looks in these parts, each with one sentence why.
- For an existing picture as example: Claude reads it and fills the parts. Do not offer the names of living directors or of films as a look.

Tests: the same parts always give the same text; a look written by hand is never overwritten; every shot prompt contains it once; old films without `lookParts` still open.

---

## Part B: fix one moment

### What it really costs

For a mistake in seconds 2 to 5 of a 5 second clip at 1080p (prices from 2026-12-29):

| Way | What is sent | Credits |
|---|---|---|
| Whole shot again, draft then final | 5 s | 59 + about 221 |
| **1. Make only the moment again** with `kling_45_preview`: still at second 2 as First Frame, still at second 5 as Last Frame | 3 s | 35 as draft, 133 in 1080p |
| 2. `wan/2-7-videoedit` | whole clip, 2 to 10 s | 24 per second: 120, or 240 if the input is charged too (not clear, read `creditsConsumed`) |
| 3. `happyhorse/video-edit` | whole clip, 3 to 60 s, input **and** output are charged | 48 per second: 480 |
| 4. `wan/2-2-animate-replace` | whole clip, one photo of the person | 12.5 per second, 720p at most |

So editing is **not** cheaper than making a short shot again. It is worth it when the acting in the rest of the clip must stay, or when something has to change in the whole clip (a dress colour, an object to remove). Show the comparison next to the buttons.

### Way 1, make the moment again (build this first; no new model)

- On a take: choose `from` and `to` with the two handles; at least 3 s, because Kling makes nothing shorter; widen it by itself and say so.
- Take the stills at `from` and `to` in full size (like `captureFrameFromVideo`, `js/15-video-gallery.js:257`), as First and Last Frame. Prompt: what happens in that part, plus the fix. Draft first, then 1080p.
- The result is a take `kind: 'fixed'` with `patch: { of: takeId, from, to }`.
- **Only the patch goes over the old clip.** In the edit package (step 6) the old clip stays on V1 and the patch lies on V2 from `from` to `to`, with its sound off, so the voice and sound of the old clip go on. In "Play scene" switch at the same points.
- The frame rate of the patch must match the old clip, else warn. The first and last picture will be close to the old ones, not identical, and movement can jump at both ends. Run the join check at both cuts. A cut to another angle often hides it better; offer "or cut away here".

### Ways 2 to 4, edit models (only if the user wants them)

New entries in `js/11-video-models.js`, category `v2v_motion`. Schemas read on 2026-12-28:

- `wan_27_edit` → `wan/2-7-videoedit` ([docs](https://docs.kie.ai/market/wan/2-7-videoedit.md)): `video_url` (2 to 10 s, at most 100 MB, 240 to 4096 px), `prompt` up to 5,000, `negative_prompt` up to 500, `reference_image` one address, `resolution` 720p or 1080p, `aspect_ratio`, `duration` 0 (whole) or 2 to 10, `audio_setting`, `prompt_extend` (on), `watermark`, `seed`, `nsfw_checker`.
- `happyhorse_edit` → `happyhorse/video-edit` ([docs](https://docs.kie.ai/market/happyhorse/video-edit.md)): `video_url` MP4 or MOV, 3 to 60 s, long side at most 2160, short side at least 320, at most 100 MB, more than 8 fps; `prompt` up to 5,000; `reference_image` list of 0 to 5 (at least 300 px, 10 MB); `resolution` 720p or 1080p; `audio_setting` auto or origin (use origin); `seed`.
- `wan_22_replace` → `wan/2-2-animate-replace` ([docs](https://docs.kie.ai/market/wan/2-2-animate-replace.md)): `video_url` and `image_url` at most 10 MB each, `resolution` 480p, 580p, 720p. Slow (nine of ten tasks finish within 991 s). 720p misses the film's 1080p rule; mark it so.
- Already in the app and able to edit: `gemini_omni_12` (up to 15 s).

Read each page again before building; the schemas may have changed.

- The edited clip becomes a `fixed` take. If it has the same number of frames as the source (±1), offer "use only from … to …", which makes it a patch on V2; the rest of the shot then keeps its first quality. If the lengths differ, it can only replace the whole take.
- Ask in simple words: remove, change, replace a person, change light. The app turns it into an instruction that ends with "Everything else stays exactly the same: faces, clothes, movement, camera, background."
- The Claude check for a fixed take also gets stills of the source at the same times and looks for changes outside the wish.

Tests: `model-check` with the new entries; a patch is exported on V2 at the right frames; the source take is never changed or deleted; one press, one task; a too long or too short clip is refused before anything is sent.

---

## Part C: what it really costs

**Data.** Since step 3 every history entry has `credits` (from Kie's `creditsConsumed`) and `costTime`; since step 4 every take has `credits`; Claude's cost is added up in `film.claudeCost`. First check that this is true in the code. Entries from before have no number: show "not known", never 0. Failed tasks cost nothing.

**Shown:**
- On each take and history card: its credits.
- On each shot: all its takes together, and how many.
- On each scene and the film: pictures, drafts, finals, voices, music and effects, fixes, Claude (in dollars, apart). Credits, and dollars at $0.005 per credit marked "about", because large top-ups include a bonus.
- Share of the money that went into takes that were not used. This is the most useful number for the next film.

**Estimate before a press.** Take the middle value of the user's own last results with the same model, resolution, draft and sound settings, per second of output (per picture for images, per request for music). With fewer than three results use a small price table in the code with the date it was read, and show "price from 29 Dec 2026". If own results differ by more than a tenth from the table, trust the results and say that the price has changed. Known prices per second on that date: Kling 4.5 11.8 (480p) and 44.2 (1080p); Kling 4.0 28.5, 42.5 and 99 (720p, 1080p, 4K), less with video input; Kling 4.0 Flash 17; Volcengine lip-sync 8; LongCat 6 and 12; OmniHuman 2.0 14. Per picture: Nano Banana 3 4, 6, 9, 18 (1K, 2K, 4K, 8K). ElevenLabs v4 11.2 per 1,000 characters. Music 12 per request.

- "This scene still needs about …": shots without an approved final × the user's own average number of drafts per shot.
- Never block a press because of an estimate. If the balance (`/api/v1/chat/credit`) is lower than the estimate, say so before starting.
- A cost line in the shot list CSV of step 6.

Tests: sums with unknown values, with several variations in one entry, with a failed take; the estimate with 0, 2 and 5 earlier results; a job resumed after a reload is not counted twice.

---

## For all parts

- `node tests/site-check.mjs`, `node tests/model-check.mjs`, `node tests/browser-test.mjs`; break something on purpose in a scratch copy for each part.
- `AGENT_APP_GUIDE`: one or two lines for each new thing. New models also in `AGENT_GUIDE`.
- Phone and computer, dark and light.
- Old films and old backups must still open.

## Done when

- A: two scenes made with one look are recognised by the user as one film.
- B: one real mistake from the pilot was corrected and the patch sits right in the editor.
- C: the total of the film matches the difference in the Kie balance. Compare it with [kie.ai/logs](https://kie.ai/logs).
- The user knows which files to upload.

## Result (fill in at the end)

- Which parts were built, and where they differ from this plan:
- Real price of the edit models, and whether the input is charged:
- Film total in the app against kie.ai/logs:
- New `?v=` number:
- Ideas that came up and were not built:
