// Photos: 2560 px on the long side at JPEG 0.85 (about 1-1.5 MB). Three times SnagBricks's 800 px.
export const MAX_SIDE = 2560;
export const QUALITY = 0.85;

export async function resizePhoto(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const s = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', QUALITY));
  return { blob, w: c.width, h: c.height };
}

export async function thumbUrl(blob, side = 240) {
  const bmp = await createImageBitmap(blob);
  const s = side / Math.max(bmp.width, bmp.height);
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}
