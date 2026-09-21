import { useState } from "react";
import { toast } from "sonner";
import { photoRepo } from "@/data/repos/photoRepo";
import { pickImage } from "@/platform/camera";
import { compressToJpeg } from "@/platform/imageCompress";

/** Pick -> compress -> store. Resolves to the new photo id, or null when cancelled or failed. */
export function usePhotoCapture() {
  const [busy, setBusy] = useState(false);

  async function capture(source: "camera" | "library"): Promise<string | null> {
    const file = await pickImage(source);
    if (!file) return null;
    setBusy(true);
    try {
      const { blob, width, height } = await compressToJpeg(file);
      const photo = await photoRepo.add(blob, width, height);
      return photo.id;
    } catch (err) {
      console.error(err);
      toast.error("照片處理失敗,請再試一次");
      return null;
    } finally {
      setBusy(false);
    }
  }

  return { busy, capture };
}
