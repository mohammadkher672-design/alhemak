/**
 * Compress any uploaded image file client-side to WebP targeting ~150KB
 * before storing locally or uploading to Supabase Storage.
 */
export interface CompressedImageResult {
  dataUrl: string;
  sizeKB: number;
  mimeType: string;
}

export async function compressImageToWebP(
  file: File,
  options: { maxDimension?: number; targetBytes?: number } = {}
): Promise<CompressedImageResult> {
  const maxDimension = options.maxDimension ?? 1280;
  const targetBytes = options.targetBytes ?? 150 * 1024;

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('ملف الصورة غير صالح'));
    image.src = dataUrl;
  });

  let width = img.naturalWidth;
  let height = img.naturalHeight;
  if (width > maxDimension || height > maxDimension) {
    const ratio = Math.min(maxDimension / width, maxDimension / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      dataUrl,
      sizeKB: Math.round(file.size / 1024),
      mimeType: file.type,
    };
  }
  ctx.drawImage(img, 0, 0, width, height);

  let quality = 0.82;
  let output = canvas.toDataURL('image/webp', quality);
  let byteEstimate = estimateBase64Bytes(output);

  // Progressively step down quality until under target ~150KB
  while (byteEstimate > targetBytes && quality > 0.35) {
    quality -= 0.1;
    output = canvas.toDataURL('image/webp', quality);
    byteEstimate = estimateBase64Bytes(output);
  }

  // Fallback scale-down if still over target size
  if (byteEstimate > targetBytes && Math.max(width, height) > 720) {
    const scale = 720 / Math.max(width, height);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    output = canvas.toDataURL('image/webp', 0.65);
    byteEstimate = estimateBase64Bytes(output);
  }

  return {
    dataUrl: output,
    sizeKB: Math.max(1, Math.round(byteEstimate / 1024)),
    mimeType: output.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg',
  };
}

function estimateBase64Bytes(dataUrl: string): number {
  const base64 = dataUrl.split(',')[1] || '';
  return Math.floor((base64.length * 3) / 4);
}
