"""App-bound lip-retarget addon. Reuses a verified runtime; never mutates or downloads it."""
from __future__ import annotations
import argparse,contextlib,datetime,hashlib,json,math,os,stat,sys,time,traceback
from pathlib import Path
sys.dont_write_bytecode=True
MODULE_ROOT=Path(os.path.abspath(__file__)).parent
MATH_SHA256='41d7449041a17c61f756e09ddaf6856da970d6ffb32a6debf6679befab92f6ff'
for module_part in [*reversed(MODULE_ROOT.parents),MODULE_ROOT,MODULE_ROOT/'speaking_math.py']:
 module_stat=module_part.lstat()
 if stat.S_ISLNK(module_stat.st_mode) or getattr(module_stat,'st_file_attributes',0)&0x400:raise RuntimeError('Reparse addon module refused')
if hashlib.sha256((MODULE_ROOT/'speaking_math.py').read_bytes()).hexdigest()!=MATH_SHA256:raise RuntimeError('Fixed speaking math SHA differs')
sys.path.insert(0,str(MODULE_ROOT))
from speaking_math import controls,FPS,FRAME_COUNT,RECIPE_VERSION,MAX_LIP_RATIO,calm_idle_controls,calm_blink_schedule,CALM_IDLE_FRAME_COUNT,CALM_IDLE_RECIPE_VERSION,CALM_EYE_CLOSURES,photo_lip_peak,PHOTO_PEAK_CAP,PHOTO_PEAK_DELTA
sys.dont_write_bytecode=True

CORE_PINS={'bank.py':'9e45cabd0597f1f0eaf183b5a8bfcf13ce1fde0d44c95da79815d77ed56cc098','bank_math.py':'b54192edc1a00f9c0e0870804df7436e7ad99bcf6de5e210f131cafc7ba94d27','neutral_math.py':'5c1c140fbcd4e0e56cf7eafe584abfc10dc54377eeaafd37d08f75a435ad8adc','proof.py':'a92bb09fed64eda98c2d7c47ffa516c506c4fdca9254483263110c1e70eba781','render_core.py':'6bc77b62a33642fbf9a7ce4b3764b9e102570977e99ac6aab62588a818384001'}
def sha(file):
 h=hashlib.sha256()
 with Path(file).open('rb') as f:
  while b:=f.read(1048576):h.update(b)
 return h.hexdigest()
def normal(path):
 p=Path(os.path.abspath(path))
 for q in [*reversed(p.parents),p]:
  try:s=q.lstat()
  except FileNotFoundError:continue
  if stat.S_ISLNK(s.st_mode) or getattr(s,'st_file_attributes',0)&0x400:raise ValueError('Reparse path refused')
 return p
def within(root,path):
 root,path=normal(root),normal(path)
 if not path.is_relative_to(root) or path==root:raise ValueError('Path must stay within owned root')
 return path
def emit(event,**kw):print(json.dumps(dict(event=event,**kw),ensure_ascii=False,allow_nan=False),flush=True)
def write_json(path,value):
 pending=path.with_name(path.name+'.pending');pending.write_text(json.dumps(value,ensure_ascii=False,indent=2,allow_nan=False)+'\n',encoding='utf8');os.replace(pending,path)
def rgba_hash(image):return hashlib.sha256(image.convert('RGBA').tobytes()).hexdigest()

