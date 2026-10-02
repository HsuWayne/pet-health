import { BedDouble } from "lucide-react";
import { z } from "zod";
import type { RecordTypeDef } from "./types";

const schema = z.object({});
type BeddingWashPayload = z.infer<typeof schema>;

export const beddingWashType: RecordTypeDef<BeddingWashPayload> = {
  code: "bedding_wash",
  label: "洗寢具",
  icon: BedDouble,
  category: "grooming",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: {},
  Form: null,
  summary: () => "已清洗",
};
