# egm-lite checklist: step 6b

Spec: [step-6b-film-pictures.md](step-6b-film-pictures.md). Stage 1 approved ("okay do it"); the review
fixes and stage 2 approved ("idha fix panitu stage 2 start paniru").
Baselines (no git here): copies of `js/`, `css/`, `tests/` and `index.html` in the session's scratchpad,
`baseline-6b` (before stage 1) and `baseline-6b2` (after stage 1, before the fixes).
Delete this file when both stages are accepted.

## Stage 1

- [x] Build: tick list, film rows in "Many", the way back, tests (`?v=30`)
- [x] Review by a fresh reviewer: 5 findings, all accepted
- [x] A person's row holds no copy of the notes (it wrote old looks back over the character)
- [x] The film is saved before the list is made
- [x] A name is not used twice in a tick list (a person keeps theirs)
- [x] An emptied film list is an ordinary list again
- [x] Test: picture arriving while the film is closed or unwritable, and after its card is gone

## Stage 2: start frames (`?v=31`)

- [x] `20-film-data.js`: jobs of one scene (who can be made, why not, references, text); the shot as a target
- [x] `31-film-pictures.js`: the tick list for a scene, "Make this frame", the way to `shot.startFrame`
- [x] `22-film-ui.js`: "Start frames" on a scene, "Make this frame" on a shot, thumbnails redrawn
- [x] `05`, `07`, `10-image-events`, `index.html`: the line "Goes to: shot …", cleared by ×, a change of
      mode, "Clear composer", "Reuse settings"; the end frame carries no mark
- [x] `15b`: the line is kept in the draft. `18d`: Apply clears it, Undo brings it back
- [x] `10c`: a list of frames holds people: people's style words, no pose ticks
- [x] `17-agent-guide.js`, `?v=31` (no new style was needed)
- [x] Tests in `film-check.mjs` and `browser-test.mjs`; all four checks pass
- [x] Diff review by a fresh reviewer: 3 findings, all accepted and fixed (a waiting list took the frame's composer; a
      filled agent step took the frame; a frame the list has too was not asked about)
- [x] `07-image-composer.js`: the character picker of Scene Frames showed each one twice after two quick drawings

## Deferred

- Real pictures from Kie: the user tries both stages on their computer.
- `CLAUDE.md`: not edited; the user is asked first.

## Assumptions

- `[plan]` "has no picture" = the saved character, outfit, view or thing has none at all.
- `[mine]` Places and things get the photo or anime style without the words about skin and body.
- `[mine]` "Send" also empties the custom ID, extra JSON and end-frame text, and asks first.
- `[mine]` A start frame replaces the one the shot had; the old picture stays in Image history.
- `[mine]` The text of a frame also names the place when no picture of it goes along, and asks for the
  people, clothes, room and things of the reference pictures.
- `[mine]` A shot with nothing written about its first picture cannot be ticked.
