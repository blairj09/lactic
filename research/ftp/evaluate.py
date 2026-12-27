"""Compares ways to estimate FTP from rides. usage: evaluate.py FEATURE_DIR [tune|final]
A third of riders, picked by a hash of their id, are only read with "final". Use it once, after the methods are settled.

Truth: a ride whose best 20 minutes is within 3% of the rider's best for 45 days either side, at 90% of max heart rate or more.
FTP then = 95% of it. Each such ride is predicted from the last one at least 28 days earlier (the FTP the app would know) and
from rides BEFORE it. Every recent ride at that heart rate is hidden, as for a rider who never goes all out. The rule for
hiding looks at heart rate only, never at the answer. Models are tuned on some riders and scored on others.
Failed intervals can't be tested: the data doesn't say what the target was."""
import sys, glob, os, hashlib
import numpy as np
from sklearn.linear_model import RidgeCV
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.model_selection import GroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.impute import SimpleImputer
D = [180, 300, 480, 600, 720, 1200]; TAU = [15, 30, 60, 90]; NOW, AROUND = 42, 21

def cp(m):
    """ftp.ts estimateFtp: critical power over 3 to 20 minutes, else 95% of 20."""
    m = np.asarray(m); g = np.isfinite(m) & (m > 0)
    if g.sum() >= 3:
        b, a = np.polyfit(np.array(D)[g], (m * D)[g], 1)
        if b > 0 and a >= 0: return b
    return m[-1] * .95 if g[-1] else np.nan

def pooled(sums, ref):
    """One slope for every ride (held near 85 bpm per FTP), and each ride's heart rate at half of FTP."""
    n, x, y, xx, xy, _ = sums.T; g = n >= 120
    sxx = (xx - x * x / np.maximum(n, 1))[g].sum() / 300; sxy = (xy - x * y / np.maximum(n, 1))[g].sum() / 300
    b0 = 85 / ref; k = 3 * (.15 * ref) ** 2; b = np.clip((sxy + k * b0) / (sxx + k), 40 / ref, 130 / ref)
    return b, np.where(g, y / np.maximum(n, 1) - b * (x / np.maximum(n, 1) - .5 * ref), np.nan)

