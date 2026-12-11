import { inflateRawSync, deflateSync, crc32, constants } from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

export function decodePng(buffer) {
  if (!buffer.subarray(0, 8).equals(SIGNATURE)) {
    throw new Error('not a PNG');
  }

  let offset = 8;
  let header;
  let palette;
  let transparency;
  const data = [];

  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('latin1', offset + 4, offset + 8);
    const body = buffer.subarray(offset + 8, Math.min(buffer.length, offset + 8 + length));
    offset += 12 + length;

    if (type === 'IHDR') {
      header = {
        width: body.readUInt32BE(0),
        height: body.readUInt32BE(4),
        bitDepth: body[8],
        colorType: body[9],
        interlace: body[12],
      };
    } else if (type === 'PLTE') {
      palette = body;
    } else if (type === 'tRNS') {
      transparency = body;
    } else if (type === 'IDAT') {
      data.push(body);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (!header) {
    throw new Error('PNG without IHDR');
  }
  if (header.interlace) {
    throw new Error('interlaced PNGs are not supported');
  }

  const { width, height, bitDepth, colorType } = header;
  // Wynncraft's server pack corrupts chunk and zlib checksums, so inflate the raw deflate stream.
  const raw = inflateRawSync(Buffer.concat(data).subarray(2), { finishFlush: constants.Z_SYNC_FLUSH });
  const channels = CHANNELS[colorType];
  const bitsPerPixel = channels * bitDepth;
  const stride = Math.ceil((width * bitsPerPixel) / 8);
  const bytesPerPixel = Math.max(1, bitsPerPixel >> 3);
  const scanlines = Buffer.alloc(stride * height);
  let previous = Buffer.alloc(stride);

  for (let y = 0; y < height; y += 1) {
    const start = y * (stride + 1);
    const filter = raw[start];
    const line = Buffer.from(raw.subarray(start + 1, start + 1 + stride));

    for (let x = 0; x < stride; x += 1) {
      const left = x >= bytesPerPixel ? line[x - bytesPerPixel] : 0;
      const up = previous[x];
      const upLeft = x >= bytesPerPixel ? previous[x - bytesPerPixel] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      }
      line[x] = (line[x] + predictor) & 0xff;
    }

    line.copy(scanlines, y * stride);
    previous = line;
  }

  const pixels = new Uint8ClampedArray(width * height * 4);
  const maxValue = (1 << bitDepth) - 1;
  const sample = (row, index) => {
    if (bitDepth === 8) return scanlines[row * stride + index];
    if (bitDepth === 16) return scanlines[row * stride + index * 2];
    const bit = index * bitDepth;
    const byte = scanlines[row * stride + (bit >> 3)];
    return (byte >> (8 - bitDepth - (bit & 7))) & maxValue;
  };
  const scale = bitDepth >= 8 ? 1 : 255 / maxValue;
  const transparentKey = transparency && colorType !== 3
    ? Array.from({ length: transparency.length >> 1 }, (_, i) => {
      const value = transparency.readUInt16BE(i * 2);
      return bitDepth === 16 ? value >> 8 : value;
    })
    : null;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const out = (y * width + x) * 4;
      const base = x * channels;
      if (colorType === 3) {
        const index = sample(y, x);
        pixels[out] = palette[index * 3];
        pixels[out + 1] = palette[index * 3 + 1];
        pixels[out + 2] = palette[index * 3 + 2];
        pixels[out + 3] = transparency && index < transparency.length ? transparency[index] : 255;
      } else if (colorType === 0 || colorType === 4) {
        const raw = sample(y, base);
        pixels[out] = raw * scale;
        pixels[out + 1] = raw * scale;
        pixels[out + 2] = raw * scale;
        if (colorType === 4) pixels[out + 3] = sample(y, base + 1) * scale;
        else pixels[out + 3] = transparentKey && raw === transparentKey[0] ? 0 : 255;
      } else {
        const rgb = [sample(y, base), sample(y, base + 1), sample(y, base + 2)];
        pixels.set(rgb, out);
        if (colorType === 6) pixels[out + 3] = sample(y, base + 3);
        else pixels[out + 3] = transparentKey && rgb.every((value, i) => value === transparentKey[i]) ? 0 : 255;
      }
    }
  }

  return { width, height, pixels };
}

function chunk(type, body) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length);
  const typeAndBody = Buffer.concat([Buffer.from(type, 'latin1'), body]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(typeAndBody) >>> 0);
  return Buffer.concat([length, typeAndBody, checksum]);
}

export function encodePng({ width, height, pixels }) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;

  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    Buffer.from(pixels.buffer, pixels.byteOffset + y * width * 4, width * 4).copy(rows, y * (width * 4 + 1) + 1);
  }

  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function createImage(width, height) {
  return { width, height, pixels: new Uint8ClampedArray(width * height * 4) };
}

export function cropImage(image, x, y, width, height) {
  const out = createImage(width, height);
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const from = ((y + row) * image.width + x + column) * 4;
      const to = (row * width + column) * 4;
      out.pixels.set(image.pixels.subarray(from, from + 4), to);
    }
  }
  return out;
}

export function opaqueBounds(image) {
  let minX = image.width;
  let minY = image.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      if (image.pixels[(y * image.width + x) * 4 + 3] > 0) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }
  return maxX < 0 ? null : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

export function blendOver(target, source) {
  const { pixels: dst } = target;
  const { pixels: src } = source;
  for (let i = 0; i < dst.length; i += 4) {
    const alpha = src[i + 3] / 255;
    if (alpha === 0) continue;
    const keep = 1 - alpha;
    const outAlpha = alpha + (dst[i + 3] / 255) * keep;
    for (let c = 0; c < 3; c += 1) {
      dst[i + c] = (src[i + c] * alpha + dst[i + c] * (dst[i + 3] / 255) * keep) / outAlpha;
    }
    dst[i + 3] = outAlpha * 255;
  }
}
