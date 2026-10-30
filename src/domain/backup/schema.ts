import { z } from "zod";
import { INVENTORY_UNITS, TOY_CATEGORIES } from "@/data/types";
import { EXPENSE_CATEGORY_CODES } from "@/domain/expense/categories";

const iso = z.iso.datetime({ offset: true });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const petSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  species: z.enum(["dog", "cat"]),
  photoId: z.string().optional(),
  photoFocus: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), scale: z.number().min(1).max(4) }).optional(),
  birthday: day.optional(),
  homecomingDate: day.optional(),
  sex: z.enum(["male", "female", "unknown"]),
  breed: z.string().optional(),
  neutered: z.boolean().optional(),
  chip: z
    .object({ number: z.string(), brand: z.string().optional(), registeredAt: day.optional(), registeredBy: z.string().optional() })
    .optional(),
  chipHistory: z.array(z.object({ date: day, event: z.string(), note: z.string().optional() })),
  mother: z
    .object({ chipNumber: z.string().optional(), breed: z.string().optional(), birthYear: z.number().optional(), litterNo: z.number().optional() })
    .optional(),
  anniversaries: z.array(z.object({ id: z.string(), name: z.string(), icon: z.string(), date: day, remind: z.boolean() })),
  archivedAt: iso.optional(),
  createdAt: iso,
  updatedAt: iso,
  deletedAt: iso.optional(),
});

export const recordSchema = z.object({
  id: z.string().min(1),
  petId: z.string().min(1),
  type: z.string().min(1),
  occurredAt: iso,
  endedAt: iso.optional(),
  note: z.string().optional(),
  photoIds: z.array(z.string()),
  payload: z.record(z.string(), z.unknown()),
  source: z.enum(["manual", "todo", "import"]),
  scheduleId: z.string().optional(),
  occurrenceKey: z.string().optional(),
  createdAt: iso,
  updatedAt: iso,
  deletedAt: iso.optional(),
});

export const photoMetaSchema = z.object({
  id: z.string().min(1),
  width: z.int().min(1),
  height: z.int().min(1),
  byteSize: z.int().min(0),
  createdAt: iso,
});

export const settingSchema = z.object({ key: z.string().min(1), value: z.unknown() });

const time = z.string().regex(/^\d{2}:\d{2}$/);
const weekday = z.int().min(0).max(6);

export const scheduleRuleSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("daily"), times: z.array(time).min(1).max(6) }),
  z.object({ kind: z.literal("weekly"), weekdays: z.array(weekday).min(1).max(7), time }),
  z.object({ kind: z.literal("monthly"), dayOfMonth: z.int().min(1).max(31), time, everyMonths: z.int().min(2).max(24).optional() }),
  z.object({ kind: z.literal("interval"), everyDays: z.int().min(1).max(365), time }),
  z.object({ kind: z.literal("once"), date: day, time }),
]);

export const scheduleSchema = z.object({
  id: z.string().min(1),
  petId: z.string().min(1),
  recordType: z.string().min(1),
  title: z.string().min(1),
  rule: scheduleRuleSchema,
  alertMinutesBefore: z.int().min(0),
  payloadTemplate: z.record(z.string(), z.unknown()).optional(),
  active: z.boolean(),
  startDate: day,
  endDate: day.optional(),
  createdAt: iso,
  updatedAt: iso,
  deletedAt: iso.optional(),
});

export const inventorySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(40),
  unit: z.enum(INVENTORY_UNITS),
  packageSize: z.number().positive(),
  links: z
    .array(z.object({ scheduleId: z.string().min(1), qtyPerEvent: z.number().positive() }))
    .min(1)
    .refine((links) => new Set(links.map((l) => l.scheduleId)).size === links.length, "排程重複"),
  stockQty: z.number().min(0),
  stockAt: day,
  leadDays: z.int().min(0).max(60),
  expenseCategory: z.enum(EXPENSE_CATEGORY_CODES),
  lastPurchasedAt: day.optional(),
  createdAt: iso,
  updatedAt: iso,
  deletedAt: iso.optional(),
});

export const toySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(40),
  category: z.enum(TOY_CATEGORIES),
  petId: z.string().min(1).nullable(),
  photoId: z.string().optional(),
  favorite: z.boolean(),
  cleaningIntervalDays: z.int().min(1).max(365).optional(),
  cleanings: z.array(day).max(50).refine((d) => new Set(d).size === d.length, "清洗日重複"),
  archivedAt: iso.optional(),
  createdAt: iso,
  updatedAt: iso,
  deletedAt: iso.optional(),
});

export const manifestSchema = z.object({
  app: z.literal("pet-health"),
  schemaVersion: z.int().min(1),
  exportedAt: iso,
  counts: z.object({ pets: z.int().min(0), records: z.int().min(0), photos: z.int().min(0), schedules: z.int().min(0).optional(), inventory: z.int().min(0).optional(), toys: z.int().min(0).optional() }),
});

export const backupDataSchema = z.object({
  pets: z.array(petSchema),
  records: z.array(recordSchema),
  photos: z.array(photoMetaSchema),
  settings: z.array(settingSchema),
  schedules: z.array(scheduleSchema).default([]),
  inventory: z.array(inventorySchema).default([]),
  toys: z.array(toySchema).default([]),
});

export type BackupData = z.infer<typeof backupDataSchema>;
export type BackupManifest = z.infer<typeof manifestSchema>;
export type PhotoMeta = z.infer<typeof photoMetaSchema>;

export interface BackupBundle {
  manifest: BackupManifest;
  data: BackupData;
  photos: Map<string, Uint8Array>;
}
