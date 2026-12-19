"""Rebuild only the setup wrapper around an unchanged, verified existing app payload.

No app extraction, network, product startup, installation or private data access.
"""
from __future__ import annotations
import argparse,datetime,hashlib,importlib.util,json,os,shutil,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('setup_builder',ROOT/'tools/build-bootstrap-installer.py');b=importlib.util.module_from_spec(spec);spec.loader.exec_module(b)

def main():
 ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--input',type=Path,required=True);ap.add_argument('--receipt',type=Path,required=True);ap.add_argument('--app-receipt',type=Path);ap.add_argument('--output',type=Path,required=True);args=ap.parse_args()
 source=b.normal_path(args.input);receipt_file=b.normal_path(args.receipt);destination=b.normal_path(args.output,missing=True)
 if not source.is_relative_to(ROOT/'release') or source.suffix.lower()!='.exe' or not source.is_file() or source.stat().st_size>b.MAX_BYTES:raise ValueError('Existing bounded release setup required')
 if not receipt_file.is_relative_to(ROOT/'release') or receipt_file.stat().st_size>1024*1024:raise ValueError('Bounded release receipt required')
 if not destination.is_relative_to(b.CACHE) or destination.suffix.lower()!='.exe' or destination.exists() or destination.with_suffix('.receipt.json').exists():raise ValueError('Fresh setup output inside dedicated cache required')
 receipt=json.loads(receipt_file.read_text(encoding='utf-8-sig'));source_sha=b.digest(source)
 if args.app_receipt is None:raise ValueError('Explicit --app-receipt for the unchanged payload is required; otherwise use build-bootstrap-installer.py with its verified ZIP/receipt')
 app_receipt_file=b.normal_path(args.app_receipt)
 if app_receipt_file.stat().st_size>4*1024*1024:raise ValueError('App payload receipt exceeds4MiB')
 app_receipt=json.loads(app_receipt_file.read_text(encoding='utf-8-sig'));app_identity=b.app_payload_identity(app_receipt)
 if receipt.get('kind')!='windows-bootstrap-installer' or receipt.get('file')!=source.name or receipt.get('bytes')!=source.stat().st_size or receipt.get('sha256')!=source_sha:raise ValueError('Exact existing installer receipt mismatch')
 with source.open('rb') as f:
  f.seek(-b.FOOTER.size,2);magic,offset,length,moff,mlen,payload_sha,manifest_sha=b.FOOTER.unpack(f.read(b.FOOTER.size))
  if magic.rstrip(b'\0')!=b.MAGIC.rstrip(b'\0') or not 4096<=offset<=2097152 or length!=receipt['payloadBytes'] or not 0<mlen<=b.MAX_MANIFEST or moff!=offset+length or moff+mlen+b.FOOTER.size!=source.stat().st_size:raise ValueError('Existing bounded footer mismatch')
  f.seek(moff);encoded=f.read(mlen)
  if hashlib.sha256(encoded).digest()!=manifest_sha or manifest_sha.hex()!=receipt['manifestSha256'] or payload_sha.hex()!=receipt['payloadSha256']:raise ValueError('Existing manifest binding differs')
 if app_receipt.get('sha256')!=payload_sha.hex() or app_receipt.get('bytes')!=length:raise ValueError('Explicit app receipt differs from the unchanged wrapped payload')
 if receipt.get('buildIdentity') is not None and receipt['buildIdentity']!=app_identity['buildIdentity']:raise ValueError('Existing installer and explicit payload app identities differ')
 manifest=json.loads(encoded.decode('utf-8'));destination.parent.mkdir(parents=True,exist_ok=True)
 stub=destination.with_name(destination.stem+'.stub.exe');compiled=b.compile_stub(stub)
 # The same production read-only verifier validates every input entry before copying.
 source_validation=b.invoke_verifier(stub,source)
 predicted=stub.stat().st_size+length+len(encoded)+b.FOOTER.size
 if predicted>b.MAX_BYTES or shutil.disk_usage(destination.parent).free<predicted+1024*1024:raise ValueError('Setup output exceeds delivery/disk budget')
 partial=destination.with_name(destination.stem+'.partial.exe');h=hashlib.sha256();before=source.stat()
 with partial.open('xb') as out:
  with stub.open('rb') as f:shutil.copyfileobj(f,out,b.CHUNK)
  with source.open('rb') as f:
   f.seek(offset);remaining=length
   while remaining:
    block=f.read(min(b.CHUNK,remaining))
    if not block:raise ValueError('Truncated original payload')
    h.update(block);out.write(block);remaining-=len(block)
  if h.digest()!=payload_sha:raise ValueError('Copied payload differs')
  out.write(encoded);out.write(b.FOOTER.pack(b.MAGIC,stub.stat().st_size,length,stub.stat().st_size+length,len(encoded),payload_sha,manifest_sha));out.flush();os.fsync(out.fileno())
 after=source.stat()
 if (before.st_dev,before.st_ino,before.st_size,before.st_mtime_ns)!=(after.st_dev,after.st_ino,after.st_size,after.st_mtime_ns) or partial.stat().st_size!=predicted:raise ValueError('Input or output changed while wrapping')
 verification=b.invoke_verifier(stub,partial);partial.rename(destination)
 result={**receipt,'file':destination.name,'createdUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'bytes':predicted,'sha256':b.digest(destination),'compiler':compiled,'verification':verification,**b.installer_metadata(),**app_identity,'appPayloadReceiptSha256':b.digest(app_receipt_file),'rewrappedFrom':{'file':source.name,'bytes':before.st_size,'sha256':source_sha,'receiptSha256':b.digest(receipt_file),'readOnlyVerification':source_validation},'unchangedAppPayload':True,'payloadSha256':payload_sha.hex(),'payloadBytes':length,'manifestSha256':manifest_sha.hex(),'manifestBytes':len(encoded),'productExecuted':False,'guiOpened':False,'applicationStaged':False,'standalonePayloadZipCreated':False,'installerOnlyWrapperUpdate':True,'uiOnlyWrapperUpdate':False}
 destination.with_suffix('.receipt.json').write_bytes((json.dumps(result,ensure_ascii=False,indent=2)+'\n').encode('utf-8'))
 print(json.dumps({'status':'PASS','file':str(destination),'bytes':predicted,'sha256':result['sha256'],'payloadUnchanged':True,'payloadBytes':length,'payloadSha256':payload_sha.hex(),'installerUiRevision':b.INSTALLER_UI_REVISION},ensure_ascii=False))
if __name__=='__main__':main()
