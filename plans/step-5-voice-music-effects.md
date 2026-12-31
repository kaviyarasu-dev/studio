# Step 5: Voice, music, sound effects

**Surukkam (user-ku):** Moonu pudhu sound models app-la varum: ElevenLabs v4 (Tamil voice), background music, sound effects. Film tab-la ovvoru character-kum oru kural fix pannalaam, ovvoru dialogue-um edukkalaam, vaai theriyura shot-ku lip-sync pannalaam, illa voice-a mudhalla kuduthu clip-a adhukku pesa vekkalaam, scene-ku music, effects podalaam. Series-la ella episode-layum orey kural. Ellaam thani thani track-a irukkum, final mix neenga editor-la pannuveenga.

Written 2026-12-29, lip-sync lengths and way 5 corrected the same day. Needs steps 3 and 4. Line numbers are from `?v=11` and will have moved.

## For Claude: rules for this conversation

- Reply in Tanglish, in simple words. Ask first, then code.
- Read `CLAUDE.md`, then the "Result" parts of the plans of steps 2, 3 and 4. Q2, Q7 and Q9 of step 2 (Kling's own Tamil, two people talking, our voice leading a clip) decide the default way for spoken lines here.
- No `git init`, no commits, no extras. No paid generations by you.
- Raise `?v=` on every tag. Prefix film names with `film`.
- Everything is made after a press by the user, once, and never paid twice (same rules as takes in step 4).

### Ask these first

1. Confirm the default way for lines spoken on camera (table in Part C).
2. The user listens and decides: which ElevenLabs voices sound right in Tamil? Kie's page lists Tamil for the model but does not say which of the 20 voices sound natural in it. Each voice has a free preview; whether any preview is in Tamil was not checked. Suggest a test of one Tamil line with four voices (under 1 credit each).
3. Commercial use: see "Rights" below. Does the user want to ask Kie first, or use music from a library for release?

## Facts already checked (2026-12-29)

All go through `POST https://api.kie.ai/api/v1/jobs/createTask` and `recordInfo`, like the other models.

**`elevenlabs/text-to-speech-v4`** ([docs](https://docs.kie.ai/market/elevenlabs/text-to-speech-v4.md)). 11.2 credits per 1,000 characters.
- `text` up to 10,000 characters with `voice`, or `dialogue: [{ text, voice }]`. If both are sent, `dialogue` wins. One line per request is better here: each line can be redone and placed alone.
- `stability` 0 to 1 (0.5), `similarity_boost` 0 to 1 (0.75), `language_code` with `ta` for Tamil (leave out for automatic).
- Tags in the text: `[whispers]`, `[sighs]`, `[laughs]`, `[excitedly]`. They count as characters.
- `audio_effects`: `filter_preset_id` (old_radio, robot, cheap_microphone, **phone**, low_quality_phone, bright_phone), `background_noise_id` (call_center, cafe, city, keyboard), `environment_id` (small_room, big_room, hall, tunnel, street, valley, forest), `distance` 0 to 1, `send_level` 0 to 1 (1), `pan` -1 to 1. No extra cost. The phone filter fits the voice on the line in "Missed call".
- Voices (name or id; preview at `https://static.aiquickdraw.com/elevenlabs/voice/<id>.mp3`): Adam pNInz6obpgDQGcFmaJgB, Alice Xb7hH8MSUJpSbSDYk0k2, Bill pqHfZKP75CvOlQylNhV4, Brian nPczCjzI2devNBz1zQrb, Callum N2lVS1w4EtoT3dr4eOWO, Charlie IKne3meq5aSn9XLyUdCD, Chris iP95p4xoKVk53GoZ742B, Daniel onwK4e9ZLuTAKqWW03F9, Eric cjVigY5qzO86Huf0OWal, George JBFqnCBsd6RMkjVDRZzb, Harry SOYHLrjzK2X1ezoPC6cr, Jessica cgSgspJ2msm6clMCkdW9, Laura FGY2WhTYpPnrIDTdsKH5, Liam TX3LPaxmHKxFdv7VOQHJ, Lily pFZP5JQG7iQjIQuC4Bku, Matilda XrExE9yKIg1WjnnlVkGX, River SAz9YHcvj6GT2YYXdXww, Roger CwhRBWXzGAHq8TQ4Fs17, Sarah EXAVITQu4vr4xnSDxMaL, Will bIHbv24MWmeRgasZH58o.

**`ai-music-api/generate`** ([docs](https://docs.kie.ai/suno-api/generate-music.md)). 12 credits per request, 24 with `max_mode`. One request returns several versions.
- Required: `custom_mode`, `instrumental`, `model` (V6, V6_MINI, V6_WILD, V6_1, V6_1_WILD).
- With `custom_mode: true`: `title` (required, up to 80), `style` (up to 1,000; this is the description), `duration` 10 to 360 s, `negative_tags`, `style_weight`, `weirdness_constraint`, `variety` 0 to 4, `max_mode`. For the score always `instrumental: true`.

**`ai-music-api/sounds`** ([docs](https://docs.kie.ai/suno-api/generate-sounds.md)): `prompt` up to 500 characters, `model`, `sound_loop`, `sound_tempo` 1 to 300, `sound_key`. The price is not shown on the pages that were read; look at it before the first use and note `creditsConsumed`.

**The answer of both music models has another shape.** The tracks are in `data.response.data[]`: `{ id, audio_url, stream_audio_url, image_url, title, duration, … }`. `extractResultUrls` (`js/07-image-composer.js:551`) does not read that list, so a finished, paid track would end as "no file link was found". Add it: take `audio_url` only. Not `stream_audio_url` (temporary) and not `image_url` (a cover picture). Keep `duration`, `title` and `id` as details in `resultDetails`.

**Lip-sync and talking photos.**

| Model (in the app) | Input | Output | Credits per second |
|---|---|---|---|
| `volcengine_lipsync` | clip 360p to 1080p, 24 to 60 fps, one person; audio at most 10 MB, 240 s (lite) or 210 s (basic) | same clip, new mouth, up to 1080p | 8 |
| `longcat_avatar` | one photo with one person, audio 1 to 180 s | 720p at most, 25 fps | 12 at 720p |
| `omnihuman_20` | one photo, audio **4** to 300 s | 720p | 14 |
| `kling_40_ref` element with `voice_url` | voice sample bound to a character | new clip up to 4K; Tamil is not mentioned in its docs | 42.5 at 1080p |
| `happywan_vid`, reference mode, line as `Audio1` | pictures of the person and the room, voice files (MP3 or WAV, each 2 to 45 s, together at most 45 s, 15 MB) | new clip up to 45 s and 1080P. Kie shows an example where a song leads the lips; nothing is said about Tamil or about exact words | 40 at 1080P |

**Trap, length of a lip-sync.** Volcengine's result is as long as the **audio**, not as long as the clip: a longer clip is cut off, a shorter one is looped ([docs](https://docs.kie.ai/market/volcengine/video-to-video-lip-sync.md)). A 2 s line on a 5 s clip would give back 2 s. So the audio that is sent must always have exactly the length of the clip, with silence before **and after** the line.

**Trap, frame rate.** The same docs say the result is always 25 frames per second. If most clips of the film have another rate, the lip-synced ones are converted by the editor. Say so on the take, and count them in the frame rate choice of step 6.

**Trap:** OmniHuman's `enable_watermark` is on by default, in Kie and in the app (`js/11-video-models.js:1108`). The film must send `false`. 720p results fail the film's 1080p rule; they need an upscale (`topaz_video_upscale`) or are used for short, small pictures only.

## Parts

### Part A: three model entries

In `js/11-video-models.js`, category `audio`, `outputType: 'audio'`, no slots, so they also work in the Video Studio.

- `eleven_v4`: the engine writes the prompt box into `input.prompt`; this model wants `text`. Use `finish` to move it, and to build `audio_effects` from UI options, leaving it out when nothing is chosen. Voice as a select with names as labels. `maxPrompt` 10,000.
- `music_v6`: `finish` moves the prompt to `style`, sets `custom_mode: true`, sends `instrumental` (default on), `title`, `duration`.
- `sound_v6`: prompt up to 500, loop, tempo.
- Rename the category label "Seed Audio 1.5 & Audio" to "Voice, music & audio".
- `promptFamily` (`js/06-enhance-rules.js:135`): Enhance would treat these as general video prompts. Add rules: `eleven` (keep the words exactly, only add tags and punctuation), `music` (genre, instruments, tempo, mood over time, what to leave out; no artist names), `effect` (one sound, its material, distance and length).
- `AGENT_GUIDE` "Audio" section: the three keys and what they are for. The line "Dubbing … Tamil" stays true.
- Give the entries to `tests/model-check.mjs`; its sample prompts may need a case, as Seed Audio did. Then `--update`.

### Part B: voices and lines

- `cast.voice = { modelKey: 'eleven_v4', voice, stability, similarity, language, preset }`. Pick from the list with a play button for the preview (`<audio>`; the page's security rule limits scripts only). "Hear a line in this voice" makes one real line, with its price on the button.
- The voice belongs to the film's cast (step 3), so every episode uses it. An outfit does not change it; an age can: an outfit such as "Age 8" may have its own voice (`outfit.voice`, same shape).
- For voices without a cast member (the voice on the phone, a neighbour) the same record sits on the speaker name.
- Each dialogue line gets `takes: [{ id, blobId, url, taskId, histId, seconds, text, voice, credits, state }]` and `approvedTakeId`. Mark the job with `film: { filmId, episodeId, lineId, takeId }` and let `filmOnResult` fill it, like clips.
- The spoken text may differ from the subtitle: keep `line` for the subtitle and `spoken` for the voice (tags, spelling that sounds right). Default `spoken = line`.
- "Make all lines of this scene" shows characters and credits first.
- **Measure the real length** of the chosen take with `AudioContext.decodeAudioData` (the file's own header can be wrong). Compare with the shot: `line + 0.4 s` longer than `shot.seconds` → "The line lasts 3.4 s, the shot 3 s. Make it 4 s?" One press changes the shot. This is why the lines are made **before** the clips: do it for the scene before step 4's drafts where possible, and say so in the tab. Play (step 4) with still pictures and the real voices is the best test of a scene that costs almost nothing.

### Part C: which way for a line

| Way | For | Result |
|---|---|---|
| 1. Mouth not seen (listener's face, back, phone, door) | anywhere the story allows; the safest | ElevenLabs line on its own track |
| 2. Native speech in the Kling 4.5 clip | on camera, if step 2 scored voice and lips 4 or 5 | 1080p, lips match; the voice can change from clip to clip and cannot be chosen |
| 3. Clip, then new mouth: `volcengine_lipsync` | on camera with a fixed voice; one person in the picture | up to 1080p; run it on the **final**, not on the draft |
| 4. Talking photo: `longcat_avatar`, `omnihuman_20` | a still close-up | 720p only, little acting |
| 5. The line leads a new clip: `happywan_vid` with the voice file | on camera with a fixed voice, also with real acting and movement; only if test F of step 2 scored 4 or 5 | up to 1080P; no start frame, so the pictures of person and view lead |

- The line has `way: 'offscreen' | 'native' | 'lipsync' | 'photo' | 'leads'`; default from `onScreen` and the step 2 result.
- **Two people talking.** Ways 3 and 4 need one person in the picture. So a dialogue scene is built from single shots: the speaker alone (ways 2, 3 or 5), the listener's face while the other one speaks (way 1, the cheapest and often the strongest), and a two-shot at the start or in a silence. A two-shot in which both speak only with way 2 or 5, and only if test E of step 2 went well. When the user picks way 3 for a shot with two people, say why it will not work and offer the split.
- For `leads`: a line shorter than 2 s gets silence at both ends until it is 2 s; the prompt says who speaks `Audio1`. Two voices in one clip are two files. Afterwards compare: the clip's sound is the model's own version of the voice. If the words or the voice differ from the file, mute the clip and lay the file itself on the track, as long as the lips still fit; the user decides by ear.
- For `lipsync`: the clip is made with "She speaks" but with the native voice; the result becomes a take with `kind: 'lipsync'` and `draftOf` = the source take. Its Claude check runs as usual, but remind the user that Claude cannot judge lips or sound. Make the audio exactly as long as the clip (see the trap above): silence up to the line's offset, the line, silence to the end, rendered with `OfflineAudioContext` to a mono WAV. More than 1 s and at most 10 MB, or it is refused. Compare the result's length with the source afterwards; if it differs by more than 0.1 s, say so and do not approve it by itself. The clip must hold one shot only, not a group: `cuts` are copied from the source take.
- For ways 1 and 3, and way 5 when the file itself is used, the clip's own voice must not be heard in the film: the take has `clipSound: 'on' | 'off'`, off when an ElevenLabs line covers it. If only the voice disturbs, `seed_audio_sep` (already in the app) splits a clip into speech, effects and music.

### Part D: music and effects

```js
film.themes = [{ id, name, prompt, takes, approvedTakeId }]     // a theme for a person or an idea, used in every episode
episode.audio = {
  music:   [{ id, name, prompt, themeId, fromShotId, toShotId, offset, seconds, fadeIn, fadeOut, gain, takes, approvedTakeId }],
  effects: [{ id, name, prompt, shotId, offset, gain, takes, approvedTakeId }]
}
```

- Cues hang on shots, not on absolute time, so moving or cutting a shot keeps them right. `offset` is seconds from the start of the shot.
- **One film, one sound.** Two or three themes for the whole film or series, made once; a cue with `themeId` uses that file with its own start and length. New music for every scene sounds like many films. Also one room tone per place (`sound_v6` with loop), laid under all its shots: it hides the jumps in background sound between clips, which each bring their own.
- "Suggest sound for this scene": the Composer role from step 3 reads shots, tension and the `sound` fields, and proposes music cues (where it enters, where it stops, mood in words), effects and places for silence. The user ticks and edits. At most one music cue at a time; leave room before a reveal.
- One request gives several versions: save all as takes, let the user choose.
- Kie's length for music is a wish, not a promise; store the real length.
- Always write "instrumental, no vocals". Do not name artists or existing songs.
- In Play (step 4): play lines, music and effects with it through Web Audio, with the simple gains. Loudness and mixing stay in the editor.

### Part E: files, guide, tests

- The `files` store of step 3, `clearCachedVideoBlobs()`, the copy in the save folder and the backup must know the new audio files (they are media type audio, so the clearing button would remove them).
- `AGENT_APP_GUIDE`: voices, lines, the five ways, themes and cues, what each needs.
- `tests/fake-kie.mjs`: answer `ai-music-api/*` in the real shape (`state: 'success'`, `response: { data: [two tracks with audio_url, stream_audio_url, image_url, duration] }`, no `resultJson`). The current fake sends `resultUrls` for every name with "music" in it, which would hide the bug above. Serve a short real WAV or MP3, so lengths can be measured.
- New tests: `music-answer` (two tracks saved, no cover picture, one paid task), `film-lines` (a line is made once, survives a reload, a line longer than its shot is reported), `film-lipsync` (sends the clip and an audio file **as long as the clip**, for a short line in the middle of it; a result of another length is reported; a group or a shot with two people is refused before anything is sent; `enable_watermark: false` for OmniHuman), `film-leads` (a 1 s line is sent as 2 s; no first frame together with references), a theme used in two episodes is made and paid once, cues keep their place after a shot is moved.

## Rights: what is known and what is not

- Kie's [terms](https://kie.ai/terms-of-use) speak about files a user uploads. They do not say who owns the generated files or whether they may be sold. The model pages carry the words "Commercial use" without explaining them.
- Suno's own terms are about accounts at Suno. No page was found that says how they apply to music made through Kie.
- AI music can also get a Content ID claim on YouTube.
- So before a public release the user should ask support@kie.ai in writing. Text to offer them:

  > I use your API to make a short film: video with Kling, voices with ElevenLabs v4, and music with ai-music-api/generate and ai-music-api/sounds. May I publish the film on YouTube with ads, and may I sell it? Who holds the rights to the generated video, voice and music? Is there a licence text I can keep?

- Until there is an answer, use generated music for the pilot only, or take music from a library with a clear licence. Library files can be added to a cue by hand; build that upload in Part D.

## Done when

- "Missed call" has its lines, one music idea and its effects (vibration, line static, doorbell, latch) as separate files in the Film tab.
- All checks pass, nothing was paid by you.
- The user has listened to the Tamil and named the voices for Meena, Amma and the phone voice.
- Tell the user which files to upload.

## Not in this step

Mixing, loudness, export (6). Cloning a real person's voice: not planned, needs that person's consent.

## Result (fill in at the end)

Stage 1 built 2026-12-30 (Parts A and B, and the voice part of E). Stage 2 built 2026-12-30 (Parts C and D, and the rest of E).

- What was built, and where it differs from this plan:
  - The three models, also in the Video Studio; the music answer is read from `data.response.data`.
  - Film tab: a voice for each person (also per outfit, and for speakers outside the cast), lines made one by one or for a scene, listen and pick, the length check, Play with the voices.
  - A voice take is kept in `scene.voices` with its `lineId`, not on the line.
  - The language is not stored in the voice: it comes from the line or the film.
  - A seen mouth has two ways only, Kling or our voice. There is no default. Talking photo and HappyWan are left out.
  - Stage 2. Lip-sync (Volcengine) on a 1080p clip of one shot with one person, never on a draft; the result is a take "1080p with our voice". Until a clip has it, its mouth moves to its own voice and Play mutes that clip.
  - Themes in the Library, a room tone per place, music cues and effects in a fold of each episode, a file of one's own for any of them, and "Suggest sound" per scene.
  - `clipSound` of a take is '' (off under our voice), 'on' or 'off'. Lip-sync is refused while the shot has a seen line that the clip says itself.
  - Play uses the volume of audio elements, not Web Audio. A cue has no `seconds` of its own: it runs from its first shot to the end of its last.
- Voices chosen, and how Tamil sounded: not tried yet.
- Default way for lines on camera, and for two people talking: none; the user chooses on each line.
- Real credits per line, music request and effect: not known, nothing was paid. Kie's price list: 11.2 per 1,000 characters, 12, about 2.5.
- Answer from Kie about rights: not asked yet.
- New `?v=` number: 25.
