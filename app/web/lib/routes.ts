// The rider's own routes for the Virtual route tab: course files (GPX, TCX or FIT) opened on the
// computer or the phone, or shared into the phone app, kept so they're there next time and on every
// paired device (the table syncs like the rest). The numbers come from the engine (engine/course).

import { courseFromFile, courseToKeep } from "./course";
import { readDrawing, storeDrawing, type Drawing } from "./engine/course/draw";
import { virtualCourseFromTrack } from "./engine/course/virtual";
import { packTrack, unpackTrack, type PackedTrack, type Track } from "./engine/race/track";
import type { createClient } from "./supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export interface SavedRoute {
  id: string;
  name: string;
  profile: ReturnType<typeof virtualCourseFromTrack>;
  /** Drawn in Lactic (so it can be edited), not a course file. */
  drawn: boolean;
}

/** Bigger than any real course file: a whole-day ride's GPX is a few MB. */
export const MAX_ROUTE_BYTES = 30 * 1024 * 1024;

/** What to call a route: the name in the file, else the file's name without its extension. */
export function routeName(fileName: string, inFile: string | null): string {
  const named = inFile?.trim();
  const base = fileName.replace(/^.*[\\/]/, "").replace(/\.(gpx|tcx|fit)$/i, "").replace(/[_]+/g, " ").trim();
  return (named || base || "Route").slice(0, 120);
}

/** The rider's routes, newest first. Empty before the table exists or when a row won't read. */
export async function loadRoutes(supabase: Supabase): Promise<SavedRoute[]> {
  const { data, error } = await supabase.from("virtual_routes").select("id, name, track, drawing, created_at").order("created_at", { ascending: false });
  if (error) return [];
  return (data ?? []).flatMap((row) => {
    try {
      return [{ id: row.id as string, name: row.name as string, profile: virtualCourseFromTrack(unpackTrack(row.track as PackedTrack)), drawn: row.drawing != null }];
    } catch {
      return [];
    }
  });
}

/** Reads a course file for a route. Throws with a rider-facing message when it isn't a course. */
export function readRouteFile(fileName: string, bytes: Uint8Array): { name: string; track: Track } {
  if (bytes.length > MAX_ROUTE_BYTES) throw new Error("That file is too big to be a course.");
  const track = courseFromFile(fileName, bytes);
  if (track.points.length < 2) throw new Error("That file has no route in it.");
  return { name: routeName(fileName, track.name), track };
}

/** Keeps a course read by readRouteFile as one of the rider's routes. */
export async function addRoute(supabase: Supabase, fileName: string, route: { name: string; track: Track }): Promise<string> {
  const { thin, elevationSource } = await courseToKeep(route.track);
  const { data, error } = await supabase
    .from("virtual_routes")
    .insert({ name: route.name, file_name: fileName.slice(0, 200), track: packTrack(thin), elevation_source: elevationSource })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as string;
}

export async function removeRoute(supabase: Supabase, id: string) {
  const { error } = await supabase.from("virtual_routes").delete().eq("id", id);
  if (error) throw error;
}

/** A drawn route as it was drawn, for editing. Null when there's no such route or it wasn't drawn. */
export async function loadDrawnRoute(supabase: Supabase, id: string): Promise<{ id: string; name: string; drawing: Drawing } | null> {
  const { data, error } = await supabase.from("virtual_routes").select("id, name, drawing").eq("id", id).maybeSingle();
  if (error || !data) return null;
  const drawing = readDrawing(data.drawing);
  return drawing ? { id: data.id as string, name: data.name as string, drawing } : null;
}

/**
 * Keeps a route drawn in Lactic, or saves changes to one (with its id). The track has heights when
 * the builder could look them up; otherwise they're looked up again here, else it's kept flat.
 */
export async function saveDrawnRoute(supabase: Supabase, route: { id?: string; name: string; drawing: Drawing; track: Track }): Promise<string> {
  if (route.drawing.points.length < 2) throw new Error("A route needs a start and a finish.");
  const hadHeights = route.track.points.every((p) => p.ele !== null);
  const { thin, elevationSource } = await courseToKeep(route.track);
  const row = {
    name: route.name.trim().slice(0, 120) || "My route",
    file_name: null,
    track: packTrack(thin),
    elevation_source: hadHeights || elevationSource === "terrain" ? "terrain" : null,
    drawing: storeDrawing(route.drawing),
  };
  if (route.id) {
    const { data, error } = await supabase.from("virtual_routes").update({ ...row, updated_at: new Date().toISOString() }).eq("id", route.id).select("id");
    if (error) throw error;
    if (!data?.length) throw new Error("That route isn't there any more.");
    return route.id;
  }
  const { data, error } = await supabase.from("virtual_routes").insert(row).select("id").single();
  if (error) throw error;
  return data.id as string;
}
