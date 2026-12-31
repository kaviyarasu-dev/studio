// An MP4 that says what it holds (size, frame rate, frames, channels) and cannot be played: enough for the
// edit package, which reads only that. `scale` / `tick` is the frame rate, so 24000 / 1001 is 23.976.
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
const box = (type, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([u32(body.length + 8), Buffer.from(type), body]); };
const zero = n => Buffer.alloc(n);

const trak = (handler, scale, entry, runs) => box('trak', box('mdia',
  box('mdhd', zero(12), u32(scale), u32(runs.reduce((sum, [n, d]) => sum + n * d, 0))),
  box('hdlr', zero(8), Buffer.from(handler), zero(12)),
  box('minf', box('stbl', box('stsd', zero(4), u32(1), entry), box('stts', zero(4), u32(runs.length), ...runs.flatMap(([n, d]) => [u32(n), u32(d)]))))));

export function makeMp4({ width = 1280, height = 720, scale = 24, tick = 1, frames = 96, channels = 2, soundFirst = false, codec = 'avc1', runs = null, filler = 1000 } = {}) {
  const video = trak('vide', scale, box(codec, zero(24), u16(width), u16(height), zero(50)), runs || [[frames, tick]]);
  const sound = channels ? trak('soun', 48000, box('mp4a', zero(16), u16(channels), u16(16), zero(4), u32(48000 * 65536)), [[Math.round(frames * tick / scale * 48000), 1]]) : Buffer.alloc(0);
  return Buffer.concat([box('ftyp', Buffer.from('isom'), zero(4)), box('mdat', zero(filler)), box('moov', ...(soundFirst ? [sound, video] : [video, sound]))]);
}
