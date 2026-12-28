# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Kie Character Studio: a browser-only page for generating images, video and audio through the Kie.ai API, with a Claude prompt enhancer and an Agent chat panel that fills the composer, or runs a plan of generations after the user's OK. Plain HTML, CSS and JS with no build step, no `package.json` and no git here. The users' API keys are typed into the page and kept in `localStorage`. It must work in Chrome on a Windows computer and on an Android phone.

This folder is the source of the live site: https://kaviyarasu-dev.github.io/studio/

Neighbours of this folder:

- `../kie-studio-tools/` holds the checks (`v9-build/`), saved Kie model schemas (`live/`) and research notes (`notes/`).
- `../kie-studio/` is the user's save folder with real generated files. It is data, not code.
- `../kie-character-studio-v8.html` and `-v9.html` are frozen single-file ancestors. Do not edit them.

## Commands

Run it by opening `index.html`. Opened as `file:`, folder saving is switched off; serve it over `http://localhost` to work on that.

Static checks (PowerShell, from this folder):

```powershell
$T = (Resolve-Path ..\kie-studio-tools\v9-build).Path
node "$T\site-check.mjs"    # load order, duplicate names, undefined names: expect 0 problems
node "$T\validate.mjs"      # builds thousands of requests and checks them against ../kie-studio-tools/live/
```

`validate.mjs` always exits 0, so read its output. The expected problems are only `no live schema for bytedance/seedance-*`. Add `--coverage` to list schema fields the app never sends.

Browser tests use headless Chrome and a fake Kie, so they cost nothing. They write `./shots`, so run them from a scratch folder:

```powershell
node "$T\browser-test.mjs"           # every model and the main flows, opened as a file
node "$T\browser-test.mjs" --http    # the same, served as GitHub Pages would
node "$T\folder-run.mjs"             # save folder, previews, paging, delete, old-history import
node "$T\stage3-run.mjs"             # elements, voices, Gemini tool, layers, model-specific inputs
node "$T\agent-run.mjs"              # Agent panel and skills, with a fake Claude too
```

`agent-run.mjs` currently stops at the video crew check, because headless Chrome cannot play the clip recorded there. To run the checks after it, run a scratch copy (with `load.mjs` next to it) without that block.

There is no way to run a single case: each script is one long scenario with shared state. Run the script that covers your change. `browser-test.mjs` and `stage3-run.mjs` also accept a page URL (e.g. the live site).

The scripts depend on this machine: Chrome in `C:/Program Files/`, `eslint`/`espree`/`globals` borrowed from `C:/xampp/htdocs/alumni/app/node_modules`, and an absolute project path (`ROOT` in `load.mjs`).

The other scripts in `v9-build` belong to the single-file versions. In particular never run `split.mjs --force`: it deletes this folder and rebuilds it from v9.

`kie-lookup.mjs` refreshes `live/` using read-only requests. It needs the user's Kie key, so ask them to run it.

## Making and releasing a change

- Bump `?v=N` on every `<link>` and `<script>` tag in `index.html` with each change, or phones keep the old files.
- The user publishes, not Claude: they upload to the `studio` repo on branch `spped-fix` (spelled that way) and merge a pull request into `main`, which Pages serves. Say which files to upload. When asked to check the live site, first check that the merge happened.
- This `CLAUDE.md` is not part of the site and should not be uploaded.
- Do not run paid generations to test; the user ruled it out because of credit cost. Verify with the schemas and fake-Kie tests, and fix real errors the user pastes.
- Keep test and debug code out of the site files.

## Architecture

### One global scope

`js/` holds classic scripts loaded in the order of the tags in `index.html`. There are no modules or imports: every top-level name is shared, so it must be unique and must not hide a browser global. Code that runs while a file loads cannot use names from later files (function bodies can). A new file needs its own tag.

Helpers are not always where their name suggests (`esc` is in `10-image-events.js`; the result parsers `extractResultUrls` and `resultDetails` are in `14-video-studio.js` and serve both studios), so search before adding one.

### Models are data

Image models are the `MODELS` table (`02-image-models.js`), video and audio models are `VIDEO_MODELS` (`11-video-models.js`). `12-model-engine.js` turns a table entry plus the user's input into options, warnings and the request body, and the UI is drawn from the same entry. Adding or fixing a model is normally a table edit only.

- An option's `values`, `def` and `showIf` may be functions of `{ o, n }` (current option values, attached file counts). `ui: true` options are not sent; `field` renames; `int`/`num` cast.
- State keeps only what the user actually picked, per model. A choice that is not allowed right now falls back to the default and returns later.
- Video entries also declare file `slots`. `validate` blocks Generate, `finish` adjusts the input (or `input` builds all of it).
- A warning blocks Generate unless it starts with `Note:`.
- Seedance IDs are not in Kie's model list, so those entries are marked `unverified`.

