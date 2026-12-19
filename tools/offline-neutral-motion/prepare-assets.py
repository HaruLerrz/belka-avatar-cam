"""Prepare a pinned minimal local LivePortrait proof. No images are uploaded or processed here.

Only the five human core models are allowed; no InsightFace, XPose, animal or full-repo download.
A local --system-site-packages venv reuses the installed torch/numpy and installs one pinned missing CPU wheel.
"""
from __future__ import annotations
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path, PurePosixPath
import platform
import subprocess
import sys
import time
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / '.cache/liveportrait-proof'
SOURCE_REVISION = '9b294b3d0536135442ea73cb01e6cb3ca7029dd3'
SOURCE_REPO = 'KlingAIResearch/LivePortrait'
MODEL_REVISION = '82a4fa6735ca58432b6ce39301b4b9ee066dea47'
MODEL_REPO = 'KlingTeam/LivePortrait'
MODEL_CARD = {'file':'MODEL-CARD.md','bytes':12619,'sha256':'7b87dad3b06451aa0dd701d647556da0fa6b6b03fc93e1c7090c506b457bd9dd','url':'https://huggingface.co/KlingTeam/LivePortrait/raw/82a4fa6735ca58432b6ce39301b4b9ee066dea47/README.md'}
MODELS = [
 ('liveportrait/base_models/appearance_feature_extractor.pth',3387959,'5279bb8654293dbdf327030b397f107237dd9212fb11dd75b83dfb635211ceb5'),
 ('liveportrait/base_models/motion_extractor.pth',112545506,'251e6a94ad667a1d0c69526d292677165110ef7f0cf0f6d199f0e414e8aa0ca5'),
 ('liveportrait/base_models/warping_module.pth',182180086,'2f61a6f265fe344f14132364859a78bdbbc2068577170693da57fb96d636e282'),
 ('liveportrait/base_models/spade_generator.pth',221813590,'4780afc7909a9f84e24c01d73b31a555ef651521a1fe3b2429bd04534d992aee'),
 ('liveportrait/retargeting_models/stitching_retargeting_module.pth',2393098,'3652d5a3f95099141a56986aaddec92fadf0a73c87a20fac9a2c07c32b28b611'),
]
CV_WHEEL = {
 'file':'opencv_python_headless-4.10.0.84-cp37-abi3-win_amd64.whl',
 'url':'https://files.pythonhosted.org/packages/26/d0/22f68eb23eea053a31655960f133c0be9726c6a881547e6e9e7e2a946c4f/opencv_python_headless-4.10.0.84-cp37-abi3-win_amd64.whl',
 'bytes':38754031,'sha256':'afcf28bd1209dd58810d33defb622b325d3cbe49dcd7a43a902982c33e5fad05'
}
UTILS = {'__init__.py','camera.py','crop.py','helper.py','io.py','retargeting_utils.py','rprint.py','timer.py','viz.py'}
ROOT_FILES = {'LICENSE','readme.md','requirements.txt','requirements_base.txt','requirements_macOS.txt'}
RESOURCE_FILES = {'src/utils/resources/mask_template.png','src/utils/resources/lip_array.pkl'}


def digest(path):
    h=hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024*1024),b''): h.update(block)
    return h.hexdigest()


def checked(path):
    path=path.resolve()
    if not path.is_relative_to(CACHE.resolve()): raise ValueError('Cache path escaped project scope')
    return path


def save_json(path,value):
    checked(path).parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(value,indent=2)+'\n',encoding='utf-8')


def get(url,max_bytes=4*1024*1024):
    request=urllib.request.Request(url,headers={'User-Agent':'Belka-local-LivePortrait-proof/1'})
    with urllib.request.urlopen(request,timeout=45) as response:
        data=response.read(max_bytes+1)
    if len(data)>max_bytes: raise ValueError('Metadata/source size bound exceeded')
    return data


def remote_json(url): return json.loads(get(url))


