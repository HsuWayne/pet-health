import { StickyNote } from "lucide-react";
import { z } from "zod";
import type { RecordTypeDef } from "./types";

const schema = z.object({});
type NotePayload = z.infer<typeof schema>;

export const noteType: RecordTypeDef<NotePayload> = {
  code: "note",
  label: "備註",
  icon: StickyNote,
  category: "activity",
  species: ["dog", "cat"],
  noteRequired: true,
  payloadSchema: schema,
  defaultPayload: {},
  Form: null,
  summary: (r) => (r.note ?? "").slice(0, 40),
};
