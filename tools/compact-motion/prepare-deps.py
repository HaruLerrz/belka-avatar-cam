"""Isolated, SHA-pinned ONNX experiment dependencies; never use pip or edit an existing runtime."""
from __future__ import annotations
import sys
sys.dont_write_bytecode = True
import argparse, hashlib, importlib, importlib.metadata, json, os, shutil, stat, urllib.parse, urllib.request, zipfile
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / '.cache/compact-motion'
DEPS = CACHE / 'deps'
PROOFS = ROOT / 'artifacts/local/compact-motion'
TOOLS = ROOT / 'tools/compact-motion'
PINS = TOOLS / 'dependency-pins-win32-cp311.json'
LIMIT = 120_000_000
RESERVE = 8_000_000
_budget_used = None

def plain(path):
    path = Path(path).absolute()
    for p in [path, *path.parents]:
        if p.exists() and (p.is_symlink() or getattr(p.lstat(), 'st_file_attributes', 0) & 0x400):
            raise ValueError('Reparse paths are forbidden: ' + str(p))
    return path

def all_files(root):
    if not root.exists(): return []
    plain(root)
    result=[]
    for directory, folders, files in os.walk(root, followlinks=False):
        for name in folders + files:
            candidate=Path(directory)/name;info=candidate.lstat()
            if candidate.is_symlink() or getattr(info,'st_file_attributes',0)&0x400:raise ValueError('Reparse member: '+str(candidate))
        result.extend(Path(directory)/name for name in files)
    return result

def used_bytes():
    return sum(p.stat().st_size for root in (CACHE, PROOFS, TOOLS) for p in all_files(root))

def room(extra=0, reserve=0):
    global _budget_used
    if _budget_used is None:_budget_used=used_bytes()
    used=_budget_used
    if used+extra+reserve > LIMIT:
        raise ValueError(f'Hard disk budget exceeded: current={used}, additional={extra}, reserved={reserve}, limit={LIMIT}')
    return used

def digest(path):
    h=hashlib.sha256()
    with Path(path).open('rb') as f:
        for block in iter(lambda:f.read(1024*1024), b''):h.update(block)
    return h.hexdigest()

def write_new(path, data):
    room(len(data))
    path=plain(path);path.parent.mkdir(parents=True,exist_ok=True)
    with path.open('xb') as f:f.write(data)
    record_bytes(len(data))

def record_bytes(count):
    global _budget_used
    if _budget_used is None:raise ValueError('Budget ledger not initialized')
    _budget_used+=count

def read_pins():
    data=json.loads(PINS.read_text(encoding='utf8'))
    if data['maximumNewBytes'] != LIMIT or data['reservedProofBytes'] != RESERVE or len(data['packages']) != 8 or sum(p['bytes'] for p in data['packages']) != 26_351_692:
        raise ValueError('Pinned dependency plan differs from the approved budget')
    for p in data['packages']:
        u=urllib.parse.urlparse(p['url'])
        if u.scheme!='https' or u.hostname!='files.pythonhosted.org' or u.username or u.password or Path(u.path).name!=p['file']:
            raise ValueError('Only the pinned official PyPI wheel URLs are allowed')
    return data

def assert_python():
    expected=ROOT/'local-data/motion-runtime/win32-x64/python/python.exe'
    if sys.version_info[:2] != (3,11) or Path(sys.executable).resolve()!=expected.resolve():
        raise ValueError('Use the existing verified CPython 3.11 CPU runtime with -B; do not create or copy another environment')

def checked_wheel(spec):
    wheel=plain(CACHE/'wheels'/spec['file'])
    if not wheel.is_file() or wheel.stat().st_size != spec['bytes'] or digest(wheel)!=spec['sha256']:
        raise ValueError('Missing or changed pinned wheel: '+str(wheel))
    return wheel

def download(pins):
    missing=[]
    for p in pins['packages']:
        wheel=CACHE/'wheels'/p['file']
        if wheel.exists():checked_wheel(p)
        else:missing.append(p)
    room(sum(p['bytes'] for p in missing), RESERVE)
    for spec in missing:
        final=CACHE/'wheels'/spec['file'];partial=final.with_suffix(final.suffix+'.partial')
        if partial.exists():raise ValueError('A partial download is retained; do not overwrite it: '+str(partial))
        plain(final);final.parent.mkdir(parents=True,exist_ok=True)
        h=hashlib.sha256();count=0
        req=urllib.request.Request(spec['url'],headers={'User-Agent':'Belka-CompactMotion-Proof/1.0'})
        with urllib.request.urlopen(req,timeout=30) as response,partial.open('xb') as dst:
            if urllib.parse.urlparse(response.geturl()).hostname!='files.pythonhosted.org':raise ValueError('Unexpected download redirect')
            while block:=response.read(1024*1024):
                count+=len(block)
                if count>spec['bytes']:raise ValueError('Wheel exceeded pinned byte count')
                room(len(block), RESERVE);dst.write(block);h.update(block);record_bytes(len(block))
        if count!=spec['bytes'] or h.hexdigest()!=spec['sha256']:raise ValueError('Downloaded wheel SHA/size mismatch; partial retained')
        partial.rename(final)
        print(json.dumps({'downloaded':spec['file'],'bytes':count,'sha256':h.hexdigest()}),flush=True)

