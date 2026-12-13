"""Independent offline delta evidence for six clean-source review candidates.

Reuses only the separately SHA-pinned independent B1 container reader. Does not
import producer code, the clean-source helper, or target application modules.
"""
from __future__ import annotations
import argparse,collections,datetime,hashlib,importlib.util,io,json,os,re,struct,subprocess,sys,time,traceback,zipfile
from pathlib import Path

VERSION='1.0.0'
READER_SHA='6201405163e783b036fe59bc7c75de1f57a9f266e497b1ee4f9ec30a31e8c522'
CATALOG_SHA='75cf73c2861d9d4c7e71cac2e5bf0a1452d948afe7071f7a95cb9e525377425a'
FAMILIES={'28a','94b'}
SOURCE_BYTE_PINS={
 'tools/motion-runtime-artifacts.json':{'bytes':11550,'sha256':'b390532054c35988800548f5e5c12b5ea5a9e5323c2c89316462c2da4ffda3ec'},
 'tools/runtime-bootstrap/installer.py':{'bytes':20825,'sha256':'4b2f192f5faa8955a148340d6193316ca2c9d6e53f019d5be17686a1cba0ab40'},
 'tools/runtime-bootstrap/runtime-manifest-win32-x64.json':{'bytes':2553227,'sha256':'a6b847ee3c58dcbf41327a838fcf2391a0f156f592823df4dc1d87a20463487a'}}
BASELINE_REPORTS={
 ('28a','win32-x64'):'73d04cf44e3415f960c20e477504e99c7b18092b8e2c918ec8bc0ccf49cc60e9',
 ('28a','darwin-arm64'):'066ed12afef71350a54bb3615e408451e7bb26ea35a2133213f907d493debfe7',
 ('28a','darwin-x64'):'60082923379d8853901017df6642f359b30839a802b4a04a631670cdb38130c8',
 ('94b','win32-x64'):'d9497f2f0e451e10bb2f85aa432d69df07da277cda9d7fac499e020dc177b95e',
 ('94b','darwin-arm64'):'ef34c1b76f9c824f73b1a81ae17916324def1aa44392976ca74336860ae354c3',
 ('94b','darwin-x64'):'2d43e24e6bc6446d975822626f3453c176558b77c34e6d5db19c28f61e94518d'}
MARKER_KEYS={'schemaVersion','kind','family','label','rebuildDate','sourcePolicySha256'}
BUILD_KEYS={'schemaVersion','version','buildHash','sourceFingerprint','sourceRevision','productionFiles'}
PROV_KEYS=MARKER_KEYS|{'rebuiltSourceCommit','rootCommitParentCount','cleanStatus','sourcePolicy','sourceArchiveModePolicy','functionalSourcePolicy','originalBytesRecovered','publicationStatus','buildIdentity','sourceSnapshotSha256','sourceSnapshotKind','identityNotice','scopeLimits'}
FORBIDDEN_KEYS={'historicalTag','historicalFingerprint','safeSourceRef','baselineGitBlob','historicalPrivacyCorrection'}
MAX_SOURCE=64*1024*1024
def sha(data):return hashlib.sha256(data).hexdigest()
def packed(value):return (json.dumps(value,ensure_ascii=False,indent=2,allow_nan=False)+'\n').encode('utf-8')
class GateError(Exception):pass
def need(value,code):
 if not value:raise GateError(code)
def pairs(rows):
 result={}
 for key,value in rows:need(key not in result,'DUPLICATE_JSON_KEY');result[key]=value
 return result
def decoded(raw):return json.loads(raw.decode('utf-8'),object_pairs_hook=pairs,parse_constant=lambda _:(_ for _ in ()).throw(GateError('NONFINITE_JSON')))
def safe_json_metadata(value):
 if isinstance(value,dict):
  need(not FORBIDDEN_KEYS.intersection(value),'FORBIDDEN_LINEAGE_METADATA_KEY')
  for item in value.values():safe_json_metadata(item)
 elif isinstance(value,list):
  for item in value:safe_json_metadata(item)
def load_reader(path):
 path=Path(path);need(sha(path.read_bytes())==READER_SHA,'INDEPENDENT_READER_SHA_MISMATCH')
 spec=importlib.util.spec_from_file_location('independent_b1_reader_103',path)
 module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
def configured_groups(private_raw,catalog_raw):
 need(sha(catalog_raw)==CATALOG_SHA,'KNOWN_REFERENCE_CATALOG_SHA_MISMATCH')
 catalog=decoded(catalog_raw);need(sha(private_raw)==catalog['privateInputSha256'],'PRIVATE_INPUT_BYTES_SHA_MISMATCH')
 private=decoded(private_raw);need(private.get('privateInput') is True,'PRIVATE_INPUT_MARKER_MISSING')
 by={r['alias']:r for r in private['groups']};need(len(by)==len(private['groups'])==len(catalog['groups'])==10,'EXACT_TEN_REFERENCE_GROUPS_REQUIRED')
 groups=[]
 for item in catalog['groups']:
  row=by[item['alias']];value=row['literal']
  need(isinstance(value,str) and row['kind']==item['kind'] and row['minimumPrefix']==item['minimumPrefix'] and len(value)==item['fullLength'],'PRIVATE_REFERENCE_DECLARATION_DIFFERS')
  if item['kind']!='KNOWN_PRIVATE_HOME_PREFIX':need(re.fullmatch('[0-9a-f]{40}|[0-9a-f]{64}',value) is not None and sha(value.encode())==item['fullTokenSha256'] and item['minimumPrefix']==7,'PRIVATE_HEX_REFERENCE_PIN_DIFFERS')
  else:need(len(value)>=12 and item['minimumPrefix']==len(value),'PRIVATE_HOME_PREFIX_SCOPE_DIFFERS')
  groups.append({'alias':item['alias'],'kind':item['kind'],'literal':value,'prefix':value[:item['minimumPrefix']]})
 return groups,catalog

