"""Owned proof-only FP16 initializer storage; all network computation remains FP32."""
from __future__ import annotations
import argparse,datetime,hashlib,importlib.util,json,os,sys,time,traceback
from pathlib import Path
spec=importlib.util.spec_from_file_location('full_chain_common',Path(__file__).with_name('full-chain-common.py'));c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)
c.offline()

def replace_owned(path,data,old_sha,old_bytes,budget):
 path=c.plain(path)
 if path.parent!=budget.folder or path.suffix!='.onnx':raise ValueError('Only direct owned ONNX graph replacement is allowed')
 if budget.used()-old_bytes+len(data)+1_000_000>c.MAX_BYTES:raise ValueError('Replacement would exceed hard700MB budget')
 # Single existing handle: never create a second complete graph or touch original .pth files.
 with path.open('r+b') as f:
  st=os.fstat(f.fileno())
  if st.st_size!=old_bytes or st.st_nlink!=1:raise ValueError('Changed/shared proof graph refused')
  h=hashlib.sha256()
  while block:=f.read(1024*1024):h.update(block)
  if h.hexdigest()!=old_sha:raise ValueError('FP32 retirement SHA differs')
  checked=(st.st_dev,st.st_ino,st.st_size,st.st_mtime_ns)
 current=path.lstat()
 if (current.st_dev,current.st_ino,current.st_size,current.st_mtime_ns)!=checked or current.st_nlink!=1:raise ValueError('Graph changed before retirement')
 # Exact owned generated file only, already SHA verified, no recursive deletion.
 path.unlink()
 budget.write(path,data)
 if path.stat().st_size!=len(data) or c.sha(path)!=hashlib.sha256(data).hexdigest():raise ValueError('Replacement byte verification failed')
 budget.used()

