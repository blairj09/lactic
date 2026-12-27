"""Second round: the same test on the 5 s rides, with better use of history. usage: round2.py DATA_DIR [tune|final]

Two situations, scored apart:
  easy       every recent ride with 8+ minutes near max heart rate is hidden (as in evaluate.py)
  intervals  only rides with a hard 20 minutes are hidden, so hard intervals still count
Truth and the known FTP are as in evaluate.py, but at least 46 days apart. Nothing from the day being predicted or later is used, max heart rate included.

Settled before the final score (2026-12-27), from the tuning riders only: "history + efforts, line", judged on "intervals".
It passes if, on the unseen riders, its error is at least 1 point under "no change" and both 95% ranges of the gain (over
"no change" and over "today's banner") stay above zero. The other rows are context."""
import sys, glob, os
import numpy as np
from concurrent.futures import ProcessPoolExecutor
from scipy.signal import lfilter
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import RidgeCV
from sklearn.model_selection import GroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from evaluate import cp, held
APART = 46   # days: closer than this, the 45-day rule that picks hard efforts would hint at the answer
STEP, D = 5, [180, 300, 480, 600, 720, 1200, 2400, 3600]
PART = np.array([.80, .86, .90, .92, .93, .95, 1.0, 1.03])   # a best effort of each length, as a share of FTP

def ride(p, h):
    """Best efforts with their heart rate, and sums for heart rate on lagged power and time in the ride."""
    q = np.nan_to_num(p); ok = np.isfinite(h); out = []
    P, H, C = (np.r_[0, np.cumsum(v)] for v in (q, np.nan_to_num(h), ok))
    for d in D:
        k = d // STEP
        if len(p) < k: out += [np.nan, np.nan]; continue
        m = (P[k:] - P[:-k]) / k; j = int(m.argmax()); c = C[j + k] - C[j]
        out += [m[j], (H[j + k] - H[j]) / c if c > .8 * k else np.nan]
    a = 1 - np.exp(-STEP / 60); x = lfilter([a], [1, a - 1], q, zi=[(1 - a) * q[0]])[0]
    t = np.arange(len(q)) * STEP / 3600; g = ok & np.isfinite(p) & (x > 60) & (t > 8 / 60) & (t < 2.5)
    M = np.column_stack([x[g], t[g], h[g]]); n = len(M); S = np.zeros((3, 3)); mu = np.zeros(3)
    if n >= 120: mu = M.mean(0); S = (M - mu).T @ (M - mu)
    return np.r_[out, n if n >= 120 else 0, mu, S.ravel(), np.nansum(q) * STEP / 1000, np.nanpercentile(h, 99.5)]

def levels(F, s, ref):
    """Each ride's heart rate at 65% of FTP an hour fresh, from one pooled slope for power and one for drift."""
    n, mu, S = F[s, 16], F[s, 17:20], F[s, 20:29].reshape(-1, 3, 3); A = S.sum(0) / 300; b0 = 85 / ref
    K = np.diag([3 * (.15 * ref) ** 2, 3 * .25 ** 2]); b = np.linalg.solve(A[:2, :2] + K, A[:2, 2] + K @ [b0, 4])
    b[0] = np.clip(b[0], 40 / ref, 130 / ref); b[1] = np.clip(b[1], 0, 15)
    return b[0], np.where(n > 0, mu[:, 2] - b[0] * (mu[:, 0] - .65 * ref) - b[1] * mu[:, 1], np.nan)

