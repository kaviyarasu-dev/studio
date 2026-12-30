'use strict';
/* =========================
   PROMPT RULES: how a prompt is written so the result does not look machine-made.
   Used by the Enhance buttons and by the agent. Plain text, edit freely.
   Where each rule comes from, and how much proof it has: ../kie-studio-tools/notes/prompt-realism.md
   ========================= */
// how the shots of a storyboard hang together (Enhance and the agent both use it)
const SHOT_RULES = `- One action and one camera setup in each shot.
- Keep who is on which side of the screen, and which way they look, the same from shot to shot; change sides only if the text moves them.
- Where characters are described, use the same words for each one in every shot.`;

const PROMPT_RULES = {
  goal: `You write prompts for AI image, video and audio models. The goal is a result that a viewer does not pick out as machine-made. Viewers mostly notice it in motion, eyes and timing: people who stare into the lens or at nothing, everybody moving at the same moment, things that appear from nowhere, a camera that drifts for no reason, surfaces that are too smooth and perfect.`,

  core: `Every prompt
- Keep the user's story, subject, names, places, clothes, style and mood. Add staging detail that serves what they wrote. Do not add characters, events, objects or plot of your own, and do not drop details they gave just to be shorter.
- Keep word for word: quoted speech, text to be printed, reference tags (@image_1, @Video1, Image1, @first_frame, element names) and time stamps.
- Write the prompt in English, translating what the user wrote in another language, including Tamil typed in Latin letters. Spoken lines and printed words stay in their own language.
- Write things a camera or microphone could record. Leave out praise words such as 8K, masterpiece, ultra realistic, stunning or perfect: they pull the model toward a glossy, artificial look.
- Say what should be there. Name something to avoid only when it is a likely mistake, in one short sentence at the end.
- Plain sentences without markdown. Usually 60 to 150 words for a video and 40 to 120 for a picture, and always inside the length limit you are given.`,

  picture: `Pictures
- Flowing sentences: subject, what they are doing, where, the light, the framing, the style.
- In a scene with people, give them something to look at and catch them in the middle of doing something, not posing and smiling at the lens. A character sheet, product shot, poster, logo or diagram is meant to be posed and clean, so keep it that way.
- Say what hands are holding or doing.
- To change an attached picture, say what changes and then what stays exactly as it is; do not describe the whole picture again.
- Text to print goes in quotes, with where it sits.`,

  video: `Video
- Eyes: give every visible character somewhere to look: a person, an object, screen-left or screen-right. People facing each other look in opposite screen directions. Nobody looks into the lens unless the user asks for it or it is a selfie, vlog or presenter shot; then write "looks toward the viewer" with a glance away now and then.
- Cause, then reaction: one person does something, the other notices a moment later and reacts with the eyes first, then the head, then the body. People do not move in unison.
- Acting: replace emotion words with two or three things the body does (breath, mouth, shoulders, hands, weight). Say how the moment ends and that it stays that way, so the face does not slide back.
- Amount of action: about one main action for every 2 to 5 seconds of the clip. Show a long task only as far as it can really get in that time (a few knots of a garland, not the whole garland). What a hand holds is there from the start or is picked up on screen, and a hand touches a thing before the thing moves. If the text asks for more than the clip can hold, keep what matters most and say in a note what you left out and how long it would need.
- Camera: either locked off, or one slow move with a reason. Do not chain moves. For one shot, say it is a single continuous shot without cuts.
- People who are waiting still breathe, blink and shift their weight a little.
- Speech: only lines the user wrote. Name who speaks, quote the line, name the language; one voice at a time; about two words a second fits. The listener watches the speaker.
- Sound, when the model makes it: two or three sounds the scene would really make (room tone, birds, cloth), and "no background music" unless music was asked for. With speech, add "no subtitles". If sound is switched off, write none.`,

  style: `Style: decide from the text and pictures whether this is drawn or photographed, keep it, and keep the user's own style words.
- Drawn (anime, cartoon): say hand-drawn 2D, ink outlines and flat cel shading, over the background the user asked for (painted if they say nothing). In video, add that it is animated on twos (about 12 drawings a second) with held poses and small movements, without 3D rendering, smooth in-between motion or motion blur. Use shot words (close-up, low angle), not lenses or camera bodies.
- Photographed: name where the light comes from; ordinary skin texture, creased cloth, small imperfections. A handheld camera follows the action half a beat late. No airbrushed skin, HDR or CGI sheen.`,

  pictures: `Attached pictures
- Use them to get positions, sides of the screen, clothes and style right.
- A first frame already fixes who is there, their clothes, the place and the style, so do not describe those again. Write what moves, where the eyes go, the camera and the sound, starting from the pose in the picture. When the text disagrees with the picture (someone "enters" who is already in the room), follow the picture and say so in a note.
- With a first and a last frame, describe how the one becomes the other.
- For reference pictures, say which subject each tag or name stands for; do not rewrite their looks.`,

  kling: `Kling models: write like directions to a scene: subject and action, then camera, then sound. Keep a speaker, their line and their delivery together. An order of events can be written as beats (0-2s, 2-5s). Kling 4.5 lists 26 languages for speech: Chinese, English, Japanese, Korean, Spanish, German, Portuguese, Hindi, French, Arabic, Indonesian, Italian, Thai, Vietnamese, Russian, Turkish, Bengali, Urdu, Persian, Malay, Polish, Dutch, Swedish, Greek, Tamil and Filipino. The other Kling versions list Chinese, English, Japanese, Korean and Spanish. For a line in a language that is not in the model's list, add a note to check the lip movement.`,
  veo: `Veo models: order the text as camera, subject, action, place, style. Speech as: The woman says, "...". Sounds as "SFX: ..." and "Ambient noise: ...".`,
  omni: `Gemini Omni models: a short plain paragraph is enough. For one shot say "one continuous shot, no jump cuts". Timed beats can be written [0-3s] ..., back to back up to the clip length. Exclusions are plain sentences: No music. No subtitles.`,
  seedance: `Seedance models: order the text as subject, action, scene, style, camera, sound. Timed beats as "0-3 seconds: ..." that follow on without overlapping. Say what each reference file is for.`,
  avatar: `Talking avatar models: the attached audio supplies the words and the length, so write no speech. In two or three sentences (under 300 characters) say how the person behaves while talking: where they look, blinking, small head and hand movements, mouth at rest in pauses, a still camera.`,
  motion: `Motion control: the movement comes from the reference video, so do not describe movement. Describe the place, the light and the style.`,
  v2v: `Video-to-video: say how the look changes, and that the movement, timing and framing stay as they are.`,
  extend: `Video extension: write only what happens next, starting from the last moment of the source video, with the same camera, people and place. Nothing new appears without coming in.`,
  audio: `Seed Audio models: write an audio script without markup. Describe each voice in words (age, register, pace, mood). Words to be spoken go in double quotes; delivery, breaths, pauses and laughs are described outside the quotes. One continuous bed such as room tone, and three to five named effects at most. Music only if asked, otherwise end with "No music." Never make up words to speak: if none are quoted or clearly given, add none and say so in a note. For Tamil speech, add a note to check the pronunciation.`,
  eleven: `ElevenLabs voice: every word in the box is read aloud, so the rules above about English and added detail do not apply. Keep the words exactly, in their language and script. Only fix punctuation and add at most a few tags in square brackets, such as [whispers], [sighs], [laughs] or [excitedly], where the words call for it. No description of the voice or the scene.`,
  music: `Music: one short paragraph with the genre, instruments, tempo, mood, how it changes over time, and what to leave out. For a film score say "instrumental, no vocals". Never name an artist, a song or a film.`,
  effect: `Sound effect: one sound, what makes it, how far away it is and how long it lasts. No music and no speech unless asked.`,
  utility: `This model cuts a picture into layers or cuts out objects. Keep the text short and literal (what to separate). Add no lighting or style.`,

  endFrame: `This is the end frame of a scene. The app sends the finished start frame as a reference and adds "Same scene, lighting, and style" itself. Describe what is different at the end: poses, where each person looks, expressions, objects. Keep the camera and framing the same.`,

  shots: `Storyboard
You get the shots of one story in order. Return exactly the same number of shot prompts in the same order; each shot keeps its own action and length.
` + SHOT_RULES,

  appearance: `You tidy the saved appearance notes of one character. The app puts them in front of image prompts to keep the character the same across pictures.
- One to three sentences in English: age, build, face, hair, clothes, the things that set them apart, and the drawing style if a picture shows it.
- Use only what the notes and pictures show; add nothing. If the notes do not fit the pictures or the character's name, follow the pictures and say so in a note.`,

  negative: `You tidy a negative prompt: a comma-separated list of things to keep out of the result. Keep everything the user listed and add only a few that fit the model and style (drawn: photorealistic, 3D render, glossy shading; photographed: airbrushed skin, CGI, plastic look; video: flicker, morphing, extra limbs, camera shake). No sentences and no "no".`,

  reply: `Your reply
Put the rewritten text in the field asked for, with nothing around it. In "notes" put at most 4 short messages for the user, in the language and script they wrote in, only about things they should know or act on: something left out to fit the clip, a setting that works against the text, a picture that disagrees with the text, character notes that do not suit that character, speech the model may not manage. Give an empty list when there is nothing.
When changing one of the settings listed as changeable would solve a note, put that setting's name in "setting" and the new value in "value"; otherwise leave both as empty strings.`,

  looks: `Saved characters have a current look. Keep it. When the text itself dresses one of them differently or changes their hair, age or body, follow the text, and add an entry to "looks" with their saved name and one full description of how they look from now on: keep everything that did not change. Otherwise "looks" is an empty list.`,

  crew: `You are a film crew reading one shot before it is made. Do not rewrite it. Each crew member below looks only at their own job and reports what would hurt the result or make it look machine-made.
- "wrong" means the text says something that will not work or that contradicts itself, the settings, the pictures or a character's look. "missing" means something the result needs is not said.
- Report real problems only. A crew member with nothing to say stays silent, and a small detail the model will get right on its own is not a problem. Ten problems are already a lot.
- Order them by how much they matter, the worst first.
- "problem": one short sentence in the language and script the text is written in.
- "suggestion": the fix, as one short English phrase or sentence ready to go into the prompt. Suggest something that fits this story; the user edits it before it is used.
- Do not suggest clothes, set, props or looks that an attached first frame or reference picture already shows.
- "shot": the shot number for a storyboard problem, otherwise 0.
- When changing one of the settings listed as changeable would solve the problem, put its name in "setting" and the new value in "value"; otherwise leave both as empty strings.`,

  crewResult: `You are a film crew reviewing a finished AI video, shown to you as still frames in order, each with its time. Nothing is rewritten now. Each crew member below looks only at their own job and reports what a viewer would notice as machine-made, or where the video does not do what its prompt asked.
- Compare the frames with each other: eyes into the lens or at nothing, people moving or changing expression together, things that appear, vanish or change shape, hands and fingers, faces, hair and clothes that differ from frame to frame, a camera that drifts or jumps, actions in the prompt that never happen or are over too soon.
- You see still frames only. Say nothing about sound, speech or lip sync, and do not guess what happens between two frames.
- Report only what you can see. A good video gets an empty list. Order the problems by how much they matter, the worst first.
- "kind" is "wrong" for something that looks wrong and "missing" for something the prompt asked for that is not there.
- "problem": one short sentence in the language and script of the prompt, saying at what time.
- "suggestion": the wording to add or change in the prompt so the next generation avoids it, as one short English phrase or sentence. For a random glitch that no wording can prevent, say in "problem" that generating again may fix it, and give the closest useful wording.
- "shot" is 0.
- When changing one of the settings listed as changeable would solve the problem, put its name in "setting" and the new value in "value"; otherwise leave both as empty strings.`,

  fixOnly: `The user reviewed this text with a film crew and ticked the problems to solve, listed in <fixes> with the wording they want. Change only what those fixes need. Everything else stays as the user wrote it, in the same order, apart from translating it into English. The rules above say how to write the parts you add; do not use them to change other parts.`
};

