// A small playable video for the tests. Headless Chrome cannot record one, but a lossy WebP picture holds
// exactly one VP8 key frame, so pictures drawn on a canvas are packed into a WebM file here.
const uint = (n, size) => { const b = Buffer.alloc(size); b.writeUIntBE(n, 0, size); return b; };
const el = (id, ...parts) => {
  const body = Buffer.concat(parts.map(p => typeof p === 'string' ? Buffer.from(p) : p));
  const size = uint(body.length, 4);
  size[0] |= 0x10;   // a length written in 4 bytes
  return Buffer.concat([Buffer.from(id, 'hex'), size, body]);
};
const double = n => { const b = Buffer.alloc(8); b.writeDoubleBE(n); return b; };

const vp8 = webp => {
  for (let at = 12; at < webp.length;) {
    const type = webp.toString('latin1', at, at + 4), size = webp.readUInt32LE(at + 4);
    if (type === 'VP8 ') return webp.subarray(at + 8, at + 8 + size);
    at += 8 + size + size % 2;
  }
  throw new Error('no VP8 frame in the picture');
};

// `tab`: an open page of chrome.mjs
// `cuts`: times in seconds of hard cuts; between them the picture stays calm
export async function makeClip(tab, { width = 160, height = 90, seconds = 2, fps = 25, cuts = null } = {}) {
  const { result, exceptionDetails } = await tab.send('Runtime.evaluate', { returnByValue: true, expression: `(() => {
    const c = Object.assign(document.createElement('canvas'), { width: ${width}, height: ${height} }), x = c.getContext('2d');
    return Array.from({ length: ${seconds * fps} }, (_, i) => {
      const cuts = ${JSON.stringify(cuts)};
      x.fillStyle = cuts ? ['#c33', '#2a4', '#33c', '#aa2'][cuts.filter(t => i / ${fps} >= t).length % 4] : 'hsl(' + i * 7 + ' 80% 50%)'; x.fillRect(0, 0, c.width, c.height);
      x.fillStyle = '#fff'; x.fillRect(i * 3 % c.width, c.height / 3, 20, 20);
      return c.toDataURL('image/webp', 0.8).split(',')[1];
    });
  })()` });
  if (exceptionDetails) throw new Error('the test clip could not be drawn: ' + exceptionDetails.exception?.description);
  const frames = result.value.map(x => vp8(Buffer.from(x, 'base64')));

  const step = 1000 / fps;
  const clusters = Array.from({ length: seconds }, (_, s) => el('1f43b675', el('e7', uint(s * 1000, 4)),
    ...frames.slice(s * fps, (s + 1) * fps).map((f, i) => el('a3', Buffer.from([0x81]), uint(Math.round(i * step), 2), Buffer.from([0x80]), f))));
  const info = el('1549a966', el('2ad7b1', uint(1000000, 4)), el('4489', double(seconds * 1000)), el('4d80', 'test'), el('5741', 'test'));
  const tracks = el('1654ae6b', el('ae', el('d7', uint(1, 1)), el('73c5', uint(1, 1)), el('83', uint(1, 1)), el('86', 'V_VP8'),
    el('23e383', uint(Math.round(step * 1e6), 4)), el('e0', el('b0', uint(width, 2)), el('ba', uint(height, 2)))));
  const cues = at => el('1c53bb6b', ...clusters.map((_, s) => el('bb', el('b3', uint(s * 1000, 4)), el('b7', el('f7', uint(1, 1)), el('f1', uint(at[s], 4))))));
  let pos = info.length + tracks.length + cues(clusters.map(() => 0)).length;
  const at = clusters.map(c => { const here = pos; pos += c.length; return here; });
  const head = el('1a45dfa3', el('4286', uint(1, 1)), el('42f7', uint(1, 1)), el('42f2', uint(4, 1)), el('42f3', uint(8, 1)), el('4282', 'webm'), el('4287', uint(2, 1)), el('4285', uint(2, 1)));
  return { type: 'video/webm', body: Buffer.concat([head, el('18538067', info, tracks, cues(at), ...clusters)]) };
}
