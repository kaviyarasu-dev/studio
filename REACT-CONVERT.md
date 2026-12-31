# Task: port this whole app to React, in a new folder `react/`

Use multiple agents for this, including the Workflow tool: I am asking for multi-agent orchestration. Use the skills already installed where they fit (modern-web-guidance before HTML/CSS/JS work, code-review for review, run to drive the app). Do not install skills or global tools.

## I am away

I will not be at the computer until you finish. Never ask me anything: no AskUserQuestion, no plan mode, no "shall I continue". When a choice comes up, take the one closest to how the current app behaves, write it in `react/DECISIONS.md`, and go on. If something is blocked (permission, missing tool), do not repeat the same call: find another way, or write it in `react/REPORT.md` and go on with other work.

## Resume

If `react/PROGRESS.md` exists, you are continuing: read it and go on from there. Do not start over. Update it after every finished piece of work, so that a new conversation can continue from it alone.

## Hard rules

1. SOURCE is the folder that holds this file. Never change, move or delete anything in it outside `react/`. Do not edit `CLAUDE.md`. No git init, commit or push.
2. `CLAUDE.md` describes the current app; follow its behaviour rules. Its "no build step, no package.json, one global scope" parts do not apply inside `react/`.
3. Never call the real Kie or Claude, and never type or read a real API key. Only `tests/fake-kie.mjs`.
4. Port, do not redesign: same screens, texts, DOM ids, class names and CSS. No new features, no TypeScript, no UI kit, and no router or state library unless `DECISIONS.md` says why. Do not build plans marked "not built" in `plans/`.
5. It must be real React: components and state draw the UI. Not allowed: loading the old scripts as they are, a React shell around the old DOM code, or `innerHTML`/`getElementById`/`querySelector` used to draw. List every needed exception (focus, canvas, media) in `DECISIONS.md` with its reason.
6. Users' saved data must keep working: same IndexedDB names, versions and record shapes, same localStorage and sessionStorage keys, same Web Lock names, same folder layout on disk.
7. Money. The code that creates paid tasks (`runJob` in `js/13-jobs.js`, `filmPay` and everything that calls it, sheet running, agent plan steps) keeps its logic exactly: never create a task twice, record before sending. No task is created from a render or an effect, and start-up (resuming jobs) runs once, also under StrictMode.
8. The built page must work (a) opened as `file:` and (b) served under a sub-path such as `/studio/`, with the same Content-Security-Policy (no inline script, no eval). A module script does not load from `file:`; check the current Vite docs for the build settings, do not rely on memory.
9. Carry over the two LICENSE files. Look at `preview.html` and record in `DECISIONS.md` whether it belongs to the site.

## Steps

0. **Baseline.** SOURCE may still be under work by another session. If a file outside `react/` changed in the last 30 minutes, check again every 10 minutes, for up to 2 hours, then go on and note it. Write the SHA-256 of every source file to `react/BASELINE.txt`. Run the four checks from `CLAUDE.md` and record the numbers.
1. **Inventory** into `react/PARITY.md`: one row per feature and behaviour, found in the code, not from memory: every control in `index.html`, every file in `js/`, `AGENT_APP_GUIDE`, every test, keyboard shortcuts, paste and drag-and-drop, storage, network calls, toasts and confirm dialogs, phone layout. Columns: old place, new place, test, status. Then a second agent searches the code for what is missing.
2. **Design** into `react/ARCHITECTURE.md`: which old file becomes which modules and components. A second agent attacks it before code is written.
3. **Foundation**, one agent: Vite and React in `react/`, then the logic modules (model tables, engine, film helpers, storage, jobs). Port `model-check` and `film-check` into `react/tests/` and make them pass before any screen.
4. **Screens**, in parallel only where the files are separate: image studio, video studio, character sheet, film tab, story room, film pictures, agent panel, settings, backup and folder. An area is done when its tests are ported and pass.
5. **Verify** with fresh agents that wrote none of the code. Fix what they find, and repeat until a full round finds nothing.

## Tests

- Copy `tests/` to `react/tests/`. `tests/requests.json` is copied byte for byte; never run `--update`.
- Every test name in the original `browser-test.mjs` exists in the new one, with the same steps and assertions (56 names on 2026-12-31; count them again). You may change only how a test reaches the app: the harness uses app globals such as `$`, `db`, `agentState` and `MODELS`. Never remove, skip or loosen an assertion, or change an expected value.
- Prefer the DOM, IndexedDB, localStorage and the fake server's log. If a test really needs internal state, a hook compiled in only for the test build is allowed; the production build must not contain it, and must pass every test that does not need it.
- `site-check.mjs` checks classic-script load order; replace it with ESLint (`no-undef`, `react-hooks`) and the build.
- The old checks borrow packages from another project on this computer; `react/` installs its own.
- Add a test for every PARITY row that no test covers.
- Show that the checks can fail: break something on purpose, see them fail, undo it.

## Done

All of these, with the output of the commands shown in the chat:

1. Clean `npm ci` and production build with 0 errors. ESLint with 0 errors.
2. model-check, film-check and the whole browser-test (file and http) on the React build: 0 failed, nothing skipped beyond what the original skips.
3. Every `PARITY.md` row verified, none open.
4. Screenshots of old and new, computer and phone size, compared by an agent; differences fixed.
5. Data made with the old app at an address is there when the new app is opened at the same address, for images, videos, characters, films, chats and skills.
6. Code review by fresh agents: no open correctness finding and no breach of hard rules 5 and 7.
7. SOURCE still matches `BASELINE.txt`. If someone else changed it meanwhile, port those changes and repeat 1 to 6.
8. `react/REPORT.md`: what was done, the numbers, what is NOT verified (real Kie and Claude calls, a real Android phone, and anything else), and exactly which files to upload to GitHub Pages (never `node_modules`).

Do not stop before this. If a point truly cannot be met without me, write which and why in `REPORT.md`, finish everything else, and only then stop.

## Running long

- At most 3 agents at once, so that usage limits are not used up early.
- No two agents edit the same file. Only one whole browser-test run at a time.
- An agent saying "done" is not proof: run the checks yourself.
- `react/` is inside OneDrive. If locked files make npm or the build fail repeatedly, do that work in `C:\dev\react-work` and copy everything except `node_modules` and `dist` back into `react/` at the end; note it in `DECISIONS.md`.
