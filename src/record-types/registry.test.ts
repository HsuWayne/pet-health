import { Circle } from "lucide-react";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { _resetRegistry, getRecordType, listRecordTypes, payloadSchemasByCode, registerRecordType } from "@/record-types/registry";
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
