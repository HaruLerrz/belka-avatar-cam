"""Torch-free DirectML/CPU hybrid full-chain inference from one public photo+real landmarks."""
from __future__ import annotations
import argparse,os,datetime,hashlib,importlib.util,io,json,sys,time,traceback
from pathlib import Path
spec=importlib.util.spec_from_file_location('full_chain_common',Path(__file__).with_name('full-chain-common.py'));c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)
c.offline()
_DML_DEVICE=1
_DLL_HANDLES=[]
def dml_deps():
 expected=c.ROOT/'local-data/motion-runtime/win32-x64/python/python.exe'
 if Path(sys.executable).resolve()!=expected.resolve() or sys.version_info[:2]!=(3,11):raise ValueError('Use existing CPython311 only')
 engine=c.ROOT/'.cache/compact-motion-dml/ort-1.24.4/engine'
 receipt=json.loads((engine.parent/'receipt.json').read_text())
 if receipt['wheel']['sha256']!='96642a787e5a6f33bf043521c0f06eb1eb663f6b830e5862a2026d03f9c90543':raise ValueError('DirectML wheel receipt differs')
 for row in receipt['files']:
  f=c.plain(engine/row['path'])
  if f.stat().st_size!=row['bytes'] or c.sha(f)!=row['sha256']:raise ValueError('DirectML engine file changed')
 sys.path.insert(0,str(c.ROOT/'.cache/compact-motion/deps'));sys.path.insert(0,str(engine))
 _DLL_HANDLES.append(os.add_dll_directory(str(engine/'onnxruntime/capi')))
 import numpy as np,onnxruntime as ort
 if np.__version__!='1.26.4' or ort.__version__!='1.24.4' or 'DmlExecutionProvider' not in ort.get_available_providers() or not Path(ort.__file__).resolve().is_relative_to(engine):raise ValueError('Pinned DirectML engine unavailable')
 return np,ort,{'onnxruntime':ort.__version__,'numpy':np.__version__,'ortModule':str(ort.__file__),'engineExpandedBytes':receipt['expandedBytes'],'engineWheelBytes':receipt['wheel']['bytes'],'cudaRuntimeLoaded':False}
def dml_session(ort,file):
 o=ort.SessionOptions();o.enable_mem_pattern=False;o.execution_mode=ort.ExecutionMode.ORT_SEQUENTIAL;o.intra_op_num_threads=4;o.inter_op_num_threads=1;o.log_severity_level=2
 s=ort.InferenceSession(str(file),sess_options=o,providers=[('DmlExecutionProvider',{'device_id':_DML_DEVICE}),'CPUExecutionProvider']);s.disable_fallback()
 if 'DmlExecutionProvider' not in s.get_providers():raise ValueError('DML session unavailable; no silent whole-graph fallback')
 return s
c.deps=dml_deps;c.session=dml_session

