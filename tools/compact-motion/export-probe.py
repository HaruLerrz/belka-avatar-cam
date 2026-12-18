"""Bounded CPU-only ONNX opset-20/IR-10 experiments; no production/runtime changes."""
from __future__ import annotations
import sys
sys.dont_write_bytecode = True
import argparse, copy, hashlib, importlib.util, io, json, time
from collections import Counter
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[2]
PUBLIC_SOURCE = ROOT/'artifacts/local/neutral-motion-proof/source-neutral-8499301/canonical-neutral.png'
PUBLIC_SHA = '289c5d371b02260e9316e76cb332b9bf8cbeab3457f22ce0ebf2e8a3200f6d4f'
SOURCE = ROOT/'.cache/liveportrait-proof/source'
MODEL = ROOT/'.cache/liveportrait-proof/models/liveportrait/base_models/appearance_feature_extractor.pth'
MODEL_SHA = '5279bb8654293dbdf327030b397f107237dd9212fb11dd75b83dfb635211ceb5'
SOURCE_REVISION = '9b294b3d0536135442ea73cb01e6cb3ca7029dd3'
OPSET, IR = 20, 10

def setup():
    spec=importlib.util.spec_from_file_location('compact_dependency_guard',Path(__file__).with_name('prepare-deps.py'))
    guard=importlib.util.module_from_spec(spec);spec.loader.exec_module(guard)
    guard.assert_python();guard.verify_deps();sys.path.insert(0,str(guard.DEPS))
    import numpy as np, onnx, onnxruntime as ort, torch
    if torch.__version__!='2.14.1+cpu' or torch.version.cuda is not None or torch.cuda.is_available():raise ValueError('Only the existing verified CPU Torch runtime is allowed')
    torch.set_num_threads(4);torch.set_num_interop_threads(1)
    return SimpleNamespace(guard=guard,np=np,onnx=onnx,ort=ort,torch=torch)

def output_dir(c, requested, default):
    folder=Path(requested).absolute() if requested else c.guard.PROOFS/default
    c.guard.plain(folder)
    if not folder.is_relative_to(c.guard.PROOFS.absolute()):raise ValueError('Output must stay under artifacts/local/compact-motion')
    if folder.exists():raise ValueError('Refusing to overwrite an experiment: '+str(folder))
    folder.mkdir(parents=True,exist_ok=False)
    return folder

def write_json(c,path,data):
    c.guard.write_new(path,(json.dumps(data,indent=2,allow_nan=False)+chr(10)).encode('utf8'))

def checked_model(c,model):
    model.ir_version=IR
    if [(p.domain,p.version) for p in model.opset_import] != [('',OPSET)]:raise ValueError('Unexpected ONNX operator domain/version')
    c.onnx.checker.check_model(model,full_check=True)
    return model

def wire(tensor):
    return {'shape':list(tensor.shape),'dtype':'float32','data':tensor.detach().cpu().reshape(-1).tolist()}