def cases(path):
    r = np.load(path)["rows"]; r = r[np.isfinite(r[:, 3])]
    if len(r) < 30: return []
    day, load = r[:, 0], r[:, 2]; hmax = np.percentile(r[:, 3], 95)
    m = r[:, 4:22].reshape(-1, 6, 3); mmp, hr = m[:, :, 0], m[:, :, 1]; b20, h20 = mmp[:, 5], hr[:, 5]
    lag = r[:, 22:46].reshape(-1, 4, 6); st = r[:, 46:58].reshape(-1, 6, 2)
    hard = np.nan_to_num(np.nanmax(hr[:, 3:], 1, initial=0)) >= .88 * hmax
    truth = [i for i in range(len(r)) if b20[i] > 80 and h20[i] >= .9 * hmax and b20[i] >= .97 * np.nanmax(b20[np.abs(day - day[i]) <= 45])]
    out = []; last = -1e9
    for i in truth:
        if day[i] - last < 28: continue
        prev = [j for j in truth if 28 <= day[i] - day[j] <= 365]
        if not prev: continue
        j = prev[-1]; ref = .95 * b20[j]; last = day[i]
        now = (day < day[i]) & (day >= day[i] - NOW) & (day > day[j] + 7) & ~hard
        base = (np.abs(day - day[j]) <= AROUND) & (day < day[i]) & ~now
        if now.sum() < 6 or base.sum() < 3: continue
        f = {"gap": day[i] - day[j], "rides": now.sum()}
        for t, tau in enumerate(TAU):
            b, lev = pooled(lag[base | now, t], ref); L = np.full(len(r), np.nan); L[base | now] = lev
            A, B = L[base][np.isfinite(L[base])], L[now][np.isfinite(L[now])]
            f[f"lag{tau}"] = -(np.median(B) - np.median(A)) / (b * ref) if len(A) >= 3 and len(B) >= 3 else np.nan
            if tau == 60:
                f["lagse"] = np.sqrt(A.var() / len(A) + B.var() / len(B)) / (b * ref) if len(A) > 2 and len(B) > 2 else np.nan
                span = (day > day[j] - AROUND) & (day < day[i]) & (~hard | base); _, lv = pooled(lag[span, t], ref)
                f["_run"] = (day[span] - day[j], -(lv - (np.median(A) if len(A) else np.nan)) / (b * ref))
        # The app's steady-block sign (ftp-rides.ts): 3 days each side, waits when unsure.
        def blocks(s): return [(np.nanmean(q[:, 0]) / ref, np.nanmean(q[:, 1])) for q in st[s] if np.isfinite(q[:, 0]).any() and .5 * ref <= np.nanmean(q[:, 0]) <= ref]
        A, B = np.array(blocks(base)), np.array(blocks(now)); f["built"] = np.nan
        if len(A) >= 3 and len(B) >= 3 and abs(B[:, 0].mean() - A[:, 0].mean()) <= .15:
            res = np.r_[A[:, 1] - 85 * A[:, 0] - (A[:, 1] - 85 * A[:, 0]).mean(), B[:, 1] - 85 * B[:, 0] - (B[:, 1] - 85 * B[:, 0]).mean()]
            if max(4, res.std()) * np.sqrt(1 / len(A) + 1 / len(B)) / 85 <= .035: f["built"] = -((B[:, 1] - 85 * B[:, 0]).mean() - (A[:, 1] - 85 * A[:, 0]).mean()) / 85
        # Best efforts that remain, as the app's critical power fit reads them.
        fl = cp(np.nanmax(np.where(now[:, None], mmp, np.nan), 0)); f["floor"] = fl / ref - 1
        q = (day < day[i]) & (day >= day[i] - 90) & (day > day[j]) & ~hard; f["banner"] = 0.  # as shipped: 90 days, at least 3% and 5 W higher
        if q.any():
            c = cp(np.nanmax(mmp[q], 0)); f["banner"] = np.log(c / ref) if c >= 1.03 * ref and c - ref >= 5 else 0.
        # Efforts scaled by the heart rate they reached: power at the heart rate of the last all-out 20 minutes.
        e = mmp[now] * np.array([.80, .86, .90, .92, .93, .95]); w = np.nan_to_num(hr[now]) / h20[j]; g = (w > .8) & np.isfinite(e)
        f["effort"] = np.log(np.percentile((e / np.maximum(w, .5) ** 1.6)[g], 85) / ref) if g.sum() >= 3 else np.nan
        wk = lambda s, d: load[s].sum() / d; f["load"] = np.log(max(wk(now, NOW), 1) / max(wk(base, 2 * AROUND), 1))
        out.append((f, np.log(.95 * b20[i] / ref), os.path.basename(path)))
    return out

def running(run, q, shrink):
    """A running estimate every ride nudges: fitness drifts by q a day, each ride reads it with 5% noise."""
    d, z = run; x, v, last = 0., 1e-4, 0.
    for t, o in zip(d, z):
        if t <= 0 or not np.isfinite(o): continue
        v += q * q * (t - last); last = t; k = v / (v + .05 ** 2); x += k * (np.clip(o, -.3, .3) - x); v *= 1 - k
    return shrink * x

held = lambda p: int(hashlib.sha256(os.path.basename(p).encode()).hexdigest(), 16) % 3 == 0

