// Report on a Coach reply: what's wrong, a note, and the reply itself only if the rider ticks it.

import { useState } from "react";
import Dialog from "@/components/dialog";
import { button, input, Result } from "@/components/ui";
import { isDemo } from "~/demo/flag";
import { openExternal } from "~/platform/native";
import { REPLY_REASONS, replyReport, type ReplyReason } from "./report";
import { sendFeedback, systemInfo } from "./send";

export function ReportReply({ reply }: { reply: string }) {
  const [open, setOpen] = useState(false);
  // The website demo sends no feedback.
  if (isDemo) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="-my-1 inline-flex items-center gap-1.5 py-1 text-xs text-muted transition-colors hover:text-ink">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M5 21V4h13l-2.5 4.5L18 13H5" />
        </svg>
        Report
      </button>
      {open && <ReportDialog reply={reply} onClose={() => setOpen(false)} />}
    </>
  );
}

function ReportDialog({ reply, onClose }: { reply: string; onClose: () => void }) {
  const [reason, setReason] = useState<ReplyReason | null>(null);
  const [note, setNote] = useState("");
  const [include, setInclude] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ url: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (!reason) return;
    setSending(true);
    setError(null);
    try {
      setSent(await sendFeedback({ kind: "problem", message: replyReport({ reason, note, reply: include ? reply : null }), system: await systemInfo() }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  }

  if (sent) {
    const { url } = sent;
    return (
      <Dialog title="Thanks, it's sent" onClose={onClose}>
        <p className="text-sm text-muted">To stop getting AI replies, turn Coach off in Settings → Coach.</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          {url && (
            <button type="button" className={button.secondary} onClick={() => void openExternal(url)}>
              See it on GitHub
            </button>
          )}
          <button type="button" className={button.primary} onClick={onClose}>
            Done
          </button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title="Report this reply" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <fieldset>
          <legend className="sr-only">What&apos;s wrong with it?</legend>
          {REPLY_REASONS.map((r) => (
            <label key={r} className="flex items-center gap-3 py-1.5 text-sm">
              <input type="radio" name="reason" checked={reason === r} onChange={() => setReason(r)} className="size-4 accent-[var(--ink)]" />
              {r}
            </label>
          ))}
        </fieldset>
        <textarea aria-label="Note" placeholder="Add a note (optional)" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className={`${input} h-auto w-full py-2`} />
        <label className="flex items-center gap-3 text-sm">
          <input type="checkbox" checked={include} onChange={(e) => setInclude(e.target.checked)} className="size-4 accent-[var(--ink)]" />
          Include the reply
        </label>
        <p className="text-sm text-muted">Reports go on Lactic&apos;s public GitHub page. Leave out anything private.</p>
        {error && <Result ok={false}>{error}</Result>}
        <div className="flex justify-end gap-2">
          <button type="button" className={button.secondary} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={button.primary} disabled={!reason || sending}>
            {sending ? "Sending..." : "Send report"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
