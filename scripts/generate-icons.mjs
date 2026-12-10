// Gera build/icon.png (512x512) e build/icon.ico (multi-tamanho 16..256) a partir do ícone oficial Friendo Finanças.
// Usa apenas recursos nativos do Node + zlib (zero dependências externas).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const buildDir = path.resolve(__dirname, '../build');
fs.mkdirSync(buildDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (width * 4 + 1);
    raw[rowOff] = 0;
    rgba.copy(raw, rowOff + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function inRoundedRect(x, y, size, radius) {
  const rx = Math.max(0, Math.abs(x - (size - 1) / 2) - (size / 2 - radius));
  const ry = Math.max(0, Math.abs(y - (size - 1) / 2) - (size / 2 - radius));
  return rx * rx + ry * ry <= radius * radius;
}

// Geometria exata do "f" oficial do Friendo (escala 512x512):
// Haste vertical x:[236..292], y:[146..407] + barra horizontal x:[191..352], y:[181..230] + arco superior
function inFriendoGlyph(nx, ny) {
  // nx, ny em coordenadas 0..512
  // Barra horizontal
  if (nx >= 191 && nx <= 352 && ny >= 181 && ny <= 230) return true;
  // Haste vertical abaixo do arco
  if (nx >= 236 && nx <= 292 && ny >= 146 && ny <= 407) return true;
  // Topo direito horizontal (espessura exata de 56px = 122 - 66, alinhado à curva)
  if (nx >= 316 && nx <= 355 && ny >= 66 && ny <= 122) return true;
  // Curva superior esquerda (externa centro 316,146 raio 83; interna centro 316,146 raio 24 = 316-292, união contínua!)
  if (nx >= 236 && nx <= 316 && ny >= 63 && ny <= 146) {
    const dx = 316 - nx;
    const dy = 146 - ny;
    const dist = Math.hypot(dx, dy);
    if (dist <= 80 && dist >= 24) return true;
  }
  return false;
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const radius = size * (112 / 512);
  const samples = 4; // 4x4 supersampling para bordas suaves
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let bgHits = 0;
      let fgHits = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const px = x + (sx + 0.5) / samples;
          const py = y + (sy + 0.5) / samples;
          if (inRoundedRect(px, py, size, radius)) {
            bgHits++;
            const nx = (px / size) * 512;
            const ny = (py / size) * 512;
            if (inFriendoGlyph(nx, ny)) fgHits++;
          }
        }
      }
      const total = samples * samples;
      const off = (y * size + x) * 4;
      if (bgHits === 0) {
        rgba[off] = 0;
        rgba[off + 1] = 0;
        rgba[off + 2] = 0;
        rgba[off + 3] = 0;
      } else {
        const t = fgHits / bgHits;
        // #d8304b (216, 48, 75) -> #ffffff (255, 255, 255)
        rgba[off] = Math.round(216 + (255 - 216) * t);
        rgba[off + 1] = Math.round(48 + (255 - 48) * t);
        rgba[off + 2] = Math.round(75 + (255 - 75) * t);
        rgba[off + 3] = Math.round((bgHits / total) * 255);
      }
    }
  }
  return encodePng(size, size, rgba);
}

function buildIco(pngEntries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngEntries.length, 4);

  const dirEntries = [];
  let offset = 6 + pngEntries.length * 16;
  for (const { size, png } of pngEntries) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += png.length;
  }
  return Buffer.concat([header, ...dirEntries, ...pngEntries.map((e) => e.png)]);
}

const png512 = renderIcon(512);
fs.writeFileSync(path.join(buildDir, 'icon.png'), png512);

const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const icoPngs = icoSizes.map((size) => ({ size, png: renderIcon(size) }));
fs.writeFileSync(path.join(buildDir, 'icon.ico'), buildIco(icoPngs));

console.log('Generated build/icon.png (512x512) and build/icon.ico (16..256).');