def tiny(c,args):
    t,h,Tensor=c.torch,c.onnx.helper,c.onnx.TensorProto
    folder=output_dir(c,args.output,'tinygraph-inputs-v1')
    x=t.linspace(-1,1,120,dtype=t.float32).reshape(1,2,3,4,5)
    grid=t.linspace(-1.2,1.2,72,dtype=t.float32).reshape(1,2,3,4,3)
    cases=[]
    for padding in ('zeros','border'):
        name='grid-'+padding
        with t.inference_mode():expected=t.nn.functional.grid_sample(x,grid,mode='bilinear',padding_mode=padding,align_corners=False)
        graph=h.make_graph([h.make_node('GridSample',['X','grid'],['Y'],mode='linear',padding_mode=padding,align_corners=0)],name,
            [h.make_tensor_value_info('X',Tensor.FLOAT,list(x.shape)),h.make_tensor_value_info('grid',Tensor.FLOAT,list(grid.shape))],
            [h.make_tensor_value_info('Y',Tensor.FLOAT,list(expected.shape))])
        model=checked_model(c,h.make_model(graph,opset_imports=[h.make_opsetid('',OPSET)],producer_name='Belka tiny CPU operator proof'))
        data=model.SerializeToString();c.guard.write_new(folder/(name+'.onnx'),data)
        cases.append({'name':name,'modelFile':name+'.onnx','modelSha256':hashlib.sha256(data).hexdigest(),'feeds':{'X':wire(x),'grid':wire(grid)},'expected':{'Y':wire(expected)},'atol':1e-6,'rtol':1e-5})
    x=t.linspace(-0.8,0.9,240,dtype=t.float32).reshape(1,2,4,5,6)
    w=t.linspace(-0.1,0.2,162,dtype=t.float32).reshape(3,2,3,3,3);bias=t.tensor([0.1,-0.2,0.3],dtype=t.float32)
    with t.inference_mode():expected=t.nn.functional.conv3d(x,w,bias,padding=1)
    graph=h.make_graph([h.make_node('Conv',['X','W','B'],['Y'],pads=[1,1,1,1,1,1],strides=[1,1,1])],'conv3d',
        [h.make_tensor_value_info('X',Tensor.FLOAT,list(x.shape))],[h.make_tensor_value_info('Y',Tensor.FLOAT,list(expected.shape))],
        initializer=[c.onnx.numpy_helper.from_array(w.numpy(),'W'),c.onnx.numpy_helper.from_array(bias.numpy(),'B')])
    model=checked_model(c,h.make_model(graph,opset_imports=[h.make_opsetid('',OPSET)],producer_name='Belka tiny CPU operator proof'))
    data=model.SerializeToString();c.guard.write_new(folder/'conv3d.onnx',data)
    cases.append({'name':'conv3d','modelFile':'conv3d.onnx','modelSha256':hashlib.sha256(data).hexdigest(),'feeds':{'X':wire(x)},'expected':{'Y':wire(expected)},'atol':3e-5,'rtol':1e-4})
    manifest={'schemaVersion':1,'opset':OPSET,'irVersion':IR,'cases':cases,'provenance':{'torch':t.__version__,'onnx':c.onnx.__version__,'device':'cpu','reference':'actual torch.nn.functional CPU FP32, not ONNX Runtime','cudaBuild':t.version.cuda,'privatePhotos':'NOT_USED','scope':'Tiny operator support only; not full LivePortrait, quantization, naturalness or platform acceptance'}}
    write_json(c,folder/'manifest.json',manifest)
    total=sum(p.stat().st_size for p in folder.iterdir())
    if total>1_000_000:raise ValueError('Tiny graph proof exceeded 1MB')
    print(json.dumps({'status':'PASS','output':str(folder),'cases':len(cases),'bytes':total,'opset':OPSET,'irVersion':IR,'newDiskBytes':c.guard.used_bytes()}),flush=True)

def compare(c,reference,actual):
    np=c.np
    if reference.shape!=actual.shape:raise ValueError('Output shape mismatch')
    finite=bool(np.isfinite(reference).all() and np.isfinite(actual).all())
    if not finite:return {'finite':False,'shape':list(actual.shape)}
    r,a=reference.astype(np.float64),actual.astype(np.float64);d=a-r
    return {'finite':True,'shape':list(actual.shape),'maxAbsError':float(np.abs(d).max()),'meanAbsError':float(np.abs(d).mean()),'relativeL2':float(np.linalg.norm(d)/max(float(np.linalg.norm(r)),1e-30)),'allcloseAtol1e4Rtol1e4':bool(np.allclose(reference,actual,atol=1e-4,rtol=1e-4))}

def session(c,path):
    options=c.ort.SessionOptions();options.intra_op_num_threads=4;options.inter_op_num_threads=1;options.log_severity_level=3
    options.execution_mode=c.ort.ExecutionMode.ORT_SEQUENTIAL
    s=c.ort.InferenceSession(str(path),sess_options=options,providers=['CPUExecutionProvider']);s.disable_fallback()
    if s.get_providers()!=['CPUExecutionProvider']:raise ValueError('Only CPUExecutionProvider is allowed')
    return s

