// Draws the Share image picture (web/lib/share/ride-image.ts says what's on it) on a canvas, 1080
// pixels square, light or dark. A canvas rather than the page's own HTML so it comes out
// the same on every system, whatever the app's theme or window size.

import type { RideImage } from "@/lib/share/ride-image";
import { MARK_PATH } from "~/app/brand";

export const LOOKS = [
  { id: "light", name: "Light" },
  { id: "dark", name: "Dark" },
] as const;
export type Look = (typeof LOOKS)[number]["id"];

export const SIZE = 1080;
const PAD = 72;
const WIDE = SIZE - PAD * 2;
const FONT = '"Archivo Variable", "Archivo", system-ui, sans-serif';

interface Theme {
  ground: string;
  ink: string;
  muted: string;
  rule: string;
  mark: string;
  heart: string;
  /** By zone; 0 is a ride without an FTP. */
  zones: string[];
}

const THEMES: Record<Look, Theme> = {
  light: { ground: "#ffffff", ink: "#0e1014", muted: "#5b606a", rule: "#e3e5e9", mark: "#2b55d6", heart: "#b8232a", zones: ["#8aa2e6", "#d5dae6", "#b2c0ea", "#8aa2e6", "#6283e2", "#3f66db", "#2b55d6", "#1b3593"] },
  dark: { ground: "#0b0c0f", ink: "#ffffff", muted: "#b4b4b4", rule: "#2a2b30", mark: "#4f7dff", heart: "#ec5f74", zones: ["#2f4a96", "#2b2f3a", "#2b3a68", "#2f4a96", "#3a60c8", "#4f7dff", "#7599ff", "#a3bcff"] },
};

type Ctx = CanvasRenderingContext2D;

