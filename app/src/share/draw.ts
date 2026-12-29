// Draws the Share image picture (web/lib/share/ride-image.ts says what's on it) on a canvas, 1080
// pixels square, light or dark. A canvas rather than the page's own HTML so it comes out
// the same on every system, whatever the app's theme or window size.

import { COLUMNS, type RideImage } from "@/lib/share/ride-image";
import { MARK_PATH } from "~/app/brand";

export const LOOKS = [
  { id: "light", name: "Light" },
  { id: "dark", name: "Dark" },
] as const;
export type Look = (typeof LOOKS)[number]["id"];

export const SIZE = 1080;
const PAD = 72;
const WIDE = SIZE - PAD * 2;
/** The width of the color key beside a total. */
const KEY = 44;
const FONT = '"Archivo Variable", "Archivo", system-ui, sans-serif';

interface Theme {
  ground: string;
  ink: string;
  muted: string;
  rule: string;
  mark: string;
  /** From easy to all out. */
  heat: string[];
}

const THEMES: Record<Look, Theme> = {
  light: { ground: "#ffffff", ink: "#0e1014", muted: "#5b606a", rule: "#e3e5e9", mark: "#2b55d6", heat: ["#c3d0f5", "#5f82e6", "#7a55d8", "#dd3f74", "#ff7a3c", "#ffa63d"] },
  dark: { ground: "#0b0c0f", ink: "#ffffff", muted: "#b4b4b4", rule: "#2a2b30", mark: "#4f7dff", heat: ["#24429c", "#4f7dff", "#9b6bff", "#ff5f8a", "#ff8f45", "#ffc25a"] },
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

const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);

function heatColor(t: Theme, heat: number): string {
  const at = Math.max(0, Math.min(1, heat)) * (t.heat.length - 1);
  const i = Math.min(Math.floor(at), t.heat.length - 2);
  const mix = (c: number) => Math.round(channel(t.heat[i], c) + (channel(t.heat[i + 1], c) - channel(t.heat[i], c)) * (at - i));
  return `rgb(${mix(0)}, ${mix(1)}, ${mix(2)})`;
}

function rounded(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  // Older web views have no roundRect; square corners do there.
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
  ctx.fill();
}

/** The ride as one solid shape with the logo's square steps, colored along its length. */
function chart(ctx: Ctx, t: Theme, image: RideImage, top: number, floor: number) {
  const wide = WIDE / COLUMNS;
  // The logo's steps are 2.5 wide and 4 tall; half that height keeps more of the ride's shape.
  const rise = (wide * (4 / 2.5)) / 2;
  const rows = Math.floor((floor - top) / rise);
  image.columns.forEach((c, i) => {
    const tall = Math.max(1, Math.round(c.height * rows)) * rise;
    // Whole pixels, so neighbors meet without a seam.
    const from = Math.round(PAD + i * wide);
    const to = Math.round(PAD + (i + 1) * wide);
    ctx.fillStyle = heatColor(t, c.heat);
    ctx.fillRect(from, Math.round(floor - tall), to - from, Math.round(tall));
  });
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
  chart(ctx, t, image, top, floor);
  ctx.fillStyle = t.rule;
  ctx.fillRect(PAD, floor, WIDE, 2);

  // Each total is as wide as it needs; what's left over goes between them.
  const widths = image.stats.map((s) => {
    type(ctx, 30, 400);
    const label = ctx.measureText(s.label).width + (s.key ? KEY + 12 : 0);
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
    if (s.key) {
      const at = x + ctx.measureText(s.label).width + 12;
      const key = ctx.createLinearGradient(at, 0, at + KEY, 0);
      t.heat.forEach((color, k) => key.addColorStop(k / (t.heat.length - 1), color));
      ctx.fillStyle = key;
      rounded(ctx, at, 913, KEY, 10, 5);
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
