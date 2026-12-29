"""How accurate is a body built from five measurements? Usage: python test_body.py [spread]"""
import json, sys, time
import torch
from body import Body, KEYS, N_ID, SCALES

torch.manual_seed(7)
B = Body(); n = 10
# Random but plausible people from the body model itself; the fitter only sees KEYS.
SPREAD = float(sys.argv[1]) if len(sys.argv) > 1 else 0.04  # larger = more varied heights and widths
ident = 0.8 * torch.randn(n, N_ID); sc = SPREAD * torch.randn(n, len(SCALES))
with torch.no_grad():
    v, s = B.forward(ident, sc)
    truth = [{k: float(x) for k, x in B.measure(v[i], s[i:i+1]).items()} for i in range(n)]
t = time.time(); fv, fs, _, _ = B.fit(truth); dt = time.time() - t
rows = []
with torch.no_grad():
    for i in range(n):
        got = B.measure(fv[i], fs[i:i+1]); rows.append({k: float(got[k]) - truth[i][k] for k in truth[i]})
        print(i, {k: round(truth[i][k], 1) for k in truth[i]}, '| error', {k: round(e, 1) for k, e in rows[-1].items()})
summary = {k: dict(mean_abs=round(sum(abs(r[k]) for r in rows)/n, 2), worst=round(max(abs(r[k]) for r in rows), 2)) for k in rows[0]}
print('heights', [round(x['height']) for x in truth])
print(f'fit time {dt:.1f}s for {n}'); print(json.dumps(summary, indent=1))
print('both unentered within 3 cm:', sum(abs(r["thigh"]) <= 3 and abs(r["shoulders"]) <= 3 for r in rows), 'of', n)
json.dump(summary, open(f'out/body_accuracy_{SPREAD}.json', 'w'), indent=1)