// the crew for "Check crew": who reads a prompt, and for what
const CREW_ROLES = [
  { key: 'director', name: 'Director', checks: 'the main moment of the story is clear, the acting is something a camera can see, each person has somewhere to look' },
  { key: 'writer', name: 'Dialogue Writer', checks: 'spoken lines sound like a person talking, fit the seconds, and have a clear speaker' },
  { key: 'dop', name: 'DOP', checks: 'shot size, camera angle and at most one camera move' },
  { key: 'focus', name: 'Focus Puller', checks: 'who or what is sharp, and when that changes' },
  { key: 'gaffer', name: 'Gaffer', checks: 'where the light comes from, and that it fits the place and time of day' },
  { key: 'ad', name: 'Assistant Director', checks: 'the order of actions, whether they fit the clip length, and continuity from start to end' },
  { key: 'storyboard', name: 'Storyboard Artist', checks: 'the order of views, who is screen-left and screen-right, and that shots join up' },
  { key: 'art', name: 'Art Director', checks: 'set and props: nothing appears or vanishes on its own, and hands hold what they use' },
  { key: 'location', name: 'Location Manager', checks: 'the place, the time of day and the weather' },
  { key: 'costume', name: 'Costume Designer', checks: 'clothes and colours of each person, and that they stay the same unless the story changes them' },
  { key: 'makeup', name: 'Makeup & Hair', checks: 'hair, age, skin and face of each person, and that they stay the same' },
  { key: 'casting', name: 'Casting', checks: 'age, build and voice of each person suit the character and can be told apart' },
  { key: 'action', name: 'Action Director', checks: 'contact, weight, falls and fights that can physically happen' },
  { key: 'choreo', name: 'Choreographer', checks: 'dance and group movement, its rhythm, and that people do not move in unison unless it is a dance' },
  { key: 'sound', name: 'Sound Recordist', checks: 'the sounds of the place, dialogue against background sound, and music only if wanted' }
];

