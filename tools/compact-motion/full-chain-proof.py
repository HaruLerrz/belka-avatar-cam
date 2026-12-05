"""Export fixed official human nets and CPU Torch references under a700MB proof budget."""
from __future__ import annotations
import argparse,contextlib,datetime,gc,hashlib,importlib.util,io,json,sys,time,traceback
from collections import Counter
from pathlib import Path
spec=importlib.util.spec_from_file_location('full_chain_common',Path(__file__).with_name('full-chain-common.py'));c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)
c.offline()

def main():
 ap=argparse.ArgumentParser();ap.add_argument('--output',type=Path,required=True);ap.add_argument('--resume',action='store_true');ap.add_argument('--frames',type=int,choices=(1,3),default=1);args=ap.parse_args();folder=c.plain(args.output);budget=c.Budget(folder);e=None;started=time.perf_counter();stage='initializing'
 try:
  if args.resume:
   if not folder.is_dir():raise ValueError('Resume folder missing')
   e=json.loads((folder/'export-evidence.json').read_text())
  else:
   folder.mkdir(parents=True,exist_ok=False);e={'schemaVersion':1,'status':'running','phase':'initializing','startedUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'models':{},'references':{},'actions':{'privatePhotosUsed':False,'runtimeModified':False,'downloaded':False,'cameraOpened':False,'audioOpened':False},'newDiskLimitBytes':c.MAX_BYTES}
  np,ort,dep=c.deps();import torch,onnx
  if torch.__version__!='2.14.1+cpu' or torch.version.cuda is not None or torch.cuda.is_available():raise ValueError('Only existing Torch2.14.1 CPU allowed')
  torch.set_num_threads(4);torch.set_num_interop_threads(1);sys.path.insert(0,str(c.ROOT/'tools/offline-neutral-motion'));from render_core import HumanRenderer
  print(json.dumps({'stage':'load-reference','output':str(folder),'newDiskLimitBytes':c.MAX_BYTES}),flush=True)
  with contextlib.redirect_stdout(sys.stderr):r=HumanRenderer(c.SOURCE,c.SOURCE_RECEIPT,c.MODELS,c.MODELS_RECEIPT,c.PUBLIC,c.LANDMARKS,c.PUBLIC_SHA,'cpu',4)
  wrapper=r.wrapper;xnp,original,crop,geometry,ratios=c.input_from_photo(np);x=torch.from_numpy(xnp)
  prepared=wrapper.prepare_source(r.cv2.resize(r.crop,(256,256),interpolation=r.cv2.INTER_AREA))
  if not np.array_equal(xnp,prepared.numpy()):raise ValueError('Independent photo preprocessing differs from Torch reference')
  info,ks,feature=r.info,r.source_kp,r.feature
  with torch.inference_mode():
   base_lip=torch.tensor([[ratios['lipGapRatio'],ratios['lipGapRatio']]],dtype=torch.float32);neutral_lip=wrapper.retarget_lip(ks,base_lip)
  def driving(case):
   with torch.inference_mode():
    rotation=r.rotation(info['pitch']+case['pitch'],info['yaw']+case['yaw'],info['roll']+case['roll']);delta=info['exp'].clone();gx=case['eyeballX'];delta[0,11,0]+=gx*(.0007 if gx>0 else .001);delta[0,15,0]+=gx*(.001 if gx>0 else .0007)
    kd=info['scale'][...,None]*(info['kp']@rotation+delta)+info['t'][:,None,:]
    if case['eyeClosure']:
     left,right=ratios['eyeRatios'];target=ratios['targetOpenEyeRatio']*(1-case['eyeClosure']);kd=kd+wrapper.retarget_eye(ks,torch.tensor([[left,right,target]],dtype=torch.float32))
    if case['lipTarget'] is not None:kd=kd+wrapper.retarget_lip(ks,torch.tensor([[ratios['lipGapRatio'],case['lipTarget']]],dtype=torch.float32))-neutral_lip
    return wrapper.stitching(ks,kd)
  with torch.inference_mode():
   kd0=driving(c.CASES[0]);warped=wrapper.warping_module(feature,kp_driving=kd0,kp_source=ks)['out'];neutral_float=wrapper.spade_generator(feature=warped);raw_motion=wrapper.motion_extractor(x)
  class MotionOut(torch.nn.Module):
   def __init__(self,model):super().__init__();self.model=model
   def forward(self,image):
    value=self.model(image);return tuple(value[k] for k in c.MOTION_KEYS)
  class WarpingOut(torch.nn.Module):
   def __init__(self,model):super().__init__();self.model=model
   def forward(self,feature,driving,source):return self.model(feature,kp_driving=driving,kp_source=source)['out']
  eye_ratio=torch.tensor([[*ratios['eyeRatios'],ratios['targetOpenEyeRatio']*.3]],dtype=torch.float32)
  eye_input=torch.cat([ks.reshape(1,-1),eye_ratio],dim=1);lip_input=torch.cat([ks.reshape(1,-1),base_lip],dim=1);stitch_input=torch.cat([ks.reshape(1,-1),kd0.reshape(1,-1)],dim=1)
  specs=[('appearance',wrapper.appearance_feature_extractor,(x,),['image'],['feature']),('motion',MotionOut(wrapper.motion_extractor),(x,),['image'],list(c.MOTION_KEYS)),('stitch',wrapper.stitching_retargeting_module['stitching'],(stitch_input,),['features'],['delta']),('eye',wrapper.stitching_retargeting_module['eye'],(eye_input,),['features'],['delta']),('lip',wrapper.stitching_retargeting_module['lip'],(lip_input,),['features'],['delta']),('warping',WarpingOut(wrapper.warping_module),(feature,kd0,ks),['feature','driving','source'],['warped']),('generator',wrapper.spade_generator,(warped,),['warped'],['image'])]
  e.update(environment={'python':sys.version,'torch':torch.__version__,'torchCudaBuild':torch.version.cuda,'onnx':onnx.__version__,**dep,'opset':20,'irVersion':10,'provider':'CPUExecutionProvider','threads':4},publicSource={'path':str(c.PUBLIC),'sha256':c.PUBLIC_SHA,'landmarkSha256':c.sha(c.LANDMARKS),'inputFloat32Sha256':hashlib.sha256(xnp.tobytes()).hexdigest(),'geometry':geometry,'preprocessing':'same actual production512 affine crop, OpenCV area256, float32NCHW /255; not direct source resize'},officialReference=r.provenance())
  for name,model,values,inputs,outputs in specs:
   stage='export-'+name;e['phase']=stage;budget.json(folder/'export-evidence.json',e);file=folder/(name+'.onnx')
   if file.exists():
    if not args.resume or name not in e['models'] or c.sha(file)!=e['models'][name]['sha256']:raise ValueError('Unknown/changed existing graph')
    print(json.dumps({'stage':name,'status':'reuse-existing-verified','bytes':file.stat().st_size}),flush=True);continue
   print(json.dumps({'stage':name,'status':'export-start','diskBytes':budget.used()}),flush=True);before=time.perf_counter();model.eval()
   with torch.inference_mode():reference=model(*values);reference=reference if isinstance(reference,(tuple,list)) else (reference,)
   buffer=io.BytesIO()
   with torch.inference_mode():torch.onnx.export(model,values,buffer,input_names=inputs,output_names=outputs,opset_version=20,dynamo=False,external_data=False,do_constant_folding=True)
   graph=onnx.load_model_from_string(buffer.getvalue());del buffer;graph.ir_version=10
   if [(p.domain,p.version) for p in graph.opset_import]!=[('',20)] or any(n.domain not in ('','ai.onnx') for n in graph.graph.node):raise ValueError('Nonstandard ONNX operator domain')
   onnx.checker.check_model(graph,full_check=True);encoded=graph.SerializeToString();budget.write(file,encoded);digest=hashlib.sha256(encoded).hexdigest();ops=dict(Counter(n.op_type for n in graph.graph.node));del encoded,graph;gc.collect()
   stage='ort-module-'+name;s=c.session(ort,file);actual=s.run(None,{n:v.detach().cpu().numpy() for n,v in zip(inputs,values)});comparisons=[c.metrics(np,ref.detach().cpu().numpy(),act) for ref,act in zip(reference,actual)]
   if not all(x['finite'] for x in comparisons):raise ValueError('Nonfinite local module output')
   e['models'][name]={'file':file.name,'bytes':file.stat().st_size,'sha256':digest,'inputs':inputs,'outputs':outputs,'opset':20,'irVersion':10,'operatorCounts':ops,'torchVsOrt':comparisons,'exportAndLocalValidationSeconds':time.perf_counter()-before};budget.json(folder/'export-evidence.json',e)
   print(json.dumps({'stage':name,'status':'ORT-CPU-MODULE-PASS','bytes':file.stat().st_size,'seconds':time.perf_counter()-before,'metrics':comparisons}),flush=True);del s,actual,reference;gc.collect()
  def save_array(path,array):
   b=io.BytesIO();np.save(b,array,allow_pickle=False);budget.write(path,b.getvalue())
  if not (folder/'torch-source-keypoints.npy').exists():save_array(folder/'torch-source-keypoints.npy',ks.numpy())
  from PIL import Image
  for case in c.CASES[:args.frames]:
   name=case['name'];stage='torch-reference-'+name
   if name in e['references']:
    if any(c.sha(folder/row['file'])!=row['sha256'] for row in e['references'][name]['files']):raise ValueError('Reference changed')
    continue
   before=time.perf_counter()
   with torch.inference_mode():
    kd=kd0 if name=='neutral' else driving(case)
    if name=='neutral':out=neutral_float
    else:out=wrapper.spade_generator(feature=wrapper.warping_module(feature,kp_driving=kd,kp_source=ks)['out'])
   value=out.numpy();rgb=np.clip(value[0].transpose(1,2,0)*255,0,255).astype(np.uint8);save_array(folder/(name+'-torch-float.npy'),value);save_array(folder/(name+'-torch-driving.npy'),kd.numpy());image=Image.fromarray(rgb);b=io.BytesIO();image.save(b,format='PNG');budget.write(folder/(name+'-torch-raw512.png'),b.getvalue())
   files=[{'file':name+suffix,'sha256':c.sha(folder/(name+suffix))} for suffix in ('-torch-float.npy','-torch-driving.npy','-torch-raw512.png')]
   e['references'][name]={'control':case,'files':files,'seconds':time.perf_counter()-before,'shape':list(value.shape)};budget.json(folder/'export-evidence.json',e);print(json.dumps({'stage':stage,'status':'TORCH-CPU-REFERENCE-PASS','seconds':time.perf_counter()-before}),flush=True)
  e.update(status='EXPORTED-LOCAL-MODULES-AND-TORCH-REFERENCE-READY',phase='ready-for-torch-free-ORT',finishedUtc=datetime.datetime.now(datetime.timezone.utc).isoformat(),totalRunSeconds=time.perf_counter()-started,newDiskBytes=budget.used(),peakNewDiskBytes=budget.peak,proofSourceInputs=[{'file':p.name,'sha256':c.sha(p)} for p in Path(__file__).parent.glob('full-chain-*.py')]);budget.json(folder/'export-evidence.json',e)
  print(json.dumps({'status':e['status'],'output':str(folder),'models':len(e['models']),'referenceFrames':len(e['references']),'newDiskBytes':budget.used()}),flush=True)
 except BaseException as error:
  if e is not None and folder.exists():
   e.update(status='BLOCKED',phase=stage,error={'type':type(error).__name__,'message':str(error),'traceback':traceback.format_exc()});budget.json(folder/'export-evidence.json',e)
  print(traceback.format_exc(),file=sys.stderr);return 1
 return 0
if __name__=='__main__':raise SystemExit(main())
