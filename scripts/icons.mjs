// Genera los íconos PNG de la app (bomba pixel art) sin dependencias.
import zlib from 'node:zlib';

const ART = [
  '..........yy....',
  '.........y..y...',
  '........kk...o..',
  '.......kk.......',
  '.....kkkkkk.....',
  '...kkkkkkkkkk...',
  '..kkwwkkkkkkkk..',
  '..kwwkkkkkkkkk..',
  '.kkwkkkkkkkkkkk.',
  '.kkkkkkkkkkkkkk.',
  '.kkkkkkkkkkkkkk.',
  '.kkkkkkkkkkkkkk.',
  '..kkkkkkkkkkkk..',
  '..kkkkkkkkkkkk..',
  '...kkkkkkkkkk...',
  '.....kkkkkk.....',
];
const PAL = { k: [29, 29, 43], w: [190, 196, 230], y: [255, 210, 63], o: [255, 106, 0] };
const BG = [255, 90, 31];
const BG2 = [255, 210, 63];

function crcTable() {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
}
const TABLE = crcTable();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

export function iconPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const pad = Math.round(size * 0.14);
  const cell = (size - pad * 2) / 16;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let col = (Math.floor(x / (size / 8)) + Math.floor(y / (size / 8))) % 2 ? BG : BG2;
      if ((Math.floor(x / (size / 8)) + Math.floor(y / (size / 8))) % 2 === 0) col = [255, 150, 40];
      const ax = Math.floor((x - pad) / cell);
      const ay = Math.floor((y - pad) / cell);
      if (ax >= 0 && ay >= 0 && ax < 16 && ay < 16) {
        const ch = ART[ay][ax];
        if (PAL[ch]) col = PAL[ch];
      }
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = col[0];
      raw[o + 1] = col[1];
      raw[o + 2] = col[2];
      raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
