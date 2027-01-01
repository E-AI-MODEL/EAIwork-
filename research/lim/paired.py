"""Run from the directory above work/ (EAIwork) and public/ (LIM)."""
import subprocess, sys, json, random, hashlib
from pathlib import Path

def frozen(obj):
    return hashlib.sha256(json.dumps(obj,sort_keys=True).encode()).hexdigest()

if __name__ == "__main__" and sys.argv[1]=="score":
    sys.path.insert(0,"public")
    from lim import compare
    from structural import screen
    for line in sys.stdin:
        before, after = json.loads(line)
        print(json.dumps([fn(a,b) for fn in (compare,screen) for a,b in zip(before,after,strict=True)]))
    sys.exit()

positive="inline rewire dependency kind version preference combo".split()
negative="noise retry temporary order unchanged".split()
dev=sys.argv[1]=="dev"
rng=random.Random(741 if dev else 84217)
variants=(positive+negative)*(1 if dev else 8)
if not dev:
    positive.append("evidence")
    negative.append("oneoff")
    variants=(positive+negative)*7+["inline","rewire"]
rng.shuffle(variants)
cases=list(enumerate(variants,1 if dev else 101))
print("key",frozen(cases),"detector",hashlib.sha256(Path("public/lim.py").read_bytes()).hexdigest(),flush=True)
print("screen",hashlib.sha256(Path("public/structural.py").read_bytes()).hexdigest(),flush=True)
raw=subprocess.check_output(["node","work/tests/lim-pairs.ts",json.dumps(cases)])
pred=subprocess.check_output([sys.executable,__file__,"score"],input=raw)
print("predictions",frozen(pred.decode()))
from collections import Counter
results=[Counter() for _ in range(4)]
for (_,v),pair in zip(cases,map(json.loads,pred.splitlines()),strict=True):
    for j,r in enumerate(pair):
        hits=[k for k in ("workers","input_sources") if "changed" in r[k].values()]
        if r["plan"]=="changed": hits.append("plan")
        if r.get("preference")=="changed": hits.append("preference")
        status=("TP" if hits else "FN") if v in positive else ("FP" if hits else "TN")
        results[j][v,status,tuple(hits),r["route"]]+=1
for c in results:
    print(sorted(c.items()))
    print({k:sum(n for (_,s,_,_),n in c.items() if s==k) for k in ("TP","FP","TN","FN")})