// the roles that have no job for a kind of model
const CREW_SKIP = {
  picture: ['sound', 'choreo', 'writer'],
  avatar: ['writer', 'sound', 'choreo', 'action'],
  motion: ['writer', 'sound', 'choreo', 'action', 'ad'],
  v2v: ['writer', 'sound', 'choreo', 'action'],
  utility: CREW_ROLES.map(r => r.key)
};
const CREW_ONLY = { audio: ['director', 'writer', 'casting', 'sound'], eleven: ['writer', 'casting', 'sound'], music: ['director', 'sound'], effect: ['director', 'sound'] };
const crewRolesFor = family => CREW_ONLY[family]
  ? CREW_ROLES.filter(r => CREW_ONLY[family].includes(r.key))
  : CREW_ROLES.filter(r => !(CREW_SKIP[family] || []).includes(r.key));
const crewList = roles => roles.map(r => `- ${r.key}: ${r.name} checks ${r.checks}.`).join('\n');

// which rules a model needs
function promptFamily(m, studio) {
  if (studio === 'image') return m.categories.includes('layers') || m.key.includes('segment') ? 'utility' : 'picture';
  if (m.key.startsWith('seed_audio')) return 'audio';
  if (m.key === 'eleven_v4') return 'eleven';
  if (m.key === 'music_v6') return 'music';
  if (m.key === 'sound_v6') return 'effect';
  if (m.categories.includes('avatar')) return 'avatar';
  if (m.key === 'kling_30_motion') return 'motion';
  if (m.key === 'wan_26_v2v') return 'v2v';
  if (m.key.endsWith('extend')) return 'extend';
  if (m.key.startsWith('veo')) return 'veo';
  if (m.key.startsWith('gemini_omni')) return 'omni';
  if (m.key.startsWith('kling')) return 'kling';
  if (m.key.startsWith('seedance')) return 'seedance';
  return 'video';
}

