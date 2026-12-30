# Step 3b: Story room, from an idea to a script

**Surukkam (user-ku):** Ippo varaikkum app-ku ready script thevai. Idhula oru chinna idea-la irundhu full script varaikkum app udhavum: idea → characters-ku enna venum, enna bayam → kadhai-oda mukkiya idangal → scenes → dialogue. Ovvoru padilayum Claude 3 vazhi sollum, **neenga** dhaan select panni maathuveenga. "Viewers manasula ippo enna kelvi irukku" nu oru list irukkum: endha kelvi open, eppo badhil, edhu marandhu pochu nu app kaattum. Reel, series, 45 min, movie ellathukkum orey vazhi, alavu mattum maarum. Kadaisila script neradiya step 3 scenes-a maarum.

Written 2026-12-29. Needs step 3, parts A to C. Can be done before or after step 4. Free except for Claude's cost.

## For Claude: rules for this conversation

- Reply in Tanglish, in simple words. Ask first, then code.
- Read `CLAUDE.md`, then `plans/step-3-film-project.md` with its "Result" part. Where the code differs from the plan, follow the code.
- No `git init`, no commits, no extras. No real Claude calls by you; test with the fake Claude.
- Raise `?v=` on every tag. Prefix new names with `film`.
- The writer is the user. Claude proposes and questions; nothing it writes enters the story until the user presses "Use this", and every text stays editable.

### Decisions the user already made

- The app must help with **any** film: a 30 s reel, one story over several reels, a 45-minute anime, a full movie. The story must be complete at the end.
- The aim is a film that holds the viewer every second. No tool can promise that. What the tool can do is show where nothing is being asked, and make changes cheap while they are still words.

### Ask these first

1. Which Claude model writes? The film bar has its own choice (`claudeChoice('film')`, step 3). Recommend Opus 5.6 at high effort for this step and the user's normal choice for the rest. See "Cost".
2. In which language does the user want to read the story while working: Tamil, Tanglish or English? Dialogue is always in the film's language.
3. One story to try it with: "Missed call" grown to three episodes, or an idea of their own? Recommend their own.

## How it is stored

`film.story`, in the film record of step 3:

```js
story = {
  start: 'idea' | 'script' | 'book' | 'next',
  idea: '', size: 'reel' | 'reels' | 'short' | 'episode' | 'feature', targetSeconds: 0, episodes: 1,
  promise: '',                 // what the viewer comes for, one sentence: "Who is calling from a dead woman's phone?"
  premise: { who, wants, against, stake, ending },
  people: [{ castId, want, need, fear, secret, wrongBelief, change, speech }],
  beats: [{ id, episodeId, name, text, tension }],
  ledger: [{ id, kind: 'question' | 'setup' | 'secret', text, opens: sceneId, reminders: [sceneId], closes: sceneId, knows: 'viewer' | 'character' | 'both' }],
  versions: [{ at, note, data }]            // the last 10, for going back
}
```

- `speech` is how this person talks: region, age, words they use, words they never use. It keeps two characters from sounding alike.
- Scenes made here are the scenes of step 3 (`episode.scenes`). There is no second list. Each scene gets `text` (its script pages) and `tension` (0 to 10, before there are shots).
- `versions` hold text only. Making one is automatic before every "Use this".

## Parts

### Part A: four ways in

| Start | What the user gives | What happens |
|---|---|---|
| Idea | one or two sentences | Part B from the top |
| Script | a ready script | step 3 reads it; then "Read the story out of it" fills premise, people, beats and ledger, so the checks of Part D work |
| Book, short story, real event | text | the same as Idea, but Claude lists what to keep, join and drop first |
| Next episode | nothing | uses the film's people, places and open questions |

For a book or a real person's life, show one line: "You need the rights to someone else's story, and the consent of a real person." Do not block.

### Part B: from idea to scenes, one level at a time

Every level: Claude asks at most three short questions (the user may skip them), then gives **three clearly different proposals**; the user picks one, mixes or writes their own; "Use this". A change on a higher level marks the lower ones "written for the older version" and changes nothing by itself.

1. **Promise and premise.** `promise`, and who wants what against whom, what they lose, how it ends. Decide the ending here. A story that goes over several reels or 45 minutes and has no ending yet is the usual reason it is never finished.
2. **People.** For each: what they want, what they need, their fear, their secret, the wrong thing they believe, how they change, how they speak. At most two leads for a reel and four for a short film: every extra face is one more to keep the same in every shot.
3. **Beats**, by length. These are starting shapes from common screenwriting practice, to be bent, not laws:

| Size | Shape |
|---|---|
| Reel, 30 to 90 s | A question in the first two seconds, one turn, one answer that opens something new. One place, one or two people |
| Reels, one story | Each: goes on from the last picture without a recap, one step forward, one answer, stops on an open question. The whole: beginning in part 1, a turn that changes everything in the middle, the promise answered in the last |
| Short, 3 to 15 min | Normal day, disturbance, it gets worse twice, the choice, the price |
| Episode, 20 to 45 min | Opening hook, then four to five blocks that each end on a turn; a second, smaller story that touches the main one; a last picture that asks for the next episode |
| Feature, 80 to 120 min | Three acts with the big turn in the middle; lowest point about three quarters in; two or three threads. Sequences of 8 to 15 minutes, each a small film with its own question |

4. **Scenes.** From the beats: place, time, who, what each wants here, what is different at the end (`turn`), what the viewer learns, `tension`. A scene where nothing changes is joined to its neighbour or dropped. For a long film in parts of 15 scenes, as in step 3, call 1b.
   - Show next to the list what it needs: "14 places, 9 people, 6 outfits". Fewer places used more often look better and cost less, because each place and outfit has to be made and kept the same. "Join places" asks Claude which scenes can move into a place that exists.
5. **Script pages, one scene per call.** Sent: promise, premise, people in this scene with `speech`, the beat, the scene, the last page of the scene before, open lines of the ledger, the summary of the next scene. Answer: `{ text, ledger_changes }`. Normal script form: heading, action, name, line. Stop and go on at any scene.

System prompt for the pages:

> You write one scene of a film with its author. Come in late and leave early. Each person wants something in this scene, and they do not both get it. Show it in what people do; a line that explains a feeling or repeats what we see is cut. People do not say what they mean when it costs them something. Lines are short and sound spoken aloud: for Tamil write everyday spoken Tamil of the person's region and age, not book Tamil. Each person keeps to the way of speaking given for them. Let silence and looks do the work where they can. Write only what a camera and a microphone can record. Keep the facts of the earlier scenes. End on something that makes the next scene necessary. Do not add people or places that are not in the list; if the scene needs one, say so in a note.

**Then on to shots.** Scenes with `text` skip calls 1a and 1b of step 3 and go straight to call 2. The text is also joined into `episode.script.text`, so export and step 3 see one script. When pages change after shots exist, mark those shots "the scene has changed" and offer call 2 again for that scene only.

### Part C: the ledger, or what is in the viewer's head

A table under the story, and a row of bars above the tension map: one bar per question, from the scene that opens it to the one that answers it.

- **Question**: the viewer wants to know. **Setup**: a thing shown now because it matters later (the second phone in the drawer). **Secret**: someone knows and someone does not; `knows` says who. When the viewer knows and the character does not, we fear for them; when nobody knows, we are curious. Good scenes switch between the two.
- Claude proposes entries with the pages (`ledger_changes`); the user keeps or removes them.

Counted by the app, free, as advice:

| Hint | When |
|---|---|
| Nothing is being asked | a scene in which no question is open, or none is opened, reminded or closed |
| Never answered | open at the end of the film. For a series at the end of an episode this is wanted: at least one must be open |
| Answer before the question | `closes` comes before `opens` |
| Forgotten | no scene touches it for more than a quarter of the film |
| Never used | a setup without a `closes` |
| Everything answered at once | a scene closes the last open question and is not the end |
| No breath, no climb | the same rules as for shots in step 3, on the scenes' `tension` |
| Over length | the scenes' times add up to more than `targetSeconds` + 10% |

Time before there are shots: the usual rule of thumb is one script page to a minute, and it fits badly for quiet scenes. Use spoken characters ÷ 15 per second, as in step 3, plus a number the user can set per scene, and say "rough" beside the total. Once shots exist, use their seconds.

### Part D: does it hold?