def string_variants(group):
 if group['kind']!='KNOWN_PRIVATE_HOME_PREFIX':return {group['prefix']}
 value=group['prefix'];basic={value,value.replace('\\','/'),value.replace('/','\\')};variants=set()
 for form in basic:
  variants.update({form,form.replace('\\','\\\\'),form.replace('/','\\/'),json.dumps(form,ensure_ascii=True)[1:-1],json.dumps(form,ensure_ascii=False)[1:-1],form.replace('~','~0').replace('/','~1')})
 return variants
def redaction_needles(groups):return [value.encode('utf-8') for group in groups for value in sorted(string_variants(group))]

def scanner_type(reader):
 class KnownOnly(reader.Patterns):
  def __init__(self,groups):
   self.groups=groups;super().__init__(redaction_needles(groups))
   self.patterns={};self.matches_by_value={}
   for encoding in ['utf-8','utf-16-le','utf-16-be']:
    values={value.encode(encoding).lower() for g in groups for value in string_variants(g)}
    self.patterns[encoding]=re.compile(b'|'.join(re.escape(v) for v in sorted(values,key=len,reverse=True)),re.I)
    self.matches_by_value[encoding]={v:[g['alias'] for g in groups if any(value.encode(encoding).lower()==v for value in string_variants(g))] for v in values}
  def _piece(self,name,base,chunk,origin):
   for encoding,pattern in self.patterns.items():
    for match in pattern.finditer(chunk):
     for alias in self.matches_by_value[encoding][match.group().lower()]:
      key=(name,base,encoding,origin+match.start(),alias)
      if key in self.seen:continue
      self.seen.add(key)
      lo=max(0,match.start()-64);hi=min(len(chunk),match.end()+64)
      self.known_hits.append({'relativePath':reader.label(name,self.needles),'rangeBase':base,'encoding':encoding,'byteOffset':origin+match.start(),'referenceAlias':alias,'matchedPrefixBytes':len(match.group()),'matchDigest':'WITHHELD_SHORT_OR_PRIVATE_MATCH','contextSha256':sha(chunk[lo:hi]),'rawValueEmitted':False})
 return KnownOnly

def git_command(root,args,stdin=None,maximum=MAX_SOURCE+2048*128):
 env=os.environ.copy();env.update({'GIT_NO_LAZY_FETCH':'1','GIT_TERMINAL_PROMPT':'0','GIT_OPTIONAL_LOCKS':'0','GIT_PAGER':'cat'})
 result=subprocess.run(['git','--no-pager','-c','protocol.allow=never','-c','core.autocrlf=false','-c','core.fsmonitor=false',*args],cwd=root,env=env,input=stdin,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0),timeout=120)
 need(result.returncode==0,'READ_ONLY_OFFLINE_GIT_FAILED');need(len(result.stdout)<=maximum,'PINNED_GIT_CAPTURE_BOUND');return result.stdout
def source_git(root,revision,reader):
 need(isinstance(revision,str) and re.fullmatch('[0-9a-f]{40}',revision),'NEW_SOURCE_REVISION_NOT_FULL_HEX40')
 row=git_command(root,['rev-list','--parents','-n','1',revision],maximum=4096).decode().strip().split()
 need(row==[revision],'NEW_SOURCE_COMMIT_HAS_PARENTS')
 entries=[]
 for raw in git_command(root,['ls-tree','-r','-z',revision],maximum=1024*1024).split(b'\0'):
  if not raw:continue
  head,path=raw.split(b'\t',1);mode,kind,oid=head.decode().split();name=path.decode('utf-8');reader.safe_name(name)
  need(kind=='blob' and mode in {'100644','100755'} and re.fullmatch('[0-9a-f]{40}',oid),'NONREGULAR_NEW_SOURCE_OBJECT')
  entries.append((name,mode,oid))
 need(0<len(entries)<=2048,'NEW_SOURCE_FILE_COUNT_BOUND')
 request=''.join(oid+'\n' for _,_,oid in entries).encode()
 checks=git_command(root,['cat-file','--batch-check'],request,2048*128).splitlines();need(len(checks)==len(entries),'SOURCE_SIZE_PREFLIGHT_COUNT')
 sizes=[]
 for (_,_,oid),raw in zip(entries,checks):
  fields=raw.split();need(len(fields)==3 and fields[0]==oid.encode() and fields[1]==b'blob' and re.fullmatch(b'[0-9]{1,9}',fields[2]),'SOURCE_SIZE_PREFLIGHT_HEADER')
  sizes.append(int(fields[2]))
 need(sum(sizes)<=MAX_SOURCE and all(n<=16*1024*1024 for n in sizes),'SOURCE_PREFLIGHT_BYTE_BOUND')
 # Scope is the raw-SHA-pinned declaration's zero-parent roots. Preflight bounds Git output;
 # this is not a general bound for an arbitrary replaced Git executable.
 raw=git_command(root,['cat-file','--batch'],request,sum(sizes)+len(entries)*128)
 at=0;bodies={};modes={}
 for (name,mode,oid),length in zip(entries,sizes):
  header=(oid+' blob '+str(length)+'\n').encode();need(raw[at:at+len(header)]==header,'SOURCE_BATCH_OBJECT_HEADER');at+=len(header)
  bodies[name]=raw[at:at+length];modes[name]=mode;at+=length
  need(len(bodies[name])==length and raw[at:at+1]==b'\n','SOURCE_BATCH_TRUNCATED');at+=1
 need(at==len(raw),'SOURCE_BATCH_TRAILING_BYTES')
 need({'package.json','SOURCE-POLICY.json','LICENSE'}<=set(bodies),'SOURCE_ROOT_METADATA_MISSING')
 return bodies,modes

