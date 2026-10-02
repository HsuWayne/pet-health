import type { PetRecord } from "@/data/types";
import { dayKey, fromDayKey } from "@/domain/time";
import { findNewFoods, foodKey, type NewFood } from "./newFoods";
import type { IsoRange } from "./range";

export const PREVENTIVE_TYPES = ["deworming", "rabies_vaccine", "combo_vaccine"] as const;
export type PreventiveType = (typeof PREVENTIVE_TYPES)[number];

export interface DatedValue {
  at: string;
  value: number;
}
export interface Count<K extends string | number = string> {
  key: K;
  count: number;
}

export interface WeightSection {
  hasData: boolean;
  /** Oldest first. */
  points: DatedValue[];
  /** Last minus first; only with two or more points. */
  deltaKg?: number;
  deltaPct?: number;
}
export interface SkinSection {
  hasData: boolean;
  count: number;
  avg: number;
  max: number;
  /** The highest itch level of each day, placed at local noon, oldest first. */
  daily: DatedValue[];
  /** Body part codes, the five most common. */
  parts: Count[];
  /** Symptom codes, the five most common. */
  symptoms: Count[];
  newFoods: NewFood[];
}
export interface ConditionSection {
  hasData: boolean;
  count: number;
  poorAppetiteDays: number;
  lowEnergyDays: number;
  vomitTotal: number;
  /** dayKeys, oldest first. */
  vomitDays: string[];
  others: { at: string; text: string }[];
}
export interface ExcretionSection {
  hasData: boolean;
  poopCount: number;
  abnormalCount: number;
  abnormalDays: string[];
  /** Consistency 1-7, only the levels that occurred, ascending. */
  consistency: Count<number>[];
  peeCount: number;
  peeMore: number;
  peeLess: number;
}
export interface JointSection {
  hasData: boolean;
  count: number;
  maxScore: number;
  scores: Count<number>[];
  limbs: Count[];
}
export interface FoodRow {
  name: string;
  count: number;
  firstAt: string;
  lastAt: string;
  isNew: boolean;
}
export interface FoodSection {
  hasData: boolean;
  foods: FoodRow[];
}
export interface MedRow {
  name: string;
  count: number;
  firstAt: string;
  lastAt: string;
  lastDose?: number;
  lastUnit?: string;
  lastRoute?: string;
}
export interface MedicationSection {
  hasData: boolean;
  meds: MedRow[];
}
export interface PreventiveRow {
  type: PreventiveType;
  latestAt?: string;
  latestProduct?: string;
  countInRange: number;
}
export interface PreventiveSection {
  hasData: boolean;
  rows: PreventiveRow[];
}
export interface VetRow {
  at: string;
  clinic: string;
  reason: string;
  diagnosis?: string;
}
export interface VetSection {
  hasData: boolean;
  visits: VetRow[];
}

export interface ReportData {
  weight: WeightSection;
  skin: SkinSection;
  condition: ConditionSection;
  excretion: ExcretionSection;
  joint: JointSection;
  food: FoodSection;
  medication: MedicationSection;
  preventive: PreventiveSection;
  vet: VetSection;
}

export interface ReportInput {
  /** Records of one pet; anything deleted or outside the range is ignored. */
  records: PetRecord[];
  /** Every feeding record of the pet, for the new-food rule. */
  feedingHistory: PetRecord[];
  latestPreventive: Partial<Record<PreventiveType, PetRecord>>;
  range: IsoRange;
}

const TOP = 5;

const payloadOf = (r: PetRecord): Record<string, unknown> => (r.payload ?? {}) as Record<string, unknown>;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const within = (v: unknown, min: number, max: number): v is number => isNum(v) && v >= min && v <= max;
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const round = (v: number, digits: number): number => Math.round(v * 10 ** digits) / 10 ** digits;
const compare = <T extends string | number>(a: T, b: T): number => (a < b ? -1 : a > b ? 1 : 0);

function bump<K>(counts: Map<K, number>, key: K): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}
/** Most frequent first; ties by key. */
function ranked<K extends string | number>(counts: Map<K, number>): Count<K>[] {
  return [...counts].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count || compare(a.key, b.key));
}
function byKey<K extends string | number>(counts: Map<K, number>): Count<K>[] {
  return [...counts].map(([key, count]) => ({ key, count })).sort((a, b) => compare(a.key, b.key));
}
function uniqueDays(isoTimes: string[]): string[] {
  return [...new Set(isoTimes.map((t) => dayKey(t)))].sort();
}
function noonIso(day: string): string {
  const d = fromDayKey(day);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).toISOString();
}

