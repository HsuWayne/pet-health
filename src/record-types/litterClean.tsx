import { Shovel } from "lucide-react";
import { z } from "zod";
import type { RecordTypeDef } from "./types";

const schema = z.object({});
type LitterCleanPayload = z.infer<typeof schema>;

export const litterCleanType: RecordTypeDef<LitterCleanPayload> = {
  code: "litter_clean",
  label: "清貓砂",
  icon: Shovel,
  category: "grooming",
  species: ["cat"],
  payloadSchema: schema,
  defaultPayload: {},
  Form: null,
  summary: () => "已清理",
};
