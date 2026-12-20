"""Inspect fixed cached Electron archives without extracting or executing Mac code."""
import argparse,datetime,hashlib,json,struct,sys,zipfile
from pathlib import Path
sys.dont_write_bytecode=True
from package import MANIFEST,sha256

def main_signature(data):
    if data[:4]!=b'\xcf\xfa\xed\xfe':raise ValueError('Expected 64-bit little-endian Mach-O')
    commands,size=struct.unpack_from('<II',data,16)
    if commands>2048 or size>1024*1024:raise ValueError('Load-command bound')
    cursor=32;result={'loadCommandCount':commands,'codeSignature':None}
    for _ in range(commands):
        cmd,length=struct.unpack_from('<II',data,cursor)
        if length<8 or cursor+length>32+size:raise ValueError('Invalid load command')
        if cmd==0x1d:
            offset,count=struct.unpack_from('<II',data,cursor+8);signature=data[offset:offset+count]
            magic,total,slots=struct.unpack_from('>III',signature)
            if magic!=0xfade0cc0 or total>len(signature) or slots>32:raise ValueError('Signature superblob bound')
            parsed=[]
            for i in range(slots):
                slot,where=struct.unpack_from('>II',signature,12+8*i);blob_magic,blob_size=struct.unpack_from('>II',signature,where);blob=signature[where:where+blob_size]
                row={'slot':slot,'magic':hex(blob_magic),'bytes':blob_size}
                if blob_magic==0xfade0c02:
                    version,flags,hash_offset,ident_offset,special,code,limit=struct.unpack_from('>IIIIIII',blob,8)
                    hash_size,hash_type,_platform,page_exponent=struct.unpack_from('BBBB',blob,36)
                    if hash_type!=2 or hash_size!=32 or page_exponent>20:raise ValueError('Unsupported CodeDirectory hash algorithm')
                    team_offset=struct.unpack_from('>I',blob,48)[0] if version>=0x20200 else 0
                    pages=[];page_size=1<<page_exponent
                    if code!=(limit+page_size-1)//page_size or limit>offset:raise ValueError('CodeDirectory page layout mismatch')
                    for index in range(code):
                        actual=hashlib.sha256(data[index*page_size:min((index+1)*page_size,limit)]).digest();expected=blob[hash_offset+index*hash_size:hash_offset+(index+1)*hash_size]
                        if actual!=expected:raise ValueError('Code page hash mismatch')
                        pages.append({'index':index,'sha256':actual.hex(),'matchesStoredCodeDirectoryHash':True})
                    row.update(version=hex(version),flags=hex(flags),adHoc=bool(flags&2),identifier=blob[ident_offset:].split(b'\0')[0].decode(),team=blob[team_offset:].split(b'\0')[0].decode() if team_offset else None,specialSlots=special,codeSlots=code,codeLimit=limit,pageBytes=page_size,codeDirectorySHA256=hashlib.sha256(blob).hexdigest(),pages=pages)
                parsed.append(row)
            result['codeSignature']={'offset':offset,'bytes':count,'slots':parsed}
        cursor+=length
    return result

def audit(shared):
    results=[]
    for target in ('darwin-arm64','darwin-x64'):
        pin=MANIFEST['targets'][target]['electron'];archive=shared/'.cache/package-downloads'/pin['name']
        if archive.stat().st_size!=pin['size'] or sha256(archive)!=pin['sha256']:raise ValueError('Cached Electron pin mismatch')
        with zipfile.ZipFile(archive) as z:
            name='Electron.app/Contents/MacOS/Electron';data=z.read(name)
            if len(data)>1024*1024:raise ValueError('Main executable unexpectedly large')
            row={'target':target,'archive':pin,'originalMain':{'path':name,'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data),**main_signature(data)},'outerCodeResourcesPresent':'Electron.app/Contents/_CodeSignature/CodeResources' in z.namelist(),'nestedMachO':[]}
            for item in z.infolist():
                if item.filename==name or item.is_dir():continue
                with z.open(item) as f:
                    header=f.read(4)
                    if header not in (b'\xcf\xfa\xed\xfe',b'\xce\xfa\xed\xfe',b'\xca\xfe\xba\xbe',b'\xca\xfe\xba\xbf'):continue
                    digest=hashlib.sha256(header);size=4
                    while block:=f.read(1024*1024):digest.update(block);size+=len(block)
                    if size!=item.file_size:raise ValueError('Truncated Mach-O')
                    row['nestedMachO'].append({'path':item.filename,'bytes':size,'sha256':digest.hexdigest(),'packagePolicy':'stream unchanged from pinned Electron; no Mach-O editing'})
            results.append(row)
    return {'schemaVersion':1,'observedUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'kind':'actual-cached-electron-macho-signature-audit','results':results,'meaning':'arm64 main linker-ad-hoc pages validated, no main special slots or outer resource seal; x64 main unsigned. Modifying outer Info.plist does not mutate these Mach-O bytes. This is not codesign/spctl/Finder acceptance.','notPerformed':['Mac execution','codesign --verify on Mac','Gatekeeper','notarization','OBS activation','meetingApp'],'officialReferences':['https://developer.apple.com/library/archive/technotes/tn2206/_index.html','https://www.electronjs.org/docs/latest/tutorial/code-signing']}

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--shared-root',required=True,type=Path);p.add_argument('--out',required=True,type=Path);a=p.parse_args();result=audit(a.shared_root.resolve());a.out.parent.mkdir(parents=True,exist_ok=True)
    with a.out.open('x',encoding='utf-8') as f:json.dump(result,f,indent=2);f.write('\n')
    print(json.dumps({'evidence':str(a.out),'targets':[{'target':r['target'],'main':r['originalMain'],'nestedMachOFiles':len(r['nestedMachO']),'outerCodeResourcesPresent':r['outerCodeResourcesPresent']} for r in result['results']]}))
