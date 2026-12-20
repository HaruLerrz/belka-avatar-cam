"""Developer-only explicit AI-photo or historical-bank renderer proof. No Torch/media devices."""
from __future__ import annotations
import argparse,datetime,hashlib,json,math,os,stat,subprocess,sys,time,uuid
from pathlib import Path,PurePosixPath
import numpy as np
from PIL import Image
ROOT=Path(__file__).resolve().parents[2]
ALLOWED=ROOT/'artifacts/local/neutral-motion-proof'
GPU_ALLOWED=ROOT/'artifacts/local/runtime-cuda-proof'
GPU_FINAL_BANK=ROOT/'.cache/gpu-runtime-proof/motion-jobs-attempt2/motion-job-0vZWxI/output'
SPEAKING_FINAL_BANK=ROOT/'artifacts/local/speaking-service-proof/2026-12-05T04-55-17-320Z/merged-bank'
CALM_FINAL_BANK=ROOT/'artifacts/local/calm-service-proof/2026-12-05T05-34-10-679Z/merged-bank'
PRIVATE_FINAL_BANK=ROOT/'artifacts/local/real-webcam-reference/20261205/private-full-calm-source10/2026-12-05T05-41-42-218Z/merged-bank'
PRIVATE_OUTPUT_ROOT=ROOT/'artifacts/local/real-webcam-reference/20261205'
PRIVATE_SOURCE_SHA='429d78126caf58b0042b613795ce0b6df31371e1412f33623910004439663ccd'
AI_ROOT=ROOT/'artifacts/local/ai-bright-photo-proof'
AI_SOURCE_SHA='2bfdb170af887962170c3e6f74dd809bf213f0ebebdd3ebabb8c9b2ac1f7b76b'
SENSOR_B_SHA='e9d803e79a5bdab02cb29eb3cbaf877cab0f2f8fad1e4992c3fa6f87488b632d'
SOURCE_SHA='289c5d371b02260e9316e76cb332b9bf8cbeab3457f22ce0ebf2e8a3200f6d4f'
FILES={'motion.json','source.png','idle.png','nod.png','look-left.png','look-right.png'}
BASELINES={'B':ALLOWED/'bank-short-b-20261204T174532Z','CPU196':ALLOWED/'cpu-first-run-2026-12-04T23-26-59-923Z/bank'}
REPARSE=getattr(stat,'FILE_ATTRIBUTE_REPARSE_POINT',1024)
def sha(p):
 h=hashlib.sha256()
 with p.open('rb') as f:
  for data in iter(lambda:f.read(4*1024*1024),b''):h.update(data)
 return h.hexdigest()
def safe(p):
 p=Path(os.path.abspath(p))
 for q in [*reversed(p.parents),p]:
  s=q.lstat()
  if stat.S_ISLNK(s.st_mode) or getattr(s,'st_file_attributes',0)&REPARSE:raise ValueError('Reparse/link path refused: '+str(q))
 return p

def under(p,roots):
 p=Path(os.path.abspath(p))
 if not any(p.is_relative_to(base) and p!=base for base in roots):raise ValueError('Path outside dedicated public proof roots')
 return safe(p)
