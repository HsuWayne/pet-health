import { Hono } from "hono";
import type { Pet, Schedule } from "../../src/data/types";
import { buildIcs } from "../../src/domain/ics/buildIcs";
import type { AppEnv } from "../env";
import { icsResponse } from "./response";

export const icsRoutes = new Hono<AppEnv>();

/** Fixed per-household feed: Calendar apps re-fetch it, so schedule edits show up by themselves. */
icsRoutes.get("/:token", async (c) => {
  const household = await c.env.DB.prepare("SELECT id FROM households WHERE ics_token = ?").bind(c.req.param("token")).first<{ id: string }>();
  if (!household) return c.text("not found", 404);
  const { results } = await c.env.DB.prepare("SELECT table_name, data FROM sync_rows WHERE household_id = ? AND table_name IN ('pets', 'schedules') AND deleted_at IS NULL")
    .bind(household.id)
    .all<{ table_name: string; data: string }>();
  const only = c.req.query("pet");
  const pets = results
    .filter((r) => r.table_name === "pets")
    .map((r) => JSON.parse(r.data) as Pet)
    .filter((p) => !p.deletedAt && !p.archivedAt && (!only || p.id === only));
  const petIds = new Set(pets.map((p) => p.id));
  const schedules = results
    .filter((r) => r.table_name === "schedules")
    .map((r) => JSON.parse(r.data) as Schedule)
    .filter((s) => !s.deletedAt && s.active && petIds.has(s.petId));
  const calendarName = only && pets.length === 1 ? `${pets[0].name} 提醒` : "寵物健康記錄";
  return icsResponse(buildIcs({ schedules, pets, now: new Date(), calendarName }));
});
