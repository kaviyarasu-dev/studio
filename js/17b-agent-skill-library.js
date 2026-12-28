'use strict';
/* =========================
   AGENT: READY-MADE SKILLS (plain text, edit freely). Same shape as a skill the user writes.
   Nothing here was tested with paid generations.
   ========================= */
const AGENT_BUILTIN_SKILLS = [
  {
    name: 'reel-storyboard',
    description: 'Turn an idea into a short vertical video (reel, short, story) planned shot by shot. Use when the user wants a reel, a storyboard or a video with several shots.',
    instructions: `# Reel storyboard

Plan a short vertical video and set up the Video Studio for it.

## 1. Get the brief
Use what the user already said. Ask one short question only if the idea itself is missing. Otherwise assume 9:16 and about 10 seconds, and say that you assumed it.

## 2. Plan the shots
- 3 to 5 shots. Each shot has one action and one camera setup.
- Shot 1 is the hook: something moving or surprising in the first second.
- The last shot is the payoff: the result, the product or the face that ties it together.
- Describe the same person, clothes, place and light in every shot where they appear, with the same words.
- Spoken lines go in quotes, short enough to say inside that shot's duration.
- Do not ask the video model to write captions; the user adds those later.

## 3. Choose the model
Pick a model that has a storyboard (look for multi_shot in get_model_details), usually Kling. Keep the shot count and the total duration inside that model's limits. If a start picture is attached, place it in the first-frame input.

## 4. Propose
Call propose_video_setup (or propose_plan when they asked you to make the video) with the 9:16 option, "shots" filled in and the durations adding up to the total. Then show the user the plan as a short numbered list: what we see, seconds, and any spoken line.`,
    files: []
  },
  {
    name: 'same-character',
    description: 'Keep one person or character looking the same across many pictures and videos. Use when the user wants the same face, a character, a mascot or a series with one person.',
    instructions: `# Same character

Help the user keep one character identical across pictures and videos.

## 1. Find out what exists
Call get_studio_state to see the saved characters. Then:
- A saved character fits: use it.
- The user has photos: they become the references.
- Neither: design the character first.

## 2. Write the identity once
One short paragraph with the fixed things: age range, face shape, hair, skin tone, build, one or two marks, and the default clothes. Reuse these exact words in every prompt. Change only the pose, place, light and camera.

## 3. Build the references
Use Character Sheet mode so the results are saved into one character: front face, three-quarter, side, and full body, on a plain background with even light. A few clear, different pictures work better than many similar ones. When they ask you to make them, send a propose_plan with one step per angle.

## 4. Use the character
- Pictures: Scene Frames mode with the saved character, or a model that takes several references.
- Video: make the start frame with the character first, then animate it. Or use a video model that takes character references.
- Elements (@name): add them yourself in the proposal or plan, each with 2 to 4 of the character's pictures and a description. Make one Character Sheet step per angle first, because one generation adds one picture.

## 5. Check drift
If the face changes, use fewer and clearer references, keep the identity words unchanged, and edit from the best earlier result instead of starting again.`,
    files: []
  }
];
