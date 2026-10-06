import { registerRecordType } from "./registry";
import type { RecordTypeDef } from "./types";
import { feedingType } from "./feeding";
import { waterType } from "./water";
import { weightType } from "./weight";
import { poopType } from "./poop";
import { peeType } from "./pee";
import { litterCleanType } from "./litterClean";
import { groomingType } from "./grooming";
import { beddingWashType } from "./beddingWash";
import { medicationType } from "./medication";
import { comboVaccineType, dewormingType, rabiesVaccineType } from "./productTypes";
import { skinType } from "./skin";
import { jointType } from "./joint";
import { conditionType } from "./condition";
import { outingType } from "./outing";
import { friendType } from "./friend";
import { vetVisitType } from "./vetVisit";
import { expenseType } from "./expense";
import { noteType } from "./note";

export { getRecordType, listRecordTypes, payloadSchemasByCode, templateSummary } from "./registry";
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
  beddingWashType,
  medicationType,
  dewormingType,
  rabiesVaccineType,
  comboVaccineType,
  skinType,
  jointType,
  conditionType,
  outingType,
  friendType,
  vetVisitType,
  expenseType,
  noteType,
] as RecordTypeDef[]).forEach(registerRecordType);
