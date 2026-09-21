import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { photoRepo } from "@/data/repos/photoRepo";

/** Object URL for a stored photo; revoked automatically when the id changes or the component unmounts. */
export function usePhotoUrl(photoId: string | undefined): string | undefined {
  const photo = useLiveQuery(() => (photoId ? photoRepo.get(photoId) : Promise.resolve(undefined)), [photoId]);
  const [url, setUrl] = useState<string>();

  useEffect(() => {
    if (!photo) {
      setUrl(undefined);
      return;
    }
    const objectUrl = URL.createObjectURL(photo.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [photo]);

  return url;
}
