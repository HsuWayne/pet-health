import type { Pet, PetRecord, Toy } from "@/data/types";

/** Photo ids still in use: pet avatars, attachments of records that are not soft-deleted, and toys that are not soft-deleted (archived ones included). */
export function referencedPhotoIds(pets: Pet[], records: PetRecord[], toys: Toy[]): Set<string> {
  const referenced = new Set<string>();
  for (const p of pets) if (p.photoId) referenced.add(p.photoId);
  for (const r of records) if (!r.deletedAt) r.photoIds.forEach((id) => referenced.add(id));
  for (const t of toys) if (!t.deletedAt && t.photoId) referenced.add(t.photoId);
  return referenced;
}
