# Step 2: Mini pilot, no code

**Surukkam (user-ku):** "Missed call" kadhai-la irundhu 3 shots-a ippo irukkura app-laye neenga draft edukkanum. Code edhuvum maaradhu. Mudhal 5 kelvi: mugam ore maari varudha, Tamil pechu nalla irukka, thani thani shot better-a illa ore clip-la moonu shot better-a, draft-um final-um ore maari irukka, evlo credits aagudhu. Innum 4 kelvi neelamaana film-kaaga: neraiya reference kudutha mismatch koraiyudha, rendu per pesura scene nalla varudha, namma Tamil voice-a vechu clip pesa vekka mudiyudha, anime ore style-la nikkudha. Step 3, 4, 5 indha badhil-a vechu dhaan mudivaagum.

Written 2026-12-29, tests D to G added the same day, because the goal is any film (reel, series, 45-minute anime, movie) and shots A to C only try one person in one room. Prices and limits below were read from kie.ai and docs.kie.ai on that day. Check the price on the model page again before quoting it.

## For Claude: how to work in this conversation

- Reply in Tanglish, in simple words. The user presses every button; you guide one part at a time and wait.
- Do not start, trigger or script any generation. The user ruled out paid tests by Claude.
- Do not change any site file (`index.html`, `css/`, `js/`) or `CLAUDE.md`. Only the "Result" part at the end of this file may be edited.
- No `git init`, no commits, no extra files.
- You may look at pictures or clips the user gives you a path to. Give your view, but the user's own eyes and ears decide faces, acting and Tamil.
- If a label below does not match the screen, read `index.html` and the model entry in `js/11-video-models.js` instead of guessing.

### Ask these first

1. How many Kie credits may this pilot use at most? (Estimate below: about 1,060 if everything works the first time, about 1,700 with one redo of most clips. Parts 1 to 4 alone: 650. They can be done on one day and Part 5 on another.)
2. Is the save folder set up (Settings, "Save folder"), or are results kept in the browser? With a folder, you can open the results from disk.
3. Is an Anthropic key saved? "Check crew on this video" needs it.

## What must be answered

| # | Question | Which later step uses the answer |
|---|---|---|
| Q1 | Does Meena look like the same person in all three shots? And the same room? | Step 4: which model route is the default |
| Q2 | Is Kling 4.5's own Tamil speech good enough, with lips that match? | Step 5: native speech or ElevenLabs plus lip-sync |
| Q3 | Are separate clips better, or one clip that holds the three shots? | Step 4: whether grouping shots into one generation is the default, and how long a group may be |
| Q4 | Does the 1080p version look like the approved 480p draft? | Step 4: whether "draft first" is safe |
| Q5 | How many credits and minutes did each part really take? | Step 7 budget, step 8 cost numbers |
| Q6 | With many reference pictures (HappyWan), are face, clothes and room steadier than with a start frame (Kling)? | Step 4: route for groups of shots |
| Q7 | Two people talking in one clip: does the right person speak each line, and do both keep their face and place? | Steps 3 and 5: how dialogue scenes are split |
| Q8 | Drawn (anime): do two clips in different places and clothes look like the same film? | Step 4: route for drawn films |
| Q9 | Can our own Tamil voice file lead the mouth of a new clip? | Step 5: way 5 for spoken lines |

## Facts already checked

