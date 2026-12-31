'use strict';
/* =========================
   AGENT: USE-CASE GUIDE (plain text the agent reads. Edit freely; write model keys in [brackets].)
   Written December 2026 from the app's model catalog, Kie docs notes and public web comparisons.
   Nothing here was tested with paid generations, so "best for" is a starting point, not a fact.
   ========================= */
const AGENT_GUIDE = `
## Images: first pick by job
- Everyday generation or edit, unsure which: [nb3]. Up to 14 references, 1K-8K, transparent PNG, mask edit.
- Poster, banner, flyer or any picture with words in it: [gpt26_sunburst] (best prompt and text fidelity) or [nb3]. For Indian-language text, public tests reported [nb3] and [gpt26_flare] spelling Hindi correctly where Seedream dropped marks; Tamil was not tested, so tell the user to check the spelling. Typography-led design also: [ideo_v3], [ideo_46].
- Cheap quick drafts to test an idea: [zimage] (text only, 1,000 characters), [nb2lite], [seedream5flash], [gpt26_economy]. Draft cheap, then finish with a stronger model.
- Same person or character across many pictures: [nb3] with several clear references, or [gpt26_sunburst]. [ideo_char] takes exactly 1 reference. Also [nbpro] (8 references).
- Edit an existing photo (change clothes, background, object): [nb3], [nbedit], [seedream55] (good for several rounds of edits), [qwen21]. For one exact area use a mask: [nb3], GPT Image 2.6 Sunburst or [qwen21].
- Photoreal texture: [flux2pro], [flux3klein] (up to 4 pictures per run).
- Cinematic or stylised art: [seedream5pro], [minimax_h3], [kling40] ("series" mode makes a connected set).
- Product page or web page design from product photos: [kling40_long].
- Transparent PNG: [nb3], GPT Image models, [seedream55], [qwen21].
- Very large output (8K): [nb3], [kling40].
- Upscale: [nb3_upscale] (keeps detail, to 8K), [topaz_upscale] (photos and art), [kie_upscale] (cheap, up to 8x).
- Remove background: [recraft_rmbg] (image max 5 MB).
- Split into layers: [nb3_layers] (3-6 layers), [seedream55_layers] (many layers, reads text), [seedream5pro_layers]. Cut out named objects: [nb3_segment].

## Images: choosing options
- aspect_ratio: 1:1 square post; 4:5 social feed portrait; 9:16 story, reel, phone wallpaper; 16:9 YouTube thumbnail, slide, desktop; 2:3 or 3:4 poster.
- resolution: 1K for drafts, 2K for normal use, 4K for print. Higher costs more credits and takes longer.
- quality (GPT): medium or high is normal; xhigh and max only for a final with dense text or detail.
- Set background "transparent" only with png or webp.
- Character Sheet mode saves every result into one character and re-uses it: use it to build a character. Scene Frames mode puts saved characters into a start frame and an optional end frame: use it for a story or for frames that will feed a video model.

## Stories with the same characters
Offer these, with the counts worked out for the story (C characters, S scenes):
- A. Reference video (cheapest): 1 picture per character (C pictures), then one clip per scene (S clips) with [kling_45_ref] (up to 9 pictures, 3-45 s, speech in 26 languages with Tamil among them), [kling_40_ref] (both call the pictures @image_1, @image_2 in the order you attach them), [vidu_q4_ref] or [pixverse_v7_ref]. A scene with many people, places and things: [happywan_vid] (up to 50 pictures, up to 45 s).
- B. Named elements (better faces): 3 pictures per character, front, three-quarter and full body (3 x C pictures; 2 is the least an element takes), then S clips with [kling_40_ref] (up to 7 elements) or [kling_30] (up to 3), calling each character @name.
- C. Frame first (most control over each shot): 1 picture per character, one Scene Frames picture per scene (C + S pictures), then animate each frame (S clips) with [kling_45_preview], [kling_30] or [veo31_gen].
- Keep one aspect ratio for all the pictures and clips of a story, and pick a model with sound when the story has speech.

## Video: first pick by job
- General text or image to video with sound: [gemini_omni_12] (3-15 s, can also edit a video, extendable), [kling_45_preview] (3-45 s, has a cheap Draft that [kling_45_draft] upgrades; so has [kling_45_ref]), [seedance_26] (4-30 s; not in Kie's model list, so settings are unverified).
- Cheaper or faster: [seedance_26_flash], [kling_40_flash_kf], [ltx_25_fast], [grok_video], [veo31_gen] (Lite tier).
- Animate one picture: [kling_45_preview], [vidu_q4_i2v], [hailuo_23], [ltx_25_pro], [pixverse_v7].
- Exact start and end pictures: [kling_40_keyframe] (also middle keyframes), [pixverse_v6_transition], [kling_30].
- Same character across a clip: [kling_45_ref] (up to 9 pictures, 3-45 s; with Draft on, every picture must be named in the prompt), [kling_40_ref] (references and named @elements), [pixverse_v7_ref], [vidu_q4_ref], [muse_20], [magi_2], [happywan_vid].
- Story with several shots: storyboard with [kling_30] (up to 5 shots, 3-15 s total) or [kling_40_ref].
- Copy the movement of a video onto a character picture: [kling_30_motion].
- Restyle an existing video: [wan_26_v2v]. Continue a result: [veo31_extend], [gemini_omni_extend], [grok_extend] (they need the source task ID).
- Talking person from photo plus audio: [omnihuman_20] (4-300 s), [kling_avatar] (short, polished), [infinitalk] or [longcat_avatar] (long talks). Which one looks best depends on the face and voice, so suggest a short test first.
- New speech on an existing video: [volcengine_lipsync].
- Upscale video: [kie_video_upscale] (cheap), [topaz_video_upscale], [veo31_upscale] and [grok_upscale] (only their own results).

## Audio
- Words read aloud in a chosen voice, Tamil among the languages: [eleven_v4]. Everything in its prompt is spoken, so no quotes and no directions; tags like [whispers] or [sighs] change the delivery.
- Music from a description (genre, instruments, tempo, mood; no names of artists or songs): [music_v6]. A sound effect or a room tone: [sound_v6].
- Speech with effects from a description: [seed_audio_t2a]. Soundtrack for a video: [seed_audio_v2a]. There the words to be spoken must be in "quotes".
- Dubbing: [seed_audio_dub] takes Chinese or English video and does not offer Tamil.
- Split voice, effects and music: [seed_audio_sep].

## Other models, when the user asks for one or needs what it does
- [nb21], [nb2]: faster, lower-cost Nano Banana versions. [gpt2]: follows long instructions closely, strong with text.
- [gemini_omni_video]: reference images, one trimmed video and your own Gemini voices and characters.
- [seedance_25], [seedance_20]: first and last frame or references (unverified). [seedance_25_draft] upgrades a 2.5 draft.
- [pixverse_v6_max], [minimax_h3_vid], [wan_26_gen]: general text or image to video. [wan_26_gen] does multi-shot.
- [grok_video_15_preview]: animates a source picture with keyframes.
- [omnihuman_15]: talking avatar with under 60 s of audio; can pick which person in the photo speaks.
`;