def byte_pin_gate(bodies):
 rows=[]
 for name,pin in SOURCE_BYTE_PINS.items():
  need(name in bodies and len(bodies[name])==pin['bytes'] and sha(bodies[name])==pin['sha256'],'ORIGINAL_SOURCE_BYTE_PIN_DIFFERS')
  rows.append({'relativePath':name,**pin,'comparison':'RAW_EXACT_ORIGINAL_BYTE_PIN_NO_EOL_NORMALIZATION'})
 return rows

def source_gate(source_raw,root,family,expected,reader,scanner,generic,old):
 git,modes=source_git(root,expected['sourceCommit'],reader)
 git_pins=byte_pin_gate(git)
 canonical=git_command(root,['archive','--format=zip',expected['sourceCommit']],maximum=MAX_SOURCE)
 need(source_raw==canonical,'SOURCE_ZIP_DIFFERS_FROM_INDEPENDENT_CANONICAL_GIT_ARCHIVE')
 view=io.BytesIO(source_raw);preflight=reader.zip_preflight(view,MAX_SOURCE)
 with zipfile.ZipFile(view) as archive:
  rows,_,links=reader.zip_inventory(archive,view,scanner,'SOURCE-CODE.zip!','expanded clean SOURCE member bytes')
  need(not links,'SOURCE_SYMLINK_NOT_PERMITTED')
  bodies={item.filename:archive.read(item) for item in archive.infolist() if not item.is_dir()}
  need(archive.comment.decode('ascii')==expected['sourceCommit'],'SOURCE_ARCHIVE_ROOT_COMMENT_DIFFERS')
 need(set(git)==set(bodies),'NEW_SOURCE_ARCHIVE_GIT_FILE_SET_DIFFERS')
 archive_pins=byte_pin_gate(bodies);need(archive_pins==git_pins,'SOURCE_ARCHIVE_GIT_ORIGINAL_PIN_BINDING_DIFFERS')
 old_files={r['relativePath']:r for r in old['embeddedSource']['files'] if not r['relativePath'].endswith('/')}
 binding=[];changed=[]
 for name,data in bodies.items():
  need(data==git[name],'NEW_SOURCE_ARCHIVE_RAW_GIT_BYTES_DIFFER')
  prior=old_files.get(name);unchanged=prior is not None and prior['sha256']==sha(data)
  binding.append({'relativePath':reader.label(name),'bytes':len(data),'sha256':sha(data),'gitRawEquality':True,'mode':modes[name],'rawIdenticalToPriorSourceMember':unchanged})
  if not unchanged:
   changed.append(name);generic.data('SOURCE-CODE.zip!'+name,'new or raw-changed SOURCE file bytes',data)
  if name.endswith('.json'):
   try:json_value_scan(decoded(data),'SOURCE-CODE.zip!'+name,scanner)
   except (UnicodeError,json.JSONDecodeError):pass
 package=decoded(bodies['package.json']);marker=package.get('belkaHistoricalRebuild')
 need(isinstance(marker,dict) and set(marker)==MARKER_KEYS and marker['schemaVersion']==2 and marker['kind']=='SANITIZED_REBUILD' and marker['family']==family and marker['label']==expected['label'],'ROOT_SCHEMA2_MARKER_DIFFERS')
 need(re.fullmatch('[0-9]{4}-[0-9]{2}-[0-9]{2}',marker['rebuildDate']) and marker['sourcePolicySha256']==expected['sourcePolicySha256'],'ROOT_MARKER_POLICY_OR_DATE_DIFFERS')
 policy_raw=bodies['SOURCE-POLICY.json'];policy=decoded(policy_raw)
 need(sha(policy_raw)==expected['sourcePolicySha256'] and set(policy)=={'schemaVersion','kind','rootPackageWithoutRebuildMarkerSha256','files'} and policy['schemaVersion']==1 and policy['kind']=='CLEAN_SOURCE_FILE_POLICY','SOURCE_POLICY_SCHEMA_OR_SHA_DIFFERS')
 without=dict(package);without.pop('belkaHistoricalRebuild')
 need(sha(packed(without))==policy['rootPackageWithoutRebuildMarkerSha256'],'CANONICAL_SOURCE_PACKAGE_METADATA_DIFFERS')
 files=policy['files'];need(isinstance(files,list),'SOURCE_POLICY_FILES_NOT_LIST')
 names=[]
 for item in files:
  need(set(item)=={'path','mode','bytes','sha256'},'SOURCE_POLICY_ROW_SCHEMA_DIFFERS');name=item['path'];reader.safe_name(name);names.append(name)
  need(name in bodies and name not in {'package.json','SOURCE-POLICY.json'} and type(item['bytes']) is int and item['bytes']==len(bodies[name]) and item['sha256']==sha(bodies[name]) and item['mode']==modes[name],'SOURCE_POLICY_FILE_BYTES_OR_MODE_DIFFERS')
 need(names==sorted(set(names)) and set(names)==set(bodies)-{'package.json','SOURCE-POLICY.json'},'SOURCE_POLICY_INCOMPLETE_OR_DUPLICATE')
 safe_json_metadata(marker)
 return {'sourceCommit':expected['sourceCommit'],'parentCount':0,'sourceZipBytes':len(source_raw),'sourceZipSha256':sha(source_raw),'independentCanonicalGitArchiveBytesMatch':True,'originalSourceBytePins':archive_pins,'archiveCommentMatchesRoot':True,'regularFileCount':len(bodies),'allGitBlobComparisons':'RAW_EXACT','policy':{'path':'SOURCE-POLICY.json','bytes':len(policy_raw),'sha256':sha(policy_raw),'fileCount':len(files)},'centralDirectoryPreflight':preflight,'sourceMemberBindings':binding,'newOrRawChangedSourceFiles':len(changed),'priorSourceFilesRemoved':len(set(old_files)-set(bodies))},bodies,marker,package