- Kling 4.5 Preview: 3 to 45 s, 480p or 1080p, sound is always made and cannot be switched off. Prices: 480p 11.8 credits per second, 1080p 44.2 credits per second. 1 credit is about $0.005. Failed tasks cost nothing. ([price page](https://kie.ai/kling-4-5), [billing](https://docs.kie.ai/common-api/billing-and-failed-tasks.md))
- Kie's page lists 26 speech languages for Kling 4.5, and **Tamil is one of them**. The app's own prompt rule (`js/06-enhance-rules.js:50`) still says Kling has only five languages, so ignore a note about Tamil lip movement when it comes from Enhance. Step 3 corrects that text.
- A draft must be made with the Draft switch on. An ordinary 480p clip cannot be turned into 1080p later. A draft can be turned into 1080p for 14 days. It is billed at the 1080p rate for the seconds of the draft, and every conversion is charged again. ([docs](https://docs.kie.ai/market/kling/v4-5-preview-draft-to-video.md))
- With a First Frame attached, the clip takes its shape from that picture, so every frame picture must be 16:9 here.
- HappyWan Video (standard): 2 to 45 s, 10 credits per second at 480P, 20 at 720P, 40 at 1080P. Up to 50 reference pictures, and up to 10 voice or sound files (MP3 or WAV, each 2 to 45 s, together at most 45 s). References and a first frame cannot be used together. It has no draft that can be upgraded. Its docs do not list speech languages, so Tamil is unknown. ([docs](https://docs.kie.ai/market/happywan/video.md), [price page](https://kie.ai/happywan))
- Nano Banana 3: 6 credits for a 2K picture, up to 14 reference pictures.
- In Character Sheet mode only the first picture of a run is saved into the character (`saveImageResult`, `js/07-image-composer.js`). Use 1× there, not 4×.
- Kie deletes generated files after 14 days. The app saves its own copy; check that the card does not say "Cache Locally".
- A safety net: on [kie.ai/api-key](https://kie.ai/api-key) the user can put a total credit limit on the key. When it is reached Kie refuses with code 433 and charges nothing.

## Budget

| Part | Count | Credits |
|---|---|---|
| Pictures: Meena 3, room 1, start frames 3 | 7 × 6 | 42 |
| Drafts: shots A, B, C and the long Tamil line (4 + 5 + 5 + 5 s) | 19 s × 11.8 | 224 |
| One clip with all three shots | 14 s × 11.8 | 165 |
| One draft to 1080p (5 s) | 5 s × 44.2 | 221 |
| **Parts 1 to 4 once** | | **about 650** |
| D: three shots with references, HappyWan 480P | 14 s × 10 | 140 |
| E: two people, 2 pictures and one 8 s draft | 12 + 8 × 11.8 | 106 |
| F: our voice leads, HappyWan 480P, and the voice file | 5 s × 10 + 1 | 51 |
| G: drawn, 3 pictures and two 4 s drafts | 18 + 8 × 11.8 | 112 |
| **All of it once** | | **about 1,060** |

Write down the balance (credit button at the top) before and after every part. Do not run two generations at once, or the numbers mix.

## Part 1: Meena and the room (Image Studio)

1. Image Studio → **Character Sheet** → **+ New**. Name: `Meena`. Appearance notes:

   > Tamil woman, 27, medium brown skin, oval face, thick natural eyebrows, dark brown eyes, small gold stud on her left nostril, black hair in one loose low braid over her right shoulder, faded mustard-yellow cotton kurta with small white block-print dots, thin black thread on her left wrist

   Press **Save Info**.
2. Model **Nano Banana 3**, aspect ratio `3:4`, resolution `2K`, 1×. Generate three times, each with one of these prompts. After each one, look at the face before going on.
   - `Photorealistic character reference photo, front view, head and shoulders, tired neutral face, looking at the camera. Plain light grey background, soft even daylight, natural skin with visible pores. No text.`
   - `The same woman, three-quarter view turned to her left, waist up, same clothes and hair. Plain light grey background, soft even daylight. No text.`
   - `The same woman, full body, standing barefoot, arms relaxed, same clothes and hair. Plain light grey background, soft even daylight. No text.`
3. **Simple** mode, clear the references, aspect ratio `16:9`, `2K`, 1×:

   > Photorealistic film still of a small middle-class living room in Chennai at 11 at night, nobody in it. The camera is in the back corner at eye level, wide view. On the left wall hangs a framed photo of a woman of about 60 with a fresh jasmine garland around the frame. In the middle stand a wooden two-seat sofa and a low teak table with a phone lying on it. On the right is a dark green wooden front door with a steel slide latch, closed, and a barred window beside it. One warm tungsten table lamp next to the sofa is the only light in the room; weak blue street light comes through the window. Cream walls with worn paint, red oxide floor. Quiet, real, not decorated for a film. No text.

   Keep generating only until the room is right; all three frames use it.

## Part 2: three start frames (Image Studio, Scene Frames)

Scene Frames mode → select **Meena** → add the room picture as a reference ("Use as Ref" in its viewer) → Nano Banana 3, `16:9`, `2K`, 1×. Leave "End Frame Prompt" empty.

- **A:** `Film still in the room of the last reference picture, same furniture, lamp and wall colours. Medium close-up of Meena sitting on the edge of the sofa, seen from the front and slightly from screen-left. She looks down at something on the table below the frame. The warm lamp lights the right side of her face, the left side falls into shadow. The green door is out of focus far behind her on screen-right. Her hands are not visible. Shallow depth of field, 50 mm lens look. No text.`
- **B:** `Film still in the room of the last reference picture. Tight side profile of Meena from the chest up, facing screen-right, holding a phone to her right ear, lips closed, eyes wide and still. Dark room behind her, warm lamp light on the edge of her face, a weak blue line of street light on her hair. 85 mm lens look. No text.`
- **C:** `Film still in the room of the last reference picture, same corner view as that picture. Wide shot, Meena stands small in the middle of the room with her back to the lamp, phone at her ear, turned towards the wall with the photo. The closed green door is on screen-right behind her. Large dark empty space above and around her. 24 mm lens look. No text.`

Check before paying for video: same braid side, same nose stud side, same kurta, door on the same side, 16:9.

## Part 3: test clips (Video Studio)

Model **Kling 4.5 Preview (T2V & I2V)**. First Frame: "From Studio" → the frame. Switch **Draft (cheaper 480p preview)** ON. 1×. Use the prompts as they are; do not press Enhance, so the results can be compared.

- **A, duration 4:** `One continuous shot, no cuts. The phone on the table below the frame buzzes against the wood and its cold light flickers on her face. Her eyes drop to it, stay for a second, then slide away. She does not reach for it. One slow breath, her jaw tightens. Camera: a very slow push-in towards her face. Sound: a phone vibrating on wood, a low fridge hum, her breath. No music. Nobody speaks. No text on the screen.`
- **B, duration 5:** `One continuous shot, the camera does not move. She holds the phone to her ear and listens to static. She swallows, her lips part, and she whispers in Tamil, barely audible: "...அம்மா?" Then she stays still and listens. Sound: phone line static, someone breathing on the line, a quiet room. No music. No text on the screen.`
- **B-long, duration 5, same frame B:** `One continuous shot, the camera does not move. She speaks into the phone in natural spoken Tamil, low and afraid: "அம்மா? நீ எங்க இருக்க? வீட்ல யாரும் இல்ல." Her lips match the words. Then she stops and listens. Sound: phone line static, a quiet room. No music. No text on the screen.`
- **C, duration 5:** `One continuous shot, the camera does not move. A doorbell rings once. From behind the closed door on the right, a calm older woman's voice says in natural spoken Tamil: "மீனா, கதவ தொறமா." Meena does not turn round; her shoulders rise and she freezes, her mouth stays closed. Nobody else is in the room and the door stays shut. Sound: one doorbell, the muffled voice from outside, room tone. No music. No text on the screen.`

If the Tamil is unclear, try B-long once more with the line in Latin letters: `"Ammaa? Nee enga irukka? Veetla yaarum illa."` Note which spelling sounds better.

**One clip with three shots, duration 14, First Frame = frame A, Draft ON:** `Three shots with hard cuts, the same woman, the same clothes, the same dark living room. Shot 1 (0-4 s): ` + the text of A without its first sentence + ` Shot 2 (4-9 s): tight side profile, ` + the text of B without its first sentence + ` Shot 3 (9-14 s): wide view of the whole room from the corner, she stands small in the middle with the phone at her ear, the closed green door on the right. ` + the text of C without its first sentence.

## Part 4: one final (Video Studio)

Pick the best draft of B-long or B. Model **Kling 4.5 Preview — Draft to Video**, choose the draft under "Pick from Video History", generate. Compare it with the draft: face, timing, voice, sound.

## Part 5: tests for long films

Same rules: one at a time, the prompts as they are, no Enhance.

**D. The three shots again, led by references.** Model **HappyWan Video / Prime**, tier standard, input mode **Reference files**, Reference Task `reference`, 480P, aspect ratio 16:9, duration 14, Sound on. Reference images in this order: Meena front, three-quarter, full body, the room. Prompt: `Image1, Image2 and Image3 are the same woman, Meena. Image4 is the living room, empty; keep its furniture, door and lamp where they are. ` + the prompt of "One clip with three shots". Compare it with the Kling clip of the same three shots: face, kurta, room, cuts at the right time, sound.

**E. Two people.** Make a neighbour first: Character Sheet, new character `Kavitha`: `Tamil woman, 45, round face, short grey-streaked hair tied back, reading glasses on a cord, dark green cotton saree with a thin red border`, one front picture with the first prompt of Part 1. Then Scene Frames with **Meena and Kavitha** and the room as reference, 16:9:

> Film still in the room of the last reference picture. Medium two-shot from the side: Meena stands on screen-left facing right, Kavitha stands on screen-right at the open green door facing left. They look at each other, about one metre apart. Warm lamp light from the left, blue street light behind Kavitha. 35 mm lens look. No text.

Kling 4.5 Preview with this frame, Draft ON, duration 8: `One continuous shot, the camera does not move. Kavitha, the older woman in the green saree on the right, asks in natural spoken Tamil, quietly: "மீனா, யாருகிட்ட பேசிட்டிருந்த?" Meena, on the left, keeps her mouth closed and looks down at the phone in her hand. She waits a second, looks up and answers in Tamil, too quickly: "யாருமில்லக்கா." Kavitha watches her and does not believe her. Only one of them speaks at a time. Sound: quiet room, a scooter far away. No music. No text on the screen.`

**F. Our voice leads the picture.** On [kie.ai/elevenlabs-v4](https://kie.ai/elevenlabs-v4) the user makes one Tamil line in a woman's voice and downloads it: `அம்மா? நீ எங்க இருக்க? வீட்ல யாரும் இல்ல.` It must be 2 s or longer. HappyWan as in D, duration 5, the same four pictures, and the file as Reference Audio: `Image1, Image2 and Image3 are the same woman, Meena. Image4 is the room. One continuous medium close-up, the camera does not move. Meena holds a phone to her ear and says exactly the words of Audio1, in that voice, and her lips match it. Then she stops and listens. No music. No text on the screen.` Compare with B-long: is it the same voice and the same words as in the file?

**G. Drawn.** New character `Meena anime`, notes: `hand-drawn 2D anime, thin dark ink outlines, flat cel shading, Tamil woman, 27, thick eyebrows, small gold stud on her left nostril, black braid over her right shoulder, mustard-yellow kurta`. One full-body picture on plain grey, 3:4. Then two start frames from it, 16:9:
- G1: `Hand-drawn 2D anime film still, thin dark ink outlines, flat cel shading, painted background. Medium close-up of Meena on a sofa in a dark living room at night, one warm lamp on her right, looking down. No text.`
- G2: `Hand-drawn 2D anime film still, thin dark ink outlines, flat cel shading, painted background. The same woman, now in a dark blue raincoat over the kurta, on a wet Chennai street at dawn, seen from the side, looking to screen-right. No text.`

Two Kling drafts of 4 s. G1: `Hand-drawn 2D animation on twos, thin ink outlines, flat cel shading, no 3D look. One continuous shot, the camera does not move. She looks up slowly and her eyes widen. Small movements, held poses. Sound: a phone vibrating. No music. No text.` G2: `Hand-drawn 2D animation on twos, thin ink outlines, flat cel shading, no 3D look. One continuous shot, the camera follows from the side. She walks three steps through the rain and stops. Sound: rain, steps in water. No music. No text.` Look at the lines: do they get thicker, softer or lose detail towards the end? Are both the same woman in the same drawing style?

## Part 6: score

For each clip the user gives 1 (unusable) to 5 (would go into the film). Claude fills the table.

| Clip | Same face | Same room | Acting | Hands and objects | Tamil voice | Lips match | Credits | Minutes |
|---|---|---|---|---|---|---|---|---|

Also press "Check crew on this video" on two clips. Note what it caught, what it missed and what it flagged wrongly; step 4 builds the automatic check on the same idea.

## What the answers change

| Result | Then |
|---|---|
| Face 4 or 5 in all shots | Start frame first (this route) stays the default in step 4 |
| Face drifts between shots | Step 4 defaults to reference pictures (`kling_45_ref`, added in step 3) or `kling_40_ref` with elements |
| Tamil voice and lips 4 or 5 | Step 5: lines spoken on camera stay native; ElevenLabs is for off-screen and phone voices |
| Tamil weak, or Meena's voice changes from clip to clip | Step 5: ElevenLabs line first, then Volcengine lip-sync on the final clip |
| The three-shot clip is clearly better, from Kling or from HappyWan | Grouping is on by default in step 4, with the model and the length that won. Step 3 can already hold both ways |
| The three-shot clip is worse | One shot, one clip stays the default; a group is made only when the user asks |
| HappyWan holds face, clothes and room better (D) | It becomes the route for groups and for scenes with several people or outfits in step 4 |
| Two people: lines on the wrong mouth, or faces mix (E) | Dialogue scenes are split into single shots of one speaker at a time, and the two-shot stays silent |
| Our voice leads and the words are right (F) | Way 5 of step 5 becomes the first choice for lines on camera with a fixed voice |
| Drawn: style or lines drift (G) | Try G2 once more with HappyWan and the character picture as reference before deciding; until then plan an anime with short shots and little movement |
| 1080p differs a lot from the draft | Step 4 makes finals directly in 1080p for close-ups and uses drafts only to test movement |

## Done when

- The table above is filled and all nine questions have an answer, or the user has decided to leave Part 5 for later. Without Part 5, do not promise anything about anime or dialogue scenes.
- The "Result" part below is written, so the next conversations can read it.

## Result (fill in at the end)

- Date, credits before and after:
- Q1 face and room:
- Q2 Tamil voice and lips, and which spelling worked:
- Q3 separate clips or one clip:
- Q4 draft against 1080p, and what the conversion cost:
- Q5 credits and minutes per part:
- Q6 references (HappyWan) against start frame (Kling):
- Q7 two people talking:
- Q8 drawn, two places and two outfits:
- Q9 our own voice file leads the clip:
- Score table:
- What Check crew caught and missed:
- What the user decided:
