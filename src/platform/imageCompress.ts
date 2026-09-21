import imageCompression from "browser-image-compression";

export const PHOTO_LIMITS = { maxSizeMB: 0.3, maxWidthOrHeight: 1600, fileType: "image/jpeg" } as const;

export interface CompressedImage {
  blob: Blob;
  width: number;
  height: number;
}

type CompressOptions = { maxSizeMB: number; maxWidthOrHeight: number; fileType: string; useWebWorker: boolean };
type Compressor = (file: File, options: CompressOptions) => Promise<Blob>;
type Measurer = (blob: Blob) => Promise<{ width: number; height: number }>;

export async function readImageSize(blob: Blob): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(blob);
  try {
    return { width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
}

const defaultCompressor: Compressor = (file, options) => imageCompression(file, options);

/** Compress any picked image to JPEG, long edge <= 1600px, <= 0.3 MB. deps are for tests. */
export async function compressToJpeg(file: File, deps: { compress?: Compressor; measure?: Measurer } = {}): Promise<CompressedImage> {
  const compress = deps.compress ?? defaultCompressor;
  const measure = deps.measure ?? readImageSize;
  const blob = await compress(file, { ...PHOTO_LIMITS, useWebWorker: true });
  const { width, height } = await measure(blob);
  return { blob, width, height };
}
