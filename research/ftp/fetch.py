"""Downloads a random sample of GoldenCheetah OpenData riders (osf.io/6hfpz, CC0), extracts each, deletes the zip.
usage: fetch.py OUT_DIR COUNT [SEED]   Stops cleanly and resumes: riders already done are skipped."""
import sys, os, json, random, time, tempfile, urllib.request
from concurrent.futures import ProcessPoolExecutor
from extract import athlete
API = "https://api.osf.io/v2/nodes/6hfpz/files/osfstorage/?page[size]=100"

def get(url, to=None):
    for n in range(5):
        try:
            with urllib.request.urlopen(url, timeout=120) as r:
                if to is None: return json.load(r)
                with open(to, "wb") as f:
                    while b := r.read(1 << 20): f.write(b)
                return
        except Exception:
            if n == 4: raise
            time.sleep(5 * 2 ** n)

def walk(url):
    """Every rider zip with its download link, folders included."""
    out = []
    while url:
        page = get(url)
        for f in page["data"]:
            a = f["attributes"]
            if a["kind"] == "folder": out += walk(f["relationships"]["files"]["links"]["related"]["href"])
            elif a["name"].endswith(".zip") and a["name"].count("-") == 4: out.append([a["name"], f["links"]["download"], a["size"]])
        url = page["links"].get("next")
    return out

def one(job):
    (name, url, _), out = job
    with tempfile.TemporaryDirectory(dir=out) as tmp:
        path = os.path.join(tmp, os.path.basename(name))
        try: get(url, path)
        except Exception as e: return f"{name} download failed {type(e).__name__} {e}"
        return athlete((path, out))

if __name__ == "__main__":
    out, count = sys.argv[1], int(sys.argv[2]); seed = int(sys.argv[3]) if len(sys.argv) > 3 else 1
    os.makedirs(out, exist_ok=True); index, log = os.path.join(out, "index.json"), os.path.join(out, "coverage.txt")
    if not os.path.exists(index):
        files = sorted(walk(API)); json.dump(files, open(index, "w"))
    files = json.load(open(index)); random.Random(seed).shuffle(files); files = files[:count]
    done = {l.split()[0] for l in open(log) if "download failed" not in l} if os.path.exists(log) else set()
    todo = [f for f in files if f[0][:-4] not in done]
    print(f"{len(files)} riders, {len(todo)} to go, {sum(f[2] or 0 for f in todo) / 1e9:.1f} GB", flush=True)
    with ProcessPoolExecutor(4) as ex, open(log, "a") as l:
        for n, line in enumerate(ex.map(one, [(f, out) for f in todo]), 1):
            print(line, file=l, flush=True)
            if n % 20 == 0: print(n, "done", flush=True)