1. **Check the whole story**, on a press. Sent: promise, premise, people, all scene summaries with turn and tension, the ledger. Not the pages. Answer: `{ problems: [{ scene, kind, problem, suggestion }] }`, at most ten, worst first, with kinds: sagging, too_easy (a problem solves itself or by chance), unclear_want, repeated (two scenes do the same), unearned (a reveal without a setup), logic, voice (two people sound alike), ending. The user ticks and edits; "Fix the ticked" returns the changed scenes only.
2. **Cold reader**, on a press. A second call that gets **only the script pages**, not the notes: retell the story in five sentences, say what you expected at the end of each scene and where you would have stopped watching. Where the retelling differs from `premise`, the pages do not say what the author thinks they say. This is the most useful check of the step.
3. **Read it aloud.** A button that shows the pages large, one scene at a time, with a stopwatch; the user reads the lines and the app offers the measured seconds as the scene's time. Free, and it finds stiff Tamil faster than any model. When step 5 exists, the lines can be played with the chosen voices.
4. Claude can judge neither whether Tamil sounds real nor whether a scene is tense to a real audience. Say so beside the results. Before shots are made for anything longer than a reel, ask the user to let two people read it and tell it back.

### Part E: screen, agent, tests

- A third place in the Film tab beside Library and Episodes: **Story**. Levels as steps down the page, each closed to one line once it is decided. Phone: one column.
- New file `js/23-film-story.js` (calls and screen); helpers for the ledger and the hints go between the markers of `js/20-film-data.js`.
- `AGENT_APP_GUIDE`: the Story part, the four ways in, the ledger. `get_studio_state` gets promise, premise and open questions, so the user can talk the story over in the Agent panel; the agent changes nothing.

## Cost

Calculated from the rates in `js/05-state-ui.js`, not measured: about 8,000 tokens in and 4,000 out per scene gives $0.11 with Opus 5.6 and $0.06 with Sonnet 5.6. A 45-minute film with 45 scenes, written once: about $5 or $2.50; with rewrites perhaps three times that. Compared with the video credits of the same film this is small, so do not save here. Show the real cost with `onUsage`, added to `film.claudeCost`.

## Tests

`node tests/site-check.mjs`, `node tests/model-check.mjs`, `node tests/browser-test.mjs`, as in step 3.

- Node, helpers: every ledger hint with one story that has the fault and one that does not; a series episode that ends open is fine, a single film is not; deleting or moving a scene keeps the ledger right (an entry whose scene is gone says so).
- Browser `film-story`: idea to two scenes with the fake Claude; reload in the middle; nothing changes before "Use this"; going back to an older version; a reply cut off in scene 2 keeps scene 1; pages go to call 2 without calls 1a and 1b.
- An older film without `story` opens. A film started from a ready script opens Story empty and stays usable.
- Break three things on purpose in a scratch copy (`SITE=<folder>`).

## Done when

- The user has taken an idea of their own to a script with an ending they know, and the cold reader's retelling matches what they meant.
- The scenes went on to shots without pasting anything.
- All checks pass, with no real Claude call made by you.
- Tell the user which files to upload.

## Not in this step

Shots, pictures and video. Copying the style of a named living writer or director. Checking a script against existing films for likeness: neither Claude nor the app can clear that; the user decides before a release.

## Result (fill in at the end)

- What was built (2026-12-30): stage 1 was parts A and B, the ledger as data and a plain list, and the screen, agent and tests for them (a new tab "Story", `js/23-film-story.js`). Stage 2 was parts C and D and seven gaps found in A and B.
- Where it differs from this plan:
  - The bars stand in the Story tab (one column for each scene) and above the tension map.
  - "At most two leads" counts the people ticked "A lead".
  - With a book or event, one press of "Give 3 ideas" sorts it first and then proposes.
  - In the hints a question or a secret is what is "asked"; a setup is not. A scene is judged once it or a later one has its text, and what is open at the end once all scenes have theirs.
  - "+ Line" adds a ledger line by hand. A measured reading time replaces the rough time of a scene.
  - "Two people read it" is asked once for a film, before its first shots.
  - An episode or a movie gets one scene list, written 15 at a time, not three proposals.
  - Pages are proposals until "Use this" (or "Use all"); the shots of step 3 are written as before.
  - A select "Read the story in" (English, Tanglish, Tamil), default English.
  - One field, person, beat or scene can be taken from a proposal into the draft.
  - "It still fits" clears the older-version mark without a call. "Ask me first" is its own button.
  - A single film's tab "Story" of step 3 is now called "Scenes and shots".
- Model and effort used for writing, and the real cost per scene: the choice of the film bar. No real call was made, so the cost is not measured.
- What the cold reader got wrong about the story, and what was changed: not yet; the user has to try it on a story.
- How the Tamil lines sounded read aloud: not yet.
- New `?v=` number: 18.
- Open points: nothing was tried with the real Claude or on a real phone.
