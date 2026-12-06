"""Bounded public-only offline appearance comparison; no model/device/network."""
from pathlib import Path
from PIL import Image,ImageFilter,ImageDraw,ImageFont
import numpy as np,json,hashlib,time,datetime,subprocess,io,stat,sys
ROOT=Path(__file__).resolve().parents[2]
OUTROOT=ROOT/'artifacts/local/appearance-prototype'
NODE=Path(r'C:\Program Files\WindowsApps\OpenAI.CodexPrimaryRuntime.v26-1203-760-0_26.1203.760.0_x64__3k8sg7r9htsxt\dependencies\node\bin\node.exe')
CAP=25000000
SEED=1571
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def bounded_path(p):
 for q in [p,*p.parents]:
  try:s=q.lstat()
  except FileNotFoundError:continue
  if stat.S_ISLNK(s.st_mode) or getattr(s,'st_file_attributes',0)&1024:raise RuntimeError('No reparse paths')
def account():
 n=sum(p.stat().st_size for p in out.iterdir() if p.is_file())
 if n>CAP:raise RuntimeError('Owned output hard cap25MB')
 return n
def save(im,name):
 p=out/name
 if p.exists():raise RuntimeError('Refuse overwrite')
 im.save(p)
 account()
 return {'file':name,'bytes':p.stat().st_size,'sha256':digest(p),'width':im.width,'height':im.height}
def yuv(a):
 y=a[:,:,0]*.2126+a[:,:,1]*.7152+a[:,:,2]*.0722
 return y,(a[:,:,2]-y)/1.8556,(a[:,:,0]-y)/1.5748
def rgb(y,u,v):return np.stack([y+1.5748*v,y-.1873242729*u-.4681242729*v,y+1.8556*u],axis=2)
def plane(a,sz):
 return np.asarray(Image.fromarray(a.astype(np.float32),'F').resize(sz,Image.Resampling.BILINEAR),dtype=np.float32)
def candidate(im,codec=False):
 # Same fixed constants for all images; no face, skin, room, mean-exposure or personal target.
 small=im.convert('RGB').resize((480,270),Image.Resampling.BOX).filter(ImageFilter.GaussianBlur(.35))
 a=np.asarray(small,dtype=np.float32);y,u,v=yuv(a);rng=np.random.default_rng(SEED)
 if codec:y=np.clip(128+(y-128)*1.08,0,255)
 shadow=(1-y/255)**2
 y=np.rint((y+rng.normal(0,1,y.shape)*(1.1+1.8*shadow))/3)*3
 u=plane(u,(160,90));v=plane(v,(160,90));u=np.rint((u*.96+rng.normal(0,.6,u.shape))/5)*5;v=np.rint((v*.96+rng.normal(0,.6,v.shape))/5)*5
 u=plane(u,(480,270));v=plane(v,(480,270))
 result=Image.fromarray(np.clip(np.rint(rgb(y,u,v)),0,255).astype(np.uint8),'RGB')
 jpeg_bytes=None
 if codec:
  b=io.BytesIO();result.save(b,format='JPEG',quality=48,subsampling=2,optimize=False);jpeg_bytes=len(b.getvalue());result=Image.open(io.BytesIO(b.getvalue())).convert('RGB')
 return result.resize((1280,720),Image.Resampling.BILINEAR).convert('RGBA'),jpeg_bytes
def metrics(im,raw):
 a=np.asarray(im.convert('RGB'),dtype=np.float32);b=np.asarray(raw.convert('RGB'),dtype=np.float32);ya=yuv(a)[0];yb=yuv(b)[0]
 sa=np.asarray(Image.fromarray(ya,'F').resize((40,23),Image.Resampling.BOX)).ravel();sb=np.asarray(Image.fromarray(yb,'F').resize((40,23),Image.Resampling.BOX)).ravel()
 corr=float(np.corrcoef(sa,sb)[0,1]) if sa.std()>0 and sb.std()>0 else None
 return {'meanLuma':float(ya.mean()),'meanLumaDelta':float(ya.mean()-yb.mean()),'lowSpatial40x23Correlation':corr,'meanAbsRgbDelta':float(np.abs(a-b).mean()),'notNaturalnessOrPhysicalCameraMatchScore':True}
