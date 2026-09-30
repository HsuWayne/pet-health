import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useState } from "react";
import { photoRepo } from "@/data/repos/photoRepo";
import type { Photo } from "@/data/types";
import { photoDownloader } from "@/sync/photoDownloader";

/** Distinguishes "the query has not answered yet" from "the photo is not in the local table". */
const LOADING = Symbol("loading");

/**
 * Object URL for a stored photo; revoked automatically when the id changes or the component unmounts.
 * A photo that is not local is requested from the household's server storage; the live query picks it up when it lands.
 */
export function usePhotoUrl(photoId: string | undefined): string | undefined {
  const photo: Photo | undefined | typeof LOADING = useLiveQuery(() => (photoId ? photoRepo.get(photoId) : Promise.resolve(undefined)), [photoId], LOADING);
  const [url, setUrl] = useState<string>();

  useEffect(() => {
    if (photoId && photo === undefined) photoDownloader.ensure(photoId);
  }, [photoId, photo]);

  useEffect(() => {
    if (!photo || photo === LOADING) {
      setUrl(undefined);
      return;
    }
    const objectUrl = URL.createObjectURL(photo.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [photo]);

  return url;
}