def bank(p,ai_photo=False):
 p=under(p,[AI_ROOT]) if ai_photo else safe(p) if Path(os.path.abspath(p)) in [GPU_FINAL_BANK,SPEAKING_FINAL_BANK,CALM_FINAL_BANK,PRIVATE_FINAL_BANK] else under(p,[ALLOWED,GPU_ALLOWED]);m=json.loads((p/'motion.json').read_text('utf-8-sig'))
 private=p==PRIVATE_FINAL_BANK;expected_sha=AI_SOURCE_SHA if ai_photo else PRIVATE_SOURCE_SHA if private else SOURCE_SHA
 if m.get('kind')!='belka-motion-bundle' or m['source']['source_sha256']!=expected_sha or sha(p/'source.png')!=expected_sha:raise ValueError('The explicit proof mode requires its exact reviewed source SHA')
 if m['preparation']['recipe_version'] not in (['lp-neutral-speaking-v3'] if ai_photo else ['lp-neutral-bank-v2b','lp-neutral-speaking-v2']) or m['frame']!={'width':320,'height':180}:raise ValueError('Expected the mode-specific reviewed recipe and frame size')
 if ai_photo and (m['source']['canonical']!={'width':1280,'height':720} or sha(ROOT/'packages/avatar-core/src/webcam-sensor.ts')!=SENSOR_B_SHA):raise ValueError('AI mainline requires reviewed1280x720 source and frozen production sensor B')
 calm=m['preparation']['recipe_version'] in ['lp-neutral-speaking-v2','lp-neutral-speaking-v3']
 ids={c['id'] for c in m['clips']};required={'idle','nod','look-left','look-right'}
 if ids not in [required,required|{'speaking'}] or len(m['clips'])!=len(ids) or sum(c['frame_count'] for c in m['clips'] if c['id']!='speaking')!=(292 if calm else 196):raise ValueError('Expected reviewed four clips and optional declared speaking clip')
 speaking=next((c for c in m['clips'] if c['id']=='speaking'),None)
 if speaking and (speaking['frame_count'],speaking['fps'],speaking['columns'],speaking['rows'])!=(49,12,8,7):raise ValueError('Expected reviewed49-frame authored speech grid')
 if ai_photo and not speaking:raise ValueError('AI mainline requires the complete reviewed seven-file motion bank')
 declared=FILES|({'speaking.png'} if speaking else set())
 images={};inventory=[]
 for name in sorted(declared):
  f=safe(p/name);s=f.lstat()
  if not stat.S_ISREG(s.st_mode) or s.st_size>40*1024*1024:raise ValueError('Unexpected bank member')
  inventory.append({'path':name,'size':s.st_size,'sha256':sha(f)})
 for c in m['clips']:
  if c['file']!=c['id']+'.png' or c['file'] not in declared or c['fps']!=12 or sha(p/c['file'])!=c['sha256']:raise ValueError('Invalid fixed atlas mapping')
  with Image.open(p/c['file']) as image:
   if image.size!=(c['columns']*320,c['rows']*180):raise ValueError('Atlas size differs from its manifest')
   images[c['id']]=np.array(image.convert('RGBA'),dtype=np.uint8)
 return{'path':p,'manifest':m,'images':images,'inventory':inventory,'hasSpeaking':speaking is not None,'calm':calm,'private':private,'aiPhoto':ai_photo}

def pixel_metrics(a,b):
 if a.shape!=b.shape or a.ndim!=3 or a.shape[2]!=4:raise ValueError('RGBA frame shapes differ')
 d=a.astype(np.int16)-b.astype(np.int16);rgb=d[:,:,:3];absolute=np.abs(rgb);alpha=np.abs(d[:,:,3]);pixels=a.shape[0]*a.shape[1]
 return{'pixels':pixels,'rgbSamples':pixels*3,'sumAbsRgb':int(absolute.sum(dtype=np.int64)),'sumSquaredRgb':int((rgb.astype(np.int64)**2).sum(dtype=np.int64)),'maxAbsRgb':int(absolute.max(initial=0)),'differingRgbPixels':int(np.any(rgb!=0,axis=2).sum()),'channelSumAbs':[int(absolute[:,:,i].sum(dtype=np.int64)) for i in range(3)],'channelSumSigned':[int(rgb[:,:,i].sum(dtype=np.int64)) for i in range(3)],'channelMaxAbs':[int(absolute[:,:,i].max(initial=0)) for i in range(3)],'alphaSumAbs':int(alpha.sum(dtype=np.int64)),'alphaMaxAbs':int(alpha.max(initial=0)),'differingAlphaPixels':int((alpha!=0).sum())}