def main():
 ap=argparse.ArgumentParser();ap.add_argument('--proof',type=Path,required=True);ap.add_argument('--replace',action='store_true',help='Root-authorized unique proof graph replacement; first close all CPU/DML readers.');args=ap.parse_args();folder=c.plain(args.proof);budget=c.Budget(folder);started=time.perf_counter();e=None
 try:
  manifest=json.loads((folder/'export-evidence.json').read_text());baseline=json.loads((folder/'ort-3frame-evidence.json').read_text())
  if baseline['status']!='PASS' or len(baseline['frames'])!=3 or baseline['environment']['torchImported'] or len(manifest['models'])!=7:raise ValueError('Actual FP32 Torch-free3frame baseline is required')
  if not args.replace:
   print(json.dumps({'action':'PLAN-ONLY','currentGraphBytes':sum(x['bytes'] for x in manifest['models'].values()),'currentNewProofBytes':budget.used(),'limit':c.MAX_BYTES,'replacement':'exact generated .onnx unlinked after verified SHA/inode, then new bytes written; no second graph on disk; FP32 retirement receipts retained','computeDtype':'float32','requiresNoActiveGraphReaders':True}),flush=True);return 0
  np,ort,_=c.deps();import onnx
  snapshot=folder/'fp32-export-evidence.json'
  if not snapshot.exists():budget.write(snapshot,(json.dumps(manifest,indent=2)+'\n').encode('utf8'))
  original=json.loads(snapshot.read_text());receipt=folder/'fp16-storage-evidence.json'
  e=json.loads(receipt.read_text()) if receipt.exists() else {'schemaVersion':1,'status':'running','startedUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'originalFp32ModelBytes':sum(x['bytes'] for x in original['models'].values()),'originalFp32ReceiptSha256':c.sha(snapshot),'replacements':{},'weightConversionIsLossy':True,'modelComputation':'All FP32 input/outputs/operators; FP16 initializer immediately Cast back to FLOAT','directmlAcceptance':'NOT_RUN','fullChainHalfStorageNumericalAcceptance':'PENDING'}
  order=sorted(manifest['models'],key=lambda n:manifest['models'][n]['bytes'],reverse=True)
  for name in order:
   row=manifest['models'][name];file=folder/row['file']
   if c.sha(file)!=row['sha256'] or file.stat().st_size!=row['bytes']:raise ValueError('Unknown/changed graph: '+name)
   if row.get('storage',{}).get('kind')=='fp16-initializers-cast-to-fp32':continue
   before=time.perf_counter();model=onnx.load(str(file),load_external_data=False);new_initial=[];cast_nodes=[];records=[];all_names={p.name for p in model.graph.initializer}|{x for n in model.graph.node for x in (*n.input,*n.output)};graph_inputs={x.name for x in model.graph.input}
   constant_bytes=sum(len(a.t.raw_data) for node in model.graph.node for a in node.attribute if a.type==onnx.AttributeProto.TENSOR and a.t.data_type==onnx.TensorProto.FLOAT)
   for tensor in model.graph.initializer:
    if tensor.data_type!=onnx.TensorProto.FLOAT or tensor.name in graph_inputs or c.math.prod(tensor.dims)<16:
     new_initial.append(tensor);continue
    weight=onnx.numpy_helper.to_array(tensor)
    if not np.isfinite(weight).all() or float(np.max(np.abs(weight)))>65504.:raise ValueError('Unsafe FP16 storage range in '+name+'/'+tensor.name)
    half=weight.astype(np.float16);restored=half.astype(np.float32);delta=np.abs(restored.astype(np.float64)-weight.astype(np.float64));new_name=tensor.name+'__storage_fp16'
    if new_name in all_names:raise ValueError('Cast storage name collision')
    new_initial.append(onnx.numpy_helper.from_array(half,new_name));cast_nodes.append(onnx.helper.make_node('Cast',[new_name],[tensor.name],to=onnx.TensorProto.FLOAT,name=new_name+'__to_fp32'))
    records.append({'name':tensor.name,'shape':list(weight.shape),'originalBytes':weight.nbytes,'storedBytes':half.nbytes,'maxWeightAbsError':float(delta.max()),'meanWeightAbsError':float(delta.mean())})
   if not records:raise ValueError('No eligible FP32 initializer weights')
   old_nodes=list(model.graph.node);model.graph.ClearField('initializer');model.graph.initializer.extend(new_initial);model.graph.ClearField('node');model.graph.node.extend(cast_nodes+old_nodes);onnx.checker.check_model(model,full_check=True);data=model.SerializeToString()
   if len(data)>=row['bytes']:raise ValueError('FP16 storage graph did not become smaller')
   record={'status':'prepared-in-memory','file':file.name,'retiredFp32Sha256':row['sha256'],'retiredFp32Bytes':row['bytes'],'replacementSha256':hashlib.sha256(data).hexdigest(),'replacementBytes':len(data),'initializerCount':len(records),'unmodifiedFloatConstantNodeBytes':constant_bytes,'weights':records,'seconds':time.perf_counter()-before}
   e['replacements'][name]=record;budget.json(receipt,e)
   replace_owned(file,data,row['sha256'],row['bytes'],budget);record['status']='old-file-unlinked-new-file-sha-verified'
   metadata=dict(row);metadata['fp32LocalTorchValidation']=metadata.pop('torchVsOrt',None);metadata.update(bytes=len(data),sha256=record['replacementSha256'],storage={'kind':'fp16-initializers-cast-to-fp32','computeDtype':'float32','lossy':True,'retiredFp32Sha256':record['retiredFp32Sha256'],'retiredFp32Bytes':record['retiredFp32Bytes']});manifest['models'][name]=metadata;manifest['storageTransformation']='FP16 initializer storage, Cast to FP32, full-chain comparison pending';budget.json(folder/'export-evidence.json',manifest);budget.json(receipt,e)
   print(json.dumps({'model':name,'status':record['status'],'beforeBytes':record['retiredFp32Bytes'],'afterBytes':len(data),'newProofBytes':budget.used(),'seconds':time.perf_counter()-before}),flush=True)
   del model,data,old_nodes,new_initial,cast_nodes;import gc;gc.collect()
  e.update(status='STORAGE-REPLACEMENT-COMPLETE-PENDING-NUMERICAL-RECHECK',newModelBytes=sum(x['bytes'] for x in manifest['models'].values()),newProofBytes=budget.used(),peakNewProofBytes=budget.peak,totalSeconds=time.perf_counter()-started,finishedUtc=datetime.datetime.now(datetime.timezone.utc).isoformat());budget.json(receipt,e);print(json.dumps({k:e[k] for k in ('status','originalFp32ModelBytes','newModelBytes','newProofBytes','peakNewProofBytes')}),flush=True);return 0
 except BaseException as error:
  if e is not None:e.update(status='BLOCKED',error={'type':type(error).__name__,'message':str(error),'traceback':traceback.format_exc()});budget.json(folder/'fp16-storage-evidence.json',e)
  print(traceback.format_exc(),file=sys.stderr);return 1
if __name__=='__main__':raise SystemExit(main())
