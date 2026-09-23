import type { Pet, PetRecord } from "@/data/types";

/** Photo ids still in use: pet avatars plus attachments of records that are not soft-deleted. */
export function referencedPhotoIds(pets: Pet[], records: PetRecord[]): Set<string> {
  const referenced = new Set<string>();
  for (const p of pets) if (p.photoId) referenced.add(p.photoId);
  for (const r of records) if (!r.deletedAt) r.photoIds.forEach((id) => referenced.add(id));
  return referenced;
}