if __name__ == "__main__":
    final = sys.argv[2:] == ["final"]
    C = [c for p in sorted(glob.glob(sys.argv[1] + "/*.npz")) if final or not held(p) for c in cases(p)]
    if not C: sys.exit("no cases")
    y = np.array([c[1] for c in C]); who = np.array([c[2] for c in C]); riders = np.unique(who); F = [c[0] for c in C]
    col = lambda k: np.array([f[k] for f in F], float)
    if final: print(f"scoring only the {sum(map(held, riders))} unseen riders of the {len(riders)} counted next")
    print(f"{len(y)} predictions, {len(riders)} riders; true change {100 * np.median(np.abs(y)):.1f}% typical; heart rate reading: built {np.isfinite(col('built')).mean():.0%}, lag {np.isfinite(col('lag60')).mean():.0%}")
    P = {"no change": np.zeros(len(y)), "today's banner": col("banner"), "PR 402 heart rate": np.nan_to_num(col("built"))}
    if len(riders) >= 5:
        X = np.column_stack([col(k) for k in ("lag30", "lag60", "lag90", "lagse", "effort", "floor", "load", "gap", "rides")])
        names = ["lag heart rate", "hard efforts", "running estimate", "gap and floor only", "combined, simple", "combined, trees"]; P.update({k: np.zeros(len(y)) for k in names})
        grid = [(q, s) for q in (.001, .002, .004, .008) for s in (.2, .4, .6, .8, 1)]
        R = np.array([[running(f["_run"], q, s) if "_run" in f else 0 for f in F] for q, s in grid])
        test = np.array([held(w) for w in who])
        folds = [(np.flatnonzero(~test), np.flatnonzero(test))] if final else GroupKFold(min(10, len(riders))).split(X, y, who)
        ridge = lambda: make_pipeline(SimpleImputer(strategy="median", add_indicator=True, keep_empty_features=True), StandardScaler(), RidgeCV(np.logspace(-1, 4, 12)))
        plain = np.column_stack([col("gap"), col("floor")])
        for a, b in folds:
            def scaled(k):
                v = np.nan_to_num(np.clip(col(k), -.4, .4)); s = np.linspace(0, 1, 21); best = min(s, key=lambda c: np.abs(y[a] - c * v[a]).mean()); return best * v[b]
            P["lag heart rate"][b] = scaled("lag60"); P["hard efforts"][b] = scaled("effort")
            P["running estimate"][b] = R[np.abs(R[:, a] - y[a]).mean(1).argmin(), b]
            P["gap and floor only"][b] = ridge().fit(plain[a], y[a]).predict(plain[b])
            P["combined, simple"][b] = ridge().fit(X[a], y[a]).predict(X[b])
            P["combined, trees"][b] = HistGradientBoostingRegressor(loss="absolute_error", max_depth=3, max_iter=150, learning_rate=.05, min_samples_leaf=30).fit(X[a], y[a]).predict(X[b])
    else: P["lag heart rate (untuned)"] = np.nan_to_num(col("lag60")); print("too few riders to tune anything")
    if final:  # models above learned from the tuning riders; only unseen riders are scored
        y, who = y[test], who[test]; riders = np.unique(who); P = {k: v[test] for k, v in P.items()}
    rng = np.random.default_rng(1); E = {k: 100 * np.abs(np.exp(v - y) - 1) for k, v in P.items()}
    by = lambda e: np.array([e[who == r].mean() for r in riders]); base = by(E["no change"])
    boot = rng.integers(0, len(riders), (2000, len(riders)))
    print(f"{'method':26}{'error':>7}{'within 5%':>11}{'bias':>7}   gain over no change (95% range)")
    moved = np.abs(y) >= np.log(1.05); print(f"FTP moved 5% or more in {moved.mean():.0%} of predictions; last column is the error on those")
    for k in P:
        g = base - by(E[k]); lo, hi = np.percentile(g[boot].mean(1), [2.5, 97.5])
        print(f"{k:26}{by(E[k]).mean():6.1f}%{by(100. * (E[k] <= 5)).mean():10.0f}%{100 * np.mean(P[k] - y):6.1f}%   {g.mean():+.1f} ({lo:+.1f} to {hi:+.1f})   {E[k][moved].mean() if moved.any() else np.nan:5.1f}%")