def weight_only(c,original):
    np=c.np;model=copy.deepcopy(original)
    initial={p.name:p for p in model.graph.initializer};replaced={};added=[];nodes=[];records=[]
    for node in model.graph.node:
        if node.op_type=='Conv' and len(node.input)>1 and node.input[1] in initial:
            name=node.input[1];tensor=initial[name]
            if tensor.data_type==c.onnx.TensorProto.FLOAT and len(tensor.dims)>=2 and name not in replaced:
                w=c.onnx.numpy_helper.to_array(tensor).copy()
                if not np.isfinite(w).all():raise ValueError('Nonfinite weight cannot be quantized')
                peak=np.max(np.abs(w),axis=tuple(range(1,w.ndim)))
                scale=np.where(peak>0,peak/127.0,1.0).astype(np.float32)
                q=np.clip(np.rint(w/scale.reshape((-1,)+(1,)*(w.ndim-1))),-127,127).astype(np.int8)
                names=[name+'__int8',name+'__scale',name+'__zero']
                if any(n in initial for n in names):raise ValueError('Initializer name collision')
                added.extend([c.onnx.numpy_helper.from_array(q,names[0]),c.onnx.numpy_helper.from_array(scale,names[1]),c.onnx.numpy_helper.from_array(np.zeros(scale.shape,dtype=np.int8),names[2])])
                nodes.append(c.onnx.helper.make_node('DequantizeLinear',names,[name],axis=0,name=name+'__storage_dequantize'))
                replaced[name]=True
                records.append({'name':name,'shape':list(w.shape),'originalWeightBytes':w.nbytes,'storedInt8Bytes':q.nbytes,'scaleAndZeroBytes':scale.nbytes+scale.size,'axis':0})
        nodes.append(node)
    if not records:raise ValueError('No floating Conv weights were found')
    keep=[p for p in model.graph.initializer if p.name not in replaced]
    model.graph.ClearField('initializer');model.graph.initializer.extend(keep+added)
    model.graph.ClearField('node');model.graph.node.extend(nodes)
    checked_model(c,model)
    return model,records

