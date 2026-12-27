"""Turns one GoldenCheetah OpenData athlete zip into a small .npz: one row per ride with power and heart rate.
usage: extract.py OUT_DIR ZIP [ZIP...]   Prints rides and rides with heart rate per athlete, so coverage can be counted first."""
import sys, os, io, json, zipfile, datetime
import numpy as np
import pandas as pd
from concurrent.futures import ProcessPoolExecutor
STEP = 5
DUR = [180, 300, 480, 600, 720, 1200]      # seconds, best efforts
TAU = [15, 30, 60, 90]                     # seconds, how slowly heart rate follows power
BIKE = {"bike", "cycling", "bicycle", "turbo", ""}

def COLS(txt):
    """Where secs, power and hr land: pandas keeps the file's own column order."""
    head = [c.strip() for c in txt.split("\n", 1)[0].split(",")]; keep = [c for c in head if c in ("secs", "power", "hr")]
    return [keep.index(c) for c in ("secs", "power", "hr")]

def grid(txt):
    """The ride at 5 s means, gaps left as NaN."""
    a = pd.read_csv(io.StringIO(txt), usecols=["secs", "power", "hr"]).apply(pd.to_numeric, errors="coerce").to_numpy(float, copy=True, na_value=np.nan)[:, :3]
    t, p, h = (a[:, k].copy() for k in COLS(txt))
    ok = np.isfinite(t) & (t >= 0) & (t < 12 * 3600); t, p, h = t[ok], p[ok], h[ok]
    if len(t) < 200: return None
    p[(p < 0) | (p > 2000)] = np.nan; h[(h < 50) | (h > 220)] = np.nan
    i = (t // STEP).astype(int); n = i[-1] + 1
    if n < 240: return None
    def mean(v):
        g = np.isfinite(v); c = np.bincount(i[g], minlength=n); s = np.bincount(i[g], v[g], minlength=n)
        return np.where(c > 0, s / np.maximum(c, 1), np.nan)
    return mean(p), mean(h)

def best(p, h):
    out = []
    P = np.concatenate([[0], np.cumsum(np.nan_to_num(p))])
    good = np.isfinite(h); H = np.concatenate([[0], np.cumsum(np.nan_to_num(h))]); C = np.concatenate([[0], np.cumsum(good)])
    for d in DUR:
        k = d // STEP
        if len(p) < k: out += [np.nan] * 3; continue
        m = (P[k:] - P[:-k]) / k; j = int(np.argmax(m)); c = C[j + k] - C[j]
        out += [m[j], (H[j + k] - H[j]) / c if c > .8 * k else np.nan, j * STEP]
    return out

def lagged(p, h):
    """Sums for a line of heart rate on lagged power, minutes 8 to 75, so long-ride drift stays out."""
    out = []; p0 = np.nan_to_num(p)
    for tau in TAU:
        a = 1 - np.exp(-STEP / tau); x = np.empty(len(p0)); s = p0[0]
        for i, v in enumerate(p0): s += a * (v - s); x[i] = s
        lo, hi = 480 // STEP, min(len(p0), 4500 // STEP)
        g = np.isfinite(h[lo:hi]) & np.isfinite(p[lo:hi]) & (x[lo:hi] > 60); X, Y = x[lo:hi][g], h[lo:hi][g]
        out += [len(X), X.sum(), Y.sum(), (X * X).sum(), (X * Y).sum(), (Y * Y).sum()]
    return out

def steady(p, h):
    """The steady blocks of ftp-rides.ts: 8 minutes within 6% of their mean. Up to 6 (power, heart rate) pairs."""
    n = len(p) // 6; q = np.nan_to_num(p[:n * 6]).reshape(n, 6).mean(1); out = []; i = 0
    while i + 16 <= n and i * 30 <= 4500 and len(out) < 12:
        l = q[i:i + 16].mean()
        if l < 80 or np.abs(q[i:i + 16] - l).max() > .06 * l: i += 1; continue
        a, b = h[i * 6 + 48:i * 6 + 72], h[i * 6 + 72:i * 6 + 96]
        if np.isfinite(a).sum() >= 12 and np.isfinite(b).sum() >= 12 and np.nanmean(b) - np.nanmean(a) <= 8: out += [l, np.nanmean(np.r_[a, b])]
        i += 16
        while i < n and abs(q[i] - l) <= .06 * l: i += 1
    return out + [np.nan] * (12 - len(out))

FMT = "%Y_%m_%d_%H_%M_%S.csv"
def match(files, utc):
    """Files are named in local time and rides stamped in UTC: the nearest file a whole number of quarter hours away."""
    near = [(abs((t - utc).total_seconds()), f) for t, f in files if abs((t - utc).total_seconds()) <= 14 * 3600 and (t - utc).total_seconds() % 900 == 0]
    return min(near)[1]

def athlete(args):
    path, outdir = args; name = os.path.basename(path)[:-4]; rows = []; raw = []; seen = 0; bike = 0
    try:
        z = zipfile.ZipFile(path); names = z.namelist(); files = [(datetime.datetime.strptime(os.path.basename(f), FMT), f) for f in names if f.endswith(".csv")]
        meta = json.loads(z.read(next(f for f in names if f.endswith(".json"))))
    except Exception as e: return f"{name} bad file {type(e).__name__}"
    for r in meta["RIDES"]:
        if r.get("sport", "").strip().lower() not in BIKE or "P" not in r.get("data", ""): continue
        bike += 1
        if "H" not in r["data"]: continue
        seen += 1
        try:
            d = datetime.datetime.strptime(r["date"][:19], "%Y/%m/%d %H:%M:%S")
            g = grid(z.read(match(files, d)).decode())
            if g is None or np.isfinite(g[1]).mean() < .7: continue
            p, h = g; raw.append((d.toordinal(), p, h))
            rows.append([d.toordinal(), len(p) * STEP, np.nansum(p) * STEP / 1000, np.nanpercentile(h, 99.5)] + best(p, h) + lagged(p, h) + steady(p, h))
        except Exception: continue
    if raw:  # the 5 s rides themselves, small enough to keep, so a changed method needs no second download
        os.makedirs(os.path.join(outdir, "series"), exist_ok=True)
        np.savez_compressed(os.path.join(outdir, "series", name + ".npz"), day=np.array([r[0] for r in raw]), n=np.array([len(r[1]) for r in raw]),
            power=np.nan_to_num(np.concatenate([r[1] for r in raw]), nan=65535).round().astype(np.uint16), hr=np.nan_to_num(np.concatenate([r[2] for r in raw])).round().astype(np.uint8))
    if rows: np.savez_compressed(os.path.join(outdir, name + ".npz"), rows=np.array(sorted(rows), float))
    return f"{name} power {bike} with_hr {seen} usable {len(rows)}"

if __name__ == "__main__":
    os.makedirs(sys.argv[1], exist_ok=True)
    with ProcessPoolExecutor() as ex:
        for line in ex.map(athlete, [(f, sys.argv[1]) for f in sys.argv[2:]]): print(line, flush=True)