def main():
 global _DML_DEVICE
 ap=argparse.ArgumentParser();ap.add_argument('--proof',type=Path,required=True);ap.add_argument('--frames',type=int,choices=(1,3),default=1);ap.add_argument('--device-id',type=int,default=1);args=ap.parse_args();_DML_DEVICE=args.device_id;folder=c.plain(args.proof);budget=c.Budget(folder);e={'schemaVersion':1,'status':'running','frames':[]};started=time.perf_counter()
 try:
  np,ort,dep=c.deps();import cv2
  from PIL import Image
  manifest=json.loads((folder/'export-evidence.json').read_text());models=manifest['models']
  if set(models)!=set(('appearance','motion','stitch','eye','lip','warping','generator')):raise ValueError('All7 ONNX modules from5 weights are required')
  if any('torch'==name or name.startswith('torch.') for name in sys.modules):raise ValueError('Torch unexpectedly imported')
  sessions={};loads={}
  for name,row in models.items():
   file=folder/row['file']
   if c.sha(file)!=row['sha256'] or file.stat().st_size!=row['bytes']:raise ValueError('Graph changed: '+name)
   before=time.perf_counter();sessions[name]=c.session(ort,file);loads[name]=time.perf_counter()-before
  def run(name,feeds):return sessions[name].run(None,feeds)
  before=time.perf_counter();image,original,crop,geometry,ratios=c.input_from_photo(np)
  if hashlib.sha256(image.tobytes()).hexdigest()!=manifest['publicSource']['inputFloat32Sha256']:raise ValueError('Pure preprocessing no longer matches bound source crop')
  feature=run('appearance',{'image':image})[0];raw=dict(zip(c.MOTION_KEYS,run('motion',{'image':image})));info=c.refine_motion(np,raw);source=c.keypoints(np,info)
  lip_base=np.array([[ratios['lipGapRatio'],ratios['lipGapRatio']]],dtype=np.float32);neutral_lip=run('lip',{'features':np.concatenate([source.reshape(1,-1),lip_base],axis=1)})[0].reshape(1,21,3)
  cache_seconds=time.perf_counter()-before
  mask_file=c.SOURCE/'src/utils/resources/mask_template.png';expected=next(x['sha256'] for x in manifest['officialReference']['upstream']['requiredFiles'] if x['path']=='src/utils/resources/mask_template.png')
  if c.sha(mask_file)!=expected:raise ValueError('Paste-back mask changed')
  inverse=np.array(geometry['cropToOriginal'],dtype=np.float32);mask=cv2.warpAffine(np.array(Image.open(mask_file).convert('RGB')),inverse[:2],(original.shape[1],original.shape[0]),flags=cv2.INTER_LINEAR).astype(np.float32)/255.
  def save_image(file,arr):
   b=io.BytesIO();Image.fromarray(arr).save(b,format='PNG');budget.write(file,b.getvalue())
  def save_array(file,array):
   b=io.BytesIO();np.save(b,array,allow_pickle=False);budget.write(file,b.getvalue())
  for case in c.CASES[:args.frames]:
   name=case['name'];reference=manifest['references'].get(name)
   if reference is None:raise ValueError('Generate this Torch reference before comparison')
   for row in reference['files']:
    if c.sha(folder/row['file'])!=row['sha256']:raise ValueError('Reference changed')
   before=time.perf_counter();driving=c.keypoints(np,info,case)
   if case['eyeClosure']:
    left,right=ratios['eyeRatios'];target=ratios['targetOpenEyeRatio']*(1-case['eyeClosure']);eye=np.array([[left,right,target]],dtype=np.float32)
    driving+=run('eye',{'features':np.concatenate([source.reshape(1,-1),eye],axis=1)})[0].reshape(1,21,3)
   if case['lipTarget'] is not None:
    lip=np.array([[ratios['lipGapRatio'],case['lipTarget']]],dtype=np.float32);driving+=run('lip',{'features':np.concatenate([source.reshape(1,-1),lip],axis=1)})[0].reshape(1,21,3)-neutral_lip
   stitch=run('stitch',{'features':np.concatenate([source.reshape(1,-1),driving.reshape(1,-1)],axis=1)})[0];driving+=stitch[:,:63].reshape(1,21,3);driving[...,:2]+=stitch[:,63:65].reshape(1,1,2)
   warp=run('warping',{'feature':feature,'driving':driving,'source':source})[0];actual=run('generator',{'warped':warp})[0];seconds=time.perf_counter()-before
   if actual.shape!=(1,3,512,512) or not np.isfinite(actual).all():raise ValueError('Invalid full-chain output')
   pixels=np.clip(actual[0].transpose(1,2,0)*255,0,255).astype(np.uint8)
   ref_float=np.load(folder/(name+'-torch-float.npy'),allow_pickle=False);ref_pixels=np.array(Image.open(folder/(name+'-torch-raw512.png')).convert('RGB'));rgb_delta=np.abs(pixels.astype(np.int16)-ref_pixels.astype(np.int16))
   float_metrics=c.metrics(np,ref_float,actual);pixel_metrics={'maxRGBAbs':int(rgb_delta.max()),'meanRGBAbs':float(rgb_delta.mean()),'RMSE':float(np.sqrt(np.mean((pixels.astype(np.float64)-ref_pixels.astype(np.float64))**2))),'changedRGBSamples':int(np.count_nonzero(rgb_delta)),'totalRGBSamples':int(rgb_delta.size),'perChannelMeanAbs':rgb_delta.mean(axis=(0,1)).tolist()}
   within=bool(float_metrics['finite'] and float_metrics['relativeL2']<=.005 and pixel_metrics['meanRGBAbs']<=.5 and pixel_metrics['maxRGBAbs']<=8)
   driving_ref=np.load(folder/(name+'-torch-driving.npy'),allow_pickle=False);drive_metrics=c.metrics(np,driving_ref,driving)
   output=folder/(name+'-fp16-storage-dml-raw512.png')
   if output.exists():
    if np.array(Image.open(output).convert('RGB')).tobytes()!=pixels.tobytes():raise ValueError('Resume changed existing ORT output')
   else:
    save_image(output,pixels);save_array(folder/(name+'-fp16-storage-dml-float.npy'),actual)
    full=np.clip(mask*cv2.warpAffine(pixels,inverse[:2],(original.shape[1],original.shape[0]),flags=cv2.INTER_LINEAR)+(1-mask)*original,0,255).astype(np.uint8);sx,sy,cw,ch=geometry['outputViewport'];full_image=Image.fromarray(full).transform((1280,720),Image.Transform.EXTENT,(sx,sy,sx+cw,sy+ch),resample=Image.Resampling.BICUBIC);b=io.BytesIO();full_image.save(b,format='PNG');budget.write(folder/(name+'-fp16-storage-dml-native720.png'),b.getvalue())
   result={'name':name,'control':case,'status':'DML-CPU-HYBRID-FULL-CHAIN-EXECUTED','secondsExcludingSourceCacheAndSessionLoad':seconds,'floatVsTorch':float_metrics,'RGBVsTorch':pixel_metrics,'drivenKeypointsVsTorch':drive_metrics,'withinPredeclaredNumericalGate':within,'raw512File':output.name,'sha256':c.sha(output)};e['frames'].append(result);print(json.dumps(result),flush=True)
  forbidden=[name for name in sys.modules if name=='torch' or name.startswith('torch.') or name=='insightface' or name.startswith('insightface.')]
  if forbidden:raise ValueError('Unexpected heavy ML import in independent engine')
  source_ref=np.load(folder/'torch-source-keypoints.npy',allow_pickle=False)
  e.update(status='PASS' if all(x['withinPredeclaredNumericalGate'] for x in e['frames']) else 'EXECUTED-NUMERICAL-GATE-FAILED',sourceSha256=c.PUBLIC_SHA,modelFiles=models,environment={'python':sys.version,**dep,'providers':['DmlExecutionProvider','CPUExecutionProvider'],'deviceId':_DML_DEVICE,'unsupportedNodesAssignedToCPU':True,'wholeGraphErrorFallbackEnabled':False,'threads':4,'torchImported':False,'torchInstalledOnHostButNotImported':True},sessionLoadSeconds=loads,sourceFeatureAndMotionCacheSeconds=cache_seconds,sourceKeypointsVsTorch=c.metrics(np,source_ref,source),preprocessing='independent public original PNG+real478 -> pure geometry/OpenCV crop -> ORT appearance/motion -> NumPy transforms -> ORT eye/lip/stitch/warping/generator -> raw512 and NumPy/OpenCV paste-back720',referenceArraysUsedForInference=False,forbiddenImported=[],newDiskBytes=budget.used(),peakNewDiskBytes=budget.peak,totalProcessSeconds=time.perf_counter()-started,finishedUtc=datetime.datetime.now(datetime.timezone.utc).isoformat(),scope='Full FP32 DirectML+CPU hybrid numerical/size feasibility on this Windows only. Per-node placement not profiled in this full run; tiny GPU/CPU operator proof is separate. No CUDA/WASM/CoreML/Mac/product-camera/naturalness acceptance; no private photo, recording, training or cloud.',runnerInputs=[{'file':p.name,'sha256':c.sha(p)} for p in [Path(__file__),Path(__file__).with_name('full-chain-common.py')]])
  budget.json(folder/('fp16-storage-dml-'+str(args.frames)+'frame-evidence.json'),e);print(json.dumps({'status':e['status'],'frames':len(e['frames']),'torchImported':False,'newDiskBytes':budget.used(),'evidence':str(folder/('fp16-storage-dml-'+str(args.frames)+'frame-evidence.json'))}),flush=True);return 0 if e['status']=='PASS' else 2
 except BaseException as error:
  e.update(status='BLOCKED',error={'type':type(error).__name__,'message':str(error),'traceback':traceback.format_exc()});budget.json(folder/'fp16-storage-dml-failed-evidence.json',e);print(traceback.format_exc(),file=sys.stderr);return 1
if __name__=='__main__':raise SystemExit(main())
