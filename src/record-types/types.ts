import type { LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import type { UseFormReturn } from "react-hook-form";
import type { ZodType } from "zod";
import type { PetRecord, Species } from "@/data/types";

export type Category = "feeding" | "grooming" | "medical" | "health" | "activity";

export const CATEGORY_LABEL: Record<Category, string> = {
  feeding: "餵養",
  grooming: "清潔美容",
  medical: "醫療",
  health: "健康觀察",
  activity: "活動與其他",
};

/** Tailwind classes bound to the category color tokens in src/styles/tokens.css. */
export const CATEGORY_CLASS: Record<Category, { dot: string; text: string; soft: string }> = {
  feeding: { dot: "bg-cat-feeding", text: "text-cat-feeding", soft: "bg-cat-feeding/15" },
  grooming: { dot: "bg-cat-grooming", text: "text-cat-grooming", soft: "bg-cat-grooming/15" },
  medical: { dot: "bg-cat-medical", text: "text-cat-medical", soft: "bg-cat-medical/15" },
  health: { dot: "bg-cat-health", text: "text-cat-health", soft: "bg-cat-health/15" },
  activity: { dot: "bg-cat-activity", text: "text-cat-activity", soft: "bg-cat-activity/15" },
};

/** Shape of the record form. occurredAt / endedAt are datetime-local strings until submit. */
export interface RecordFormValues {
  occurredAt: string;
  endedAt?: string;
  note?: string;
  payload: Record<string, unknown>;
}

export type RecordForm = UseFormReturn<RecordFormValues>;

export interface RecordFormProps {
  form: RecordForm;
  species: Species;
  /** The pet the record is for; "" while the schedule form has none selected. */
  petId: string;
}

export interface RecordTypeDef<P extends Record<string, unknown> = Record<string, unknown>> {
  code: string;
  label: string;
  icon: LucideIcon;
  category: Category;
  /**
   * Species this type is shown for by default (type picker, quick-record defaults).
   * Never used to reject a save: users may enable any type per species in settings.
   */
  species: Species[];
  /** Show an "ended at" field (outing). */
  hasDuration?: boolean;
  /** The envelope note is the content (note type). */
  noteRequired?: boolean;
  payloadSchema: ZodType<P>;
  /** Form initial values. M2 todos overlay schedule.payloadTemplate on top before validating. */
  defaultPayload: P;
  /** Overrides applied on top of defaultPayload for the form only (e.g. leave a number empty). */
  formDefaults?: Record<string, unknown>;
  /** After a manual save, offer to create a reminder with this repeat when the pet has none for this type. */
  suggestSchedule?: "monthly" | "yearly";
  /** Payload fields. null when the type has no payload fields. */
  Form: ComponentType<RecordFormProps> | null;
  summary: (record: PetRecord) => string;
}
