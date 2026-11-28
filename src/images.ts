// Image handling, all on the phone: shrink camera images to a sensible size and make thumbnails.

export interface ProcessedImage {
  full: Blob;
  thumb: Blob;
  width: number;
  height: number;
}

async function toBitmap(src: Blob | HTMLCanvasElement): Promise<ImageBitmap | HTMLCanvasElement> {
  if (src instanceof HTMLCanvasElement) return src;
  try {
    // Respect EXIF orientation from phone cameras.
    return await createImageBitmap(src, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  } catch {
    const url = URL.createObjectURL(src);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext('2d')!.drawImage(img, 0, 0);
      return c;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function draw(src: ImageBitmap | HTMLCanvasElement, maxSide: number) {
  const w = src.width;
  const h = src.height;
  const s = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * s);
  c.height = Math.round(h * s);
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

function jpeg(c: HTMLCanvasElement, q: number): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not process the image'))), 'image/jpeg', q));
}

/** Photos are kept at up to 2400 px on the long side; report pages at up to 2800 px so small print stays readable. */
export async function processImage(src: Blob | HTMLCanvasElement, kind: 'photo' | 'page' = 'photo'): Promise<ProcessedImage> {
  const bmp = await toBitmap(src);
  const full = draw(bmp, kind === 'page' ? 2800 : 2400);
  const thumb = draw(full, 360);
  if ('close' in bmp) bmp.close();
  return { full: await jpeg(full, kind === 'page' ? 0.85 : 0.88), thumb: await jpeg(thumb, 0.72), width: full.width, height: full.height };
}

export function isPdf(f: File) {
  return f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
}