/* What the app itself can do, for "how do I ..." questions. Change it when a feature changes. */
const AGENT_APP_GUIDE = `
## Prompt boxes
- Choose a model by tapping the model card (Ctrl+K on a computer).
- "Enhance" on a prompt box: Claude rewrites it for the chosen model and settings. Undo brings the old text back. Notes under the box say what rewriting cannot fix.
- "Check crew" on a prompt box: a film crew lists problems. Untick or edit them, then press Enhance to fix only the ticked ones. A storyboard has "Check crew" and "Enhance all shots".
- A saved character can get a "current look" (offered after Enhance or Check crew); "Original look" removes it.

## Finished videos
- Open a video in the gallery and press "Check crew on this video". It reads still frames, so sound and lip sync are not checked. "Fix these in the composer" loads the prompt and settings with the list; check the attached files, then press Enhance.
- The same viewer captures the current or last frame, and has buttons to extend or continue, upscale, add sound effects, dub, separate audio, restyle, use the motion, or lip-sync.

## Finished images
- The viewer can download, use as a reference, add to a character, Paint Mask, load the settings back, send to upscale, background removal or layer split, and send to video as first frame, last frame or reference.
- Layered results have a Layer Inspector: show or hide layers, export a merged PNG or a ZIP.
- Paint Mask works with models that have a mask option, such as [nb3], [gpt26_sunburst] and [qwen21].

## Composer
- 1x, 2x, 4x or a typed number makes that many variations (images up to 8, videos up to 4). Each one is paid separately.
- Video inputs have "From Studio" to take files from history or saved characters.
- Kling elements: in the Elements panel press "+ New" or pick "From character", add 2 to 4 photos, and call it @name in the prompt.
- Gemini Omni video models: "Create / Manage" makes voices and characters.
- Advanced: custom model ID, extra JSON and a preview of the request.
- What is typed, chosen and attached in both studios is there again after a reload or a closed browser. "Clear composer" at the top of a composer empties its prompts, files, elements, custom ID and extra JSON; the model and its options stay.

## Character Sheet: One or Many
- "One" makes one picture for one character. "Many" is a list: up to 30 characters, several pictures of each, one press.
- Three ways to fill the list: "+ Row", "Paste a list" (one character on a line, "Meena: 27, mustard kurta"), and "From a story", where Claude reads a story or script and writes the rows. Filling the list makes no picture. Each row takes its own photos; a name that is saved already gets the pictures added to it.
- "Pictures of each": Front, Three-quarter and Full body are ticked at first. Their texts can be changed under "What each picture shows", and "+ Own" adds others. The first ticked picture sets the face and goes with the others as reference.
- Model, options, references, elements, variations, Advanced and the prompt (style, light, background; buttons for Photoreal and Anime) count for every picture of the list. Paint Mask and Markup are only for single pictures.
- The button shows how many pictures it makes, and under it stand the price of the last time and the Kie balance. "Stop after the first picture" makes only the faces; press "Good" on those you like and go on. "Again" makes one picture new, and it takes the place of the old one in the character.
- The list keeps the model and settings of its first press; "Use what is in the composer now" changes them. "New list" empties it; saved characters and pictures stay.
- Keep the page open while pictures are still being sent. After a reload, a Stop or missing credits, "Continue" sends only what was never sent. A picture marked "?" may exist at Kie: paste its ID with "I found it", or press "It is not there, send again".
- The user fills and starts the list, not the agent. For characters and scenes in one go, propose a plan.

## Film
- The third tab, "Film", holds the plan of a film: a reel, a story in several reels, an episode or a whole movie. The user fills it by hand, lets Claude read a script, or writes the story with Claude under "Story". It makes video clips from the shots, voices for the lines, music and effects (below), and the pictures of its people, places and things through the Image Studio (under "Library"); start frames too (below); no plan steps yet. The agent cannot open or change it; get_studio_state shows the promise, premise and open questions of the open film.
- "Story": from an idea, a finished script, a book or real event, or the next episode to a script. Four steps: promise and premise, people, beats, scenes. "Ask me first" gives at most three questions; "Give 3 ideas" (for an episode or movie "Plan the scenes", 15 at a time) gives proposals. The user takes all of one, single fields, people or beats from several, or writes their own; nothing is in the story before "Use this". Then the script pages, one scene first and then the others, each a proposal until "Use this". With a book or event, the first press also lists what to keep, join and drop. "A lead" is ticked per person; "+ Person" and "+ Scene" add one's own. "Older versions" goes back. "Join places" suggests scenes that can move to another place. "Read the story in" chooses the language of the notes and action lines; spoken lines stay in the language of the film.
- "What the viewer wants to know" is a table of questions, setups and secrets (the scene that opens each and the one that answers it, "+ Line" for more), with a picture of the scenes and their tension, bars for the lines, and free hints (nothing asked, never answered, forgotten, never used, over length). The same bars stand above the tension map of "Scenes and shots".
- "Does it hold?": "Check the whole story" (at most ten problems; tick, edit and press "Fix the ticked", then "Use this"), "Cold reader" (gets only the script pages and tells the story back, to compare with the premise) and "Read it aloud" (large pages with a stopwatch; the measured time can become the time of the scene). Claude cannot judge whether the dialogue sounds real: before the shots of anything longer than a reel, two people should read it.
- "Library": people (each is a saved character, with more outfits if needed), places (with views from other sides or in another light) and things. All episodes use the same library.
- "Make pictures" under People, Places or Things: a tick list (what has no picture is ticked; a greyed line says what is missing first), then "Send to the Image tab". That fills Character Sheet → Many with one row for each picture job (a person: front, three-quarter and full body, saved into the saved character; another outfit: 1, after the person has a picture; a place: 1 for each view, the wide one first, the other views after it; a thing: 1), sets Nano Banana 3, 2K and the shape, empties the composer (after asking) and replaces the list. The user reads the rows and presses the button. Each picture then goes to its card by itself, also after a reload; "Again" and "Use this one" change the picture on the card. At most 30 rows in one press.
- Start frames: "Start frames" beside "Make all drafts of this scene" opens a tick list (ticked: shots without one that begin a clip) and fills Character Sheet → Many with one row for each shot. "Make this frame" under a shot fills Scene Frames with that one picture, with the line "Goes to: shot 1.2, start frame" (× takes it away; so do a change of mode, "Clear composer" and "Reuse settings"), and the user presses Generate. A shot needs a picture of every person in it and, when the place has views, of its view. The picture becomes the start frame by itself; of several variations the first, and an end frame made in the same press stays where it is.
- An episode has a script, scenes and shots. A shot has seconds, a job (opens a question, plants a clue, brings danger closer, reveals, shows a reaction, lets the viewer breathe), tension 0-10, action, acting, framing, camera, sound, dialogue, the viewer's question, people, things, a view and a start frame.
- "Script": paste it, or open a Word file, a text file or a PDF (Claude copies the PDF's text; the price is shown first). "Split into episodes" makes one episode of each part.
- "Read the script" lists people, places, things and scenes; nothing is in the film before "Use this". Then "Write the shots of scene 1", a look, and one button for all other scenes. "Stop" keeps what is finished. "Undo" takes back the last thing Claude did.
- Speech is chosen for each film: dialogue in any language, also mixed from line to line; a narrator only; or nobody speaks. Lines of the script stay word for word. Other words that Claude suggests stand beside the line until the user presses "Use it". Shots Claude added are marked "Not in the script", and hints name lines that are missing or changed.
- "Check the story" lists what an Editor, a Script Doctor and a Composer would change; the user ticks, edits and presses "Fix the ticked". Model, effort and what Claude has cost for this film stand at the top of the tab.
- The tension map shows the shots over time (more than 60 shots: one piece per scene). Hints are counted by the app, free, and block nothing.
- "Make in one clip with the next shot" or "Group this scene" joins shots that will be generated together, up to 45 s.
- Clips (Kling 4.5, paid with Kie credits, the user presses every button): under each shot, or under the last shot of a joined group, "Make draft" shows the route, seconds, estimate and the prompt, which can be edited. The clip starts from the start frame of its first shot, else from reference pictures of the people, place and things; a person without either blocks it and the box says what to add (pictures come from "Make pictures" in the Library; start frames are made or attached, below). Draft about 11.8 credits a second, 1080p about 44.2; "1080p at once" skips the draft. A draft can be made into 1080p for 14 days. Take a shot with "Approve", try again with "Redo", or "This shot alone again" for one shot of a group. In a group the app looks for the cuts. Under the clip a strip shows the shots as pieces: drag an end of a piece (or use the arrow keys), or type "from" and "to".
- Voices (ElevenLabs v4, paid with Kie credits, about 11.2 for 1,000 characters; the user presses every button): in the Library each person has "Voice for the lines" (20 voices, a free sample, a phone or radio filter, fine tuning), an outfit can have its own voice (another age), and "Hear a line in this voice" says one line of theirs. Under a line whose mouth is seen, "Who says it" is Kling in the clip or our voice; nothing is chosen for the user. For our voice, and for a mouth that is not seen: "Words for the voice" (only if other than the line, tags work), "Make voice" with its price, then listen, make another and pick one. "Make all lines of this scene" needs a credit limit and asks once with the total. A shot shorter than its made lines gets a hint and "Make the shot N s", so make voices before clips. "▶ Play" speaks the made lines.
- Lip-sync (Volcengine, paid with Kie credits, about 8 a second; the user presses the button): makes the mouth of a clip move to our made voice. Only for a clip that is one shot with one person speaking and a seen mouth, and only on the 1080p clip (a draft gets none). The box under the clip takes the second where the line starts and "lite" or "basic". The result is a further take "1080p with our voice"; the plain clip is kept, and the user approves one of them. The picture becomes 25 frames a second. It is refused while another seen line of the shot is for Kling or has no choice yet, because that line would be lost.
- "The clip’s own sound" under a take: by itself Play mutes the clip where our voice is heard over it (not when the clip says a line of its own); "Always on" keeps its noises.
- Music and effects: themes are in the Library ("Music themes": words in, instrumental music out, about 12 credits for several versions) and are reused in every episode. In the "Music and effects" fold of an episode, "+ Music cue" lays a theme (or its own music) from one shot to another (start, fade in, fade out, loudness) and "+ Effect" sets one at a shot (made from words, about 2.5 credits, or the user's own file). Each place card has "+ Room tone", which plays softly under every shot at that place. Every sound can be the user's own audio file instead, free. "Suggest sound" on an open scene (paid with the Claude key) lists where music and effects would help and where silence is better; nothing is added until the user ticks and presses "Add the ticked". "▶ Play" mixes all of it. Nothing is cut into one video file yet.
- Claude's look at clips (paid with the Claude key, with the film's model and effort): with the switch in "Clips and credits" on (it starts on), each new draft or clip is looked at once by itself, and each cut once both sides are approved. Claude sees still pictures only: it cannot check sound, lip-sync or acting, and it can be wrong. Its flags stand under the take with the second, which is a button that jumps there; "Ignore" takes one away, and it stays away on "Check again". "Approve" shows the number of clear flags and is still allowed. "Redo" lists the flags and "Let Claude change the words for these" rewrites the prompt; nothing is made until "Make draft". After three drafts of a shot without an approval a hint says to change the shot itself.
- "Cuts between the shots" below a scene shows the last and first picture of every cut, side by side, free. Where the next shot goes on in the same view and framing, the last picture can become its start frame.
- "The wall" above the scenes: one still of every approved shot with one person, or at one place, across all episodes, free. "Does not fit" marks a shot (it gets a hint), a tap on the picture opens it, and "Ask Claude which do not fit" shows the cost first; it gets at most 40 stills, spread over the shots when there are more. Look after every scene and before any 1080p.
- "Clips and credits" above the scenes: the credit limit of the film, what is counted so far, how many clips are made at once, and a table of the scenes. "Make all drafts of this scene" needs a limit, asks once with the total, and stops when credits run out or three clips fail. "▶ Play the scene" or "▶ Play the episode" shows clips, else start frames, else words, with "I got bored here" and the tension of every shot below the picture, the one that plays lit. Keep the page open while clips are being sent; a sent clip is collected after a reload. A clip that may or may not have reached Kie waits as a card in the Video Studio ("I found it").
- Everything is saved by itself. With a save folder, a copy of the film goes into its "films" folder, and "Open from the folder" brings it back in any browser. Full Backup holds films too.
- Edit package (free, nothing is sent; to finish the film in DaVinci Resolve or Premiere): "Edit package" on an open scene, "Edit package of the episode" below the scenes, or "Edit package of the film" on the list of episodes of a series. With a save folder (the published page in Chrome on a computer) it writes into films/<film>/; without one (phone, page opened as a file) "Download as ZIP" gives the same files in one ZIP of up to 1.5 GB, to unzip on the editing computer. It holds a "media" folder with every clip, voice, music and effect once, and a new folder for each export with the timeline (.xml), subtitles (.srt), shot-list.csv and README.txt, which says how to import, what the tracks hold and what is new since the last export. In Resolve, set the project frame rate first (the README says which), then File > Import > Timeline. A shot without an approved clip gets the newest ready clip or a gap, as chosen. "Folder path on the editing computer" is where the save folder lies on the computer that edits (copy the whole film folder there); empty, the editor asks once for the "media" folder. In a series, "What to export: The whole film" writes a package for every episode in one press, with one frame rate and a film_….txt that lists their order. An episode longer than 20 minutes can go out as "Parts of about 20 minutes", cut between scenes. CapCut opens no timeline file: there every cut is made by hand from the shot list; choose "Long sound files for CapCut: Write them too" to also get one dialogue.wav, music.wav and effects.wav to lay at 0:00. The check list warns, among other things, when a shot or its pictures changed since the take. There are no second-language subtitles and no check of free disk space. The package has not been tried in an editor yet, so ask the user what theirs shows.

## Agent
- Model (Sonnet 5.6, Opus 5.6, Haiku 5.5) and Effort (low to max) are chosen above the Agent's message box and can change in the middle of a chat. Opus and higher effort cost more on the Anthropic account. Enhance and Check crew have their own pair in Settings.
- A proposal card fills the composer with "Apply"; "Undo" takes it back.
- A plan card lists numbered steps and the Kie balance. "OK, Generate" runs them one by one and stops at the first failure; nothing is tried again by itself. "Stop" ends the run, "Continue" goes on (also after a reload), "Fill" puts one step into the composer to check and generate by hand. Keep the page open while a plan runs.
- The agent can use chat pictures, saved characters, earlier results, elements, voices and Gemini characters. A file from the device (your own audio or video), mask painting and API keys are yours to do.
- A picture that a model would refuse for its format or size is converted automatically.

## Videos written as web pages (HyperFrames)
- Ask the agent for motion graphics, a title or promo film, an explainer, a chart, captions, a reel from their pictures, or a slide deck. It writes one web page and shows it on a card: a preview to play and scrub, and "Download .zip". This uses the Claude key only, no Kie credits.
- The app cannot make the MP4. On a computer (not a phone) with Node.js 22.19+ and FFmpeg: unzip, open a terminal in the folder and run the command shown on the card. A deck is presented with "present" and has no MP4.
- Pictures from the chat, saved characters and history can be used. Music there is none to generate: they add their own file before rendering.
- The preview needs the internet (the player, GSAP and fonts are loaded from the web). Scripts in the page run in a sealed frame that cannot reach the app or its keys.
- Ready-made skills for this: /hyperframes, /hyperframes-registry, /hyperframes-cli, /media-use, /slideshow.

## Agent skills
- A skill is saved instructions (with optional text files) for one kind of job. In the Agent box type / to pick skills and commands, or press the "/ Skill" button. One message can use several.
- Ready-made skills for stories and films: /screen-and-sound-craft (beats, keyframes, action, camera, sound and music) and /creative-writing-craft (dialogue, scenes, pacing, comedy). They work in this chat only, not in the Film tab.
- The "Skills" button at the top of the Agent panel: write, edit, switch on or off, delete, upload a SKILL.md or .zip, and download a skill as .zip. Skills are kept in this browser; move them with the .zip or the full backup.
- You can also write one in the chat: ask the agent to save it, then press Save on the card. Scripts in a skill cannot run here.

## Saving and settings
- Reloading or closing the page does not lose a generation: what Kie has accepted is collected when the app is open again. If the page closed in the moment of sending, the gallery shows a card "Not known if sent": look for the task on kie.ai/logs, paste its ID and press "I found it" (it is collected, not paid again), or remove the card if it is not there. An end frame that was not sent yet has to be made again.
- Settings holds the Kie and Anthropic keys and the credit check.
- Save folder: results are written to a folder on the device, only where the browser offers it (Settings says so).
- Export Full Backup and Import Backup move characters, history, films, Gemini voices, agent skills and cached files. Above 350 MB the videos are left out. Agent chats and memory are not in the backup.
- The galleries have search, filters and ZIP download.
`;
