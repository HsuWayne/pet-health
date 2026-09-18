import { registerRecordType } from "./registry";
import type { RecordTypeDef } from "./types";
import { feedingType } from "./feeding";
import { waterType } from "./water";
import { weightType } from "./weight";
import { medicationType } from "./medication";
import { noteType } from "./note";

export { getRecordType, listRecordTypes, payloadSchemasByCode } from "./registry";
export type { Category, RecordFormProps, RecordFormValues, RecordTypeDef } from "./types";
export { CATEGORY_CLASS, CATEGORY_LABEL } from "./types";

// Registration order == display order in pickers and settings.
([feedingType, waterType, weightType, medicationType, noteType] as RecordTypeDef[]).forEach(registerRecordType);