The catalogs and engine must stay free of DOM, storage and app state, because `validate.mjs` evaluates them on their own. It cuts them out of the source using these markers, which must stay: `const CATEGORIES = [` up to the `2. INDEXEDDB` banner, and `const VIDEO_CATEGORIES` up to `/* ===== END MODEL ENGINE`.

### Two studios, one task pipeline

Image (`state`, files 05 and 07–10) and video (`vidState`, 14–15) have separate composers and history. `16-app.js` boots the app. Both studios generate through `runJob` in `13-jobs.js`: create the task, record it in `localStorage` as soon as it exists, poll, save the files, write history, drop the record. A reload or another tab resumes from that record.

A task is never created again after an unclear failure, because that could charge twice. Only a rate-limit (429) refusal is retried.

Kie's uploaded files expire after about a day, so pass attachments through `ensureFreshRemoteUrl`, which uploads the local copy again.

`runImageGeneration` and `runVideoGeneration` serve both the Generate buttons and the Agent's plans; they return `{ entry }` or `{ error }`. A plan's `tag` is stored as `agentStep` on the pending job and the history entry. A picture whose format or size a model refuses is converted to a copy on the way (`fitImage`, `07-image-composer.js`).

### Content Security Policy

`index.html` allows only script files from the site itself (`script-src 'self'`). Inline `<script>` tags, `onclick="…"` attributes and `eval` are blocked, so bind events in JS. A script from another host would need the policy changed.

### The Agent panel

A chat that calls the Claude API straight from the browser. The user picks the model and effort, once for the chat and once (in Settings) for Enhance and Check crew: `CLAUDE_MODELS`, `CLAUDE_EFFORTS` and `claudeChoice` in `05-state-ui.js`. Files:

- `17-agent-guide.js`: `AGENT_GUIDE` (which model for which job) and `AGENT_APP_GUIDE` (how the app works).
- `17b-agent-skill-library.js`: the ready-made skills.
- `18-agent-tools.js`: the tools, the system prompt, and what the agent can read (composer, warnings, history).
- `18b-agent-skills.js`, `18c-agent-skills-ui.js`: the skill library, SKILL.md/.zip files and the "/" menu.
- `18d-agent-setup.js`: checks a proposed setup or plan, and applies and undoes it on the composer.
- `18e-agent-run.js`: the plan card and the running of its steps.
- `19-agent-chat.js`: chats, memory, the request and the panel. Styles are in `css/agent.css`.

Rules that are easy to break:

- **A new or changed app feature needs a line in `AGENT_APP_GUIDE`**, or the agent does not know about it.
- The agent never starts a generation by itself. It proposes a setup (the user presses Apply, then Generate) or a plan, whose steps run only after the user presses its button. It cannot delete or clear anything, or touch API keys, backup or folder settings.
- A setup is checked in code before its card is shown (required fields, composer warnings, file type and size), and problems go back to the agent to fix, so the user does not meet them at Generate. A new composer field goes into the tool schema (`18`) and into the check, Apply and Undo (`18d`).
- A plan step must never pay twice: one whose result is in history is done, one whose task is pending is collected, and a failed one runs again only when the user presses the button.
- Skills are text only; nothing in them is run. A skill the agent writes is saved only when the user presses Save.
- Keep the order and text of `AGENT_TOOLS` the same between requests (prompt cache and thinking blocks).
- The system prompt is written once when a chat starts, so guide and memory changes reach new chats only.
- Prompt writing rules are shared with Enhance (`promptRulesForAgent` in `06-enhance-rules.js`).
- The user allowed the agent to read composer warnings and both histories. It does not look at generated results to judge them (the user said no); `check_video`, one video at a time, is the only exception.

### Storage

- The IndexedDB `kie_character_studio_v2` is shared with the older single-file studios when opened as a file. Do not bump its version or change record shapes incompatibly.
- A `blobs` record holds either the bytes (`blob`) or a `path` inside the user's chosen folder. Read through `getBlobRecord` / `getBlobObjectUrl` and write through `saveBlob`, never `rec.blob` directly.
- The folder handle lives in a second database, `kie_studio_folder`.
- Storage access can throw (a page opened from a phone's file manager), so reads are wrapped.
- The Agent has its own databases: `kie_studio_agent` (chats, files, memory) and `kie_studio_skills`. Full Backup carries skills, but not chats or memory.
