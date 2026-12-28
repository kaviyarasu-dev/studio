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
- A. Reference video (cheapest): 1 picture per character (C pictures), then one clip per scene (S clips) with [kling_40_ref] (call the pictures @image_1, @image_2 in the order you attach them), [vidu_q4_ref] or [pixverse_v7_ref].
- B. Named elements (better faces): 3 pictures per character, front, three-quarter and full body (3 x C pictures; 2 is the least an element takes), then S clips with [kling_40_ref] (up to 7 elements) or [kling_30] (up to 3), calling each character @name.
- C. Frame first (most control over each shot): 1 picture per character, one Scene Frames picture per scene (C + S pictures), then animate each frame (S clips) with [kling_45_preview], [kling_30] or [veo31_gen].
- Keep one aspect ratio for all the pictures and clips of a story, and pick a model with sound when the story has speech.

## Video: first pick by job
- General text or image to video with sound: [gemini_omni_12] (3-15 s, can also edit a video, extendable), [kling_45_preview] (3-45 s, has a cheap Draft that [kling_45_draft] upgrades), [seedance_26] (4-30 s; not in Kie's model list, so settings are unverified).
- Cheaper or faster: [seedance_26_flash], [kling_40_flash_kf], [ltx_25_fast], [grok_video], [veo31_gen] (Lite tier).
- Animate one picture: [kling_45_preview], [vidu_q4_i2v], [hailuo_23], [ltx_25_pro], [pixverse_v7].
- Exact start and end pictures: [kling_40_keyframe] (also middle keyframes), [pixverse_v6_transition], [kling_30].
- Same character across a clip: [kling_40_ref] (references and named @elements), [pixverse_v7_ref], [vidu_q4_ref], [muse_20], [magi_2], [happywan_vid].
- Story with several shots: storyboard with [kling_30] (up to 5 shots, 3-15 s total) or [kling_40_ref].
- Copy the movement of a video onto a character picture: [kling_30_motion].
- Restyle an existing video: [wan_26_v2v]. Continue a result: [veo31_extend], [gemini_omni_extend], [grok_extend] (they need the source task ID).
- Talking person from photo plus audio: [omnihuman_20] (4-300 s), [kling_avatar] (short, polished), [infinitalk] or [longcat_avatar] (long talks). Which one looks best depends on the face and voice, so suggest a short test first.
- New speech on an existing video: [volcengine_lipsync].
- Upscale video: [kie_video_upscale] (cheap), [topaz_video_upscale], [veo31_upscale] and [grok_upscale] (only their own results).

## Audio
- Spoken audio from text: [seed_audio_t2a]. Soundtrack for a video: [seed_audio_v2a]. The words to be spoken must be in "quotes".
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

## Agent
- Model (Sonnet 5.6, Opus 5.6, Haiku 5.5) and Effort (low to max) are chosen above the Agent's message box and can change in the middle of a chat. Opus and higher effort cost more on the Anthropic account. Enhance and Check crew have their own pair in Settings.
- A proposal card fills the composer with "Apply"; "Undo" takes it back.
- A plan card lists numbered steps and the Kie balance. "OK, Generate" runs them one by one and stops at the first failure; nothing is tried again by itself. "Stop" ends the run, "Continue" goes on (also after a reload), "Fill" puts one step into the composer to check and generate by hand. Keep the page open while a plan runs.
- The agent can use chat pictures, saved characters, earlier results, elements, voices and Gemini characters. A file from the device (your own audio or video), mask painting and API keys are yours to do.
- A picture that a model would refuse for its format or size is converted automatically.

## Agent skills
- A skill is saved instructions (with optional text files) for one kind of job. In the Agent box type / to pick skills and commands, or press the "/ Skill" button. One message can use several.
- The "Skills" button at the top of the Agent panel: write, edit, switch on or off, delete, upload a SKILL.md or .zip, and download a skill as .zip. Skills are kept in this browser; move them with the .zip or the full backup.
- You can also write one in the chat: ask the agent to save it, then press Save on the card. Scripts in a skill cannot run here.

## Saving and settings
- Settings holds the Kie and Anthropic keys and the credit check.
- Save folder: results are written to a folder on the device, only where the browser offers it (Settings says so).
- Export Full Backup and Import Backup move characters, history, Gemini voices, agent skills and cached files. Agent chats and memory are not in the backup.
- The galleries have search, filters and ZIP download.
`;
