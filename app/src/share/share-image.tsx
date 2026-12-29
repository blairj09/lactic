// Share image on a ride's page: a picture of the ride, light or dark, to add to a Strava post
// or send to anyone. Strava only lets riders add photos themselves, so the picture is saved (or
// handed to the phone's share sheet) and the rider adds it there.

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { button, Result } from "@/components/ui";
import type { RideImage } from "@/lib/share/ride-image";
import { base64, safeName, saveBytes } from "~/data/export";
import { stravaActivityUrl, stravaUploadFor } from "~/integrations/strava";
import { saveImage, shareImage } from "~/phone/plugin";
import { isPhone, openExternal } from "~/platform/native";
import { drawRideImage, LOOKS, rideImagePng, SIZE, type Look } from "./draw";

/** The look picked last time, on this device. */
const LOOK_KEY = "share.look";
const savedLook = (): Look => LOOKS.find((l) => l.id === localStorage.getItem(LOOK_KEY))?.id ?? "light";

export function ShareImageButton({ rideId, image, date }: { rideId: string; image: RideImage; /** YYYY-MM-DD, for the file's name. */ date: string }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button type="button" className={button.small} onClick={() => setOpen(true)}>
        Share image
      </button>
      {open && createPortal(<ShareImageDialog rideId={rideId} image={image} file={`${date} ${safeName(image.title)}.png`} onClose={close} />, document.body)}
    </>
  );
}

function Picture({ image, look }: { image: RideImage; look: Look }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) void drawRideImage(canvas.current, image, look);
  }, [image, look]);
  return <canvas ref={canvas} width={SIZE} height={SIZE} role="img" aria-label={`${image.title}. ${image.line}`} className="block aspect-square w-full rounded-lg border border-line" />;
}

type Outcome = { ok: boolean; message: string } | null;

function ShareImageDialog({ rideId, image, file, onClose }: { rideId: string; image: RideImage; file: string; onClose: () => void }) {
  const phone = isPhone();
  const [look, setLook] = useState<Look>(savedLook);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Outcome>(null);
  const [strava, setStrava] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void stravaUploadFor(rideId).then((u) => setStrava(u?.status === "sent" && u.stravaId ? stravaActivityUrl(u.stravaId) : null)).catch(() => undefined);
  }, [rideId]);

  useEffect(() => {
    // First in line, so Escape closes this and not the ride's sheet under it.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", key, true);
    const before = document.activeElement;
    panel.current?.focus();
    return () => {
      window.removeEventListener("keydown", key, true);
      if (before instanceof HTMLElement) before.focus();
    };
  }, [onClose]);

  const pick = (id: Look) => {
    setLook(id);
    setResult(null);
    localStorage.setItem(LOOK_KEY, id);
  };

  async function act(work: () => Promise<string | null>) {
    setBusy(true);
    setResult(null);
    try {
      const message = await work();
      if (message) setResult({ ok: true, message });
    } catch (e) {
      setResult({ ok: false, message: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }
  const bytes = async () => new Uint8Array(await (await rideImagePng(image, look)).arrayBuffer());

  const save = () =>
    act(async () => {
      if (phone) {
        await saveImage(file, base64(await bytes()));
        return "Saved to your photos.";
      }
      return (await saveBytes(file, await bytes(), { name: "PNG image", extensions: ["png"] })) ? "Saved." : null;
    });
  const share = () =>
    act(async () => {
      await shareImage(file, base64(await bytes()));
      return null;
    });
  const copy = () =>
    act(async () => {
      // The picture goes in as a promise: Safari's engine only allows a copy that starts in the click itself.
      await navigator.clipboard.write([new ClipboardItem({ "image/png": rideImagePng(image, look) })]);
      return "Copied.";
    });

  return (
    <div className={`fixed inset-0 z-50 flex bg-black/50 ${phone ? "items-end" : "items-center justify-center p-6"}`} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-image-title"
        className={`max-h-full w-full space-y-4 overflow-y-auto border border-line bg-surface shadow-2xl outline-none ${
          phone ? "rounded-t-2xl px-5 pt-5 pb-[max(env(safe-area-inset-bottom),20px)]" : "max-w-md rounded-xl p-6"
        }`}
      >
        <div className="flex items-center justify-between">
          <h2 id="share-image-title" className="text-xl font-semibold tracking-tight">
            Share image
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 flex h-8 w-8 items-center justify-center rounded-md text-xl text-muted hover:bg-raised hover:text-ink">
            ×
          </button>
        </div>

        <Picture image={image} look={look} />

        <div role="radiogroup" aria-label="Look" className="grid grid-cols-2 gap-1 rounded-lg bg-raised p-1">
          {LOOKS.map((l) => (
            <button
              key={l.id}
              type="button"
              role="radio"
              aria-checked={look === l.id}
              onClick={() => pick(l.id)}
              className={`h-8 rounded-md text-sm transition-colors ${look === l.id ? "bg-surface font-medium text-ink shadow-sm" : "text-muted hover:text-ink"}`}
            >
              {l.name}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          {result && (
            <div className="mr-auto text-sm">
              <Result ok={result.ok}>{result.message}</Result>
              {result.ok && strava && (
                <button type="button" className="text-muted underline decoration-rule underline-offset-2 hover:text-ink" title="In Strava: Edit Activity, then Add Photos/Videos" onClick={() => void openExternal(strava)}>
                  Add it on Strava
                </button>
              )}
            </div>
          )}
          <button type="button" className={button.secondary} disabled={busy} onClick={() => void (phone ? save() : copy())}>
            {phone ? "Save image" : "Copy image"}
          </button>
          <button type="button" className={button.primary} disabled={busy} onClick={() => void (phone ? share() : save())}>
            {phone ? "Share" : "Save image"}
          </button>
        </div>
      </div>
    </div>
  );
}