def text(draw,xy,t,font,fill=(25,25,25)):draw.text(xy,t,font=font,fill=fill)
if sys.argv[1:]!=['--execute']:raise SystemExit('Use --execute; uses only existing public QA, no network.')
for q in [OUTROOT,*OUTROOT.parents]:bounded_path(q)
OUTROOT.mkdir(exist_ok=True)
out=OUTROOT/('public-'+datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ'));out.mkdir(exist_ok=False)
specs=[
 ('public-a',ROOT/'artifacts/local/neutral-motion-proof/source-neutral-8499301/canonical-neutral.png',ROOT/'artifacts/local/neutral-motion-proof/source-neutral-8499301/SOURCE.json','Pexels8499301 / Ivan S'),
 ('public-b',ROOT/'artifacts/local/neutral-motion-proof/source/canonical-neutral.png',ROOT/'artifacts/local/neutral-motion-proof/source/SOURCE.json','Pexels15326033 / oscar Williams'),
 ('public-c',ROOT/'artifacts/local/native-motion-proof/layered-long-hair-20261205T1854Z/foreground-bank/source.png',ROOT/'artifacts/local/layered-input-qa/long-hair-cc-by-sa-20261205T184213Z/SOURCE.json','Eva Rinaldi / Eatcha CC-BY-SA2 + CC0 room'),
]
inputs=[];raws={};before={}
for ident,p,receipt,credit in specs:
 bounded_path(p);bounded_path(receipt);assert p.stat().st_size<8000000
 before[str(p)]=digest(p)
 with Image.open(p)as im:
  assert im.width*im.height<=16*1024*1024
  a=im.convert('RGBA');original_size=a.size
  scale=min(1280/a.width,720/a.height);sz=(round(a.width*scale),round(a.height*scale));canvas=Image.new('RGBA',(1280,720),(112,112,112,255));canvas.alpha_composite(a.resize(sz,Image.Resampling.LANCZOS),((1280-sz[0])//2,(720-sz[1])//2));a=canvas
 raws[ident]=a
 row=save(a,ident+'-raw-720.png');inputs.append({'id':ident,'source':str(p.relative_to(ROOT)).replace('\\','/'),'sourceSha256':before[str(p)],'sourceSize':original_size,'normalized':row['file'],'credit':credit,'licenseReceipt':str(receipt.relative_to(ROOT)).replace('\\','/'),'licenseReceiptSha256':digest(receipt),'normalization':{'mode':'full-image contain, neutral112 pillarbox only when required','scale':scale,'displaySize':sz,'noFaceCoordinates':True,'notWebcamFramingAcceptance':True}})
# Technical chart has no person, source image or learned data.
w,h=1280,720
yy,xx=np.indices((h,w));r=np.tile(np.linspace(0,255,w,dtype=np.float32),(h,1));chart=np.stack([r,r,r],axis=2)
for k,step in enumerate([1,2,4,8]):
 y0=160+k*95;value=((xx//step)%2)*80+88;chart[y0:y0+75,:,0]=value[y0:y0+75];chart[y0:y0+75,:,1]=value[y0:y0+75];chart[y0:y0+75,:,2]=value[y0:y0+75]
im=Image.fromarray(chart.astype(np.uint8),'RGB').convert('RGBA');raws['synthetic']=im;save(im,'synthetic-raw-720.png');inputs.append({'id':'synthetic','normalized':'synthetic-raw-720.png','credit':'Generated grayscale ramp and 1/2/4/8px bars, not a person','noFaceCoordinates':True})
(out/'inputs.json').write_text(json.dumps(inputs,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
subprocess.run([str(NODE),str(ROOT/'tools/appearance-prototype/baseline.mjs'),str(out)],cwd=ROOT,check=True,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
result=[];allims={}
for row in inputs:
 ident=row['id'];raw=raws[ident];allims[(ident,'raw')]=raw
 current=Image.open(out/(ident+'-current-webcam-720.png')).convert('RGBA');allims[(ident,'current')]=current
 info={'id':ident,'metrics':{'current':metrics(current,raw)},'candidateTimingMs':{},'outputs':[]}
 for name,codec in [('B',False),('C',True)]:
  started=time.perf_counter();im,jpeg_bytes=candidate(raw,codec);elapsed=(time.perf_counter()-started)*1000
  again,_=candidate(raw,codec);assert im.tobytes()==again.tobytes()
  allims[(ident,name)]=im;info['outputs'].append(save(im,ident+'-'+name+'-720.png'));info['candidateTimingMs'][name]=elapsed;info['metrics'][name]=metrics(im,raw)
  if codec:info['offlineJpegBytes']=jpeg_bytes
 for name in ['raw','current','B','C']:
  small=allims[(ident,name)].resize((640,360),Image.Resampling.LANCZOS)
  info['outputs'].append(save(small,ident+'-'+name+'-360.png'))
 result.append(info)
fontpath=Path(r'C:\Windows\Fonts\msjh.ttc');font=ImageFont.truetype(str(fontpath),19);smallfont=ImageFont.truetype(str(fontpath),15)
order=['C','raw','B','current'];names={'raw':'原圖（只統一畫布）','current':'現有 webcam ISP','B':'B：較低光學/色度帶寬','C':'C：B＋有限動態範圍/MJPEG'}
for blind in [True,False]:
 contact=Image.new('RGB',(640*4,400*3+36),(250,250,250));draw=ImageDraw.Draw(contact)
 for ri,(ident,_,_,credit) in enumerate(specs):
  for ci,mode in enumerate(order):
   x,y=ci*640,ri*400
   text(draw,(x+12,y+8),'X'+str(ci+1) if blind else names[mode],font)
   contact.paste(allims[(ident,mode)].convert('RGB').resize((640,360),Image.Resampling.LANCZOS),(x,y+36));text(draw,(x+10,y+381),ident+' · '+credit,smallfont)
 text(draw,(12,1208),'公開素材，本機通用參數 QA；非自然度通過、非相機校準、不是使用者外觀預設。',smallfont)
 name='blind-contact-360.jpg'if blind else'public-contact-360.jpg';contact.save(out/name,quality=89,subsampling=0);account()
# A chart comparison documents bandwidth and exposure separately from appearance.
contact=Image.new('RGB',(640*4,400),(250,250,250));draw=ImageDraw.Draw(contact)
for i,mode in enumerate(order):
 text(draw,(i*640+12,8),names[mode],font);contact.paste(allims[('synthetic',mode)].convert('RGB').resize((640,360),Image.Resampling.LANCZOS),(i*640,36))
contact.save(out/'synthetic-contact-360.png');account()
for p,sha in before.items():assert digest(Path(p))==sha
report={'schemaVersion':1,'status':'PASS','scope':'Offline fixed-parameter comparison only; production source unchanged. No private user image/video used for fitting, measurements or output.','newModels':0,'downloads':0,'foregroundApp':False,'ML':False,'inputRows':inputs,'actualProductionBaseline':json.loads((out/'actual-ccd-baseline.json').read_text(encoding='utf-8')),'candidates':{'B':{'effectiveLuma':'480x270','effectiveChroma':'160x90','opticalLowpass':'0.35px Gaussian on low-res plane','lumaStep':3,'chromaStep':5,'noise':'seed1571, display-code noise; not calibrated electrons','globalExposureOrWhiteBalanceTarget':False},'C':{'sameAs':'B','contrast':'fixed1.08 around128, clipped to0..255; middle128 unchanged','codec':'Pillow JPEG quality48 4:2:0 at480x270, offline only; browser/realtime equivalence untested','noFakeVHS':True}},'perSource':result,'blindKey':dict(zip(['X1','X2','X3','X4'],order)),'limitations':['No camera/lighting geometry or new shadows are reconstructed. Studio lighting and staged composition remain in the source.','Pillarboxing is technical normalization only, not a compliant webcam framing claim.','RGB low-frequency correlation is a content preservation observation, not a naturalness classifier.','Noise/codec parameters are fixed across3public identities and a synthetic chart; none fitted to the user.','JPEG proof is offline CPU; do not put synchronous per-frame encoding into production based on this proof.'],'toolInputs':{name:hashlib.sha256((ROOT/'tools/appearance-prototype'/name).read_bytes()).hexdigest()for name in['run-public.py','baseline.mjs']},'ownedOutputBytes':account()}
(out/'evidence.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps({'out':str(out),'status':'PASS','outputBytes':account(),'publicInputs':3,'privateInputs':0}))
