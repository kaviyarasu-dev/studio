# Step 7: Full pilot, "Missed call", 30 seconds

**Surukkam (user-ku):** Ippo varaikkum kattunadha vechu oru muzhu 30 second film edukkurom: script-la irundhu final video varaikkum. Generate button ellaam neenga press pannuveenga, naan ovvoru idathulayum check list kudupen. Mudivula enga quality kammi nu theriyum; adha dhaan mudhalla sari pannanum, pudhu features illa.

Written 2026-12-29. Needs steps 3 to 6. This is a production run, not a coding step.

## For Claude: how to work in this conversation

- Reply in Tanglish, in simple words. Go gate by gate; do not hand over the whole list at once.
- The user presses every paid button. Before each gate say what it costs, after it write down what it really cost.
- Read the "Result" parts of steps 2 to 6 first. They may have changed models, prices, voices and names used below.
- Small faults that block the pilot may be fixed after telling the user (test, raise `?v=`, name the files to upload). Everything else goes on the list at the end; no new features in the middle.
- No `git init`, no commits, no uploads, no publishing.
- You can look at stills. You cannot hear, and you cannot judge Tamil, acting or whether a scene is tense. Ask the user, and ask for a number, not "is it good?".

### Ask these first

1. The most credits this pilot may cost. Suggest the budget below plus a limit on the Kie key ([kie.ai/api-key](https://kie.ai/api-key)); at the limit Kie refuses with code 433 and charges nothing.
2. 16:9 as planned? The user chooses the shape per project; this story was planned with wide shots.
3. Who watches the finished film? Three to five people who do not know the story, and who understand Tamil.
4. Has Kie answered the rights question from step 5? Without an answer the film is shown privately only.

## The story

| Shot | On screen (s) | Picture | Camera | Sound | Viewer thinks | Job | Tension |
|---|---|---|---|---|---|---|---|
| 010 | 2 | Dark house. Phone on the table: "Amma calling" | Close-up, locked | Vibration only | Why does nobody answer? | question | 4 |
| 020 | 3 | Meena looks at the phone, does not take it | Face, slow push-in | Fridge hum, breath | What is she afraid of? | clue | 5 |
| 030 | 3 | Amma's photo on the wall, with a garland | Slow tilt on the photo | Vibration stops, silence | Then who called? | reveal | 8 |
| 040 | 3 | The phone rings again, Meena takes it | Hand, insert | One low tone | Will she speak? | breather | 6 |
| 050 | 4 | Meena: "...அம்மா?" | Side profile, locked | Line static, someone breathing | Who is on the other end? | question | 8 |
| 060 | 3 | Voice on the phone: "கதவ தொறக்காத." | Eyes only | The voice, then full silence | Which door? | danger | 9 |
| 070 | 3 | The door behind Meena becomes clear | Focus from Meena to the door | Room tone comes back | She does not know, we do | clue | 7 |
| 080 | 4 | Outside, Amma's voice: "மீனா, கதவ தொற மா." | Wide, Meena small | Doorbell, voice | Which one is Amma? | danger | 10 |
| 090 | 5 | Her hand stops on the latch. Cut to black | Hand, locked | The latch clicks on black | Did she open it? | question | 10 |

Two notes for making it:
- "Amma calling" on the phone is writing inside an AI picture, which the quality list forbids, because letters often break. Make the start frame with a **clean, lit phone screen**, and put the words on in the editor; the camera is locked, so that is easy. Or make the phone picture with a model that writes well and keep it still.
- Shot 090: the last second is black with sound. Black is made in the editor, not generated.

## Budget

Clip lengths include about one second of room and Kling's minimum of 3 s: 3, 4, 4, 4, 5, 4, 4, 5, 5 = 38 s. Prices from 2026-12-29; correct them with the "Result" of step 2.

| Part | Calculation | Credits |
|---|---|---|
| Pictures: Meena 3, Amma 2, room 2, props 1, start frames 9, half of them made twice | 26 × 6 | 156 |
| Drafts, three rounds on average | 38 s × 11.8 × 3 | 1,345 |
| Finals 1080p | 38 s × 44.2 | 1,680 |
| Voices: 3 lines, 10 tries each, about 30 characters | 900 × 0.0112 | 10 |
| Music, 3 requests | 3 × 12 | 36 |
| Effects, about 8 | price not seen; read it first | ? |
| Lip-sync for shot 050, two tries | 10 s × 8 | 80 |
| **Together** | | **about 3,300 credits, $16 to $17** |
| Claude: script, story check, about 40 clip checks | calculated | about $1.50 on the Anthropic account |

If the drafts need more than four rounds for a shot, stop and change the shot (simpler action, another angle, hide the hard part), not only the prompt.

## Gates

Each gate ends with the user's OK. Going back one gate is cheap before gate 5 and expensive after it.

1. **Script and map (free, except a few cents for Claude).** Paste the story into the Film tab, let Claude split it, compare with the table above. Run "Check the story". Is there a shot that can go? Hints of the map read?
2. **Voices.** The two voices (Amma on the phone, with the phone filter; Amma outside, behind a door) must sound like the **same** woman, or the last question does not work. Meena's line too. Measure the lengths and correct the shots.
3. **People, room, things.** Meena's three photos, Amma's photo for the wall and one for reference, the room from two sides, phone, garland, latch. Look at them next to each other: nose stud, braid, kurta, side of the door.
4. **Start frames.** All nine in a row (Play scene, if it was built). Does the story work as nine still pictures with the voices? If not, change it now. This is the most useful gate of the whole film.
5. **Drafts.** Order: 050 first (face and speech, the hardest), then 080 (room), then the rest. Read Claude's flags, look at every clip at normal speed once **before** reading them. Approve, redo or ignore.
6. **Joins.** Go through all eight. Sides of the screen: the door always on screen-right in the wide view; Meena looks towards the photo wall, away from the door.
7. **The scene as a whole.** Play all approved drafts in order with the voices, twice. Write down every second at which attention drops. Change lengths before paying for finals.
8. **Finals.** Convert only approved drafts; watch the 14 days. Compare each final with its draft. Then lip-sync on 050 if that is the chosen way.
9. **Music and effects.** One quiet idea at most. Silence at 060. Doorbell and latch must be dry and near.
10. **Edit.** Write the package, open it in the editor. The user cuts, matches colour, mixes, puts "Amma calling" on the phone, adds subtitles. Loudness for YouTube about -14 LUFS, peaks under -1 dB. Export 1080p in the film's frame rate.

## Score

Every shot, by the user, 1 to 5. Below 4 on a line marked * means the shot is not finished.

| Shot | Has its job* | Face and hands* | Joins* | Acting* | Voice and lips* | Light and colour | Sound | Note |
|---|---|---|---|---|---|---|---|---|

And the whole film: one shape, 1080p, no HDR, one frame rate, separate subtitle file, no broken writing in the picture.

## Does it hold people?

Show it to the three to five viewers, once, without explaining, on a phone and on a big screen. Then ask, in this order:

1. "What happened?" (If they cannot say that the voice on the phone and the voice outside are both Amma, the film does not work yet.)
2. "Where did you get bored or lose the story?" (Ask for the moment, not a mark.)
3. "What do you want to know now?"
4. "Did anything look artificial? Where?"

Compare the moments with the tension map. After a public release YouTube shows second-by-second retention ([help](https://support.google.com/youtube/answer/1715160)); put the drops next to the map as well. No tool can promise that viewers stay to the end.

## Before a public release

- Rights: Kie's answer about video, voices and music, in writing (step 5). Without it, replace the music with a licensed track and wait with the rest.
- YouTube asks creators to say when realistic content is made or changed with AI; choose Yes under "Altered content" while uploading. Read the rule again on the day: [YouTube help](https://support.google.com/youtube/answer/14328491).
- Meena and Amma must not look like a real person. The photo with the garland shows an invented woman.
- The user uploads the film. Claude does not.

## After the pilot

Sort everything that scored under 4 into: story, model, prompt, app fault, app missing something. Then propose at most three things to fix first, with the reason, and compare them with step 8. If the biggest problem is not in step 8, say so; the plan may change.

## Done when

- The film is exported and three people have seen it.
- The scores, the real costs and the list of causes are written below.
- The user has decided what comes next.

## Result (fill in at the end)

- Date, credits in total and per part, Claude cost:
- Score table:
- Rounds per shot, and which shots were hardest:
- What the viewers said:
- Claude's flags: right, wrong, missed:
- Causes, and the three things to fix first:
- Rights answer:
