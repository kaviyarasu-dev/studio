# Step 6: Edit package for Resolve, Premiere and CapCut

**Surukkam (user-ku):** Oru scene, oru episode illa oru reel-a thani thaniya export pannalaam. Clips, dialogue, music, effects, subtitles, shot list ellaam oru folder-la order-a varum. Munnadi eduthu vecha clip-a thirumba copy pannaadhu, pudhusu mattum dhaan. Resolve, Premiere-la oru timeline file thirandhaa shots ellaam varisaiya, cut panni, thani thani sound tracks-oda irukkum. CapCut timeline file edukkaadhu, adhukku numbered clips-um, neelama oru dialogue, oru music, oru effects file-um kudukkum. Idha unga editor-la neenga thirandhu paatha apparam dhaan "mudinjadhu" nu solla mudiyum.

Written 2026-12-29, changed the same day for long films (scene and episode packages, shared media, clips with several shots). Needs steps 3 to 5 (step 5 may be partly done; missing sound is simply not written). Line numbers are from `?v=11` and will have moved.

## For Claude: rules for this conversation

- Reply in Tanglish, in simple words. Ask first, then code.
- Read `CLAUDE.md`, then the "Result" parts of steps 3, 4 and 5.
- No `git init`, no commits, no extras. No paid generations by you.
- Raise `?v=` on every tag. Prefix film names with `film`.
- **You cannot test this alone.** No Premiere, Resolve, CapCut or ffmpeg is installed on this computer (checked 2026-12-28). A file that looks right to a parser can still open wrongly. Until the user has opened a package, say "not tested in an editor".

### Decisions the user already made

- The film is finished in DaVinci Resolve, Premiere Pro or CapCut; all three are wanted. No timeline editor in the browser.

### Ask these first

1. On which computer will the user test, and which versions are installed there? Resolve is free and enough for this step.
2. Which one is the main editor? Recommend Resolve or Premiere: CapCut opens no timeline file, so every cut has to be made again by hand.
3. Does the user copy the package to another computer? Then the folder path there is needed (see "Where the files are"), and the whole film folder has to be copied, not only the package.

## Facts already checked (2026-12-28/29)

