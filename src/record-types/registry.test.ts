import { Circle } from "lucide-react";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { _resetRegistry, getRecordType, listRecordTypes, payloadSchemasByCode, registerRecordType, templateSummary } from "@/record-types/registry";
import type { RecordTypeDef } from "@/record-types/types";

function def(code: string, species: RecordTypeDef["species"]): RecordTypeDef<{ n: number }> {
  return {
    code,
    label: code,
    icon: Circle,
    category: "health",
    species,
    payloadSchema: z.object({ n: z.number() }),
    defaultPayload: { n: 1 },
    Form: null,
    summary: () => code,
  };
}

describe("record type registry", () => {
  beforeEach(() => _resetRegistry());

  it("registers and looks up by code", () => {
    registerRecordType(def("a", ["dog", "cat"]));
    expect(getRecordType("a")?.label).toBe("a");
    expect(getRecordType("zzz")).toBeUndefined();
  });

  it("lists in registration order and filters by species", () => {
    registerRecordType(def("dogonly", ["dog"]));
    registerRecordType(def("both", ["dog", "cat"]));
    registerRecordType(def("catonly", ["cat"]));
    expect(listRecordTypes().map((d) => d.code)).toEqual(["dogonly", "both", "catonly"]);
    expect(listRecordTypes("cat").map((d) => d.code)).toEqual(["both", "catonly"]);
  });

  it("throws on duplicate code", () => {
    registerRecordType(def("a", ["dog"]));
    expect(() => registerRecordType(def("a", ["dog"]))).toThrow(/duplicate/i);
  });

  it("exposes payload schemas by code", () => {
    registerRecordType(def("a", ["dog"]));
    const schemas = payloadSchemasByCode();
    expect(schemas.a.safeParse({ n: 2 }).success).toBe(true);
    expect(schemas.a.safeParse({ n: "x" }).success).toBe(false);
  });
});

describe("templateSummary", () => {
  const feeding: RecordTypeDef = {
    ...def("feeding", ["dog"]),
    payloadSchema: z.object({ food: z.string(), amount: z.number().optional() }),
    defaultPayload: { food: "飼料" },
    summary: (r) => {
      const p = r.payload as { food: string; amount?: number };
      return p.amount ? `${p.food} ${p.amount}g` : p.food;
    },
  };

  it("is undefined when the schedule has no template", () => {
    expect(templateSummary(feeding, undefined)).toBeUndefined();
  });

  it("summarises the template laid over the type defaults", () => {
    expect(templateSummary(feeding, { amount: 50 })).toBe("飼料 50g");
  });

  it("is undefined when the template no longer fits the type's schema", () => {
    expect(templateSummary(feeding, { amount: "x" })).toBeUndefined();
  });
});