/** The first `max` items and how many were left out. */
export function capList<T>(items: T[], max = 10): { items: T[]; more: number } {
  return { items: items.slice(0, max), more: Math.max(0, items.length - max) };
}

function weightSection(rows: PetRecord[]): WeightSection {
  const points = rows.flatMap((r) => {
    const kg = payloadOf(r).kg;
    return isNum(kg) && kg > 0 ? [{ at: r.occurredAt, value: kg }] : [];
  });
  if (points.length < 2) return { hasData: points.length > 0, points };
  const first = points[0].value;
  const last = points[points.length - 1].value;
  return { hasData: true, points, deltaKg: round(last - first, 2), deltaPct: round(((last - first) / first) * 100, 1) };
}

function skinSection(rows: PetRecord[], newFoods: NewFood[]): SkinSection {
  const parts = new Map<string, number>();
  const symptoms = new Map<string, number>();
  const maxByDay = new Map<string, number>();
  let count = 0;
  let sum = 0;
  let max = 0;
  for (const r of rows) {
    const p = payloadOf(r);
    if (!within(p.itchLevel, 1, 10)) continue;
    count += 1;
    sum += p.itchLevel;
    max = Math.max(max, p.itchLevel);
    const day = dayKey(r.occurredAt);
    maxByDay.set(day, Math.max(maxByDay.get(day) ?? 0, p.itchLevel));
    for (const code of strs(p.bodyParts)) bump(parts, code);
    for (const code of strs(p.symptoms)) bump(symptoms, code);
  }
  return {
    hasData: count > 0,
    count,
    avg: count > 0 ? round(sum / count, 1) : 0,
    max,
    daily: [...maxByDay].sort((a, b) => compare(a[0], b[0])).map(([day, value]) => ({ at: noonIso(day), value })),
    parts: ranked(parts).slice(0, TOP),
    symptoms: ranked(symptoms).slice(0, TOP),
    newFoods,
  };
}

function conditionSection(rows: PetRecord[]): ConditionSection {
  const poorAppetite: string[] = [];
  const lowEnergy: string[] = [];
  const vomit: string[] = [];
  const others: { at: string; text: string }[] = [];
  let count = 0;
  let vomitTotal = 0;
  for (const r of rows) {
    const p = payloadOf(r);
    if (!within(p.appetite, 1, 3) || !within(p.energy, 1, 3) || !within(p.vomitCount, 0, 20)) continue;
    count += 1;
    if (p.appetite === 1) poorAppetite.push(r.occurredAt);
    if (p.energy === 1) lowEnergy.push(r.occurredAt);
    if (p.vomitCount > 0) vomit.push(r.occurredAt);
    vomitTotal += p.vomitCount;
    const other = str(p.other);
    if (other) others.push({ at: r.occurredAt, text: other });
  }
  return {
    hasData: count > 0,
    count,
    poorAppetiteDays: uniqueDays(poorAppetite).length,
    lowEnergyDays: uniqueDays(lowEnergy).length,
    vomitTotal,
    vomitDays: uniqueDays(vomit),
    others,
  };
}

function excretionSection(poops: PetRecord[], pees: PetRecord[]): ExcretionSection {
  const consistency = new Map<number, number>();
  const abnormal: string[] = [];
  let poopCount = 0;
  for (const r of poops) {
    const p = payloadOf(r);
    if (!within(p.consistency, 1, 7)) continue;
    poopCount += 1;
    bump(consistency, p.consistency);
    if (p.abnormal === true) abnormal.push(r.occurredAt);
  }
  let peeCount = 0;
  let peeMore = 0;
  let peeLess = 0;
  for (const r of pees) {
    const frequency = payloadOf(r).frequency;
    if (frequency !== "normal" && frequency !== "more" && frequency !== "less") continue;
    peeCount += 1;
    if (frequency === "more") peeMore += 1;
    if (frequency === "less") peeLess += 1;
  }
  return {
    hasData: poopCount + peeCount > 0,
    poopCount,
    abnormalCount: abnormal.length,
    abnormalDays: uniqueDays(abnormal),
    consistency: byKey(consistency),
    peeCount,
    peeMore,
    peeLess,
  };
}