def cases(path):
    z = np.load(path); o = np.argsort(z["day"], kind="stable"); day = z["day"].astype(float); e = np.r_[0, np.cumsum(z["n"])]
    if len(day) < 30: return []
    P, H = z["power"].astype(float), z["hr"].astype(float); P[P == 65535] = np.nan; H[H == 0] = np.nan
    F = np.array([ride(P[e[i]:e[i + 1]], H[e[i]:e[i + 1]]) for i in o]); day = day[o]
    b, hr = F[:, 0:16:2], F[:, 1:16:2]; b20, h20, load, top = b[:, 5], hr[:, 5], F[:, 29], F[:, 30]
    hmax = np.percentile(top, 95); near = lambda i: np.abs(day - day[i]) <= 45
    truth = [i for i in range(len(day)) if b20[i] > 80 and h20[i] >= .9 * hmax and b20[i] >= .97 * np.nanmax(b20[near(i)])]
    out = []; last = -1e9
    for i in truth:
        if day[i] - last < 28: continue
        before = day < day[i]; prev = [j for j in truth if APART <= day[i] - day[j] <= 365]
        if not prev or before.sum() < 10: continue
        last = day[i]; j = prev[-1]; ref = .95 * b20[j]; hm = np.percentile(top[before], 95)
        h8 = np.nan_to_num(np.nanmax(np.where(np.isfinite(hr[:, 3:6]), hr[:, 3:6], 0), 1)); y = np.log(.95 * b20[i] / ref); made = []
        for kind, hard in (("easy", h8 >= .88 * hm), ("intervals", np.nan_to_num(h20) >= .9 * hm)):
            now = before & (day >= day[i] - 42) & (day > day[j] + 7) & ~hard
            base = (np.abs(day - day[j]) <= 21) & before & ~now
            if now.sum() < 6 or base.sum() < 3: break
            f = {"gap": min(day[i] - day[j], 200), "rides": np.log(now.sum())}
            # Past hard efforts: is the last one usual for this rider?
            t = [k for k in truth if day[i] - day[k] >= APART and day[i] - day[k] <= 730]
            r = np.log(np.array([b20[k] for k in t]) / b20[j]); f["usual"] = r.mean() * len(r) / (len(r) + 1); f["seen"] = min(len(t), 10)
            # Heart rate now against the weeks around each past hard effort, not only the last one.
            span = before & (day >= day[i] - 730); idx = np.flatnonzero(span); s, lv = levels(F, idx, ref); L = np.full(len(day), np.nan); L[idx] = lv
            N = L[now][np.isfinite(L[now])]; reads = []
            for k in t:
                q = L[(np.abs(day - day[k]) <= 21) & before & ~now]; q = q[np.isfinite(q)]
                if len(q) >= 3 and len(N) >= 3: reads.append(((np.median(q) - np.median(N)) / (s * ref) + np.log(b20[k] / b20[j]), k == j, np.exp(-(day[i] - day[k]) / 365)))
            f["hr_last"] = next((v for v, me, _ in reads if me), np.nan)
            f["hr_all"] = np.average([v for v, _, _ in reads], weights=[w for *_, w in reads]) if reads else np.nan
            f["hr_noise"] = N.std() / np.sqrt(len(N)) / (s * ref) if len(N) > 2 else np.nan
            # Best efforts kept, as they are and scaled to the heart rate of past hard 20 minutes.
            best = np.nanmax(np.where(now[:, None], b, np.nan), 0) if now.any() else np.full(8, np.nan)
            f["floor"] = np.log(np.nanmax(best * PART) / ref); f["cp"] = np.log(cp(best[:6]) / ref)
            hx = np.median([h20[k] for k in t]); w = hr / hx; est = b * PART / np.clip(w, .6, 1.1) ** 1.6
            g = now[:, None] & (w > .85) & np.isfinite(est); v = np.sort(est[g])[::-1]
            f["effort"] = np.log(v[:max(3, len(v) // 7)].mean() / ref) if len(v) >= 3 else np.nan; f["reached"] = np.nanmax(np.where(now[:, None], w, np.nan)[:, 2:6], initial=.6)
            # Training: load now against the weeks before the last hard effort.
            wk = lambda a, z: max(load[before & (day >= a) & (day < z)].sum() / 42, 1)
            f["load"] = np.log(wk(day[i] - 42, day[i]) / wk(day[j] - 42, day[j])); f["load_year"] = np.log(wk(day[i] - 42, day[i]) / max(load[before & (day >= day[i] - 365)].sum() / min(365, day[i] - day[0] + 1), 1))
            q = before & (day >= day[i] - 90) & (day > day[j]) & ~hard; c = cp(np.nanmax(b[q][:, :6], 0)) if q.any() else 0
            f["banner"] = np.log(c / ref) if c >= 1.03 * ref and c - ref >= 5 else 0.
            made.append((kind, f, y, os.path.basename(path)))
        if len(made) == 2: out += made
    return out

ridge = lambda: make_pipeline(SimpleImputer(strategy="median", add_indicator=True, keep_empty_features=True), StandardScaler(), RidgeCV(np.logspace(-1, 4, 16)))
trees = lambda: HistGradientBoostingRegressor(loss="absolute_error", max_depth=3, max_iter=120, learning_rate=.05, min_samples_leaf=25, l2_regularization=5, random_state=0)
SETS = {"history only": ["gap", "usual", "seen", "load", "load_year"],
        "history + heart rate": ["gap", "usual", "seen", "load", "load_year", "hr_last", "hr_all", "hr_noise"],
        "history + efforts": ["gap", "usual", "seen", "load", "load_year", "floor", "cp", "effort", "reached", "rides"]}
SETS["everything"] = SETS["history + heart rate"] + SETS["history + efforts"][5:]

def score(C, final):
    y = np.array([c[2] for c in C]); who = np.array([c[3] for c in C]); F = [c[1] for c in C]; col = lambda k: np.array([f[k] for f in F], float)
    test = np.array([held(w) for w in who]); riders = np.unique(who)
    folds = [(np.flatnonzero(~test), np.flatnonzero(test))] if final else list(GroupKFold(10).split(y, y, who))
    P = {"no change": np.zeros(len(y)), "today's banner": col("banner")}
    P["average of past efforts"] = np.zeros(len(y))
    for a, b in folds:
        u = col("usual"); s = np.linspace(0, 1, 21); P["average of past efforts"][b] = u[b] * min(s, key=lambda c: np.abs(y[a] - c * u[a]).mean())
    for name, keys in SETS.items():
        X = np.clip(np.column_stack([col(k) for k in keys]), -200, 200)
        for kind, make in (("line", ridge), ("trees", trees)):
            v = np.zeros(len(y))
            for a, b in folds:
                m = make(); w = 1 / np.sqrt(np.array([np.sum(who[a] == r) for r in who[a]])); m.fit(X[a], y[a], **({"ridgecv__sample_weight": w} if kind == "line" else {"sample_weight": w})); v[b] = m.predict(X[b])
            P[f"{name}, {kind}"] = v
    P["everything, both"] = (P["everything, line"] + P["everything, trees"]) / 2
    if final: y, who = y[test], who[test]; P = {k: v[test] for k, v in P.items()}; riders = np.unique(who)
    E = {k: 100 * np.abs(np.exp(v - y) - 1) for k, v in P.items()}; by = lambda e: np.array([e[who == r].mean() for r in riders]); base = by(E["no change"]); ban = by(E["today's banner"])
    boot = np.random.default_rng(1).integers(0, len(riders), (2000, len(riders))); moved = np.abs(y) >= np.log(1.05)
    print(f"{len(y)} predictions, {len(riders)} riders; moved 5%+ in {moved.mean():.0%}\n{'method':29}{'error':>6}{'in 5%':>7}{'moved':>7}{'still':>7}   gain over no change      gain over banner      right way when moved")
    for k in P:
        r = lambda g: "{:+.1f} ({:+.1f} to {:+.1f})".format(g.mean(), *np.percentile(g[boot].mean(1), [2.5, 97.5])); says = moved & (np.abs(P[k]) >= .02)
        way = (np.sign(P[k]) == np.sign(y))[says].mean() if says.any() else np.nan
        print(f"{k:29}{by(E[k]).mean():5.1f}%{by(100. * (E[k] <= 5)).mean():6.0f}%{E[k][moved].mean():6.1f}%{E[k][~moved].mean():6.1f}%   {r(base - by(E[k])):24}{r(ban - by(E[k])):24}{way:4.0%} of {says[moved].mean():.0%}")

if __name__ == "__main__":
    final = sys.argv[2:] == ["final"]; files = [p for p in sorted(glob.glob(sys.argv[1] + "/series/*.npz")) if final or not held(p)]
    with ProcessPoolExecutor() as ex: C = [c for l in ex.map(cases, files, chunksize=4) for c in l]
    for kind in ("easy", "intervals"): print(f"\n== {kind}"); score([c for c in C if c[0] == kind], final)
    if not final:
        G = [(c[1]["gap"], 100 * abs(np.exp(c[2]) - 1)) for c in C if c[0] == "easy"]
        print("\nno-change error by days since the last hard effort:", ", ".join(f"{a}-{b}: {np.mean(v):.1f}% (n {len(v)})" for a, b in ((46, 75), (75, 120), (120, 201)) if (v := [e for g, e in G if a <= g < b])))
