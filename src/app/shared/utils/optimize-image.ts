/** Resize without upscaling and encode WebP; preserve a smaller original. */
export async function optimizeImage(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    if (file.type === 'image/webp' && scale === 1 && file.size <= 512 * 1024) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image encoding unavailable');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const encode = (quality: number) =>
      new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('Image encoding failed'))),
          'image/webp',
          quality,
        ),
      );
    let result = await encode(0.84);
    if (result.size > 600 * 1024) result = await encode(0.76);
    if (result.type !== 'image/webp' || result.size >= file.size) return file;
    return new File([result], file.name.replace(/\.[^.]+$/, '') + '.webp', { type: 'image/webp' });
  } finally {
    bitmap.close();
  }
}