def download(url,target,size,sha):
    checked(target)
    target.parent.mkdir(parents=True,exist_ok=True)
    if target.exists():
        if target.stat().st_size!=size or digest(target)!=sha: raise ValueError('Corrupt existing final file preserved: '+str(target))
        print('verified cache '+target.name,flush=True)
        return
    pending=target.with_name(target.name+'.partial')
    for attempt in range(3):
        start=pending.stat().st_size if pending.exists() else 0
        if start>size: raise ValueError('Oversized partial download preserved')
        if start==size:
            if digest(pending)!=sha: raise ValueError('Complete partial hash mismatch; preserved for diagnosis')
            pending.replace(target); return
        headers={'User-Agent':'Belka-local-LivePortrait-proof/1'}
        if start: headers['Range']='bytes='+str(start)+'-'
        try:
            with urllib.request.urlopen(urllib.request.Request(url,headers=headers),timeout=60) as response:
                if start and response.status!=206: start=0
                if start and not response.headers.get('Content-Range','').startswith('bytes '+str(start)+'-'):
                    raise ValueError('Unexpected range response')
                mode='ab' if start else 'wb'
                length=start; report_at=time.monotonic()+4
                with pending.open(mode) as output:
                    while block:=response.read(1024*1024):
                        length+=len(block)
                        if length>size: raise ValueError('Download exceeded pinned size')
                        output.write(block)
                        if time.monotonic()>report_at:
                            print(f'{target.name} {length}/{size}',flush=True); report_at=time.monotonic()+4
            if length!=size: raise IOError('Truncated download')
            if digest(pending)!=sha: raise ValueError('Download SHA-256 mismatch; partial preserved')
            pending.replace(target)
            print(f'verified {target.name} {size}B {sha}',flush=True)
            return
        except (urllib.error.URLError,TimeoutError,IOError) as error:
            if attempt==2: raise
            print('retry '+target.name+': '+str(error),flush=True)
            time.sleep(1)
    raise RuntimeError('Download failed')


