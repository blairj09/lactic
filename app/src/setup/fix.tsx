// A missing number or connection, set where the rider noticed it: a link that opens a small dialog
// over the page, saves, and leaves the page to carry on with it.

import { useEffect, useState } from "react";
import { saveBody, setFtp } from "@/app/actions";
import Dialog from "@/components/dialog";
import { button, input, Result, Segmented } from "@/components/ui";
import { feelLabel, saveRouteBike, useRouteBike } from "@/app/ride/route-bike";
import { FEEL_MAX, FEEL_MIN } from "@/lib/engine/course/route-plan";
import { heightIn, heightToCm, heightUnit, weightIn, weightToKg, weightUnit } from "@/lib/units";
import { useUnits } from "@/lib/use-units";
import { createClient } from "~/db/supabase-client";
import { PhoneSleepSetup } from "~/phone/setup-health";
import { isPhone } from "~/platform/native";
import { revalidatePath } from "~/shims/next-cache";
import { HealthSetup } from "./health";
import { guessFtp } from "./profile";
import { IntervalsConnect } from "./rides";

export type Fix = "ftp" | "weight" | "body" | "intervals" | "sleep" | "feel";

/** `onDone` runs once it's saved or connected, before the page reloads its numbers. */
export function FixLink({ fix, children, className = "text-ink underline underline-offset-4", onDone }: { fix: Fix; children: React.ReactNode; className?: string; onDone?: () => void }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const done = () => {
    close();
    onDone?.();
  };
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {children}
      </button>
      {open && <FixDialog fix={fix} onClose={close} onDone={done} />}
    </>
  );
}

function FixDialog({ fix, onClose, onDone }: { fix: Fix; onClose: () => void; onDone: () => void }) {
  switch (fix) {
    case "ftp":
      return (
        <Dialog title="Set your FTP" onClose={onClose}>
          <FtpFix onClose={onClose} onDone={onDone} />
        </Dialog>
      );
    case "weight":
      return (
        <Dialog title="Add your weight" onClose={onClose}>
          <BodyFix fields="weight" onClose={onClose} onDone={onDone} />
        </Dialog>
      );
    case "body":
      return (
        <Dialog title="About your body" line="Body composition is worked out from these." onClose={onClose}>
          <BodyFix fields="body" onClose={onClose} onDone={onDone} />
        </Dialog>
      );
    case "intervals":
      return (
        <Dialog title="Connect intervals.icu" line="Sends outside workouts to your bike computer, and brings in your rides." onClose={onClose}>
          <IntervalsConnect heading={false} onConnected={onDone} />
        </Dialog>
      );
    case "sleep": {
      const close = () => {
        revalidatePath("/", "layout");
        onDone();
      };
      return (
        <Dialog title="Sleep and recovery" line="Last night's sleep gives you a recovery score each morning." wide onClose={close}>
          {isPhone() ? <PhoneSleepSetup /> : <HealthSetup heading={false} />}
          <button type="button" className={`${button.primary} mt-5`} onClick={close}>
            Done
          </button>
        </Dialog>
      );
    }
    case "feel":
      return (
        <Dialog title="Trainer feel" line="How much of the road's grade the trainer gives you." onClose={onClose}>
          <FeelFix onClose={onClose} />
        </Dialog>
      );
  }
}

interface Saved {
  weight: number | null;
  height: number | null;
  birthDate: string;
  sex: "" | "male" | "female";
}

/** What's saved so far, so a dialog asks only for what's missing and keeps the rest. */
function useSaved(): Saved | null {
  const [saved, setSaved] = useState<Saved | null>(null);
  useEffect(() => {
    void createClient()
      .from("athlete_settings")
      .select("*")
      .maybeSingle()
      .then(({ data }) => setSaved({ weight: data?.weight_kg ?? null, height: data?.height_cm ?? null, birthDate: data?.birth_date ?? "", sex: data?.sex ?? "" }));
  }, []);
  return saved;
}

const tenth = (n: number) => Math.round(n * 10) / 10;

function useSave(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (work: () => Promise<{ ok: boolean; message: string }>) => {
    setBusy(true);
    setError(null);
    const r = await work().catch((e) => ({ ok: false, message: e instanceof Error ? e.message : String(e) }));
    setBusy(false);
    if (r.ok) onDone();
    else setError(r.message);
  };
  return { busy, error, setError, save };
}

function Footer({ busy, error, onClose }: { busy: boolean; error: string | null; onClose: () => void }) {
  return (
    <>
      {error && <Result ok={false}>{error}</Result>}
      <div className="flex items-center gap-4">
        <button type="submit" className={button.primary} disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" className={button.ghost} onClick={onClose}>
          Cancel
        </button>
      </div>
    </>
  );
}