def json_value_scan(value,name,scanner,pointer=''):
 if isinstance(value,dict):
  for key,item in value.items():
   scanner.data(name+'!JSON-key','decoded JSON key UTF8 bytes',str(key).encode())
   json_value_scan(item,name,scanner,pointer+'/'+str(key).replace('~','~0').replace('/','~1'))
 elif isinstance(value,list):
  for i,item in enumerate(value):json_value_scan(item,name,scanner,pointer+'/'+str(i))
 elif isinstance(value,str):scanner.data(name+'!JSON-value'+pointer,'decoded JSON string UTF8 bytes',value.encode())

def allowed_delta(name):
 return name.endswith(('/SOURCE-CODE.zip','/app/package.json','/dist/build-info.json','/REBUILD-PROVENANCE.json','/BOOTSTRAP-PACKAGE-INPUTS.json','/licenses/BUILD-SOURCE-REVISION.txt'))
def unique(captures,suffix):
 rows=[n for n in captures if n.endswith(suffix)];need(len(rows)==1,'EXPECTED_UNIQUE_METADATA_MEMBER');return rows[0],captures[rows[0]]
def identity_gate(identity,expected,package):
 need(isinstance(identity,dict) and set(identity)==BUILD_KEYS and type(identity['schemaVersion']) is int and identity['schemaVersion']==1 and type(identity['productionFiles']) is int and identity['productionFiles']==expected['productionFiles'],'GENERATED_BUILD_IDENTITY_SCHEMA_DIFFERS')
 need(identity['version']==package['version'] and identity['sourceRevision']==expected['sourceCommit'] and identity['sourceFingerprint']==expected['fingerprint'] and identity['buildHash']==expected['fingerprint'][:12],'GENERATED_BUILD_IDENTITY_VALUES_DIFFER')
def revision_notice_gate(raw,revision):
 expected=('Source revision: '+revision+'\nSOURCE-CODE.zip is the exact clean committed historical rebuild tree.\nSANITIZED_REBUILD; original package bytes were not recovered.\n').encode('utf-8')
 need(raw==expected,'BUILD_SOURCE_REVISION_TEXT_FORMAT_OR_ROOT_DIFFERS')
def declared_outer_rows(rows,prefix,observed):
 need(isinstance(rows,list) and len(rows)==len(observed) and isinstance(prefix,str),'DECLARED_OUTER_INVENTORY_TYPE_OR_COUNT')
 declared={}
 for row in rows:
  need(isinstance(row,dict) and isinstance(row.get('path'),str) and type(row.get('bytes')) is int and row['bytes']>=0 and isinstance(row.get('sha256'),str) and re.fullmatch('[0-9a-f]{64}',row['sha256']),'DECLARED_OUTER_ROW_SCHEMA')
  name=prefix+row['path'];need(name not in declared,'DECLARED_OUTER_DUPLICATE_PATH');declared[name]=row
 need(set(declared)==set(observed),'DECLARED_OUTER_FILE_SET_DIFFERS')
 return declared