function jointSection(rows: PetRecord[]): JointSection {
  const scores = new Map<number, number>();
  const limbs = new Map<string, number>();
  let count = 0;
  let maxScore = 0;
  for (const r of rows) {
    const p = payloadOf(r);
    if (!within(p.limpScore, 0, 3)) continue;
    count += 1;
    maxScore = Math.max(maxScore, p.limpScore);
    bump(scores, p.limpScore);
    for (const code of strs(p.affectedLimbs)) bump(limbs, code);
  }
  return { hasData: count > 0, count, maxScore, scores: byKey(scores), limbs: ranked(limbs) };
}

function foodSection(rows: PetRecord[], newFoods: NewFood[]): FoodSection {
  const newKeys = new Set(newFoods.map((f) => foodKey(f.name)));
  const groups = new Map<string, FoodRow>();
  for (const r of rows) {
    const name = str(payloadOf(r).food);
    if (!name) continue;
    const key = foodKey(name);
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { name, count: 1, firstAt: r.occurredAt, lastAt: r.occurredAt, isNew: newKeys.has(key) });
    } else {
      group.count += 1;
      group.lastAt = r.occurredAt;
      group.name = name;
    }
  }
  const foods = [...groups.values()].sort((a, b) => b.count - a.count || compare(a.name, b.name));
  return { hasData: foods.length > 0, foods };
}

function medicationSection(rows: PetRecord[]): MedicationSection {
  const groups = new Map<string, MedRow>();
  for (const r of rows) {
    const p = payloadOf(r);
    const name = str(p.name);
    if (!name) continue;
    const key = foodKey(name);
    const group = groups.get(key) ?? { name, count: 0, firstAt: r.occurredAt, lastAt: r.occurredAt };
    group.count += 1;
    group.name = name;
    group.lastAt = r.occurredAt;
    group.lastDose = isNum(p.dose) ? p.dose : undefined;
    group.lastUnit = str(p.unit) || undefined;
    group.lastRoute = str(p.route) || undefined;
    groups.set(key, group);
  }
  const meds = [...groups.values()].sort((a, b) => b.count - a.count || compare(a.name, b.name));
  return { hasData: meds.length > 0, meds };
}

function preventiveSection(rows: PetRecord[], latest: Partial<Record<PreventiveType, PetRecord>>): PreventiveSection {
  const result = PREVENTIVE_TYPES.map((type): PreventiveRow => {
    const last = latest[type];
    return {
      type,
      latestAt: last?.occurredAt,
      latestProduct: last ? str(payloadOf(last).product) || undefined : undefined,
      countInRange: rows.filter((r) => r.type === type).length,
    };
  });
  return { hasData: result.some((r) => r.latestAt !== undefined), rows: result };
}

function vetSection(rows: PetRecord[]): VetSection {
  const visits = rows
    .flatMap((r): VetRow[] => {
      const p = payloadOf(r);
      const clinic = str(p.clinic);
      const reason = str(p.reason);
      return clinic && reason ? [{ at: r.occurredAt, clinic, reason, diagnosis: str(p.diagnosis) || undefined }] : [];
    })
    .reverse();
  return { hasData: visits.length > 0, visits };
}

export function buildReport({ records, feedingHistory, latestPreventive, range }: ReportInput): ReportData {
  const rows = records.filter((r) => !r.deletedAt && r.occurredAt >= range.from && r.occurredAt <= range.to).sort((a, b) => compare(a.occurredAt, b.occurredAt));
  const of = (type: string) => rows.filter((r) => r.type === type);
  const newFoods = findNewFoods(feedingHistory, range);
  return {
    weight: weightSection(of("weight")),
    skin: skinSection(of("skin"), newFoods),
    condition: conditionSection(of("condition")),
    excretion: excretionSection(of("poop"), of("pee")),
    joint: jointSection(of("joint")),
    food: foodSection(of("feeding"), newFoods),
    medication: medicationSection(of("medication")),
    preventive: preventiveSection(rows, latestPreventive),
    vet: vetSection(of("vet_visit")),
  };
}
