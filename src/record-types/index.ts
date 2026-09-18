import { registerRecordType } from "./registry";
import { noteType } from "./note";
import { weightType } from "./weight";
import type { RecordTypeDef } from "./types";

export { getRecordType, listRecordTypes, payloadSchemasByCode } from "./registry";
export type { Category, RecordFormProps, RecordFormValues, RecordTypeDef } from "./types";
export { CATEGORY_CLASS, CATEGORY_LABEL } from "./types";

// Registration order == display order in pickers and settings.
// forEach over a mixed-payload array cannot be typed with a single generic P,
// so the elements are widened to the default RecordTypeDef here.
([weightType, noteType] as RecordTypeDef[]).forEach(registerRecordType);
