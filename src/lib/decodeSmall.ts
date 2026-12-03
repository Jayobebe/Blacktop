/**
 * A picked photo decoded already shrunk, never at full size first: a phone
 * camera's 12 to 50 megapixels decode to hundreds of MB, and on Android the
 * system then kills the app's web view, which comes back as a white screen and
 * Home (the Binder's second side of a licence, 2026-12-03). The size is read
 * from the file's own header (JPEG, PNG, WebP), the bitmap asked for at about
 * the size wanted, and only a file whose size can't be read is decoded whole.
 */

async function headerSize(file: Blob): Promise<{ w: number; h: number } | null> {
  try {
    const b = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
    // PNG: IHDR straight after the signature.
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
      const v = new DataView(b.buffer);
      return { w: v.getUint32(16), h: v.getUint32(20) };
    }
    // WebP: VP8X / VP8 / VP8L.
    if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) {
      const tag = String.fromCharCode(b[12], b[13], b[14], b[15]);
      if (tag === 'VP8X') return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
      if (tag === 'VP8 ') return { w: (b[26] | (b[27] << 8)) & 0x3fff, h: (b[28] | (b[29] << 8)) & 0x3fff };
      if (tag === 'VP8L') {
        const n = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
        return { w: (n & 0x3fff) + 1, h: ((n >> 14) & 0x3fff) + 1 };
      }
    }
    // JPEG: walk the markers to the first start-of-frame.
    if (b[0] === 0xff && b[1] === 0xd8) {
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) {
          i++;
          continue;
        }
        const m = b[i + 1];
        if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
          i += 2;
          continue;
        }
        const len = (b[i + 2] << 8) | b[i + 3];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
        i += 2 + len;
      }
    }
  } catch {
    /* unknown */
  }
  return null;
}

/** The picture, its longer side about `maxSide` (never bigger than it came). */
export async function decodeSmall(file: Blob, maxSide: number): Promise<ImageBitmap> {
  const size = await headerSize(file);
  if (size && size.w > 0 && size.h > 0 && Math.max(size.w, size.h) > maxSide) {
    const k = maxSide / Math.max(size.w, size.h);
    try {
      // One side only: the other follows the picture's own shape, whichever way up EXIF turns it.
      return await createImageBitmap(file, {
        imageOrientation: 'from-image',
        resizeQuality: 'high',
        ...(size.w >= size.h ? { resizeWidth: Math.round(size.w * k) } : { resizeHeight: Math.round(size.h * k) }),
      });
    } catch {
      /* a browser without resize: whole */
    }
  }
  return createImageBitmap(file, { imageOrientation: 'from-image' });
}

/** Lets a canvas's memory go at once (phones hold it until collected otherwise). */
export function releaseCanvas(c: HTMLCanvasElement) {
  c.width = 1;
  c.height = 1;
}