function type(ctx: Ctx, size: number, weight: number, spacing = 0) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  // Older web views can't space letters on a canvas; the type is only a little wider there.
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${spacing}px`;
}

function clip(ctx: Ctx, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  const letters = [...text];
  while (letters.length && ctx.measureText(`${letters.join("").trimEnd()}…`).width > width) letters.pop();
  return `${letters.join("").trimEnd()}…`;
}

/** Text at the largest size that fits one line, else on two lines at the smallest. Returns the last baseline. */
function fitted(ctx: Ctx, text: string, y: number, sizes: number[], weight: number, tight: number): number {
  for (const size of sizes) {
    type(ctx, size, weight, size * tight);
    if (ctx.measureText(text).width <= WIDE) {
      ctx.fillText(text, PAD, y + size * 0.8);
      return y + size * 0.8;
    }
  }
  const size = sizes[sizes.length - 1];
  const words = text.split(/\s+/);
  let first = "";
  while (words.length && ctx.measureText(`${first} ${words[0]}`.trim()).width <= WIDE) first = `${first} ${words.shift()}`.trim();
  // One word wider than the picture.
  if (!first) first = words.shift() ?? "";
  ctx.fillText(clip(ctx, first, WIDE), PAD, y + size * 0.8);
  if (!words.length) return y + size * 0.8;
  ctx.fillText(clip(ctx, words.join(" "), WIDE), PAD, y + size * 1.85);
  return y + size * 1.85;
}

function brand(ctx: Ctx, t: Theme) {
  type(ctx, 38, 650, -0.4);
  const width = ctx.measureText("Lactic").width;
  ctx.fillStyle = t.ink;
  ctx.fillText("Lactic", SIZE - PAD - width, PAD + 32);
  ctx.save();
  ctx.translate(SIZE - PAD - width - 14 - 42, PAD - 4);
  ctx.scale(2.1, 2.1);
  ctx.translate(-2, -3);
  ctx.fillStyle = t.mark;
  ctx.fill(new Path2D(MARK_PATH));
  ctx.restore();
}

function day(ctx: Ctx, t: Theme, image: RideImage) {
  type(ctx, 34, 400);
  ctx.fillStyle = t.muted;
  ctx.fillText(image.day, PAD, PAD + 30);
}

/** A line through points that may have gaps. */
function trace(ctx: Ctx, points: (number | null)[], x: number, width: number, y: (v: number) => number) {
  ctx.beginPath();
  let pen = false;
  points.forEach((v, i) => {
    if (v === null) return void (pen = false);
    const at = x + (points.length > 1 ? i / (points.length - 1) : 0) * width;
    if (pen) ctx.lineTo(at, y(v));
    else ctx.moveTo(at, y(v));
    pen = true;
  });
  ctx.stroke();
}

/** The chart in the box. Heart rate gets the top third to itself, so the two lines never cross. */
function chart(ctx: Ctx, t: Theme, image: RideImage, box: { x: number; y: number; w: number; h: number }) {
  const { x, y, w, h } = box;
  const c = image.chart;
  const floor = y + h;
  ctx.lineJoin = "round";
  if (c.kind === "route") {
    const height = (v: number) => floor - h * (0.08 + v * 0.8);
    ctx.beginPath();
    ctx.moveTo(x, floor);
    c.profile.forEach((v, i) => ctx.lineTo(x + (i / (c.profile.length - 1)) * w, height(v)));
    ctx.lineTo(x + w, floor);
    ctx.fillStyle = t.zones[2];
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = t.mark;
    trace(ctx, c.profile, x, w, height);
  }
  if (c.kind !== "power") return;
  const share = c.heart ? 0.6 : 1;
  for (const b of c.blocks) {
    // Whole pixels, so neighbours meet without a seam.
    const from = Math.round(x + b.from * w);
    const to = Math.round(x + b.to * w);
    ctx.fillStyle = t.zones[b.zone];
    ctx.fillRect(from, floor - b.height * h * share, to - from, b.height * h * share);
  }
  if (c.power) {
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = t.ink;
    trace(ctx, c.power, x, w, (v) => floor - v * h * share);
  }
  if (c.heart) {
    ctx.lineWidth = 4;
    ctx.strokeStyle = t.heart;
    const room = c.power ? h * 0.3 : h * 0.85;
    trace(ctx, c.heart, x, w, (v) => y + room - v * room);
  }
}

function overview(ctx: Ctx, t: Theme, image: RideImage) {
  day(ctx, t, image);
  brand(ctx, t);
  ctx.fillStyle = t.ink;
  let y = fitted(ctx, image.title, 134, [84, 76, 68, 60], 680, -0.035);
  if (image.line) {
    type(ctx, 38, 400);
    ctx.fillStyle = t.muted;
    y += 58;
    ctx.fillText(clip(ctx, image.line, WIDE), PAD, y);
  }
  const floor = 858;
  const top = Math.max(y + 56, 388);
  chart(ctx, t, image, { x: PAD, y: top, w: WIDE, h: floor - top });
  ctx.fillStyle = t.rule;
  ctx.fillRect(PAD, floor, WIDE, 2);

  // Each total is as wide as it needs; what's left over goes between them.
  const widths = image.stats.map((s) => {
    type(ctx, 30, 400);
    const label = ctx.measureText(s.label).width + (s.heart && image.chart.kind === "power" ? 40 : 0);
    type(ctx, 66, 600, -2);
    let value = ctx.measureText(s.value).width;
    type(ctx, 32, 400);
    if (s.unit) value += 10 + ctx.measureText(s.unit).width;
    return Math.max(label, value);
  });
  const spare = WIDE - widths.reduce((a, b) => a + b, 0);
  const gap = image.stats.length > 3 ? spare / (image.stats.length - 1) : 96;
  let x = PAD;
  image.stats.forEach((s, i) => {
    type(ctx, 30, 400);
    ctx.fillStyle = t.muted;
    ctx.fillText(s.label, x, 928);
    if (s.heart && image.chart.kind === "power" && image.chart.heart) {
      const at = x + ctx.measureText(s.label).width + 12;
      ctx.fillStyle = t.heart;
      ctx.fillRect(at, 915, 26, 6);
    }
    type(ctx, 66, 600, -2);
    ctx.fillStyle = t.ink;
    ctx.fillText(s.value, x, 1000);
    const value = ctx.measureText(s.value).width;
    type(ctx, 32, 400);
    ctx.fillStyle = t.muted;
    ctx.fillText(s.unit, x + value + 10, 1000);
    x += widths[i] + gap;
  });
}

/** Draws the picture once its typeface is ready. */
export async function drawRideImage(canvas: HTMLCanvasElement, image: RideImage, look: Look): Promise<void> {
  await Promise.all([400, 600, 720].map((w) => document.fonts.load(`${w} 40px ${FONT}`))).catch(() => undefined);
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const t = THEMES[look];
  ctx.fillStyle = t.ground;
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.textBaseline = "alphabetic";
  overview(ctx, t, image);
}

/** The picture as a PNG file. */
export async function rideImagePng(image: RideImage, look: Look): Promise<Blob> {
  const canvas = document.createElement("canvas");
  await drawRideImage(canvas, image, look);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!blob) throw new Error("The image couldn't be made.");
  return blob;
}