**Timeline file**
- Resolve and Premiere both open Final Cut Pro 7 XML (`xmeml`). [Adobe help](https://helpx.adobe.com/premiere-pro/using/importing-xml-project-files-final.html)
- Both also open OpenTimelineIO (`.otio`); Premiere from 25.6. But Adobe's own forum has a report that XML found nearly all media in Resolve where OTIO did not, and a bug with `file://` addresses on Windows. **So build XML first, and OTIO only if XML fails in the user's test.** [forum](https://community.adobe.com/announcements-732/now-released-otio-import-and-export-311699)
- CapCut's help describes importing SRT on the desktop (Captions → Add captions → Import file). It says nothing about timeline files. [help](https://www.capcut.com/help/how-to-import-subtitles)
- Resolve's menu for this was "File > Import Timeline" in version 18; the wording can differ in newer ones.

**Clips are not all alike.** Kie's own sample files, measured with the reader below, had 16, 24, 25 and 30 frames per second, 640×480 up to 1920×1080, and sound at 44.1 or 48 kHz with one or two channels. The sound of a file was 10 to 90 ms longer or shorter than its picture. So:
- read every file; never assume a frame rate from the model;
- lengths come from the picture track, never from the sound or from the requested duration.
- Lip-synced clips from Volcengine always have 25 frames per second (step 5).

**The app today**
- `folderFile(path)` (`js/03b-folder.js:76`) splits a path into exactly two parts, so it can only write one folder deep. The package needs its own writer.
- The save folder exists only over http(s) in desktop Chrome with `showDirectoryPicker`; not on the phone and not when the page is opened as a file.
- `buildZipBlob` (`js/04-zip.js:21`) builds everything in memory and uses 32-bit sizes (4 GB). Use it only as the fallback for small films where there is no folder.
- `resolveOutputBlob` and `getBlobRecord` give the bytes of a file wherever it is stored.

## What the package looks like

The user exports **one scene, one episode, or the whole film**. For a 45-minute film the clips are many gigabytes, and the user will export dozens of times, so the media lies once beside the packages:

```
<save folder>/films/missed-call_k3x9qa/
  media/                              grows with every export, nothing in it is ever changed
    video/    e01_s01_sh010_v02.mp4  e01_s02_sh030-050_v01.mp4 …   whole files, with room around the cuts
    dialogue/ e01_s01_sh050_meena_v01.wav …
    music/    theme-meena_v02.wav …
    effects/  e01_s01_sh010_phone-buzz_v01.wav …
  e01_2027-01-15_18-30/               one export: only small files
    README.txt            how to open it in each editor, frame rate, tracks, warnings, what is new
    e01.xml               timeline for Resolve and Premiere
    e01.srt               subtitles
    shot-list.csv
    capcut/   dialogue.wav  music.wav  effects.wav      each as long as this export
```

- A new package folder for every export; never write over an older one.
- `media/`: one file per take. Keep the name in `take.fileName`; a file that is there with the right size is not written again. A changed take is a new version with a new name, so an older timeline still finds what it was cut with.
- "What is new" in the README: shots added, removed, moved or with another take since the last export of the same scene or episode. The user has an edit under way and needs to know what to replace.
- Shots count in tens (010, 020), so a later shot can go between (015). The number is given at the first export (`shot.code`, step 3) and **stays**, also when the shot moves or others are deleted: the names in the user's edit must not change their meaning. The order is in the timeline and the shot list, not in the number.
- A take that holds several shots is one file, named after its first and last shot. Each shot is its own piece of it on the timeline.
- "Whole film" is one timeline per episode plus a README with the order. One timeline with a thousand clips and more gets hard to work in; film editors usually split a feature into reels of about 20 minutes. If a single episode is longer than that, offer to split it at a scene into parts.
- Names in plain letters a to z, digits, `-` and `_`; a Tamil title becomes `film`, with the real title in the README. Keep the whole path short: Windows and OneDrive have trouble with long ones.
- Only approved takes. For a shot without one, ask: use the newest ready take, or leave a gap of the right length. Never drop a shot silently.

## Parts

### Part A: plain functions (no page, no storage), tested in node

In `js/25-film-package.js`, between two marker comments.

**1. Read an MP4.** Tried on 21 real files from Kie's pages, including one whose sound track comes first. It reads the boxes `moov/trak/mdia`; for a file on disk read the box headers with `blob.slice` and load only `moov`, not the whole film.

```js
function filmReadMp4(bytes) {                       // bytes: Uint8Array
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const text = (a, b) => String.fromCharCode(...bytes.subarray(a, b));
  const boxes = (s, e) => {
    const out = [];
    while (s + 8 <= e) {
      let n = v.getUint32(s), h = 8;
      if (n === 1) { n = Number(v.getBigUint64(s + 8)); h = 16; } else if (n === 0) n = e - s;
      if (n < h) break;
      out.push({ t: text(s + 4, s + 8), s: s + h, e: Math.min(s + n, e) });
      s += n;
    }
    return out;
  };
  const inside = (box, ...path) => path.reduce((list, t) => list.flatMap(b => boxes(b.s, b.e).filter(x => x.t === t)), [box])[0];
  const moov = boxes(0, bytes.length).find(b => b.t === 'moov');
  if (!moov) return null;
  const found = {};
  for (const trak of boxes(moov.s, moov.e).filter(b => b.t === 'trak')) {
    const mdhd = inside(trak, 'mdia', 'mdhd'), hdlr = inside(trak, 'mdia', 'hdlr');
    const stsd = inside(trak, 'mdia', 'minf', 'stbl', 'stsd'), stts = inside(trak, 'mdia', 'minf', 'stbl', 'stts');
    const scale = v.getUint32(mdhd.s + (bytes[mdhd.s] === 1 ? 20 : 12));
    const kind = text(hdlr.s + 8, hdlr.s + 12), codec = text(stsd.s + 12, stsd.s + 16);
    let frames = 0, ticks = 0;
    const steps = new Set();
    for (let i = 0; i < v.getUint32(stts.s + 4); i++) {
      const n = v.getUint32(stts.s + 8 + i * 8), d = v.getUint32(stts.s + 12 + i * 8);
      frames += n; ticks += n * d; steps.add(d);
    }
    if (kind === 'vide') found.video = { codec, width: v.getUint16(stsd.s + 40), height: v.getUint16(stsd.s + 42), frames, fps: scale * frames / ticks, seconds: ticks / scale, steady: steps.size === 1 };
    if (kind === 'soun') found.audio = { codec, channels: v.getUint16(stsd.s + 32), rate: v.getUint32(stsd.s + 40) >>> 16, seconds: ticks / scale };
  }
  return found;
}
```

Exactly this code was run on those 21 files and gave the right size, frame rate, frame count, channels and sample rate for each. It was not tried on HEVC files or on clips made by this user. `tests/clip.mjs` makes WebM, not MP4, so the test needs one or two small real MP4 files, for example clips from step 2.

**2. Frame rate of the film.** The rate most clips have, counted by seconds; the user can choose another. 23.976 and 29.97 are written as timebase 24 or 30 with `ntsc` TRUE. List every clip with a different rate, size, codec (`hvc1`/`hev1` means HEVC, perhaps HDR) or uneven steps as a warning. The editor converts them; it may look less smooth.

**3. Places on the timeline.** Add the shots in seconds, and round each cut to a frame from the running total: `start = round(sumBefore × fps)`, `end = round(sumAfter × fps)`. Rounding each shot by itself would drift. Sound starts at the shot's start plus its offset, also rounded.

**4. XML.** Shape, taken from a real Premiere export that is part of the [OpenTimelineIO tests](https://github.com/OpenTimelineIO/otio-fcp-adapter/tree/main/tests/sample_data). Not yet opened in an editor:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4">
 <sequence id="sequence-1">
  <name>Missed call</name><duration>720</duration>
  <rate><timebase>24</timebase><ntsc>FALSE</ntsc></rate>
  <media>
   <video>
    <format><samplecharacteristics><rate>…</rate><width>1920</width><height>1080</height>
      <anamorphic>FALSE</anamorphic><pixelaspectratio>square</pixelaspectratio><fielddominance>none</fielddominance></samplecharacteristics></format>
    <track>
     <clipitem id="v-1"><masterclipid>master-1</masterclipid><name>s01_sh010_v02</name><enabled>TRUE</enabled>
      <duration>96</duration><rate>…the clip's own rate…</rate>
      <start>0</start><end>48</end><in>0</in><out>48</out>
      <file id="file-1"><name>s01_sh010_v02.mp4</name><pathurl>file://localhost/D%3a/films/…/video/s01_sh010_v02.mp4</pathurl>
       <rate>…</rate><duration>96</duration>
       <media><video><samplecharacteristics>…size…</samplecharacteristics></video>
        <audio><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>2</channelcount></audio></media></file>
      <link><linkclipref>v-1</linkclipref><mediatype>video</mediatype><trackindex>1</trackindex><clipindex>1</clipindex></link>
      <link><linkclipref>a-1</linkclipref><mediatype>audio</mediatype><trackindex>1</trackindex><clipindex>1</clipindex></link>
     </clipitem>
    </track>
   </video>
   <audio>
    <numOutputChannels>2</numOutputChannels>
    <format><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics></format>
    <track><clipitem id="a-1">… <file id="file-1"/><sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack> …</clipitem></track>
   </audio>
  </media>
  <timecode><rate>…</rate><string>00:00:00:00</string><frame>0</frame><displayformat>NDF</displayformat></timecode>
 </sequence>
</xmeml>
```

- `start` and `end` count frames of the **sequence**; `in`, `out` and `duration` of a clip item count frames of the **clip's own rate**. The sample shows this: a 15 fps item with `in` 0, `out` 50 covers frames 536 to 636 of a 30 fps sequence.
- A `<file>` is written in full once; later uses are `<file id="…"/>`. This is how the shots of a group appear: several clip items with their own `in` and `out` (from `take.cuts`), one file. When two of them follow each other without a gap in the file, they are still two items, so the user can change the cut.
- One audio track holds one channel. A stereo file needs two tracks, one item each with `sourcetrack` 1 and 2, linked.
- Escape `& < > "` in names. Write shot data (action, viewer question, tension) as `<marker>` with name and comment at the start of the shot.
- Track order: V1 clips, V2 empty (step 8 puts patches there). Audio: A1/A2 sound of the clips, A3 and A4 dialogue (a second track for overlaps), A5/A6 music, A7/A8 effects. XML has no track names, so the README lists them.
- Clips with `clipSound: 'off'` (step 5) are still there with their sound item set to `<enabled>FALSE</enabled>`, so the user can bring it back.

**5. Subtitles.** SRT, UTF-8, numbered from 1, `HH:MM:SS,mmm --> HH:MM:SS,mmm`, at most two lines of about 42 characters, on screen at least 1 s and at most 7 s, no overlap. Times come from the approved voice line; for native speech the shot's time. Text is `line`, without the `[whispers]` tags. One file per language if the user wrote a translation; do not translate without being asked. Times start at zero in every export, like the timeline it belongs to.

**6. Shot list.** CSV with a BOM (`\uFEFF`), so Excel shows Tamil. Columns: episode, scene, shot, start, end, seconds, file, in, out, fps, action, camera, dialogue, viewer question, tension, model, prompt, credits. Put a `'` before a cell that starts with `= + - @`, so a spreadsheet does not run it as a formula.

### Part B: sound files

- Decode with `decodeAudioData`, write WAV, 48 kHz, 16 bit; dialogue mono, music and effects stereo. This also removes the small silence that MP3 adds at the start.
- The `capcut/` files: one `OfflineAudioContext` per scene, written to the file one after another, because ten minutes in one piece need about 230 MB of memory and 45 minutes over 1 GB. Work out the WAV header's length first. Use offsets, fades and gains from step 5.
- For CapCut say it honestly in the README: put the clips in the order of the shot list, trim each by its `in` and `out` columns, then place the three long sound files at 0:00. A clip with several shots is put in once if they follow each other. For more than about 40 shots recommend another editor, or export scene by scene. If the clips are not trimmed the sound will not fit.

### Part C: writing

- A writer for nested paths: walk with `getDirectoryHandle(part, { create: true })`, then `createWritable`. Stream files (`blob.stream().pipeTo(writable)`), one after another, with progress and Stop. Check the size after writing.
- Media first, then the package folder; so an export that stops in the middle can simply be made again and goes on with the missing files.
- Check first: folder allowed (`allowFolder()` needs a press), every file readable, free space through `navigator.storage.estimate()` where it helps, all takes' files present (a Kie link older than 14 days is gone).
- If something fails in the middle, say which file, leave what was written, and put `UNFINISHED.txt` in the folder; remove it at the end.
- Without a folder (phone, opened as a file): offer the ZIP when the total is under 1.5 GB (for a scene that is normal), otherwise explain. In the ZIP the `media` folder lies inside.

**Where the files are.** The browser never learns the real path of the save folder, so `pathurl` cannot be right by itself. Give a field "Folder path on the editing computer" (for example `D:\Films`; it means the save folder), remembered per film, and write the full path from it: `file://localhost/D%3a/Films/films/missed-call_k3x9qa/media/video/…`, each part encoded. When the field is empty, write only the file name; the editor then shows the clips as missing and the user points to the `media` folder once. Test both.

### Part D: the button

In the Film tab, on a scene, an episode and the film: "Edit package" → a check list (shots without an approved take, lines without a voice, different frame rates, 720p clips in a 1080p film, look changed since the take, takes whose shot changed, takes that are only on Kie and not saved, cuts of a group that were never confirmed), a frame rate choice, the path field, then "Write package". Nothing here is paid.

## Tests

- Node: `filmReadMp4` on real small files; no gap and no overlap between shots for 24, 25, 29.97 and 30; a 25 fps clip in a 24 fps film; Tamil names; `&` in a title; XML that parses again (use Chrome's `DOMParser` in the browser test); SRT times.
- Browser test `film-package` (http only): the browser's private folder stands in for the user's, as in the `folder` test. Check the list of files, their sizes, that a second export makes a second folder but writes no clip twice, that a deleted shot does not change the other shots' numbers, and that a group appears as one file with three pieces at the right frames.
- Existing tests as always, then break three things on purpose.

## The test only the user can do

Give the user a package with at least three real clips of two different frame rates, one of them holding several shots, two lines, music and one effect. Ask for each editor they have:

1. Does the timeline open? Any message? (Ask for the exact words or a picture.)
2. Are the clips found, or must they be pointed to once?
3. Is each cut at the right picture? Check the third shot against the shot list.
4. Is the sound on the right tracks and in sync at the start **and** at the end?
5. Do the Tamil subtitles show correctly?
6. Change one take, export again, and import the new timeline into the same project: are the clips that were already there found without a second copy?
7. Resolve: the project frame rate cannot be changed after the first clip is in. The README must say: set the frame rate first, then import.

Fix what fails, and only then add OTIO if XML cannot be made to work in one of them.

## Done when

- The package of "Missed call" (or the step 2 clips) opens in the user's main editor with nothing missing and sound in sync.
- `AGENT_APP_GUIDE` explains the package and the difference for CapCut.
- All checks pass. Tell the user which files to upload.

## Not in this step

Colour, mixing, transitions, titles, rendering the final film. Uploading to YouTube.

## Result (fill in at the end)

Stage 1 and stage 2 built 2026-12-31. The user asked for stage 2 before trying stage 1 in an editor, to test everything at the end.

- What was built, and where it differs from this plan:
  - Stage 1: "Edit package" on a scene and on the episode, the shared `media/` folder, XML, SRT, shot list, README with "what is new", the check list, the frame rate choice, the path field, `UNFINISHED.txt`, Stop.
  - Stage 2: the whole film in one press (one package per episode, one frame rate, `film_<time>.txt` with the order), parts of about 20 minutes, the long `capcut/` sound files, the ZIP without a save folder, the warning that the pictures changed since a take.
  - The code is in `js/30-film-package.js` (25 to 29 were taken).
  - The `capcut/` files are a choice that is off at first, because the main editor is Resolve. They are mixed a minute at a time, not a scene at a time.
  - The volume of music, effects and room tone is in the XML as a level; whether Resolve takes it is not known. Fades are only listed in the README (the `capcut/` files have them in the sound).
  - A ZIP holds the whole film only up to 1.5 GB.
  - Takes made before this have no record of their pictures, so a changed picture is not warned for them.
  - Fixed after a check of stage 2: "what is new" of parts compares the whole episode (and says which part a shot went to); an export is remembered only when the whole package is out; the whole film can be exported from the list of episodes (series) and from an episode without shots; the CapCut steps say where to leave a gap; a part's README lists its own shots' warnings only.
  - Not built: the free space check (a browser cannot read the free space of a chosen folder) and subtitles in a second language (a line has no field for a translation).
- Editors and versions tested, and what each one said: none. **Not tested in an editor.**
- Path field needed or not: built; which way works better is for the user's test.
- Frame rate used: by default the one most seconds of clips have; the user can choose another.
- New `?v=` number: 29
- Open points: the test above with real clips. The MP4 reader was run on built files and on one MP4 of Windows, not on a clip of this user and not on HEVC. The ZIP was not unzipped by Windows or a phone; its sums are checked in the browser test.
