import { registerRecordType } from "./registry";
import type { RecordTypeDef } from "./types";
import { feedingType } from "./feeding";
import { waterType } from "./water";
import { weightType } from "./weight";
import { poopType } from "./poop";
import { peeType } from "./pee";
import { litterCleanType } from "./litterClean";
import { groomingType } from "./grooming";
import { medicationType } from "./medication";
import { skinType } from "./skin";
import { outingType } from "./outing";
import { vetVisitType } from "./vetVisit";
import { noteType } from "./note";

export { getRecordType, listRecordTypes, payloadSchemasByCode } from "./registry";
export type { Category, RecordForm, RecordFormProps, RecordFormValues, RecordTypeDef } from "./types";
export { CATEGORY_CLASS, CATEGORY_LABEL } from "./types";

// Registration order == display order in pickers and settings.
([
  feedingType,
  waterType,
  weightType,
  poopType,
  peeType,
  litterCleanType,
  groomingType,
  medicationType,
  skinType,
  outingType,
  vetVisitType,
  noteType,
] as RecordTypeDef[]).forEach(registerRecordType);