def main(argv=None):
 parser=argparse.ArgumentParser(description=__doc__)
 for key in ['manifest','manifest-sha256','family','target','candidate','sidecar','git-root','dependency-root','baseline-report','reader-source','needle-catalog','private-input','output']:parser.add_argument('--'+key,required=True)
 args=parser.parse_args(argv);output=Path(args.output)
 if output.exists():print(json.dumps({'exitCode':2,'failure':'OUTPUT_EXISTS_NO_OVERWRITE'}));return 2
 started=datetime.datetime.now(datetime.timezone.utc).isoformat();timer=time.monotonic();reader=None;scanner=None;groups=[]
 result={'schemaVersion':1,'kind':'INDEPENDENT_CLEAN_CANDIDATE_DELTA_AND_KNOWN_REFERENCE_EVIDENCE','startedUtc':started,'tool':{'file':Path(__file__).name,'version':VERSION,'sha256':sha(Path(__file__).read_bytes())},'status':{'local':'INCOMPLETE','supervisorBytes':'SUPERVISOR_BYTES_UNVERIFIED','historyExposure':'HISTORY_EXPOSURE_OPEN','publication':'NOT_PUBLISHED','overallPrivacy':'NOT_A_COMPLETE_PRIVACY_PASS'},'boundaries':{'network':False,'targetCodeExecuted':False,'producerOrNewHelperImported':False,'payloadWrittenToDisk':False,'candidateModified':False,'foreground':False}}
 try:
  need(args.family in FAMILIES and (args.family,args.target) in BASELINE_REPORTS,'OUTSIDE_FIXED_SIX_SCOPE')
  reader=load_reader(args.reader_source)
  catalog_raw=reader.regular_file(args.needle_catalog,maximum=16384).read_bytes();private_raw=reader.regular_file(args.private_input,maximum=16384).read_bytes()
  groups,catalog=configured_groups(private_raw,catalog_raw)
  reader.OUTPUT_NEEDLES=tuple(redaction_needles(groups))
  scanner=scanner_type(reader)(groups);generic=reader.Patterns([])
  result['scanConfiguration']={'catalogSha256':sha(catalog_raw),'privateInputSha256':sha(private_raw),'referenceGroups':[{'alias':g['alias'],'kind':g['kind'],'minimumExplicitPrefix':len(g['prefix'])} for g in groups],'encodings':catalog['encodings'],'caseInsensitive':True,'shortMatchDigestsPublished':False}
  raw=reader.regular_file(args.manifest,maximum=4*1024*1024).read_bytes();need(re.fullmatch('[0-9a-f]{64}',args.manifest_sha256) is not None and sha(raw)==args.manifest_sha256,'EXPECTED_MANIFEST_RAW_SHA_DIFFERS')
  declaration=decoded(raw);need(declaration['schemaVersion']==1 and declaration['kind']=='CLEAN_CANDIDATE_DELTA_INPUTS' and len(declaration['rows'])==6,'MANIFEST_SCHEMA_OR_COUNT_DIFFERS')
  need({(row['family'],row['target']) for row in declaration['rows']}==set(BASELINE_REPORTS),'EXACT_SIX_MANIFEST_TARGETS_REQUIRED')
  need(set(declaration['familySources'])==FAMILIES,'EXACT_TWO_FAMILY_SOURCES_REQUIRED')
  expected=declaration['familySources'][args.family];need(re.fullmatch('[0-9a-f]{40}',expected['sourceCommit']) and re.fullmatch('[0-9a-f]{64}',expected['fingerprint']) and re.fullmatch('[0-9a-f]{64}',expected['sourcePolicySha256']),'PINNED_NEW_SOURCE_ROOT_OR_FINGERPRINT_DIFFERS')
  pin=next(row for row in declaration['rows'] if row['family']==args.family and row['target']==args.target)
  result['expectedManifest']={'file':Path(args.manifest).name,'bytes':len(raw),'sha256':sha(raw)}
  old_raw=reader.regular_file(args.baseline_report,maximum=8*1024*1024).read_bytes();need(sha(old_raw)==BASELINE_REPORTS[(args.family,args.target)],'BASELINE_B1_REPORT_SHA_DIFFERS');old=decoded(old_raw)
  old_source={row['relativePath']:row for row in old['embeddedSource']['files']}
  need(all(name in old_source and old_source[name]['bytes']==pin['bytes'] and old_source[name]['sha256']==pin['sha256'] for name,pin in SOURCE_BYTE_PINS.items()),'ORIGINAL_SOURCE_BYTE_PINS_NOT_BOUND_TO_FIXED_OLD_B1_REPORT')
  result['baselineB1Evidence']={'file':Path(args.baseline_report).name,'bytes':len(old_raw),'sha256':sha(old_raw),'actualPriorExitCode':old['exitCode'],'scope':'Prior independent byte evidence; no old producer audit imported'}
  candidate=reader.regular_file(args.candidate);sidecar=reader.regular_file(args.sidecar,maximum=8*1024*1024)
  need(candidate.name==pin['candidate']['file'] and sidecar.name==pin['sidecar']['file'],'PINNED_INPUT_BASENAME_DIFFERS')
  before=reader.snapshot(candidate)
  with candidate.open('rb') as stream:facts,_,prefix=scanner.stream(candidate.name,'candidate complete physical bytes',stream,pin['candidate']['bytes'],False)
  need(facts['bytes']==pin['candidate']['bytes'] and facts['sha256']==pin['candidate']['sha256'],'CANDIDATE_COMPLETE_SIZE_SHA_DIFFERS')
  side_raw=sidecar.read_bytes();need(len(side_raw)==pin['sidecar']['bytes'] and sha(side_raw)==pin['sidecar']['sha256'],'SIDECAR_SIZE_SHA_DIFFERS');side=decoded(side_raw)
  scanner.data(sidecar.name,'sidecar complete physical bytes',side_raw);json_value_scan(side,sidecar.name,scanner);safe_json_metadata(side)
  need(side['bytes']==facts['bytes'] and side['sha256']==facts['sha256'],'SIDECAR_CANDIDATE_IDENTITY_DIFFERS')
  result.update({'family':args.family,'target':args.target,'candidate':{'file':candidate.name,**facts,'format':reader.identify(prefix,facts['bytes'])},'sidecar':{'file':sidecar.name,'bytes':len(side_raw),'sha256':sha(side_raw)}})
  with candidate.open('rb') as handle:
   manifest=None
   if args.target=='win32-x64':
    need(prefix.startswith(b'MZ') and facts['bytes']>=reader.SFX_TRAILER.size,'SFX_HEADER_REQUIRED')
    handle.seek(-reader.SFX_TRAILER.size,2);footer=handle.read(reader.SFX_TRAILER.size)
    magic,offset,length,manifest_at,manifest_len,payload_sha,manifest_sha=reader.SFX_TRAILER.unpack(footer)
    need(magic==reader.SFX_SIGNATURE and offset>=64 and offset+length==manifest_at and manifest_at+manifest_len+len(footer)==facts['bytes'] and manifest_len<=8*1024*1024,'SFX_REGION_LAYOUT_DIFFERS')
    need(reader.sha_file(candidate,offset,length)==payload_sha.hex() and reader.sha_file(candidate,manifest_at,manifest_len)==manifest_sha.hex(),'SFX_SEGMENT_SHA_DIFFERS')
    handle.seek(manifest_at);manifest_raw=handle.read(manifest_len);manifest=decoded(manifest_raw);scanner.data('SFX-manifest.json','physical SFX manifest bytes',manifest_raw);json_value_scan(manifest,'SFX-manifest.json',scanner);safe_json_metadata(manifest)
    need(side['payloadBytes']==length and side['payloadSha256']==payload_sha.hex() and side['manifestSha256']==manifest_sha.hex(),'SIDECAR_SFX_SEGMENT_BINDING_DIFFERS')
    stub_sha=reader.sha_file(candidate,0,offset)
    result['container']={'stubRange':[0,offset],'stubSha256':stub_sha,'stubIdenticalToPrior':stub_sha==old['container']['stubSha256'],'payloadRange':[offset,offset+length],'payloadSha256':payload_sha.hex(),'manifestRange':[manifest_at,manifest_at+manifest_len],'manifestSha256':manifest_sha.hex(),'footerRange':[facts['bytes']-len(footer),facts['bytes']],'footerSha256':sha(footer),'rangeBase':'candidate physical bytes','stubDifferencePolicy':'Explicitly reported; does not clear runtime/native or foreground acceptance.'}
   else:
    need(prefix.startswith(b'PK\x03\x04'),'MAC_ZIP_REQUIRED');offset,length=0,facts['bytes'];result['container']={'payloadRange':[0,length],'rangeBase':'candidate physical bytes'}
   view=reader.Window(handle,offset,length);result['outerCentralDirectoryPreflight']=reader.zip_preflight(view,1024*1024*1024)
   with zipfile.ZipFile(view) as archive:
    outer,captures,links=reader.zip_inventory(archive,view,scanner,'','expanded outer member bytes',offset)
    # The pinned old parser intentionally does not capture this text basename.
    # Read only this small extra metadata role while its bounded ZIP is open.
    for entry in archive.infolist():
     if entry.filename.endswith('/licenses/BUILD-SOURCE-REVISION.txt'):
      need(entry.file_size<=4096,'SOURCE_REVISION_TEXT_SIZE_BOUND');body=archive.read(entry)
      row=next(item for item in outer if item['relativePath']==entry.filename)
      need(len(body)==row['bytes'] and sha(body)==row['sha256'],'SOURCE_REVISION_TEXT_ACTUAL_SHA_DIFFERS');captures[entry.filename]=body
  observed={row['relativePath']:row for row in outer};prior={row['relativePath']:row for row in old['outerMembers']}
  need(set(observed)==set(prior),'OUTER_MEMBER_SET_CHANGED')
  declared=declared_outer_rows(manifest['files'],manifest['rootPrefix'],observed) if manifest else declared_outer_rows(side['files'],'',observed)
  delta=[];same=[]
  for name,row in observed.items():
   need(row['bytes']==declared[name]['bytes'] and row['sha256']==declared[name]['sha256'],'OUTER_DECLARED_BYTES_SHA_DIFFERS')
   need(row['mode']==prior[name]['mode'],'OUTER_MEMBER_MODE_CHANGED')
   if (row['bytes'],row['sha256'])==(prior[name]['bytes'],prior[name]['sha256']):same.append(name)
   else:
    need(allowed_delta(name),'UNEXPECTED_RUNTIME_OR_COMPONENT_BYTE_CHANGE')
    delta.append({'relativePath':name,'oldBytes':prior[name]['bytes'],'oldSha256':prior[name]['sha256'],'newBytes':row['bytes'],'newSha256':row['sha256'],'role':'ALLOWLISTED_SOURCE_OR_IDENTITY_METADATA_CHANGE'})
    if not name.endswith('/SOURCE-CODE.zip'):
     need(name in captures,'CHANGED_METADATA_CAPTURE_MISSING');generic.data(name,'new or changed outer metadata bytes',captures[name])
  result['outerMembers']=outer;result['outerDelta']={'memberCount':len(outer),'unchangedMemberCount':len(same),'changedMembers':delta,'allOuterMembersCrcAndFullShaRead':True,'memberSetAndModesIdenticalToPrior':True,'unexpectedChanges':[]}
  for name,body in captures.items():
   if name.endswith(('.json','.map')):
    try:json_value_scan(decoded(body),name,scanner)
    except (UnicodeError,json.JSONDecodeError):pass
  source_name,source_raw=unique(captures,'/SOURCE-CODE.zip');scanner.data(source_name,'logical SOURCE ZIP bytes after outer decompression',source_raw)
  source_facts,source,marker,package=source_gate(source_raw,args.git_root,args.family,expected,reader,scanner,generic,old);result['sourceGate']=source_facts
  prov_name,prov_raw=unique(captures,'/REBUILD-PROVENANCE.json');prov=decoded(prov_raw)
  _,identity_raw=unique(captures,'/dist/build-info.json');identity=decoded(identity_raw);identity_gate(identity,expected,package)
  need(set(prov)==PROV_KEYS and prov['schemaVersion']==2 and all(prov[key]==marker[key] for key in MARKER_KEYS),'PROVENANCE_EXACT_SCHEMA2_DIFFERS')
  need(prov['rebuiltSourceCommit']==expected['sourceCommit'] and prov['rootCommitParentCount']==0 and prov['cleanStatus']=='CLEAN_COMMITTED_ROOT' and prov['publicationStatus']=='NOT_PUBLISHED' and prov['originalBytesRecovered'] is False and prov['buildIdentity']==identity and prov['sourceSnapshotSha256']==sha(source_raw),'PROVENANCE_BINDING_DIFFERS')
  need(prov['sourcePolicy']=={**source_facts['policy'],'verification':'ALL_COMMITTED_REGULAR_FILE_BYTES_MODES_AND_PACKAGE_METADATA_BOUND'},'PROVENANCE_SOURCE_POLICY_DIFFERS')
  _,app_raw=unique(captures,'/app/package.json');app=decoded(app_raw)
  need(set(app)=={'name','version','description','main','private','belkaHistoricalRebuild'} and app['belkaHistoricalRebuild']==marker and app['main']=='dist/main.cjs','APPLICATION_PACKAGE_SCHEMA2_DIFFERS')
  need(all(app[key]==package[key] for key in ['name','version','description','main','private']),'APPLICATION_METADATA_DIFFERS_FROM_SOURCE_ROOT')
  need(side['buildIdentity']==identity,'SIDECAR_BUILD_IDENTITY_DIFFERS')
  _,inputs_raw=unique(captures,'/BOOTSTRAP-PACKAGE-INPUTS.json');inputs=decoded(inputs_raw)
  need(inputs['buildIdentity']==identity,'BOOTSTRAP_BUILD_IDENTITY_DIFFERS')
  if args.target=='win32-x64':need(side['rebuildProvenance']==prov and inputs['rebuildProvenance']==prov,'WINDOWS_PUBLIC_PROVENANCE_DIFFERS')
  else:
   keys={'kind','family','label','sourcePolicySha256','rebuiltSourceCommit','publicationStatus'}
   need(set(inputs['historicalRebuild'])==keys and inputs['historicalRebuild']=={key:prov[key] for key in keys},'MAC_BOOTSTRAP_SCHEMA2_SUMMARY_DIFFERS')
   need(inputs['rebuildProvenance']=={'path':'REBUILD-PROVENANCE.json','sha256':sha(prov_raw)},'MAC_PROVENANCE_DIGEST_DIFFERS')
  for obj,name in [(prov,prov_name),(app,'app-package.json'),(inputs,'BOOTSTRAP-PACKAGE-INPUTS.json')]:safe_json_metadata(obj);json_value_scan(obj,name,scanner)
  notices=[name for name in captures if name.endswith('/licenses/BUILD-SOURCE-REVISION.txt')]
  need(len(notices)==(1 if args.target=='win32-x64' else 0),'SOURCE_REVISION_NOTICE_COUNT_DIFFERS')
  for name in notices:revision_notice_gate(captures[name],expected['sourceCommit'])
  result['identityBinding']={'rootMarker':marker,'buildIdentity':identity,'provenanceSha256':sha(prov_raw),'sourcePolicySha256':marker['sourcePolicySha256'],'metadataSchemasAndSidecarBindings':'EXACT_SCHEMA2_AND_FIXED_SOURCE_ROOT','sourceRevisionNotices':[{'relativePath':name,'sha256':sha(captures[name]),'comparison':'EXACT_THREE_LINE_LF_FORMAT_AND_NEW_SOURCE_ROOT'} for name in notices]}
  maps=reader.source_maps(captures,source,args.dependency_root,scanner)
  need(len(maps)==5 and sum(row['sourceCount'] for row in maps)==168 and all(row['relativePath'] in same for row in maps),'FIVE_MAPS_MUST_REMAIN_BYTE_IDENTICAL')
  result['sourceMaps']=maps;result['sourceContentCount']=168
  tars=[]
  for name,body in captures.items():
   if name.endswith('.tar.gz'):
    need(name in same,'CORRESPONDING_SOURCE_TAR_CHANGED');raw_tar=reader.gunzip_bounded(body);scanner.data(name+'!RAW-TAR','ungzipped logical TAR bytes including headers/PAX/padding',raw_tar)
    tars.append({'relativePath':name,'compressedSha256':sha(body),'rawTarBytes':len(raw_tar),'rawTarSha256':sha(raw_tar),'oldCorrespondingSourceBindingInheritedByExactCompressedSha':True,'fullKnownReferenceRawTarScan':True})
  need(len(tars)==(0 if args.target=='win32-x64' else 2),'CORRESPONDING_SOURCE_TAR_COUNT_DIFFERS');result['correspondingSourceTars']=tars
  prior_source={row['relativePath']:row for row in old['embeddedSource']['files']}
  inherited=[]
  for item in old['sensitivePatternEvidence']['findings']:
   name=item['relativePath'];top=name.split('!',1)[0]
   kept=top in same
   if name.startswith('SOURCE-CODE.zip!'):
    part=name.split('!',1)[1];kept=part in source and part in prior_source and sha(source[part])==prior_source[part]['sha256']
   if kept:inherited.append(item)
  opaque=[row for row in outer if row['relativePath'] in same and row['format'].get('opaqueSemanticInterpretation')=='UNDETERMINED']
  result['riskBoundary']={'inheritedPatternFindingCountByIdenticalExpandedBytes':len(inherited),'inheritedPatternTierCounts':dict(collections.Counter(row['tier'] for row in inherited)),'newOrChangedContentPatternFindings':generic.findings,'newOrChangedContentPatternCount':len(generic.findings),'unchangedOpaqueObjectCount':len(opaque),'opaqueSemanticInterpretation':'UNKNOWN_NOT_CLEARED_BY_IDENTICAL_SHA','priorWholeContainerOffsetsNotReused':True,'priorB1Limitations':old['limitations'],'freshFullGenericPatternAuditOfUnchangedRuntime':False}
  need(reader.snapshot(candidate)==before and reader.sha_file(candidate)==pin['candidate']['sha256'],'CANDIDATE_CHANGED_DURING_READ')
  need(not scanner.known_hits,'CONFIGURED_KNOWN_PRIVATE_OR_HISTORY_REFERENCE_FOUND')
  result['technicalGateStatus']='PASS_FIXED_SOURCE_DELTA_AND_KNOWN_REFERENCE_GATES';result['status']['local']='LOCAL_VERIFIED_WITH_SCOPED_LIMITS';exit_code=3
 except Exception as error:
  result['technicalGateStatus']='FAILED_OR_INCOMPLETE';result['failure']={'type':type(error).__name__,'code':str(error) if isinstance(error,GateError) or reader is not None and isinstance(error,reader.GateError) else 'VALUE_AND_PATH_DETAILS_WITHHELD','sanitizedStack':[{'file':Path(frame.filename).name,'function':frame.name,'line':frame.lineno} for frame in traceback.extract_tb(error.__traceback__)]};exit_code=2
 if scanner is not None:result['knownReferenceScan']={'count':len(scanner.known_hits),'hits':scanner.known_hits,'scannedBytesByRangeBase':dict(scanner.scanned_bytes),'rawValuesEmitted':False}
 result['exitCode']=exit_code;result['finishedUtc']=datetime.datetime.now(datetime.timezone.utc).isoformat();result['seconds']=round(time.monotonic()-timer,3)
 if reader is not None and groups:result=reader.redact_output(result,redaction_needles(groups))
 raw=packed(result)
 for group in groups:
  for value in string_variants(group):
   for encoding in ['utf-8','utf-16-le','utf-16-be']:need(value.encode(encoding).lower() not in raw.lower(),'FINAL_PUBLIC_OUTPUT_PRIVATE_REFERENCE_GUARD')
 output.parent.mkdir(parents=True,exist_ok=True)
 with output.open('xb') as handle:handle.write(raw)
 print(json.dumps({'report':output.name,'bytes':len(raw),'sha256':sha(raw),'exitCode':exit_code,'technicalGateStatus':result['technicalGateStatus'],'status':result['status']}));return exit_code

if __name__=='__main__':sys.exit(main())