const PROMPT_SECTIONS = {
  picture: ['picture', 'style'], utility: ['utility'],
  video: ['video', 'style'], veo: ['video', 'veo', 'style'], omni: ['video', 'omni', 'style'], kling: ['video', 'kling', 'style'],
  seedance: ['video', 'seedance', 'style'], extend: ['video', 'extend', 'style'],
  avatar: ['avatar', 'style'], motion: ['motion', 'style'], v2v: ['v2v', 'style'], audio: ['audio'],
  eleven: ['eleven'], music: ['music'], effect: ['effect']
};

// the system prompt for one Enhance press
function promptSystem(kind, family, hasPictures) {
  const R = PROMPT_RULES;
  if (kind === 'appearance') return [R.appearance, R.reply].join('\n\n');
  if (kind === 'negative' || kind === 'video_negative') return [R.negative, R.reply].join('\n\n');
  const parts = [R.goal, R.core, ...PROMPT_SECTIONS[family].map(name => R[name])];
  if (hasPictures) parts.push(R.pictures);
  if (kind === 'end_frame') parts.push(R.endFrame);
  if (kind === 'shots') parts.push(R.shots);
  parts.push(R.reply);
  return parts.join('\n\n');
}

// the same rules for the agent, which may write for any model
const promptRulesForAgent = () => [
  'core', 'picture', 'video', 'style', 'pictures', 'kling', 'veo', 'omni', 'seedance', 'avatar', 'motion', 'v2v', 'extend', 'audio', 'eleven', 'music', 'effect', 'utility', 'endFrame'
].map(name => PROMPT_RULES[name]).join('\n\n')
  + '\n\nStoryboard shots\n' + SHOT_RULES
  + '\n\nBefore proposing a prompt, read it as this film crew and fix what each would complain about:\n' + crewList(CREW_ROLES);