def main():
 ap=argparse.ArgumentParser(description=__doc__)
 for key in ('core-root','source-root','source-receipt','models-root','models-receipt','input-root','image','landmarks','base-bank','output-root','output'):ap.add_argument('--'+key,type=Path,required=True)
 ap.add_argument('--source-id',required=True);ap.add_argument('--source-sha256',required=True);ap.add_argument('--device',choices=('cpu','cuda'),required=True);ap.add_argument('--threads',type=int,default=4)
 ap.add_argument('--phase',choices=('calibrate','generate'),default='generate');ap.add_argument('--peak-ratio',type=float,default=None,help='Debug calibration only; normal app derives the peak from its single photo.');ap.add_argument('--proof-preview',action='store_true')
 args=ap.parse_args();out=None;e=None;started=time.perf_counter()
 try:
  core=normal(args.core_root)
  for name,pin in CORE_PINS.items():
   file=normal(core/name)
   if not file.is_file() or sha(file)!=pin:raise ValueError('Verified runtime core changed: '+name)
  sys.path.insert(0,str(core));from render_core import HumanRenderer
  from PIL import Image,ImageDraw,ImageFilter
  image,landmarks=within(args.input_root,args.image),within(args.input_root,args.landmarks)
  base=normal(args.base_bank);manifest_file=normal(base/'motion.json')
  if manifest_file.stat().st_size>256*1024:raise ValueError('Base manifest too large')
  manifest=json.loads(manifest_file.read_text(encoding='utf8'));source=manifest['source']
  if manifest.get('kind')!='belka-motion-bundle' or source['source_id']!=args.source_id or source['source_sha256']!=args.source_sha256 or sha(image)!=args.source_sha256:raise ValueError('Speaking/base/source binding differs')
  with Image.open(image) as source_image:
   if source_image.size!=(source['canonical']['width'],source['canonical']['height']):raise ValueError('Speaking source dimensions differ from base')
  if manifest['frame']!={'width':320,'height':180}:raise ValueError('Speaking addon requires320x180 base frames')
  idle=next(c for c in manifest['clips'] if c['id']=='idle')
  if idle['file']!='idle.png' or sha(normal(base/'idle.png'))!=idle['sha256']:raise ValueError('Base idle atlas SHA differs')
  if idle['columns']*320>16384 or idle['rows']*180>16384 or idle['columns']*idle['rows']*320*180>16*1024**2:raise ValueError('Base atlas exceeds decode budget')
  with Image.open(base/'idle.png') as atlas:
   if atlas.size!=(idle['columns']*320,idle['rows']*180):raise ValueError('Base atlas shape differs')
   atlas.load();anchor=atlas.crop((0,0,320,180)).convert('RGBA')
  if anchor.getchannel('A').getextrema()!=(255,255) or rgba_hash(anchor)!=manifest['neutral_frame_sha256']:raise ValueError('Base neutral anchor differs')
  out=within(args.output_root,args.output)
  if out.exists():raise ValueError('Fresh speaking output directory required')
  out.mkdir(parents=True,exist_ok=False)
  snapshot=out/'runner-snapshot';snapshot.mkdir();app_inputs=[]
  for name in ('speaking_worker.py','speaking_math.py'):
   data=(MODULE_ROOT/name).read_bytes();(snapshot/name).write_bytes(data);app_inputs.append({'name':name,'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data)})
  e={'schemaVersion':1,'status':'running','phase':args.phase,'recipeVersion':RECIPE_VERSION,'sourceId':args.source_id,'sourceSha256':args.source_sha256,'baseManifestSha256':sha(manifest_file),'neutralFrameSha256':rgba_hash(anchor),'startedUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'actions':{'GUIOpened':False,'cameraOpened':False,'microphoneOpened':False,'networkUsed':False,'audioSynchronized':False,'runtimeModified':False},'corePins':CORE_PINS,'appBoundInputs':app_inputs,'frames':[]}
  write_json(out/'evidence.json',e);emit('progress',stage='initializing',message='正在載入已驗證的本機嘴部動態模型…',progress=0.)
  class SpeakingRenderer(HumanRenderer):
   def initialize_lips(self):
    self.lip_baseline=float(self.ratios['lipGapRatio'])
    with self.torch.inference_mode():
     ratio=self.torch.tensor([[self.lip_baseline,self.lip_baseline]],dtype=self.torch.float32,device=self.wrapper.device)
     self.neutral_lip_delta=self.wrapper.retarget_lip(self.source_kp,ratio)
   def speaking(self,p):
    if any(p.get(k,0)!=0 for k in ('smile','wink','eyebrow')):raise ValueError('Smiling/extra expression controls prohibited')
    target=float(p['lipTargetRatio'])
    if not 0<=target<=MAX_LIP_RATIO or any(p.get(k,0)!=0 for k in ('pitchDegrees','yawDegrees','rollDegrees','eyeballX','eyeballY','bodyMotion')):raise ValueError('Automatic speaking head/body/gaze motion is prohibited')
    torch,np,Image=self.torch,self.np,self.Image;info=self.info;before=time.perf_counter()
    with torch.inference_mode():
     rotation=self.rotation(info['pitch'],info['yaw'],info['roll'])
     driven=info['scale'][...,None]*(info['kp']@rotation+info['exp'].clone())+info['t'][:,None,:]
     ratio=torch.tensor([[self.lip_baseline,target]],dtype=torch.float32,device=self.wrapper.device)
     learned=self.wrapper.retarget_lip(self.source_kp,ratio)-self.neutral_lip_delta
     driven=driven+learned
     closure=float(p.get('eyeClosure',0))
     if not 0<=closure<=1:raise ValueError('Invalid speaking eye closure')
     if closure>0:
      left,right=self.ratios['eyeRatios'];target_eye=self.ratios['targetOpenEyeRatio']*(1-closure)
      eyes=torch.tensor([[left,right,target_eye]],dtype=torch.float32,device=self.wrapper.device)
      driven=driven+self.wrapper.retarget_eye(self.source_kp,eyes)
     driven=self.wrapper.stitching(self.source_kp,driven)
     raw=self.wrapper.parse_output(self.wrapper.warp_decode(self.feature,self.source_kp,driven)['out'])[0]
    if self.device=='cuda':torch.cuda.synchronize()
    if raw.shape!=(512,512,3) or float(raw.mean())<3:raise ValueError('Invalid/black speaking neural output')
    full=self.paste_back(raw,self.inverse,self.original,self.mask_orig);sx,sy,cw,ch=self.geometry['outputViewport']
    output=Image.fromarray(full).transform((320,180),Image.Transform.EXTENT,(sx,sy,sx+cw,sy+ch),resample=Image.Resampling.BICUBIC).convert('RGBA');self.render_calls+=1
    return output,Image.fromarray(raw),{'renderSeconds':time.perf_counter()-before,'lipSourceRatio':self.lip_baseline,'lipTargetRatio':target,'learnedDeltaL2':float(torch.linalg.vector_norm(learned).item()),'baselineDeltaSubtracted':True}
  with contextlib.redirect_stdout(sys.stderr):
   renderer=SpeakingRenderer(args.source_root,args.source_receipt,args.models_root,args.models_receipt,image,landmarks,args.source_sha256,args.device,args.threads);renderer.initialize_lips()
  debug_override=args.peak_ratio is not None;derived_peak=photo_lip_peak(renderer.lip_baseline)
  args.peak_ratio=derived_peak if args.peak_ratio is None else args.peak_ratio
  if not math.isfinite(args.peak_ratio) or not renderer.lip_baseline<args.peak_ratio<=MAX_LIP_RATIO:raise ValueError('Invalid photo-derived or debug lip peak')
  e['lipCalibration']={'method':'source-photo-relative-v1','source':'single-photo-mediapipe-pixel-gap','sourceLipRatio':renderer.lip_baseline,'derivedPeakTargetRatio':derived_peak,'peakTargetRatio':args.peak_ratio,'cap':PHOTO_PEAK_CAP,'delta':PHOTO_PEAK_DELTA,'debugOverride':debug_override,'inputScalarIsActualOutputGap':False}
  e['preparation']=renderer.provenance();anchor.save(out/'neutral-anchor.png')
  if args.phase=='calibrate':
   candidates=[('base-anchor',None),('neural-neutral',renderer.lip_baseline),('ratio-004',.04),('ratio-007',.07),('ratio-010',.10),('ratio-013',.13),('ratio-016',.16),('ratio-019',.19)]
   sheet=Image.new('RGB',(1280,408),(24,24,24));draw=ImageDraw.Draw(sheet);mouths=Image.new('RGB',(1280,408),(24,24,24));md=ImageDraw.Draw(mouths)
   mouth=renderer.points[13];mp=renderer.matrix@renderer.np.array([mouth[0],mouth[1],1.]);mx,my=float(mp[0]),float(mp[1]);box=(int(mx-72),int(my-40),int(mx+72),int(my+48))
   for i,(label,target) in enumerate(candidates):
    if target is None:frame=anchor;raw=None;diag={'sharedBaseAnchor':True}
    else:
     with contextlib.redirect_stdout(sys.stderr):frame,raw,diag=renderer.speaking({'lipTargetRatio':target})
    frame.save(out/(label+'.png'));x,y=(i%4)*320,(i//4)*204;sheet.paste(frame.convert('RGB'),(x,y+24));draw.text((x+8,y+6),label,fill='white')
    if raw is not None:raw.crop(box).resize((320,180)).save(out/(label+'-mouth.png'));mouths.paste(raw.crop(box).resize((320,180)),(x,y+24));md.text((x+8,y+6),label,fill='white')
    e['frames'].append(dict(label=label,**diag));emit('progress',stage='calibrating',message='正在檢查小幅中性開合口型…',progress=(i+1)/len(candidates))
   sheet.save(out/'calibration.png');mouths.save(out/'calibration-mouths.png');e['status']='calibration-generated-awaiting-visual-review'
  else:
   frames=[];curve=[];distinct=set();columns=8;rows=math.ceil(FRAME_COUNT/columns)
   for i in range(FRAME_COUNT):
    p=controls(i,args.source_sha256,renderer.lip_baseline,args.peak_ratio)
    if i in (0,FRAME_COUNT-1):frame=anchor.copy();diag={'sharedBaseAnchor':True}
    else:
     with contextlib.redirect_stdout(sys.stderr):frame,raw,diag=renderer.speaking(p)
    frames.append(frame);distinct.add(rgba_hash(frame));curve.append(p);e['frames'].append(dict(frame=i,control=p,**diag))
    emit('progress',stage='rendering',message='正在準備手動說話動態（不與聲音同步）…',progress=.05+.85*(i+1)/FRAME_COUNT,total=FRAME_COUNT,completed=i+1)
   if len(distinct)<8:raise ValueError('Speaking clip lacks actual neural pixel variation')
   atlas=Image.new('RGBA',(columns*320,rows*180))
   for i in range(columns*rows):atlas.paste(frames[i] if i<FRAME_COUNT else anchor,((i%columns)*320,(i//columns)*180))
   for i in [0,*range(FRAME_COUNT-1,columns*rows)]:
    cell=atlas.crop(((i%columns)*320,(i//columns)*180,(i%columns+1)*320,(i//columns+1)*180))
    if rgba_hash(cell)!=manifest['neutral_frame_sha256']:raise ValueError('Speaking endpoints/padding changed the shared neutral anchor')
   atlas.save(out/'speaking.png');write_json(out/'controls.json',curve)
   if args.proof_preview:
    preview=out/'preview-frames';preview.mkdir()
    for i,frame in enumerate(frames):frame.save(preview/('frame-%03d.png'%i))
    frames[0].convert('RGB').save(out/'preview.gif',save_all=True,append_images=[f.convert('RGB') for f in frames[1:]],duration=1000/FPS,loop=0,optimize=True)
   clip={'id':'speaking','file':'speaking.png','sha256':sha(out/'speaking.png'),'frame_count':FRAME_COUNT,'fps':FPS,'columns':columns,'rows':rows}
   addon={'schema_version':'1.0.0','kind':'belka-speaking-addon','source':source,'frame':manifest['frame'],'neutral_frame_sha256':manifest['neutral_frame_sha256'],'base_motion_manifest_sha256':sha(manifest_file),'preparation':dict(manifest['preparation'],recipe_version=RECIPE_VERSION),'clip':clip,'control':{'action':'talk','mode':'manual-toggle','audio_synchronized':False}}
   write_json(out/'speaking.json',addon);e.update(status='generated-awaiting-visual-review',clip=clip,distinctFrames=len(distinct),neutralEndpointsAndPaddingVerified=True,peakTargetRatio=args.peak_ratio)
   # Keep the subject, shoulders and room bit-identical to the neutral anchor.
   # Only neural-generated eyelids are composited; no photo pixels are stretched.
   eye_mask=Image.new('L',(320,180),0);mask_draw=ImageDraw.Draw(eye_mask);eye_regions=[];sx,sy,cw,ch=renderer.geometry['outputViewport']
   for outer,inner,upper,lower in ((33,133,159,145),(263,362,386,374)):
    points=[((renderer.points[j][0]-sx)*320/cw,(renderer.points[j][1]-sy)*180/ch) for j in (outer,inner,upper,lower)]
    width=abs(points[0][0]-points[1][0]);cx=(points[0][0]+points[1][0])/2;cy=(points[2][1]+points[3][1])/2
    box=(max(0,int(cx-width*.8)),max(0,int(cy-max(3.,width*.32))),min(320,int(cx+width*.8)+1),min(180,int(cy+max(3.,width*.32))+1))
    if box[2]-box[0]<6 or box[3]-box[1]<4:raise ValueError('Eye-only calm region too small')
    mask_draw.rectangle(box,fill=255);eye_regions.append(list(box))
   eye_mask=eye_mask.filter(ImageFilter.GaussianBlur(.8));eye_cache={0.:anchor};eye_evidence=[]
   for index,closure in enumerate(CALM_EYE_CLOSURES):
    p=calm_idle_controls(0,args.source_sha256);p['eyeClosure']=closure
    with contextlib.redirect_stdout(sys.stderr):neural,raw,details=renderer.render(p)
    stable=Image.composite(neural,anchor,eye_mask);eye_cache[closure]=stable
    if any(a!=b for a,b,w in zip(stable.tobytes(),anchor.tobytes(),[value for mask_value in eye_mask.tobytes() for value in [mask_value]*4]) if w==0):raise ValueError('Calm blink changed pixels outside neural eye mask')
    eye_evidence.append({'closure':closure,'rgbaSha256':rgba_hash(stable),'neuralRenderSeconds':details['renderSeconds']})
    emit('progress',stage='calm-idle',message='正在補上安靜待機；只製作少量眼皮影格，沒有晃頭或掃視…',progress=.91+.02*(index+1),total=3,completed=index+1)
   calm_rows=math.ceil(CALM_IDLE_FRAME_COUNT/8);calm_atlas=Image.new('RGBA',(2560,calm_rows*180));non_neutral=[]
   for i in range(8*calm_rows):
    p=calm_idle_controls(i,args.source_sha256) if i<CALM_IDLE_FRAME_COUNT else {'eyeClosure':0.}
    frame=eye_cache[p['eyeClosure']];calm_atlas.paste(frame,((i%8)*320,(i//8)*180))
    if p['eyeClosure']>0:non_neutral.append({'frame':i,'eyeClosure':p['eyeClosure']})
    elif rgba_hash(frame)!=manifest['neutral_frame_sha256']:raise ValueError('Calm neutral cell changed anchor')
   calm_atlas.save(out/'idle.png');calm_clip={'id':'idle','file':'idle.png','sha256':sha(out/'idle.png'),'frame_count':CALM_IDLE_FRAME_COUNT,'fps':FPS,'columns':8,'rows':calm_rows}
   calm={'schema_version':'1.0.0','kind':'belka-calm-idle-addon','source':source,'frame':manifest['frame'],'neutral_frame_sha256':manifest['neutral_frame_sha256'],'base_motion_manifest_sha256':sha(manifest_file),'preparation':dict(manifest['preparation'],recipe_version=CALM_IDLE_RECIPE_VERSION),'clip':calm_clip,'control':{'action':'idle','mode':'still-with-sparse-blinks','automatic_head_motion':False,'automatic_gaze':False,'automatic_body_motion':False,'neural_eye_states':3},'blink_schedule_frames':list(calm_blink_schedule(args.source_sha256))}
   write_json(out/'calm_idle.json',calm)
   e['calmIdle']={'recipeVersion':CALM_IDLE_RECIPE_VERSION,'clip':calm_clip,'nonNeutralFrames':non_neutral,'anchorCopyFrames':CALM_IDLE_FRAME_COUNT-len(non_neutral),'neuralEyeRenderCalls':3,'eyeOnlyFrames':eye_evidence,'eyeRegions':eye_regions,'eyeMaskRawSha256':hashlib.sha256(eye_mask.tobytes()).hexdigest(),'outsideEyeMaskBitIdentical':True,'allHeadBodyGazeControlsZero':True,'blinkScheduleFrames':calm['blink_schedule_frames']}
   if args.proof_preview:
    eye_mask.save(out/'calm-eye-mask.png');calm_frames=[eye_cache[calm_idle_controls(i,args.source_sha256)['eyeClosure']] for i in range(CALM_IDLE_FRAME_COUNT)]
    calm_frames[0].convert('RGB').save(out/'calm-preview.gif',save_all=True,append_images=[f.convert('RGB') for f in calm_frames[1:]],duration=1000/FPS,loop=0,optimize=True)
  e.update(totalProcessSeconds=time.perf_counter()-started,preparation=renderer.provenance(),finishedUtc=datetime.datetime.now(datetime.timezone.utc).isoformat());write_json(out/'evidence.json',e)
  emit('complete',atlasPath=str(out/'speaking.png') if args.phase=='generate' else None,manifestPath=str(out/'speaking.json') if args.phase=='generate' else None,idleAtlasPath=str(out/'idle.png') if args.phase=='generate' else None,idleManifestPath=str(out/'calm_idle.json') if args.phase=='generate' else None,evidencePath=str(out/'evidence.json'),sourceId=args.source_id,sourceSha256=args.source_sha256,neutralFrameSha256=manifest['neutral_frame_sha256']);return 0
 except BaseException as error:
  if out is not None and e is not None:e.update(status='failed',error={'type':type(error).__name__,'message':str(error),'traceback':traceback.format_exc()});write_json(out/'evidence.json',e)
  print(traceback.format_exc(),file=sys.stderr);emit('failed',code=type(error).__name__,message=str(error));return 1
if __name__=='__main__':raise SystemExit(main())
