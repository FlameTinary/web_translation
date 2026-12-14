import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUTPUT_DIR = path.resolve(process.cwd(), 'public', 'icons');
const SIZES = [16, 32, 48, 128];

// Precompute CRC32 table for PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, crcInput, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp01((pax * bax + pay * bay) / (bax * bax + bay * bay));
  const dx = pax - bax * h;
  const dy = pay - bay * h;
  return Math.hypot(dx, dy);
}

function sdRoundedBox(px, py, cx, cy, halfW, halfH, r) {
  const dx = Math.abs(px - cx) - halfW + r;
  const dy = Math.abs(py - cy) - halfH + r;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const aa = 1.2 / size;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Normalized coords in [-1, 1]
      const nx = ((x + 0.5) / size) * 2 - 1;
      const ny = ((y + 0.5) / size) * 2 - 1;

      const distCircle = Math.hypot(nx, ny) - 0.92;
      const circleAlpha = 1 - smoothstep(-aa, aa, distCircle);

      if (circleAlpha <= 0) {
        continue;
      }

      // Coral-rose gradient background (#ff6f8a top-left -> #e94868 bottom-right)
      const grad = clamp01((nx + ny + 2) / 4);
      let r = 255 * (1 - grad) + 233 * grad;
      let g = 111 * (1 - grad) + 72 * grad;
      let b = 138 * (1 - grad) + 104 * grad;

      // Subtle inner ring highlight
      const ringDist = Math.abs(Math.hypot(nx, ny) - 0.84) - 0.02;
      const ringAlpha = (1 - smoothstep(-aa, aa, ringDist)) * 0.16;
      r = r * (1 - ringAlpha) + 255 * ringAlpha;
      g = g * (1 - ringAlpha) + 255 * ringAlpha;
      b = b * (1 - ringAlpha) + 255 * ringAlpha;

      // White translation motif:
      // Left-top card outline + "A" shape; Right-bottom solid card + "文" strokes
      const stroke = 0.065;

      // Back card (top-left): rounded rect border
      const backOuter = sdRoundedBox(nx, ny, -0.17, -0.17, 0.34, 0.34, 0.1);
      const backInner = sdRoundedBox(nx, ny, -0.17, -0.17, 0.25, 0.25, 0.05);
      const backCard = Math.max(backOuter, -backInner);

      // "A" strokes inside top-left card
      const aLeft = sdSegment(nx, ny, -0.17, -0.32, -0.3, -0.02) - 0.036;
      const aRight = sdSegment(nx, ny, -0.17, -0.32, -0.04, -0.02) - 0.036;
      const aBar = sdSegment(nx, ny, -0.25, -0.12, -0.09, -0.12) - 0.032;
      const aShape = Math.min(aLeft, aRight, aBar);

      // Front card (bottom-right)
      const frontCard = sdRoundedBox(nx, ny, 0.19, 0.19, 0.34, 0.34, 0.1);

      // "文" strokes carved in coral inside front card
      const wenTop = sdSegment(nx, ny, 0.19, 0.0, 0.19, 0.08) - 0.034;
      const wenBar = sdSegment(nx, ny, 0.01, 0.11, 0.37, 0.11) - 0.032;
      const wenLeft = sdSegment(nx, ny, 0.29, 0.11, 0.05, 0.37) - 0.032;
      const wenRight = sdSegment(nx, ny, 0.09, 0.13, 0.35, 0.37) - 0.032;
      const wenCutout = Math.min(wenTop, wenBar, wenLeft, wenRight);

      // Clear area around front card so back card doesn't collide
      const frontGuard = sdRoundedBox(nx, ny, 0.19, 0.19, 0.4, 0.4, 0.13);
      const backTrimmed = Math.max(Math.min(backCard, aShape), -frontGuard);

      // Front solid card minus "文" cutout
      const frontFinal = Math.max(frontCard, -wenCutout);

      // Small bidirectional curve arrows at top-right & bottom-left
      const arrow1 = Math.min(
        sdSegment(nx, ny, 0.24, -0.44, 0.44, -0.44) - stroke * 0.42,
        sdSegment(nx, ny, 0.44, -0.44, 0.44, -0.24) - stroke * 0.42
      );
      const arrow2 = Math.min(
        sdSegment(nx, ny, -0.44, 0.24, -0.44, 0.44) - stroke * 0.42,
        sdSegment(nx, ny, -0.44, 0.44, -0.24, 0.44) - stroke * 0.42
      );

      const motifDist = Math.min(backTrimmed, frontFinal, arrow1, arrow2);
      const motifAlpha = 1 - smoothstep(-aa, aa, motifDist);

      const finalR = Math.round(r * (1 - motifAlpha) + 255 * motifAlpha);
      const finalG = Math.round(g * (1 - motifAlpha) + 255 * motifAlpha);
      const finalB = Math.round(b * (1 - motifAlpha) + 255 * motifAlpha);
      const finalA = Math.round(circleAlpha * 255);

      const idx = (y * size + x) * 4;
      rgba[idx] = finalR;
      rgba[idx + 1] = finalG;
      rgba[idx + 2] = finalB;
      rgba[idx + 3] = finalA;
    }
  }

  return encodePng(size, size, rgba);
}

fs.mkdirSync(OUTPUT_DIR, { recursive: true });
for (const size of SIZES) {
  const png = renderIcon(size);
  const target = path.join(OUTPUT_DIR, `icon-${size}.png`);
  fs.writeFileSync(target, png);
  console.log(`Generated ${path.relative(process.cwd(), target)} (${png.length} bytes)`);
}