def total_metrics(rows):
 result={key:sum(x[key] for x in rows) for key in ['pixels','rgbSamples','sumAbsRgb','sumSquaredRgb','differingRgbPixels','alphaSumAbs','differingAlphaPixels']}
 result.update(maxAbsRgb=max((x['maxAbsRgb'] for x in rows),default=0),alphaMaxAbs=max((x['alphaMaxAbs'] for x in rows),default=0),channelSumAbs=[sum(x['channelSumAbs'][i] for x in rows) for i in range(3)],channelSumSigned=[sum(x['channelSumSigned'][i] for x in rows) for i in range(3)],channelMaxAbs=[max((x['channelMaxAbs'][i] for x in rows),default=0) for i in range(3)])
 result['meanAbsRgb']=result['sumAbsRgb']/result['rgbSamples'] if result['rgbSamples'] else 0
 result['rmseRgb']=math.sqrt(result['sumSquaredRgb']/result['rgbSamples']) if result['rgbSamples'] else 0
 result['fractionDifferingRgbPixels']=result['differingRgbPixels']/result['pixels'] if result['pixels'] else 0
 result['channels']={name:{'sumAbs':result['channelSumAbs'][i],'sumSigned':result['channelSumSigned'][i],'maxAbs':result['channelMaxAbs'][i],'meanAbs':result['channelSumAbs'][i]/result['pixels'] if result['pixels'] else 0,'meanSigned':result['channelSumSigned'][i]/result['pixels'] if result['pixels'] else 0} for i,name in enumerate(['r','g','b'])}
 return result