def prepare_source():
    metadata_url=f'https://api.github.com/repos/{SOURCE_REPO}/git/trees/{SOURCE_REVISION}?recursive=1'
    metadata=remote_json(metadata_url)
    if metadata.get('truncated') or 'tree' not in metadata: raise ValueError('Incomplete official Git tree')
    selected=[]
    for item in metadata['tree']:
        name=item['path']; path=PurePosixPath(name)
        include=(name in ROOT_FILES or name in RESOURCE_FILES or name=='src/live_portrait_wrapper.py'
            or name.startswith('src/config/') or name.startswith('src/modules/')
            or (str(path.parent)=='src/utils' and path.name in UTILS))
        if include and item['type']=='blob':
            if path.is_absolute() or '..' in path.parts or item.get('size',0)>2*1024*1024: raise ValueError('Source entry bounds')
            selected.append(item)
    if sum(item.get('size',0) for item in selected)>4*1024*1024: raise ValueError('Unexpected source download size')
    found={item['path'] for item in selected}
    if not (RESOURCE_FILES|{'LICENSE','src/config/models.yaml','src/live_portrait_wrapper.py'}).issubset(found): raise ValueError('Missing required official source files')
    def fetch(item):
        name=item['path']; target=checked(CACHE/'source'/name)
        target.parent.mkdir(parents=True,exist_ok=True)
        url=f'https://raw.githubusercontent.com/{SOURCE_REPO}/{SOURCE_REVISION}/{name}'
        data=target.read_bytes() if target.exists() else get(url,item['size'])
        blob=hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()
        if len(data)!=item['size'] or blob!=item['sha']: raise ValueError('Source Git blob mismatch: '+name)
        if not target.exists(): target.write_bytes(data)
        return {'path':name,'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data),'gitBlobSHA1':blob,'url':url}
    with ThreadPoolExecutor(max_workers=4) as pool: files=list(pool.map(fetch,selected))
    receipt={'revision':SOURCE_REVISION,'upstreamUrl':'https://github.com/'+SOURCE_REPO,'legacyOfficialUrl':'https://github.com/KwaiVGI/LivePortrait',
        'sourceRoot':str(CACHE/'source'),'metadataUrl':metadata_url,'metadataSHA256':hashlib.sha256(json.dumps(metadata,sort_keys=True).encode()).hexdigest(),
        'files':sorted(files,key=lambda item:item['path']),'bytes':sum(item['bytes'] for item in files),'license':'MIT; see exact included LICENSE',
        'excluded':['InsightFace dependency/models','XPose/animals','Gradio','example images/videos','full source archive']}
    save_json(CACHE/'source-receipt.json',receipt)
    print(json.dumps({'sourceReceipt':str(CACHE/'source-receipt.json'),'files':len(files),'bytes':receipt['bytes'],'revision':SOURCE_REVISION}),flush=True)


def prepare_models():
    metadata_url=f'https://huggingface.co/api/models/{MODEL_REPO}/revision/{MODEL_REVISION}?blobs=true'
    metadata=remote_json(metadata_url)
    if metadata.get('sha')!=MODEL_REVISION or metadata.get('cardData',{}).get('license')!='mit': raise ValueError('Unexpected official model revision/license')
    download(MODEL_CARD['url'],CACHE/MODEL_CARD['file'],MODEL_CARD['bytes'],MODEL_CARD['sha256'])
    siblings={entry['rfilename']:entry for entry in metadata['siblings']}
    for path,size,sha in MODELS:
        item=siblings[path]
        if item['size']!=size or item.get('lfs',{}).get('sha256')!=sha: raise ValueError('Official LFS metadata mismatch: '+path)
    if sum(model[1] for model in MODELS)!=522320239: raise ValueError('Core-model total mismatch')
    save_json(CACHE/'models-metadata.json',{'upstreamUrl':'https://huggingface.co/'+MODEL_REPO,'revision':MODEL_REVISION,'metadataUrl':metadata_url,
        'license':metadata['cardData']['license'],'selected':[siblings[path] for path,_,_ in MODELS],'totalBytes':522320239})
    def fetch(model):
        path,size,sha=model
        url=f'https://huggingface.co/{MODEL_REPO}/resolve/{MODEL_REVISION}/{path}?download=true'
        target=CACHE/'models'/path
        download(url,target,size,sha)
        return {'path':path,'sha256':sha,'bytes':size,'url':url}
    with ThreadPoolExecutor(max_workers=2) as pool: files=list(pool.map(fetch,MODELS))
    receipt={'upstreamUrl':'https://huggingface.co/'+MODEL_REPO,'revision':MODEL_REVISION,'license':'mit','modelCard':MODEL_CARD,'modelsRoot':str(CACHE/'models'),
        'files':files,'totalBytes':522320239,'excluded':['InsightFace buffalo_l det_10g/2d106','XPose/animals','203 landmark.onnx not needed by first proof','full 2.14GB repository']}
    save_json(CACHE/'models-receipt.json',receipt)
    print(json.dumps({'modelsReceipt':str(CACHE/'models-receipt.json'),'files':len(files),'bytes':522320239,'revision':MODEL_REVISION}),flush=True)


def prepare_environment():
    if sys.platform!='win32' or platform.machine().upper() not in ('AMD64','X86_64'): raise ValueError('This environment preparation is pinned to the current Windows x64 proof host')
    environment=checked(CACHE/'venv')
    python=environment/'Scripts/python.exe'
    if not python.exists(): subprocess.run([sys.executable,'-m','venv','--system-site-packages',str(environment)],check=True)
    output=subprocess.check_output([str(python),'-B','-c','import sys,json; print(json.dumps({"prefix":sys.prefix,"base":sys.base_prefix}))'],text=True)
    prefix=json.loads(output)
    if Path(prefix['prefix']).resolve()!=environment or prefix['prefix']==prefix['base']: raise ValueError('Refusing installation outside project venv')
    wheel=CACHE/'wheels'/CV_WHEEL['file']
    download(CV_WHEEL['url'],wheel,CV_WHEEL['bytes'],CV_WHEEL['sha256'])
    env={**os.environ,'PIP_REQUIRE_VIRTUALENV':'1','PIP_NO_INDEX':'1','PYTHONNOUSERSITE':'1'}
    for name in ('PYTHONPATH','PYTHONHOME'): env.pop(name,None)
    subprocess.run([str(python),'-m','pip','install','--no-index','--no-deps','--no-cache-dir','--disable-pip-version-check',str(wheel)],env=env,check=True)
    code='''import sys,json,importlib.metadata as md,torch,numpy,cv2,scipy,yaml,rich
from pathlib import Path
import onnxruntime as ort
result={"python":sys.version,"executable":sys.executable,"prefix":sys.prefix,"basePrefix":sys.base_prefix,"systemSitePackagesReused":True,
"packages":{name:md.version(name) for name in ["torch","torchvision","numpy","opencv-python-headless","scipy","PyYAML","rich","onnxruntime"]},
"torch":{"version":torch.__version__,"cudaAvailable":torch.cuda.is_available(),"cudaBuild":torch.version.cuda},
"onnxruntimeProviders":ort.get_available_providers(),"cv2":cv2.__version__}
if torch.cuda.is_available(): result["torch"]["device"]=torch.cuda.get_device_name(0)
print(json.dumps(result))'''
    result=json.loads(subprocess.check_output([str(python),'-B','-c',code],cwd=ROOT,env=env,text=True,encoding='utf-8'))
    result['installedLocalOnly']=[CV_WHEEL]
    result['proofPolicy']={'first':'CPU FP32 core only','optional':'CUDA only after CPU proof','globalPackagesModified':False,'insightfaceInstalled':False}
    save_json(CACHE/'environment.json',result)
    print(json.dumps({'environment':str(CACHE/'environment.json'),'python':str(python),'packages':result['packages']}),flush=True)


def check_ready():
    for name,folder in [('source-receipt.json','source'),('models-receipt.json','models')]:
        value=json.loads((CACHE/name).read_text(encoding='utf-8'))
        for item in value['files']:
            path=checked(CACHE/folder/item['path'])
            if path.stat().st_size!=item['bytes'] or digest(path)!=item['sha256']: raise ValueError('Receipt integrity mismatch: '+str(path))
    print(json.dumps({'result':'SOURCE_MODELS_HASH_VERIFIED','sourceRoot':str(CACHE/'source'),'modelsRoot':str(CACHE/'models'),'environment':str(CACHE/'environment.json')}))


def write_index():
    check_ready()
    import datetime
    source=json.loads((CACHE/'source-receipt.json').read_text(encoding='utf-8'))
    models=json.loads((CACHE/'models-receipt.json').read_text(encoding='utf-8'))
    environment=json.loads((CACHE/'environment.json').read_text(encoding='utf-8'))
    imported=json.loads((CACHE/'core-import-receipt.json').read_text(encoding='utf-8'))
    if imported['exitCode']!=0: raise ValueError('Core import precheck failed')
    stamp=datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    folder=(ROOT/'artifacts/local/neutral-motion-proof/asset-preparation'/stamp).resolve()
    if not folder.is_relative_to((ROOT/'artifacts/local/neutral-motion-proof/asset-preparation').resolve()): raise ValueError('Unsafe evidence path')
    folder.mkdir(parents=True,exist_ok=False)
    records={}
    for filename in ['source-receipt.json','models-receipt.json','models-metadata.json','environment.json','core-import-receipt.json','license-provenance.json']:
        data=(CACHE/filename).read_bytes()
        (folder/filename).write_bytes(data)
        records[filename]={'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data)}
    result={'result':'ASSETS_AND_WINDOWS_PROOF_ENV_READY','sourceRoot':str(CACHE/'source'),'modelsRoot':str(CACHE/'models'),
        'python':environment['executable'],'sourceRevision':source['revision'],'modelRevision':models['revision'],
        'modelBytes':models['totalBytes'],'modelCount':len(models['files']),'receipts':records,
        'prepareScriptSHA256':digest(Path(__file__)),'exclusions':['InsightFace det_10g/2d106/buffalo_l','203 landmark model','XPose/animals'],
        'globalInstallAttempted':False,'environmentScope':'Windows project-local venv, reusing pre-existing system torch/numpy; not a Mac/end-user runtime',
        'photoUploaded':False,'photoProcessedByPreparation':False,'modelInference':'NOT_RUN_BY_PREPARATION','cameraOrMeetingApp':'NOT_RUN'}
    (folder/'evidence.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')
    text='# Local neutral-motion proof assets\n\n'+'READY for the separate research runner; no visual/animation acceptance is claimed.\n\n'
    text+='Source: '+source['revision']+'; '+str(len(source['files']))+' files / '+str(source['bytes'])+' bytes, each Git blob and SHA verified.\n\n'
    text+='Models: '+models['revision']+'; exactly 5 human core files / 522320239 bytes. No InsightFace, 203 landmark, XPose or animal weights.\n\n'
    text+='Python: '+environment['executable']+'\n\nWindows project venv with system-site-packages; pre-existing global torch/numpy were read and reused, never installed/upgraded globally. Only the pinned OpenCV headless wheel was installed inside this venv. This is not a distributable Mac runtime.\n\n'
    text+='Core import, config/resources and a CPU FP32 tensor precheck passed. Actual model inference and visual evidence belong to the separate proof runner. No source photo was uploaded or processed by this preparation tool.\n\n'
    text+='| Model | Bytes | SHA-256 |\n| --- | ---: | --- |\n'
    for item in models['files']: text+='| '+item['path']+' | '+str(item['bytes'])+' | '+item['sha256']+' |\n'
    (folder/'INDEX.md').write_text(text,encoding='utf-8')
    print(json.dumps({'index':str(folder/'INDEX.md'),'evidence':str(folder/'evidence.json'),'result':result['result']}),flush=True)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source',action='store_true'); parser.add_argument('--models',action='store_true')
    parser.add_argument('--environment',action='store_true'); parser.add_argument('--all',action='store_true'); parser.add_argument('--check',action='store_true'); parser.add_argument('--index',action='store_true')
    args=parser.parse_args()
    if args.all or args.source: prepare_source()
    if args.all or args.models: prepare_models()
    if args.all or args.environment: prepare_environment()
    if args.check: check_ready()
    if args.index: write_index()
    if not any(vars(args).values()): parser.error('Choose --source, --models, --environment, --all or --check')

if __name__=='__main__': main()