def appearance(c,args):
    t,np=c.torch,c.np
    if c.guard.digest(MODEL)!=MODEL_SHA or c.guard.digest(PUBLIC_SOURCE)!=PUBLIC_SHA:raise ValueError('Pinned official appearance model or public neutral source changed')
    # Verify every source receipt file without editing the five production worker inputs.
    receipt=json.loads((SOURCE.parent/'source-receipt.json').read_text(encoding='utf8'))
    if receipt.get('revision')!=SOURCE_REVISION:raise ValueError('Upstream source revision changed')
    for item in receipt['files']:
        p=SOURCE/item['path']
        if p.stat().st_size!=item['bytes'] or c.guard.digest(p)!=item['sha256']:raise ValueError('Upstream source file changed: '+item['path'])
    sys.path.insert(0,str(SOURCE))
    from src.modules.appearance_feature_extractor import AppearanceFeatureExtractor
    import yaml
    from PIL import Image
    params=yaml.safe_load((SOURCE/'src/config/models.yaml').read_text(encoding='utf8'))['model_params']['appearance_feature_extractor_params']
    model=AppearanceFeatureExtractor(**params).float().cpu().eval()
    loaded=model.load_state_dict(t.load(MODEL,map_location='cpu',weights_only=True),strict=True)
    if any(p.dtype!=t.float32 or p.device.type!='cpu' for p in model.parameters()):raise ValueError('FP32 CPU model required')
    image=Image.open(PUBLIC_SOURCE).convert('RGB').resize((256,256),Image.Resampling.BILINEAR)
    xnp=np.array(image,dtype=np.float32)/255.0;xnp=np.transpose(xnp,(2,0,1))[None].copy();x=t.from_numpy(xnp)
    folder=output_dir(c,args.output,'appearance-v1')
    started=time.perf_counter()
    with t.inference_mode():reference=model(x).numpy()
    torch_seconds=time.perf_counter()-started
    buffer=io.BytesIO()
    with t.inference_mode():t.onnx.export(model,(x,),buffer,input_names=['image'],output_names=['feature'],opset_version=OPSET,dynamo=False,external_data=False,do_constant_folding=True)
    fp32=checked_model(c,c.onnx.load_model_from_string(buffer.getvalue()))
    fp32_bytes=fp32.SerializeToString();fp32_path=folder/'appearance-fp32.onnx';c.guard.write_new(fp32_path,fp32_bytes)
    started=time.perf_counter();s=session(c,fp32_path);fp32_result=s.run(None,{'image':xnp})[0];fp32_seconds=time.perf_counter()-started
    quant,weights=weight_only(c,fp32);quant_bytes=quant.SerializeToString();quant_path=folder/'appearance-int8-storage.onnx';c.guard.write_new(quant_path,quant_bytes)
    started=time.perf_counter();qs=session(c,quant_path);quant_result=qs.run(None,{'image':xnp})[0];quant_seconds=time.perf_counter()-started
    float_metrics=compare(c,reference,fp32_result);quant_metrics=compare(c,fp32_result,quant_result)
    passed=float_metrics['finite'] and float_metrics['allcloseAtol1e4Rtol1e4'] and quant_metrics['finite']
    metrics={'status':'PASS' if passed else 'FAIL','scope':'Appearance module numerical/storage experiment only; no full-face image, CPU preparation workflow, naturalness, WASM or Mac acceptance',
      'sourceRevision':SOURCE_REVISION,'officialWeight':{'path':str(MODEL),'sha256':MODEL_SHA,'bytes':MODEL.stat().st_size},
      'publicSource':{'path':str(PUBLIC_SOURCE),'sha256':PUBLIC_SHA,'preprocessing':'canonical RGB resized directly to 256x256 bilinear; not production crop or full synthesis','inputFloat32Sha256':hashlib.sha256(xnp.tobytes()).hexdigest()},
      'environment':{'python':sys.version,'torch':t.__version__,'onnx':c.onnx.__version__,'onnxruntime':c.ort.__version__,'numpy':np.__version__,'device':'cpu','providers':s.get_providers(),'threads':4,'opset':OPSET,'irVersion':IR,'cpuHalfInference':False},
      'loadStateDict':str(loaded),'torchReferenceVsOnnxFp32':float_metrics,'onnxFp32VsInt8StoredWeights':quant_metrics,
      'models':{'fp32':{'file':fp32_path.name,'bytes':len(fp32_bytes),'sha256':hashlib.sha256(fp32_bytes).hexdigest()},'int8Storage':{'file':quant_path.name,'bytes':len(quant_bytes),'sha256':hashlib.sha256(quant_bytes).hexdigest()},'storageSavingFraction':1-len(quant_bytes)/len(fp32_bytes)},
      'quantization':{'kind':'weight-only signed int8 symmetric per Conv output channel, axis0, DequantizeLinear to FP32 Conv','activationQuantized':False,'floatingOperatorsPreserved':True,'calibrationDataset':None,'weights':weights},
      'timingsSeconds':{'torchReference':torch_seconds,'ortFp32IncludingSessionLoad':fp32_seconds,'ortWeightInt8IncludingSessionLoad':quant_seconds},
      'operatorCounts':dict(Counter(node.op_type for node in fp32.graph.node)),'qualityAcceptance':'PENDING full pipeline and user visual review; feature error is not perceptual acceptance','privatePhotos':'NOT_USED','productionRuntime':'NOT_MODIFIED','workerInputs':'NOT_MODIFIED','camera':'NOT_RUN','meetingApp':'NOT_RUN','newDiskBytesBeforeMetrics':c.guard.used_bytes()}
    write_json(c,folder/'metrics.json',metrics)
    print(json.dumps({'status':metrics['status'],'output':str(folder),'fp32Bytes':len(fp32_bytes),'int8StorageBytes':len(quant_bytes),'floatMetrics':float_metrics,'weightInt8Metrics':quant_metrics,'newDiskBytes':c.guard.used_bytes()}),flush=True)
    if not passed:raise ValueError('Appearance numerical check failed; output and evidence retained')

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('phase',choices=['tiny','appearance']);parser.add_argument('--output')
    args=parser.parse_args();c=setup()
    if args.phase=='tiny':tiny(c,args)
    else:appearance(c,args)
if __name__=='__main__':main()
