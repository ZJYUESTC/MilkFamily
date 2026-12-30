"""Offline video diagnostics. Does not execute submissions."""
import json, sys, hashlib
from pathlib import Path
import numpy as np
import cv2 as cv
from PIL import Image
ROOT=Path(__file__).resolve().parent
tasks=json.loads((ROOT/'tasks.json').read_text('utf8'))
def reference(t):
    f=ROOT/t['file']
    if hashlib.sha256(f.read_bytes()).hexdigest()!=t['sha256']:raise ValueError('Reference changed')
    im=Image.open(f)
    frames=[]
    for i in range(len(t['ms'])):
        im.seek(i)
        rgba=im.convert('RGBA')
        bg=Image.new('RGBA',im.size,'black')
        bg.alpha_composite(rgba)
        frames.append(cv.resize(np.asarray(bg.convert('RGB')),(96,96),interpolation=cv.INTER_AREA))
    return np.array(frames)[np.searchsorted(np.cumsum(t['ms']),(np.arange(t['frames'])+.5)*1000/24)]
def metrics(a,b):
    def feat(x):
        hsv=np.stack([cv.cvtColor(i,cv.COLOR_RGB2HSV) for i in x])
        h,s,v=hsv.transpose(3,0,1,2)
        warm=((h>=7)&(h<=39)&(s>48)&(v>58)).astype(float)
        mask=warm.reshape(len(x),12,8,12,8).mean((2,4))
        diff=np.abs(np.diff(x.astype('float32'),axis=0)).mean(3)
        motion=diff.reshape(len(diff),6,16,6,16).mean((2,4))
        return mask,motion
    m,u=feat(a);n,v=feat(b)
    def overlap(x,y):
        return float(2*np.minimum(x,y).sum()/max(1e-9,float(x.sum()+y.sum())))
    def window(x):
        return np.stack([p.mean(0) for p in np.array_split(x,8)])
    return dict(warm_overlap=round(overlap(m,n),4),motion_overlap=round(overlap(window(u),window(v)),4),
        motion_ratio=round(float(v.mean()/max(u.mean(),1e-6)),3))
def read(t,path):
    cap=cv.VideoCapture(str(path));fps=cap.get(cv.CAP_PROP_FPS);out=[]
    while len(out)<=t['frames']:
        ok,x=cap.read()
        if not ok:break
        h,w=x.shape[:2]
        if abs(w/h/(t['size'][0]/t['size'][1])-1)>.02:raise ValueError('aspect ratio')
        out.append(cv.resize(x[:,:,::-1],(96,96),interpolation=cv.INTER_AREA))
    cap.release()
    if abs(fps-24)>.01 or len(out)!=t['frames']:raise ValueError('frame count or fps')
    return np.stack(out)
if __name__=='__main__':
    folder=Path(sys.argv[1]);rows=[]
    for t in tasks:
        a=reference(t);row={'id':t['id']}
        if str(folder)=='selftest':
            same=metrics(a,a);static=metrics(a,np.broadcast_to(a[0],a.shape))
            assert same['motion_overlap']>.999 and static['motion_overlap']==0
            row.update(identity=same,frozen=static,reverse=metrics(a,a[::-1]))
        else:
            f=folder/(t['id']+'.mp4')
            if not f.exists():row['status']='missing'
            else:
                try:row.update(metrics(a,read(t,f)),status='decoded')
                except Exception as exc:row.update(status='invalid',error=str(exc))
        rows.append(row)
    print(json.dumps(rows,indent=2))