function FtpFix({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const saved = useSaved();
  const units = useUnits();
  const [ftp, setValue] = useState("");
  const [guessed, setGuessed] = useState(false);
  /** Asked only when a guess needs it. */
  const [weight, setWeight] = useState<string | null>(null);
  const { busy, error, setError, save } = useSave(onDone);
  const typedKg = weight ? weightToKg(Number(weight), units) : null;
  const kg = saved?.weight ?? typedKg;
  const guess = (from: number | null) => {
    if (!from || !(from > 30 && from < 200)) return setError("Enter your weight for a guess.");
    setError(null);
    setValue(String(guessFtp(from)));
    setGuessed(true);
  };
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save(async () => {
          if (!saved?.weight && typedKg && guessed) {
            const r = await saveBody({ weightKg: typedKg });
            if (!r.ok) return r;
          }
          return setFtp(Number(ftp), guessed ? "guess" : "manual");
        });
      }}
    >
      <label className="flex items-center gap-2">
        <span className="sr-only">FTP</span>
        <input
          data-autofocus
          type="number"
          inputMode="numeric"
          className={`${input} num w-28`}
          value={ftp}
          onChange={(e) => {
            setValue(e.target.value);
            setGuessed(false);
          }}
        />
        <span className="text-sm text-muted">W</span>
      </label>
      {weight !== null && !saved?.weight && (
        <div className="flex items-end gap-3">
          <label className="space-y-1.5">
            <span className="block text-sm font-medium">Weight</span>
            <span className="flex items-center gap-2">
              <input type="number" inputMode="decimal" step="0.1" autoFocus className={`${input} num w-28`} value={weight} onChange={(e) => setWeight(e.target.value)} />
              <span className="text-sm text-muted">{weightUnit(units)}</span>
            </span>
          </label>
          <button type="button" className={button.secondary} onClick={() => guess(typedKg)}>
            Guess
          </button>
        </div>
      )}
      <p className="text-sm text-muted">
        {guessed ? (
          "A starting point from your weight. An FTP test sets it properly."
        ) : (
          <>
            Not sure?{" "}
            <button type="button" className="text-ink underline underline-offset-4" disabled={!saved} onClick={() => (kg ? guess(kg) : setWeight(""))}>
              Guess for me
            </button>
            , then ride an FTP test.
          </>
        )}
      </p>
      <Footer busy={busy} error={error} onClose={onClose} />
    </form>
  );
}

function BodyFix({ fields, onClose, onDone }: { fields: "weight" | "body"; onClose: () => void; onDone: () => void }) {
  const saved = useSaved();
  if (!saved) return <div className="h-28" />;
  return <BodyForm saved={saved} fields={fields} onClose={onClose} onDone={onDone} />;
}

function BodyForm({ saved, fields, onClose, onDone }: { saved: Saved; fields: "weight" | "body"; onClose: () => void; onDone: () => void }) {
  const units = useUnits();
  const [weight, setWeight] = useState(saved.weight ? String(tenth(weightIn(saved.weight, units))) : "");
  const [height, setHeight] = useState(saved.height ? String(tenth(heightIn(saved.height, units))) : "");
  const [birthDate, setBirthDate] = useState(saved.birthDate);
  const [sex, setSex] = useState(saved.sex);
  const { busy, error, save } = useSave(onDone);
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save(async () => {
          if (fields === "weight") return weight ? saveBody({ weightKg: weightToKg(Number(weight), units) }) : { ok: false, message: "Enter your weight." };
          if (!height || !birthDate || !sex) return { ok: false, message: "Add all three." };
          return saveBody({ heightCm: heightToCm(Number(height), units), birthDate, sex });
        });
      }}
    >
      {fields === "weight" ? (
        <label className="flex items-center gap-2">
          <span className="sr-only">Weight</span>
          <input autoFocus type="number" inputMode="decimal" step="0.1" className={`${input} num w-28`} value={weight} onChange={(e) => setWeight(e.target.value)} />
          <span className="text-sm text-muted">{weightUnit(units)}</span>
        </label>
      ) : (
        <div className="flex flex-wrap gap-x-5 gap-y-4">
          <label className="space-y-1.5">
            <span className="block text-sm font-medium">Height</span>
            <span className="flex items-center gap-2">
              <input autoFocus type="number" inputMode="decimal" step="0.5" className={`${input} num w-24`} value={height} onChange={(e) => setHeight(e.target.value)} />
              <span className="text-sm text-muted">{heightUnit(units)}</span>
            </span>
          </label>
          <label className="space-y-1.5">
            <span className="block text-sm font-medium">Birth date</span>
            <input type="date" className={input} value={birthDate} onChange={(e) => setBirthDate(e.target.value)} />
          </label>
          <div className="space-y-1.5">
            <span className="block text-sm font-medium">Sex</span>
            <Segmented
              label="Sex"
              value={sex}
              onChange={setSex}
              options={[
                { value: "male", label: "Male" },
                { value: "female", label: "Female" },
              ]}
            />
          </div>
        </div>
      )}
      <Footer busy={busy} error={error} onClose={onClose} />
    </form>
  );
}

/** Saved as it's moved, like in Settings. */
function FeelFix({ onClose }: { onClose: () => void }) {
  const bike = useRouteBike();
  return (
    <div className="space-y-5">
      <label className="flex items-center gap-3">
        <input
          data-autofocus
          type="range"
          aria-label="Trainer feel"
          className="min-w-0 flex-1 accent-[var(--accent)]"
          min={Math.round(FEEL_MIN * 100)}
          max={Math.round(FEEL_MAX * 100)}
          step={5}
          value={Math.round(bike.feel * 100)}
          onChange={(e) => saveRouteBike({ ...bike, feel: Number(e.target.value) / 100 })}
        />
        <span className="num w-12 text-right text-sm">{feelLabel(bike.feel)}</span>
      </label>
      <button type="button" className={button.primary} onClick={onClose}>
        Done
      </button>
    </div>
  );
}