def safe_member(info):
    p=PurePosixPath(info.filename)
    if p.is_absolute() or '\\' in info.filename or ':' in info.filename or any(part in ('','..','.') for part in p.parts):raise ValueError('Unsafe wheel member')
    if stat.S_IFMT(info.external_attr>>16) == stat.S_IFLNK:raise ValueError('Wheel symlinks are forbidden')
    return p

def extract(pins):
    receipt_path=CACHE/'extraction-receipt.json'
    if DEPS.exists() and receipt_path.is_file():
        verify_deps();return
    entries=[];seen=set();expanded=0
    for spec in pins['packages']:
        wheel=checked_wheel(spec)
        with zipfile.ZipFile(wheel) as z:
            for info in z.infolist():
                rel=safe_member(info)
                if info.is_dir():continue
                key=str(rel).lower()
                if key in seen:raise ValueError('Wheel file collision: '+str(rel))
                seen.add(key);expanded+=info.file_size;entries.append((spec,wheel,info.filename,info.file_size))
    # The raw wheel cache, complete extraction and proof allowance coexist within the hard cap.
    existing={p.relative_to(DEPS).as_posix():p for p in all_files(DEPS)}
    allowed={name for _,_,name,_ in entries}
    if not set(existing)<=allowed:raise ValueError('Partial extraction contains unknown files; preserved without overwrite')
    remaining=sum(size for _,_,name,size in entries if name not in existing)
    before=room(remaining,RESERVE)
    DEPS.mkdir(parents=True,exist_ok=True)
    records=[]
    for spec in pins['packages']:
        with zipfile.ZipFile(checked_wheel(spec)) as z:
            for info in z.infolist():
                rel=safe_member(info)
                if info.is_dir():continue
                data=z.read(info)
                target=DEPS/str(rel)
                if target.exists():
                    if target.stat().st_size!=len(data) or digest(target)!=hashlib.sha256(data).hexdigest():raise ValueError('Partial extraction changed; retained: '+str(target))
                else:write_new(target,data)
                records.append({'path':rel.as_posix(),'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()})
    receipt={'schemaVersion':1,'status':'PASS','pinsSha256':digest(PINS),'wheelBytes':pins['wheelBytes'],'expandedBytes':expanded,'files':records,'initialUsedBytes':before,'maximumNewBytes':LIMIT,'preservedLicenses':True,'runtimeModified':False,'globalEnvironmentModified':False}
    encoded=(json.dumps(receipt,indent=2)+'\n').encode()
    room(len(encoded),RESERVE)
    write_new(receipt_path,encoded)
    print(json.dumps({'extractedFiles':len(records),'expandedBytes':expanded,'currentNewBytes':used_bytes(),'proofReserve':RESERVE,'limit':LIMIT}),flush=True)

def verify_deps():
    receipt=json.loads((CACHE/'extraction-receipt.json').read_text(encoding='utf8'))
    if receipt['pinsSha256']!=digest(PINS):raise ValueError('Dependency pins changed after extraction')
    actual={p.relative_to(DEPS).as_posix() for p in all_files(DEPS)}
    expected={p['path'] for p in receipt['files']}
    if actual!=expected:raise ValueError('Dependency extraction contains missing/undeclared files')
    for item in receipt['files']:
        p=DEPS/item['path']
        if p.stat().st_size!=item['bytes'] or digest(p)!=item['sha256']:raise ValueError('Modified dependency: '+item['path'])
    room()
    return receipt

def probe(pins):
    verify_deps();sys.path.insert(0,str(DEPS))
    modules={}
    for name in ('onnx','onnxruntime','onnxscript','onnx_ir','google.protobuf','flatbuffers','packaging','ml_dtypes'):
        module=importlib.import_module(name)
        if not Path(module.__file__).resolve().is_relative_to(DEPS.resolve()):raise ValueError('Dependency was not loaded from isolated target: '+name)
        modules[name]=str(module.__file__)
    versions={spec['name']:importlib.metadata.version(spec['name']) for spec in pins['packages']}
    if any(versions[p['name']]!=p['version'] for p in pins['packages']):raise ValueError('Imported version differs from pin')
    import torch,numpy
    if torch.__version__!='2.14.1+cpu' or torch.version.cuda is not None or torch.cuda.is_available() or numpy.__version__!='1.26.4':raise ValueError('Existing CPU Torch/NumPy environment was not preserved')
    print(json.dumps({'status':'PASS','python':sys.version,'torch':torch.__version__,'numpy':numpy.__version__,'versions':versions,'modules':modules,'newDiskBytes':used_bytes(),'limit':LIMIT,'networkInProbe':False}),flush=True)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--download',action='store_true');parser.add_argument('--extract',action='store_true');parser.add_argument('--probe',action='store_true')
    args=parser.parse_args();assert_python();pins=read_pins()
    if args.download:download(pins)
    if args.extract:extract(pins)
    if args.probe:probe(pins)
    if not(args.download or args.extract or args.probe):print(json.dumps({'downloadRequired':pins['wheelBytes'],'maximumNewBytes':LIMIT,'usedBytes':used_bytes(),'actions':'none; explicit flags required'}))
if __name__=='__main__':main()