def frame(image,clip,index):
 x=(index%clip['columns'])*320;y=(index//clip['columns'])*180
 return image[y:y+180,x:x+320,:]

def compare(candidate,reference):
 a=candidate['manifest'];b=reference['manifest'];clips=[];all_rows=[]
 if a['source']['canonical']!=b['source']['canonical']:raise ValueError('Source dimensions differ')
 by_id={c['id']:c for c in b['clips']}
 for c in a['clips']:
  if c['id']=='speaking':continue # No historical speech reference: compare only the unchanged original196 cells.
  other=by_id[c['id']]
  if c['id']=='idle' and c['frame_count']!=other['frame_count']:continue # A new quiet193-frame idle is not the legacy97-frame chronology.
  if c['frame_count']!=other['frame_count'] or c['fps']!=other['fps']:raise ValueError('Clip timing differs')
  rows=[]
  for i in range(c['frame_count']):
   result=pixel_metrics(frame(candidate['images'][c['id']],c,i),frame(reference['images'][c['id']],other,i));result['frameIndex']=i;rows.append(result);all_rows.append(result)
  clips.append({'id':c['id'],'frames':c['frame_count'],'encodedPngShaEqual':c['sha256']==other['sha256'],'metrics':total_metrics(rows),'perFrame':rows})
 return{'candidate':str(candidate['path']),'reference':str(reference['path']),'sourceSha256':SOURCE_SHA,'sourcePngBytesEqual':sha(candidate['path']/'source.png')==sha(reference['path']/'source.png'),'candidateManifestSha256':sha(candidate['path']/'motion.json'),'referenceManifestSha256':sha(reference['path']/'motion.json'),'candidatePreparation':a['preparation'],'referencePreparation':b['preparation'],'validFrameCount':len(all_rows),'paddingIncluded':False,'uncomparedClipIds':(['speaking'] if candidate['hasSpeaking'] else [])+(['idle'] if candidate['calm'] else []),'pixelDomain':'Decoded8-bit RGB 0..255; same chronological clip cells; alpha reported separately','aggregate':total_metrics(all_rows),'clips':clips,'interpretation':'Numerical comparison only; no claim of identical pixels, human naturalness or quality acceptance.'}

def self_test():
 a=np.full((2,2,4),100,dtype=np.uint8);a[:,:,3]=255;b=a.copy();b[0,0,0]=103;b[1,1,1]=95;b[1,1,2]=101
 r=total_metrics([pixel_metrics(b,a)]);assert r['maxAbsRgb']==5 and r['sumAbsRgb']==9 and r['rgbSamples']==12 and r['meanAbsRgb']==.75 and r['differingRgbPixels']==2 and r['channelSumAbs']==[3,5,1] and r['channelSumSigned']==[3,-5,1] and r['alphaMaxAbs']==0
 same=total_metrics([pixel_metrics(a,a)]);assert same['sumAbsRgb']==same['maxAbsRgb']==same['differingRgbPixels']==0
 joined=total_metrics([pixel_metrics(b,a),pixel_metrics(b,a)]);assert joined['sumAbsRgb']==18 and joined['rgbSamples']==24 and joined['meanAbsRgb']==.75
 print(json.dumps({'status':'PASS-small-array-self-test','elements':16,'expectedRgbMax':5,'expectedRgbMean':.75,'sumAbs':9,'rgbSamples':12,'ML':False,'rendererExecuted':False}))

def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--self-test',action='store_true');p.add_argument('--bank',type=Path);p.add_argument('--renderer-sha256');p.add_argument('--execute',action='store_true');p.add_argument('--encode',action='store_true');p.add_argument('--ai-photo',action='store_true');p.add_argument('--check-inputs',action='store_true');a=p.parse_args()
 if a.self_test:self_test();return
 if not a.bank:raise ValueError('Explicit bank path and source mode required')
 if a.check_inputs:
  candidate=bank(a.bank,a.ai_photo);print(json.dumps({'status':'PASS-readonly-input-gate','mode':'ai-photo-v3-sensor-b' if a.ai_photo else 'historical','bank':str(candidate['path']),'sourceSHA':candidate['manifest']['source']['source_sha256'],'recipe':candidate['manifest']['preparation']['recipe_version'],'declaredFiles':candidate['inventory'],'rendererExecuted':False,'ML':False}));return
 expected=a.renderer_sha256
 if not a.execute:
  print(json.dumps({'status':'PLAN_ONLY','bank':str(a.bank),'requiresFrozenRendererSha256':True,'sameVolumeHardlinkMembers':sorted(FILES),'baselines':{k:str(v)for k,v in BASELINES.items()},'command':['python','-B',str(Path(__file__)),'--bank',str(a.bank),'--renderer-sha256','<ROOT_CONFIRMED_SHA256>','--execute'],'noML':True,'noDownloads':True}));return
 if not expected or len(expected)!=64 or any(x not in '0123456789abcdef' for x in expected):raise ValueError('Explicit frozen renderer SHA256 required')
 renderer=ROOT/'dist/renderer/renderer.js'
 if sha(renderer)!=expected:raise ValueError('Current built renderer differs from root-confirmed SHA')
 candidate=bank(a.bank,a.ai_photo);references={} if candidate['private'] or candidate['aiPhoto'] else {name:bank(folder)for name,folder in BASELINES.items()}
 out=(AI_ROOT if candidate['aiPhoto'] else PRIVATE_OUTPUT_ROOT if candidate['private'] else ALLOWED)/(('ai-photo-renderer-sensor-' if candidate['aiPhoto'] else 'private-renderer-sensor-' if candidate['private'] else 'renderer-cuda-')+datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')+'-'+uuid.uuid4().hex[:8]);safe(out.parent);out.mkdir();linked=out/'bank';linked.mkdir()
 evidence={'schemaVersion':1,'status':'running','startedAtUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'sourceGpuBank':str(candidate['path']),'privateSource':candidate['private'],'aiPhotoSource':candidate['aiPhoto'],'sourceMode':'ai-photo-v3' if candidate['aiPhoto'] else 'historical-private-webcam' if candidate['private'] else 'legacy-public','sourcePrivacy':'LOCAL AI photo derived only from original user AI portrait, no webcam frame; never package/ship input' if candidate['aiPhoto'] else 'PRIVATE local webcam still, historical case only, never ship/public' if candidate['private'] else 'Existing public fixture','linkedBank':str(linked),'rendererSha256':expected,'boundaries':{'TorchImported':False,'MLGenerated':False,'runtimeCopied':False,'modelsCopied':False,'sameVolumeBankHardlinksOnly':True,'camera':False,'productMain':False,'visibleGUI':False,'networkDownloads':False},'linkedFiles':[]}
 def save():(out/'suite-evidence.json').write_text(json.dumps(evidence,indent=2)+'\n',encoding='utf-8')
 process=None
 try:
  for row in candidate['inventory']:
   src=candidate['path']/row['path'];dst=linked/row['path'];before=src.stat();os.link(src,dst);after=dst.stat()
   if (before.st_dev,before.st_ino)!=(after.st_dev,after.st_ino) or sha(dst)!=row['sha256']:raise ValueError('Bank hardlink/SHA check failed')
   evidence['linkedFiles'].append({**row,'source':str(src),'destination':str(dst),'sameInode':True})
  evidence['comparisons']={name:compare(candidate,reference)for name,reference in references.items()}
  (out/'atlas-comparison.json').write_text(json.dumps({'schemaVersion':1,'status':'MEASURED_NOT_HUMAN_ACCEPTANCE','comparisons':evidence['comparisons']},indent=2)+'\n',encoding='utf-8');save()
  print(json.dumps({'event':'compared','out':str(out),'comparisons':{name:value['aggregate']for name,value in evidence['comparisons'].items()}}),flush=True)
  executable=safe(ROOT/'node_modules/electron/dist/electron.exe');fixture=safe(ROOT/'tools/offline-neutral-motion/renderer-fixture-main.cjs');render_out=out/'renderer'
  command=[str(executable),str(fixture),str(render_out),str(linked)]+(['--sensor-output-only'] if candidate['calm'] else [])+(['--private-webcam'] if candidate['private'] else [])+(['--ai-photo'] if candidate['aiPhoto'] else []);env=os.environ.copy();env.pop('ELECTRON_RUN_AS_NODE',None)
  evidence['rendererCommand']=command
  with (out/'renderer-stdout.log').open('wb') as stdout,(out/'renderer-stderr.log').open('wb') as stderr:
   process=subprocess.Popen(command,cwd=ROOT,env=env,stdin=subprocess.DEVNULL,stdout=stdout,stderr=stderr,creationflags=0x08000000 if sys.platform=='win32' else 0);started=time.monotonic();last_report=0
   while process.poll() is None:
    elapsed=time.monotonic()-started
    if elapsed>300:process.terminate();process.wait(timeout=5);raise RuntimeError('Owned isolated renderer fixture exceeded five-minute deadline')
    if elapsed-last_report>=15:
     last_report=elapsed;print(json.dumps({'event':'renderer-running','elapsedSeconds':round(elapsed,1),'capturedPngs':len(list(render_out.glob('*fps/frames/*.png')))}),flush=True)
    time.sleep(.25)
  proof=json.loads((render_out/'evidence.json').read_text('utf-8-sig'))
  baseline_checks=[row for row in proof['checks'] if row.get('group')!='speaking'];speaking_checks=[row for row in proof['checks'] if row.get('group')=='speaking']
  if process.returncode!=0 or proof['status']!='passed' or not all(row['passed']for row in proof['checks']):raise RuntimeError('Actual built-renderer checks did not pass; failure evidence retained')
  if not candidate['calm'] and len(baseline_checks)!=280:raise RuntimeError('Legacy280 baseline check count changed')
  if candidate['calm'] and proof.get('sensorOutput',{}).get('status')!='PASS':raise RuntimeError('Sensor output integration checks missing')
  if (candidate['private'] or candidate['aiPhoto']) and (not proof['sensorOutput'].get('photoEligibilityChecked') or not proof['sensorOutput'].get('DOMControlsChecked')):raise RuntimeError('Reviewed photo mode requires actual preview and photo eligibility checks')
  if candidate['aiPhoto'] and (proof['sensorOutput'].get('sourceMode')!='ai-photo-v3' or proof['sensorReference']['sourceSha256']!=SENSOR_B_SHA or not proof['sensorOutput'].get('previewOutputVideoMatched')):raise RuntimeError('AI mainline sensor B and actual preview/output video equality checks missing')
  if not candidate['calm'] and candidate['hasSpeaking'] and (not speaking_checks or proof.get('speaking',{}).get('status')!='PASS' or proof['speaking'].get('initialOutputFirstDraw') is not True):raise RuntimeError('Declared speech requires full additional speaking/first-draw checks')
  if any(not row['sameAsSnapshot']for row in proof['buildAfter']) or sha(renderer)!=expected:raise RuntimeError('Renderer changed while proof was running')
  captures=[]
  capture_plan=[('sensor',4,64),('sensor',8,128)] if candidate['calm'] else [('software',4,64),('software',8,128)]+([('speaking',4,32),('speaking',8,64)] if candidate['hasSpeaking'] else [])
  if candidate['aiPhoto']:capture_plan += [('preview-sensor',8,128),('actions',4,32),('actions',8,64),('preview-actions',8,64)]
  for prefix,fps,count in capture_plan:
   files=list((render_out/('%s-%dfps'%(prefix,fps))/'frames').glob('frame-*.png'))
   if len(files)!=count:raise RuntimeError('Incomplete actual renderer capture sequence')
   captures.append({'kind':prefix,'fps':fps,'frames':count,'directory':str(render_out/('%s-%dfps'%(prefix,fps))/'frames'),'bytes':sum(f.stat().st_size for f in files)})
  evidence['renderer']={'evidence':str(render_out/'evidence.json'),'sha256':sha(render_out/'evidence.json'),'checks':len(proof['checks']),'baselineChecks':None if candidate['calm'] else len(baseline_checks),'speakingChecks':None if candidate['calm'] else len(speaking_checks),'sensorChecks':len(proof['checks']) if candidate['calm'] else None,'status':'passed','captures':captures}
  if a.encode:
   encoded=subprocess.run([sys.executable,'-B',str(ROOT/'tools/offline-neutral-motion/renderer-fixture-encode.py'),str(render_out)],cwd=ROOT,stdin=subprocess.DEVNULL,capture_output=True,text=True,timeout=240,creationflags=0x08000000 if sys.platform=='win32' else 0)
   (out/'encode-stdout.log').write_text(encoded.stdout,encoding='utf-8');(out/'encode-stderr.log').write_text(encoded.stderr,encoding='utf-8')
   if encoded.returncode:raise RuntimeError('Optional existing CPU encoder failed; PNG captures retained')
   evidence['softwarePreviewReceipt']=str(render_out/'software-preview-receipt.json')
  evidence['status']='PASS-renderer-and-measured-comparison';evidence['finishedAtUtc']=datetime.datetime.now(datetime.timezone.utc).isoformat();save();print(json.dumps({'status':evidence['status'],'evidence':str(out/'suite-evidence.json'),'rendererChecks':len(proof['checks']),'baselineChecks':None if candidate['calm'] else len(baseline_checks),'speakingChecks':None if candidate['calm'] else len(speaking_checks),'sensorChecks':len(proof['checks']) if candidate['calm'] else None,'comparison':str(out/'atlas-comparison.json'),'captures':captures}),flush=True)
 except BaseException as error:
  evidence['status']='FAIL';evidence['error']=str(error);evidence['finishedAtUtc']=datetime.datetime.now(datetime.timezone.utc).isoformat();save();raise
 finally:
  if process and process.poll()is None:process.terminate();process.wait(timeout=5)
if __name__=='__main__':main()