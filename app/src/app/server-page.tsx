// Runs the web app's server components here, in the window. A Next page is an async function that
// loads its data and returns JSX, which may hold more async components; this resolves the whole
// tree, then renders it, and does it again whenever data changes (revalidatePath) or the route
// does. Client components in the tree render as usual and keep their state across reloads, as
// they would after a Next refresh.
//
// Going back to a screen shown a moment ago reuses what it showed when nothing has been written since (the data
// count in db/sql.ts is unchanged): the same as having stayed on it, without loading it all again.

import { Component, createElement, isValidElement, useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { useLocation, useParams, useSearchParams } from "react-router";
import { DATA_CHANGED } from "~/shims/next-cache";
import { dataVersion } from "~/db/sql";
import { RedirectError } from "~/shims/next-navigation";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PageModule = { default: (props: any) => Promise<ReactNode> | ReactNode };

const isAsync = (fn: unknown): fn is (props: unknown) => Promise<ReactNode> => typeof fn === "function" && fn.constructor?.name === "AsyncFunction";

/** Resolves async (server) components anywhere in a tree, leaving everything else for React. */
export async function resolveTree(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolveTree));
  if (node && typeof node === "object" && "then" in node) return resolveTree(await (node as Promise<ReactNode>));
  if (!isValidElement(node)) return node;
  const el = node as ReactElement<Record<string, unknown>>;
  if (isAsync(el.type)) return resolveTree(await el.type(el.props));
  const props = el.props ?? {};
  let changed = false;
  const next: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) {
    if (k === "children" || isValidElement(v) || (Array.isArray(v) && v.some(isValidElement))) {
      const r = await resolveTree(v as ReactNode);
      if (r !== v) changed = true;
      next[k] = r;
    } else next[k] = v;
  }
  if (!changed) return el;
  // A list of children goes back in as arguments, as JSX passes them, so React doesn't ask for keys.
  const { children, ...rest } = next;
  const props2 = { ...rest, key: el.key ?? undefined };
  return Array.isArray(children) ? createElement(el.type, props2, ...children) : createElement(el.type, children === undefined ? props2 : { ...props2, children });
}

/** Screens shown lately, by route, with the data count they were loaded at. */
const shown = new Map<string, { tree: ReactNode; version: number; at: number; day: string }>();
const SHOWN_MAX = 8;
const SHOWN_MS = 5 * 60_000;
/** Settings shows what's in the keychain and on the computer, which the data count doesn't see. */
const reusable = (routeKey: string) => !routeKey.startsWith("/settings");
const localDay = () => new Date().toDateString();

if (typeof window !== "undefined") {
  const forget = () => shown.clear();
  window.addEventListener(DATA_CHANGED, forget);
  window.addEventListener("lactic:settings", forget);
}

/** Changes that arrive together (a sync, an Apply all) reload the screen once. */
const CHANGE_GROUP_MS = 50;

/** `hold`: changed data waits, and is loaded once it's let go (the Ride screen during a ride). */
export function ServerPage({ load, hold = false, sheet = false }: { load: () => Promise<PageModule>; hold?: boolean; /** Inside a sheet: the same address as a page of its own, with other contents. */ sheet?: boolean }) {
  const params = useParams();
  const [search] = useSearchParams();
  const location = useLocation();
  // The tree goes with the route it was loaded for: until the next route's is ready, the last screen stays up as it
  // was, rather than being mounted again under the new route.
  const [shownTree, setShownTree] = useState<{ tree: ReactNode; key: string } | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const run = useRef(0);
  const holding = useRef(hold);
  holding.current = hold;
  /** Loads the data that changed while it was held. */
  const held = useRef<(() => void) | null>(null);
  const routeKey = `${sheet ? "sheet " : ""}${location.pathname}?${search.toString()}`;

  useEffect(() => {
    let cancelled = false;
    const render = async (reuse: boolean) => {
      const n = ++run.current;
      try {
        const version = await dataVersion();
        const kept = reuse && reusable(routeKey) ? shown.get(routeKey) : undefined;
        if (kept && kept.version === version && Date.now() - kept.at < SHOWN_MS && kept.day === localDay()) {
          if (!cancelled && n === run.current) {
            setShownTree({ tree: kept.tree, key: routeKey });
            setError(null);
          }
          return;
        }
        const mod = await load();
        const out = await resolveTree(
          await mod.default({ params: Promise.resolve(params as Record<string, string>), searchParams: Promise.resolve(Object.fromEntries(search.entries())) }),
        );
        if (!cancelled && n === run.current) {
          setShownTree({ tree: out, key: routeKey });
          setError(null);
          // Kept with the count from before it loaded: anything written while it loaded means it's loaded again.
          if (reusable(routeKey) && !Number.isNaN(version)) {
            shown.delete(routeKey);
            shown.set(routeKey, { tree: out, version, at: Date.now(), day: localDay() });
            while (shown.size > SHOWN_MAX) shown.delete(shown.keys().next().value!);
          }
        }
      } catch (e) {
        if (e instanceof RedirectError) return;
        console.error(e);
        if (!cancelled && n === run.current) setError(e as Error);
      }
    };
    held.current = null;
    void render(true);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onChange = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (holding.current) held.current = () => void render(false);
        else void render(false);
      }, CHANGE_GROUP_MS);
    };
    window.addEventListener(DATA_CHANGED, onChange);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener(DATA_CHANGED, onChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey, load]);

  useEffect(() => {
    if (hold) return;
    held.current?.();
    held.current = null;
  }, [hold]);

  if (error) return <PageError error={error} />;
  if (shownTree === null) return <Loading />;
  return <Boundary key={shownTree.key}>{shownTree.tree}</Boundary>;
}

function Loading() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6" aria-busy>
      <div className="h-7 w-40 animate-pulse rounded bg-raised" />
      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-xl bg-surface" />
        ))}
      </div>
    </div>
  );
}

export function PageError({ error }: { error: Error }) {
  return (
    <div className="mx-auto w-full max-w-3xl px-6 py-16">
      <h1 className="text-xl font-semibold text-ink">Something went wrong on this page</h1>
      <p className="mt-2 text-sm text-muted">{error.message}</p>
      <button type="button" className="mt-6 h-9 rounded-md bg-primary px-4 text-sm font-medium text-on-primary" onClick={() => window.location.reload()}>
        Reload
      </button>
    </div>
  );
}

class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    return this.state.error ? <PageError error={this.state.error} /> : this.props.children;
  }
}
