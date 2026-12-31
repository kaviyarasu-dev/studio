# EGM-Lite checklist: step 6, stage 2 (edit package)

> **BLUF:** The rest of the plan: long sound files for CapCut, a ZIP where there is no save folder, the whole
> film in one press, a long episode in parts, and a warning when the pictures changed since a take. The user
> said "stage 2 implement panu" and will test in an editor only when all plans are done.

Baseline for review: `stage2-before` in the scratchpad of this session (`?v=27`).

---

## Changes

- [x] [js/04-zip.js](js/04-zip.js): a ZIP entry may be a Blob with its checksum made in pieces.
- [x] [js/20-film-data.js](js/20-film-data.js), [js/24-film-takes.js](js/24-film-takes.js): a take remembers its pictures; a WAV header of its own.
- [x] [js/30-film-package.js](js/30-film-package.js): parts, gain points, long sound files, the folder and the ZIP as two places to write, the whole film, README.
- [x] Agent guide, [CLAUDE.md](CLAUDE.md), plan Result, `?v=28`.
- [x] Tests: helpers in [tests/film-check.mjs](tests/film-check.mjs), `film-package-zip` and `film-package-whole` in [tests/browser-test.mjs](tests/browser-test.mjs); safeguards broken on purpose.

## Fixes after the check of stage 2 (baseline `fix2-before`, `?v=28`)

- [x] "What is new" of parts compared the wrong thing; a ZIP that was never given was remembered.
- [x] Whole film: a button on the list of episodes; also from an episode without shots; an episode without shots is said.
- [x] CapCut steps: gaps, pieces of one file. A failing CapCut or text file is named. A part lists its own warnings. `film_….txt` is not written over.
- [x] A test for each, each tried against the broken code; `?v=29`.

## Not built, and why

- A check of free disk space: a browser cannot read how much is free on the chosen folder's disk.
- Subtitles in a second language: the app holds no translation of a line.

## Not checked by this work

- [⏳ ACK] Resolve, Premiere or CapCut opening the files: the user will try after all plans are done.
- [⏳ ACK] A ZIP and long sound files on a real phone; only headless Chrome on this computer.

---

### 🔍 Assumption Lifecycle Legend:

- `[⚠️ UNVERIFIED]`: Siloed external contract. Requires indisputable evidence to verify.
- `[⏳ ACK]`: Acknowledged assumption. Factual evidence unavailable; risk accepted and opaque-box empirical test strictly scheduled.
