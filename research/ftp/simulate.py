import numpy as np, zipfile, json, datetime, os, sys
from concurrent.futures import ProcessPoolExecutor
def one(a):
    k,link,out=a; g=np.random.default_rng(k); ftp0=g.uniform(180,320); hm=g.uniform(175,195); os.makedirs(out,exist_ok=True); R=[]
    day0=datetime.datetime(2015,1,1,9)
    walk=np.cumsum(g.normal(0,.012,60)); walk-=walk.mean()
    with zipfile.ZipFile(f"{out}/s{k}.zip","w",zipfile.ZIP_DEFLATED) as z:
        for n in range(200):
            day=n*2; F=ftp0*np.exp(np.interp(day/7,np.arange(60),walk)); hard=n%25==12
            seg=[(600,.5)]+([(1200,1/.95),(600,.5)] if hard else [(s,q) for _ in range(5) for s,q in ((g.integers(120,420),g.uniform(.7,.93)),(180,.5))])
            p=np.concatenate([np.full(int(s)//5,q*F) for s,q in seg])*(1+g.normal(0,.02 if hard else .12,sum(int(s)//5 for s,_ in seg)))
            fit=F if link else ftp0; x=p[0];h=[];off=g.normal(0,3)
            for v in p: x+=(1-np.exp(-5/60))*(v-x); h.append(.92*hm-85*(1-x/fit)+off+g.normal(0,1))
            if hard: h=[min(v,hm) for v in h]
            d=day0+datetime.timedelta(days=day)
            z.writestr(d.strftime("%Y_%m_%d_%H_%M_%S.csv"),"secs,km,power,hr,cad,alt\n"+"\n".join(f"{i*5},0,{a:.0f},{b:.0f},90,0" for i,(a,b) in enumerate(zip(p,h))))
            R.append({"date":d.strftime("%Y/%m/%d %H:%M:%S UTC"),"sport":"Bike","data":"TDSPHC","METRICS":{}})
        z.writestr("{s}.json",json.dumps({"ATHLETE":{},"RIDES":R}))
if __name__=="__main__":
    with ProcessPoolExecutor() as e: list(e.map(one,[(k,l,o) for l,o in ((1,"/tmp/simA"),(0,"/tmp/simB")) for k in range(30)]))
