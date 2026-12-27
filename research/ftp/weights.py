"""Fits the settled model ("history + efforts, line", intervals) on every rider and prints it as JSON for the app.
usage: weights.py DATA_DIR
log(new FTP / known FTP) = intercept + sum of coef * ((value, or fill when missing) - mean) / scale + missing coef when missing."""
import sys, glob, json
import numpy as np
from concurrent.futures import ProcessPoolExecutor
from sklearn.model_selection import GroupKFold
from round2 import cases, ridge, SETS

if __name__ == "__main__":
    keys = SETS["history + efforts"]; files = sorted(glob.glob(sys.argv[1] + "/series/*.npz"))
    with ProcessPoolExecutor() as ex: C = [c for l in ex.map(cases, files, chunksize=4) for c in l if c[0] == "intervals"]
    X = np.clip(np.array([[c[1][k] for k in keys] for c in C], float), -200, 200); y = np.array([c[2] for c in C]); who = np.array([c[3] for c in C])
    w = np.array([1 / np.sqrt((who == r).sum()) for r in who]); fit = lambda s: ridge().fit(X[s], y[s], ridgecv__sample_weight=w[s])
    left = np.zeros(len(y))
    for a, b in GroupKFold(10).split(X, y, who): left[b] = y[b] - fit(a).predict(X[b])
    m = fit(np.arange(len(y))); imp, sc, r = m[0], m[1], m[2]; n = len(keys); mu, sd, co = sc.mean_, sc.scale_, r.coef_
    miss = {keys[f]: float(co[n + i] / sd[n + i]) for i, f in enumerate(imp.indicator_.features_)}
    out = {"intercept": float(r.intercept_ - sum(co[n:] * mu[n:] / sd[n:])), "features": {k: {"fill": float(imp.statistics_[i]), "mean": float(mu[i]), "scale": float(sd[i]), "coef": float(co[i]), "missing": miss.get(k, 0.), "low": float(np.nanpercentile(X[:, i], 1)), "high": float(np.nanpercentile(X[:, i], 99))} for i, k in enumerate(keys)},
           "range80": [float(v) for v in np.percentile(left, [10, 90])], "range50": [float(v) for v in np.percentile(left, [25, 75])], "predictions": len(y), "riders": len(set(who))}
    F = out["features"]; mine = out["intercept"] + sum(F[k]["coef"] * (np.where(np.isfinite(X[:, i]), X[:, i], F[k]["fill"]) - F[k]["mean"]) / F[k]["scale"] + F[k]["missing"] * ~np.isfinite(X[:, i]) for i, k in enumerate(keys))
    assert np.allclose(mine, m.predict(X)), "the printed numbers don't reproduce the model"
    i = int(np.argmin(np.abs(y - np.median(y)))); out["example"] = {"input": {k: None if not np.isfinite(v) else float(v) for k, v in zip(keys, X[i])}, "output": float(mine[i])}
    print(json.dumps(out, indent=1))
