"""Independent offline source/metadata delta gate for local b6/75eb cleanup candidates.

Only SHA-pinned independent readers are imported; no producer/helper/app code.
Exit 3 records technical scoped verification with history/opaque/real-device
limitations. Exit 2 records a failed/incomplete gate. Neither grants publishing.
"""
from __future__ import annotations
import argparse,collections,datetime,hashlib,importlib.util,io,json,os,re,sys,time,traceback,zipfile
from pathlib import Path
VERSION='0.1.1'
READER_SHA='6201405163e783b036fe59bc7c75de1f57a9f266e497b1ee4f9ec30a31e8c522'
DELTA_SHA='9446f2e0c574e796b4c3ff22a2902b97adb43d0bdd3837667c359c1a87bc809d'
PREFILTER_SHA='23c8222e6361d59052dff704f2b7a7059244cba85ef810a597a63a9a25edd8de'
BASELINE_SHA='7ed35cebc4bf6645cf09c7cca867ea5133a3c7233a3b384857b76a77c5aba641'
OLD_SOURCE_EVIDENCE_SHA='baa6c6712a986062a4725923a81965cdbf5340315bb1b9add4b3b1f0d679bb74'
FAMILIES={'b6','75eb'};TARGETS={'win32-x64','darwin-arm64','darwin-x64'}
MARKER_KEYS={'schemaVersion','kind','family','label','rebuildDate','sourcePolicySha256'}
BUILD_KEYS={'schemaVersion','version','buildHash','sourceFingerprint','sourceRevision','productionFiles'}
CONTEXT_KEYS=MARKER_KEYS|{'rebuiltSourceCommit','rootCommitParentCount','cleanStatus','sourcePolicy','sourceArchiveModePolicy','functionalSourcePolicy','publicationStatus'}
SIDECAR_KEYS={'schemaVersion','kind','family','target','label','file','bytes','sha256','buildIdentity','cleanupIdentity','sourceZip','metadataChanged','added','files','stub','compiledCodeRebuilt','stubRecompiledFromOriginalSource','productExecuted','publicationStatus','opaqueSemantics'}
STUB_KEYS={'bytes','sha256','sourceFiles','builderSha256','compilerSha256','compileDiskBytesBoundToCanonicalSourceBeforeAndAfter','originalSourceFunctionalityPreserved','executed'}
MAX_SOURCE=64*1024*1024
class GateError(Exception):pass
def need(ok,code):
 if not ok:raise GateError(code)
def sha(data):return hashlib.sha256(data).hexdigest()
def packed(value):return (json.dumps(value,ensure_ascii=False,indent=2,allow_nan=False)+'\n').encode()
def load_module(path,name,pin):
 path=Path(path);need(sha(path.read_bytes())==pin,'INDEPENDENT_MODULE_SHA_DIFFERS')
 spec=importlib.util.spec_from_file_location(name,path);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
def unique(captures,suffix):
 found=[(k,v) for k,v in captures.items() if k.endswith(suffix)];need(len(found)==1,'UNIQUE_METADATA_MEMBER_REQUIRED');return found[0]
def allowed_delta(name):return name.endswith(('/SOURCE-CODE.zip','/dist/build-info.json','/BOOTSTRAP-PACKAGE-INPUTS.json','/licenses/BUILD-SOURCE-REVISION.txt'))
def added_provenance(name):return name.endswith('/SOURCE-CLEANUP-PROVENANCE.json')
def rows_by_name(rows,prefix=''):
 need(isinstance(rows,list),'INVENTORY_LIST_REQUIRED');out={}
 for row in rows:
  need(isinstance(row,dict),'INVENTORY_OBJECT_REQUIRED');name=row.get('relativePath',row.get('path'));need(isinstance(name,str) and type(row.get('bytes')) is int and row['bytes']>=0 and re.fullmatch('[0-9a-f]{64}',row.get('sha256','')),'INVENTORY_ROW_SCHEMA')
  name=prefix+name;need(name not in out,'DUPLICATE_INVENTORY_PATH');out[name]=row
 return out
def source_gate(raw,git_root,pin,family,reader,delta,known,generic,old_source):
 git,modes=delta.source_git(git_root,pin['sourceRevision'],reader)
 need(raw==delta.git_command(git_root,['archive','--format=zip',pin['sourceRevision']],maximum=MAX_SOURCE),'SOURCE_NOT_CANONICAL_RAW_GIT_ARCHIVE')
 view=io.BytesIO(raw);pre=reader.zip_preflight(view,MAX_SOURCE)
 with zipfile.ZipFile(view) as z:
  need(z.comment.decode('ascii')==pin['sourceRevision'],'SOURCE_COMMENT_NEW_ROOT_DIFFERS')
  rows,_,links=reader.zip_inventory(z,view,known,'SOURCE-CODE.zip!','expanded cleanup SOURCE member bytes')
  need(not links,'SOURCE_SYMLINK_DISALLOWED');bodies={i.filename:z.read(i) for i in z.infolist() if not i.is_dir()}
 need(set(git)==set(bodies),'SOURCE_GIT_FILE_SET_DIFFERS')
 pins=delta.byte_pin_gate(bodies);need(pins==delta.byte_pin_gate(git),'SOURCE_GIT_ORIGINAL_RAW_PINS_DIFFER')
 bindings=[];changed=[]
 for name,data in bodies.items():
  need(data==git[name],'SOURCE_RAW_GIT_BYTES_DIFFER');prior=old_source.get(name);same=prior is not None and prior['sha256']==sha(data)
  zip_mode=next(int(row['mode'],8) for row in rows if row['relativePath']==name)
  need(zip_mode==int(modes[name],8) or modes[name]=='100644' and zip_mode==0,'SOURCE_ZIP_COMMITTED_MODE_DIFFERS')
  bindings.append({'relativePath':reader.label(name),'bytes':len(data),'sha256':sha(data),'gitMode':modes[name],'rawGitEquality':True,'priorSourceRawShaSame':same})
  if not same:changed.append(name)
  if name.endswith('.json'):
   try:delta.json_value_scan(delta.decoded(data),'SOURCE-CODE.zip!'+name,known)
   except (UnicodeError,json.JSONDecodeError):pass
 package=delta.decoded(bodies['package.json']);marker=package.get('belkaHistoricalRebuild')
 need(isinstance(marker,dict) and set(marker)==MARKER_KEYS and marker['schemaVersion']==2 and marker['kind']=='SANITIZED_CLEANUP' and marker['family']==family and re.fullmatch('cleanup-'+family+r'-[0-9]{8}-r[1-9][0-9]*',marker.get('label','')) and re.fullmatch('[0-9]{4}-[0-9]{2}-[0-9]{2}',marker.get('rebuildDate','')),'SOURCE_CLEANUP_MARKER_SCHEMA')
 policy_raw=bodies['SOURCE-POLICY.json'];policy=delta.decoded(policy_raw)
 need(marker['sourcePolicySha256']==sha(policy_raw) and set(policy)=={'schemaVersion','kind','rootPackageWithoutRebuildMarkerSha256','files'} and policy['schemaVersion']==1 and policy['kind']=='CLEAN_SOURCE_FILE_POLICY','SOURCE_POLICY_SCHEMA_OR_MARKER_DIGEST')
 without=dict(package);without.pop('belkaHistoricalRebuild');need(sha(packed(without))==policy['rootPackageWithoutRebuildMarkerSha256'],'SOURCE_CANONICAL_PACKAGE_WITHOUT_MARKER_DIFFERS')
 names=[]
 for item in policy['files']:
  need(set(item)=={'path','mode','bytes','sha256'},'SOURCE_POLICY_ROW_KEYS');name=item['path'];reader.safe_name(name);names.append(name)
  need(name in bodies and type(item['bytes']) is int and item['bytes']==len(bodies[name]) and item['sha256']==sha(bodies[name]) and item['mode']==modes[name],'SOURCE_POLICY_FILE_BYTES_MODE_DIGEST')
 need(names==sorted(set(names)) and set(names)==set(bodies)-{'package.json','SOURCE-POLICY.json'},'SOURCE_POLICY_SET_OR_DUPLICATE')
 # Fresh generic review covers each source file with a different raw identity.
 # A familiar path never exempts changed content from review.
 for name in changed:
  generic.data('SOURCE-CODE.zip!'+name,'new or raw-changed cleanup SOURCE member bytes',bodies[name])
 return {'newRootCommit':pin['sourceRevision'],'parentCount':0,'sourceZipBytes':len(raw),'sourceZipSha256':sha(raw),'independentCanonicalArchiveEquality':True,'fileCount':len(bodies),'policy':{'path':'SOURCE-POLICY.json','bytes':len(policy_raw),'sha256':sha(policy_raw),'fileCount':len(names)},'originalRawBytePins':pins,'memberBindings':bindings,'changedRawSourceCount':len(changed),'oldSourceRemovedCount':len(set(old_source)-set(bodies)),'sourcePreflight':pre},bodies,package,marker
def identity_gate(obj,pin,package):
 need(isinstance(obj,dict) and set(obj)==BUILD_KEYS and type(obj['schemaVersion']) is int and obj['schemaVersion']==1 and type(obj['productionFiles']) is int,'BUILD_IDENTITY_SCHEMA')
 need(obj['version']==package['version'] and obj['sourceRevision']==pin['sourceRevision'] and obj['sourceFingerprint']==pin['sourceFingerprint'] and obj['buildHash']==pin['buildHash']==pin['sourceFingerprint'][:12] and obj['productionFiles']==pin['productionFiles'],'BUILD_IDENTITY_BINDING')
def source_notice(raw,revision,build_hash):
 expected=('Source revision: '+revision+'\nBuild hash: '+build_hash+'\nComplete sanitized committed source; original functional compiled members preserved.\n').encode()
 need(raw==expected,'CLEANUP_SOURCE_NOTICE_TEXT_DIFFERS')
def original_metadata(path,target,old,reader):
 result={};manifest=None
 path=reader.regular_file(path)
 with path.open('rb') as f:
  if target=='win32-x64':
   f.seek(-reader.SFX_TRAILER.size,2);magic,off,length,at,n,ps,ms=reader.SFX_TRAILER.unpack(f.read(reader.SFX_TRAILER.size))
   need(magic==reader.SFX_SIGNATURE and at==off+length and n<=1024*1024 and at+n+reader.SFX_TRAILER.size==Path(path).stat().st_size,'OLD_SFX_METADATA_REGION_LAYOUT')
   f.seek(at);raw=f.read(n);need(sha(raw)==ms.hex()==old['sfx']['manifestSha256'],'OLD_SFX_HASHED_MANIFEST_DIFFERS');manifest=json.loads(raw);view=reader.Window(f,off,length)
  else:view=f
  with zipfile.ZipFile(view) as z:
   prior={r['relativePath']:r for r in old['entries']}
   for item in z.infolist():
    if item.filename.endswith(('/app/package.json','/BOOTSTRAP-PACKAGE-INPUTS.json')):
     need(item.file_size<=1024*1024,'OLD_SMALL_METADATA_BOUND');raw=z.read(item);need(sha(raw)==prior[item.filename]['sha256'],'OLD_SMALL_METADATA_SHA_DIFFERS');result[item.filename]=raw
 return result,manifest
def main(argv=None):
 p=argparse.ArgumentParser(description=__doc__)
 for a in ['manifest','manifest-sha256','family','target','artifact-root','git-root','dependency-root','baseline','old-source-evidence','original-candidate','reader-source','delta-reader-source','prefilter-source','private-input','private-input-sha256','output']:p.add_argument('--'+a,required=True)
 p.add_argument('--compiler-file')
 args=p.parse_args(argv);output=Path(args.output)
 if output.exists():print('{"exitCode":2,"failure":"OUTPUT_EXISTS_NO_OVERWRITE"}');return 2
 started=datetime.datetime.now(datetime.timezone.utc).isoformat();timer=time.monotonic();reader=None;known=None;groups=[];delta=None
 result={'schemaVersion':1,'kind':'INDEPENDENT_LOCAL_CLEANUP_CANDIDATE_DELTA_EVIDENCE','startedUtc':started,'tool':{'file':Path(__file__).name,'version':VERSION,'sha256':sha(Path(__file__).read_bytes())},'status':{'local':'INCOMPLETE','historyExposure':'HISTORY_EXPOSURE_OPEN','opaqueSemantics':'UNKNOWN','publication':'NOT_PUBLISHED','overallPrivacy':'NOT_A_UNIVERSAL_PRIVACY_PASS'},'boundaries':{'network':False,'productExecuted':False,'foreground':False,'producerOrPackagingHelperImported':False,'packageModified':False,'extractionToDisk':False}}
 try:
  need(args.family in FAMILIES and args.target in TARGETS,'FIXED_TWO_FAMILY_THREE_TARGET_SCOPE')
  reader=load_module(args.reader_source,'independent_b1_reader_103',READER_SHA);delta=load_module(args.delta_reader_source,'independent_clean_delta',DELTA_SHA)
  private_raw=reader.regular_file(args.private_input,maximum=65536).read_bytes();need(re.fullmatch('[0-9a-f]{64}',args.private_input_sha256) and sha(private_raw)==args.private_input_sha256,'PRIVATE_INPUT_RAW_SHA_DIFFERS');private=delta.decoded(private_raw)
  need(private.get('privateInput') is True and isinstance(private.get('groups'),list),'PRIVATE_GROUPS_REQUIRED')
  for group in private['groups']:
   need(set(group)=={'alias','kind','literal','prefix'} and isinstance(group['alias'],str) and re.fullmatch('[A-Za-z0-9_-]{1,80}',group['alias']) and group['prefix']==group['literal'][:len(group['prefix'])],'PRIVATE_REFERENCE_GROUP_SCHEMA')
   need(len(group['prefix'])>=7 and (group['kind']=='KNOWN_PRIVATE_HOME_PREFIX' and len(group['prefix'])==len(group['literal'])>=12 or re.fullmatch('[0-9a-f]{40}|[0-9a-f]{64}',group['literal'])),'PRIVATE_REFERENCE_GROUP_TYPE_OR_PREFIX')
   groups.append(group)
  need(len({g['alias'] for g in groups})==len(groups) and len(groups)>=20,'REFERENCE_GROUP_COUNT_OR_DUPLICATES')
  reader.OUTPUT_NEEDLES=tuple(delta.redaction_needles(groups));prefilter=load_module(args.prefilter_source,'independent_known_nohit_prefilter',PREFILTER_SHA);known=prefilter.scanner_type(reader,delta)(groups);generic=reader.Patterns([])
  manifest_raw=reader.regular_file(args.manifest,maximum=4*1024*1024).read_bytes();need(re.fullmatch('[0-9a-f]{64}',args.manifest_sha256) and sha(manifest_raw)==args.manifest_sha256,'MANIFEST_RAW_SHA_DIFFERS');manifest=delta.decoded(manifest_raw)
  need(manifest['kind']=='LOCAL_SANITIZED_CLEANUP_CANDIDATES' and len(manifest['rows'])==6 and {(r['family'],r['target']) for r in manifest['rows']}=={(f,t) for f in FAMILIES for t in TARGETS},'MANIFEST_EXACT_SIX_DECLARATIONS')
  pin=next(row for row in manifest['rows'] if row['family']==args.family and row['target']==args.target)
  need(re.fullmatch('[0-9a-f]{40}',pin['sourceRevision']) and re.fullmatch('[0-9a-f]{64}',pin['sourceFingerprint']) and pin['buildHash']==pin['sourceFingerprint'][:12] and type(pin['productionFiles']) is int,'MANIFEST_SOURCE_IDENTITY_SCHEMA')
  baseline_raw=reader.regular_file(args.baseline,maximum=4*1024*1024).read_bytes();need(sha(baseline_raw)==BASELINE_SHA,'PINNED_OLD_OUTER_BASELINE_SHA_DIFFERS');baseline=delta.decoded(baseline_raw);old=next(r for r in baseline['rows'] if r['family']==args.family and r['target']==args.target)
  old_metadata,old_manifest=original_metadata(args.original_candidate,args.target,old,reader)
  old_source_raw=reader.regular_file(args.old_source_evidence,maximum=2*1024*1024).read_bytes();need(sha(old_source_raw)==OLD_SOURCE_EVIDENCE_SHA,'OLD_SOURCE_MEMBER_EVIDENCE_SHA_DIFFERS');olds=delta.decoded(old_source_raw);old_source=next(r for r in olds['rows'] if r['releaseId']==(477626135 if args.family=='b6' else 474699740) and r['target']==args.target);old_source={r['relativePath']:r for r in old_source['sourceEntries']}
  artifact_root=Path(args.artifact_root).absolute();candidate=reader.regular_file(artifact_root/pin['file'],artifact_root);sidepath=reader.regular_file(artifact_root/pin['sidecar']['file'],artifact_root,8*1024*1024);before=reader.snapshot(candidate)
  result['inputs']={'manifest':{'file':Path(args.manifest).name,'bytes':len(manifest_raw),'sha256':sha(manifest_raw)},'baselineSha256':sha(baseline_raw),'oldSourceMemberEvidenceSha256':sha(old_source_raw),'privateInputSha256':sha(private_raw),'knownReferenceGroups':[{'alias':g['alias'],'kind':g['kind'],'prefixLength':len(g['prefix'])} for g in groups]}
  with candidate.open('rb') as stream:facts,_,prefix=known.stream(candidate.name,'candidate complete physical bytes',stream,pin['bytes'],False)
  need(facts['bytes']==pin['bytes'] and facts['sha256']==pin['sha256'],'CANDIDATE_FULL_BYTES_SHA_DIFFERS')
  side_raw=sidepath.read_bytes();need(len(side_raw)==pin['sidecar']['bytes'] and sha(side_raw)==pin['sidecar']['sha256'],'SIDECAR_BYTES_SHA_DIFFERS');side=delta.decoded(side_raw);known.data(sidepath.name,'sidecar complete physical bytes',side_raw);delta.json_value_scan(side,sidepath.name,known);generic.data(sidepath.name,'new cleanup sidecar bytes',side_raw)
  need(set(side)==SIDECAR_KEYS and type(side['schemaVersion']) is int and side['schemaVersion']==1 and side['kind']=='sanitized-cleanup-candidate-receipt' and side['bytes']==facts['bytes'] and side['sha256']==facts['sha256'] and side['family']==args.family and side['target']==args.target and side['file']==candidate.name and side['productExecuted'] is False and side['compiledCodeRebuilt'] is False and side['publicationStatus']=='LOCAL_ONLY_NOT_PUBLISHED' and side['opaqueSemantics']=='UNKNOWN','NEW_SIDECAR_SCHEMA_OR_MAIN_BINDING')
  result.update(family=args.family,target=args.target,candidate={'file':candidate.name,**facts},sidecar={'file':sidepath.name,'bytes':len(side_raw),'sha256':sha(side_raw)})
  with candidate.open('rb') as handle:
   sfx_manifest=None
   if args.target=='win32-x64':
    handle.seek(-reader.SFX_TRAILER.size,2);footer=handle.read(reader.SFX_TRAILER.size);magic,offset,length,mo,ml,ps,ms=reader.SFX_TRAILER.unpack(footer)
    need(prefix.startswith(b'MZ') and magic==reader.SFX_SIGNATURE and offset>=64 and offset+length==mo and mo+ml+len(footer)==facts['bytes'] and ml<=8*1024*1024,'SFX_EXACT_REGION_LAYOUT')
    need(reader.sha_file(candidate,offset,length)==ps.hex() and reader.sha_file(candidate,mo,ml)==ms.hex(),'SFX_REGION_RAW_SHA_DIFFERS');handle.seek(mo);mr=handle.read(ml);sfx_manifest=delta.decoded(mr);known.data('SFX-manifest.json','physical SFX manifest bytes',mr);delta.json_value_scan(sfx_manifest,'SFX-manifest.json',known);generic.data('SFX-manifest.json','new physical SFX manifest bytes',mr)
    stubsha=reader.sha_file(candidate,0,offset);need(pin['stub']['bytes']==offset and pin['stub']['sha256']==stubsha and stubsha!=old['sfx']['stubSha256'],'NEW_STUB_DECLARED_BYTES_SHA_OR_IDENTITY_DIFFERS')
    need(offset<=4*1024*1024,'STUB_SIZE_BOUND');handle.seek(0);stubraw=handle.read(offset);generic.data('WINDOWS-SETUP-STUB','new SFX stub physical bytes',stubraw);need(reader.identify(stubraw[:65536],offset)['format']=='PE','STUB_PE_FORMAT_REQUIRED')
    result['container']={'stubRange':[0,offset],'stubSha256':stubsha,'stubChangedFromOriginal':stubsha!=old['sfx']['stubSha256'],'payloadRange':[offset,offset+length],'payloadSha256':ps.hex(),'manifestRange':[mo,mo+ml],'manifestSha256':ms.hex(),'footerRange':[facts['bytes']-len(footer),facts['bytes']],'footerSha256':sha(footer),'rangeBase':'candidate physical bytes','stubSemantics':'OPAQUE_UNKNOWN_DESPITE_PE_HEADER_AND_SOURCE_BINDING'}
   else:need(prefix.startswith(b'PK\x03\x04'),'MAC_ZIP_REQUIRED');offset,length=0,facts['bytes'];result['container']={'payloadRange':[0,length],'rangeBase':'candidate physical bytes'}
   view=reader.Window(handle,offset,length);result['outerPreflight']=reader.zip_preflight(view,1024*1024*1024)
   with zipfile.ZipFile(view) as archive:
    central={i.filename:{'zipUnixMode':i.external_attr>>16,'createSystem':i.create_system} for i in archive.infolist()};need(len(central)==len(archive.infolist()) and len({n.casefold() for n in central})==len(central),'OUTER_DUPLICATE_OR_CASE_COLLISION')
    outer,captures,links=reader.zip_inventory(archive,view,known,'','expanded cleanup outer member bytes',offset)
    for item in archive.infolist():
     if item.filename.endswith('/licenses/BUILD-SOURCE-REVISION.txt'):
      need(item.file_size<=4096,'SOURCE_NOTICE_BOUND');body=archive.read(item);row=next(r for r in outer if r['relativePath']==item.filename);need(sha(body)==row['sha256'],'NOTICE_CAPTURE_SHA_DIFFERS');captures[item.filename]=body
  observed={r['relativePath']:r for r in outer};prior={r['relativePath']:r for r in old['entries']};added=set(observed)-set(prior);removed=set(prior)-set(observed)
  need(not removed and len(added)==1 and all(added_provenance(n) for n in added),'OUTER_ADDITION_OR_REMOVAL_NOT_EXACT_PROVENANCE')
  declarations=rows_by_name(side['files']);need(set(declarations)==set(observed),'SIDECAR_OUTER_DECLARATION_SET_DIFFERS')
  if sfx_manifest:
   md=rows_by_name(sfx_manifest['files'],sfx_manifest['rootPrefix']);need(set(md)==set(observed),'SFX_OUTER_DECLARATION_SET_DIFFERS')
   for name,item in observed.items():need(md[name]['bytes']==item['bytes'] and md[name]['sha256']==item['sha256'],'SFX_DECLARED_OUTER_BYTES_SHA_DIFFERS')
  changed=[];same=[]
  for name,row in observed.items():
   dec=declarations[name];need(set(dec)=={'relativePath','bytes','sha256','zipUnixMode','createSystem'} and dec['bytes']==row['bytes'] and dec['sha256']==row['sha256'] and dec['zipUnixMode']==central[name]['zipUnixMode'] and dec['createSystem']==central[name]['createSystem'],'SIDECAR_OUTER_BYTES_SHA_OR_MODE_DIFFERS')
   if name in prior:
    need(row['mode']==oct(prior[name]['zipUnixMode']) and central[name]['createSystem']==prior[name]['createSystem'],'OUTER_EXISTING_MEMBER_MODE_CHANGED')
    if row['bytes']==prior[name]['bytes'] and row['sha256']==prior[name]['sha256']:same.append(name);continue
    need(allowed_delta(name),'UNEXPECTED_OLD_RUNTIME_OR_NOTICE_CHANGE');changed.append({'relativePath':name,'oldSha256':prior[name]['sha256'],'newSha256':row['sha256'],'bytes':row['bytes']})
   if not name.endswith('/SOURCE-CODE.zip'):need(name in captures,'CHANGED_METADATA_NOT_CAPTURED');generic.data(name,'new or changed metadata bytes',captures[name])
  result['outerMembers']=outer;result['outerDelta']={'unchangedCount':len(same),'changedMembers':changed,'added':sorted(added),'removed':sorted(removed),'allFreshOuterCrcAndShaRead':True,'existingMemberModesPreserved':True}
  for name,body in captures.items():
   if name.endswith(('.json','.map')):
    try:delta.json_value_scan(delta.decoded(body),name,known)
    except (UnicodeError,json.JSONDecodeError):pass
  _,source_raw=unique(captures,'/SOURCE-CODE.zip');need(len(source_raw)==pin['sourceZip']['bytes'] and sha(source_raw)==pin['sourceZip']['sha256'],'SOURCE_ZIP_MANIFEST_BINDING');sourcefile=reader.regular_file(artifact_root/pin['sourceZip']['file'],artifact_root,MAX_SOURCE);need(sourcefile.read_bytes()==source_raw,'STANDALONE_SOURCE_ZIP_DIFFERS_FROM_EMBEDDED_BYTES');sourcefacts,source,package,marker=source_gate(source_raw,args.git_root,pin,args.family,reader,delta,known,generic,old_source);result['sourceGate']=sourcefacts
  source_name=unique(captures,'/SOURCE-CODE.zip')[0];expected_provenance=source_name.rsplit('/',1)[0]+'/SOURCE-CLEANUP-PROVENANCE.json';need(added=={expected_provenance},'PROVENANCE_ADDED_LOCATION_DIFFERS')
  _,identity_raw=unique(captures,'/dist/build-info.json');identity=delta.decoded(identity_raw);identity_gate(identity,pin,package);need(side['buildIdentity']==identity,'SIDECAR_BUILD_IDENTITY_DIFFERS')
  appname,app_raw=unique(captures,'/app/package.json');app=delta.decoded(app_raw);need(appname in same and app_raw==old_metadata[appname] and set(app)=={'name','version','description','main','private'},'APP_PACKAGE_FIVE_FIELDS_NOT_RAW_PRESERVED');need(all(app[k]==package[k] for k in ('name','version','description','main','private')),'APP_AND_SOURCE_METADATA_DIFFERS')
  _,provraw=unique(captures,'/SOURCE-CLEANUP-PROVENANCE.json');prov=delta.decoded(provraw);need(set(prov)==delta.PROV_KEYS-{'originalBytesRecovered'} and all(prov[k]==marker[k] for k in MARKER_KEYS),'PROVENANCE_SCHEMA_OR_MARKER_DIFFERS');need(prov['rebuiltSourceCommit']==pin['sourceRevision'] and prov['rootCommitParentCount']==0 and prov['cleanStatus']=='CLEAN_COMMITTED_ROOT' and prov['publicationStatus']=='NOT_PUBLISHED' and prov['buildIdentity']==identity and prov['sourceSnapshotSha256']==sha(source_raw),'PROVENANCE_IDENTITY_BINDING')
  need(prov['sourcePolicy']=={**sourcefacts['policy'],'verification':'ALL_COMMITTED_REGULAR_FILE_BYTES_MODES_AND_PACKAGE_METADATA_BOUND'},'PROVENANCE_SOURCE_POLICY_BINDING')
  inputsname,inputsraw=unique(captures,'/BOOTSTRAP-PACKAGE-INPUTS.json');inputs=delta.decoded(inputsraw);oldinputs=delta.decoded(old_metadata[inputsname]);preserved={k:v for k,v in oldinputs.items() if k not in {'publicationRepack','historicalRebuild','privacyCleanup','sourceCleanup','buildIdentity'}}
  need(set(inputs)==set(preserved)|{'buildIdentity','sourceCleanup'} and all(inputs[k]==v for k,v in preserved.items()),'BOOTSTRAP_NONCLEANUP_DATA_CHANGED')
  need(inputs['buildIdentity']==identity and isinstance(inputs['sourceCleanup'],dict) and set(inputs['sourceCleanup'])==CONTEXT_KEYS and inputs['sourceCleanup']=={k:prov[k] for k in CONTEXT_KEYS},'BOOTSTRAP_EXACT_SOURCE_CLEANUP_CONTEXT_BINDING')
  for name,body in captures.items():
   if name.endswith('/licenses/BUILD-SOURCE-REVISION.txt'):source_notice(body,pin['sourceRevision'],pin['buildHash'])
  need(sum(n.endswith('/licenses/BUILD-SOURCE-REVISION.txt') for n in captures)==(0 if args.family=='b6' and args.target.startswith('darwin-') else 1),'ORIGINAL_NOTICE_PRESENCE_CHANGED')
  for obj,name in [(prov,'cleanup-provenance'),(app,'app-package'),(inputs,'bootstrap-inputs')]:delta.safe_json_metadata(obj);delta.json_value_scan(obj,name,known)
  maps=reader.source_maps(captures,source,args.dependency_root,known);need(len(maps)==5 and all(m['relativePath'] in same for m in maps),'FIVE_MAPS_BYTES_MUST_REMAIN_UNCHANGED');result['sourceMaps']=maps
  tars=[]
  for name,body in captures.items():
   if name.endswith('.tar.gz'):
    need(name in same,'THIRD_PARTY_SOURCE_TAR_CHANGED');tar=reader.gunzip_bounded(body);known.data(name+'!RAW-TAR','ungzipped TAR bytes including headers and padding',tar);tars.append({'relativePath':name,'gzipSha256':sha(body),'rawTarSha256':sha(tar),'rawTarBytes':len(tar),'oldExactShaProvenanceInherited':True})
  need(len(tars)==(0 if args.target=='win32-x64' else 2),'TAR_SOURCE_COUNT_DIFFERS');result['correspondingSourceTars']=tars
  expectedchanged=sorted([r['relativePath'] for r in changed]+list(added));need(pin['metadataChanged']==side['metadataChanged']==expectedchanged and pin['added']==side['added']==[expected_provenance] and side['cleanupIdentity']==marker and side['sourceZip']==pin['sourceZip'] and side['label']==marker['label'],'SIDECAR_OR_MANIFEST_DELTA_DECLARATION_DIFFERS')
  if args.target=='win32-x64':
   stub=pin['stub'];need(isinstance(stub,dict) and set(stub)==STUB_KEYS and side['stub']==stub and side['stubRecompiledFromOriginalSource'] is True and stub['executed'] is False and stub['compileDiskBytesBoundToCanonicalSourceBeforeAndAfter'] is True and stub['originalSourceFunctionalityPreserved'] is True,'STUB_EXACT_DECLARATION_SCHEMA')
   cs={name:body for name,body in source.items() if name.startswith('native/windows/bootstrap-installer/') and name.endswith('.cs')};declaredcs=rows_by_name([{'relativePath':r['path'],'bytes':r['bytes'],'sha256':r['sha256']} for r in stub['sourceFiles']]);need(set(declaredcs)==set(cs),'STUB_CS_FILE_SET_DIFFERS')
   for name,body in cs.items():need(declaredcs[name]['bytes']==len(body) and declaredcs[name]['sha256']==sha(body),'STUB_SOURCE_BYTES_SHA_DIFFERS')
   need(stub['builderSha256']==sha(source['tools/build-bootstrap-installer.py']),'STUB_BUILDER_SOURCE_SHA_DIFFERS')
   need(args.compiler_file is not None,'WINDOWS_COMPILER_BYTE_IDENTITY_REQUIRED');compiler=reader.regular_file(args.compiler_file,maximum=100*1024*1024);need(reader.sha_file(compiler)==stub['compilerSha256'],'COMPILER_FULL_BYTE_IDENTITY_DIFFERS')
   need(old_manifest is not None and set(sfx_manifest)==set(old_manifest) and all(sfx_manifest[k]==v for k,v in old_manifest.items() if k not in {'payloadBytes','payloadSha256','expandedBytes','files'}),'UNCHANGED_SFX_MANIFEST_METADATA_DIFFERS')
   need(sfx_manifest['payloadBytes']==length and sfx_manifest['payloadSha256']==result['container']['payloadSha256'] and sfx_manifest['expandedBytes']==sum(r['bytes'] for r in outer),'SFX_PAYLOAD_OR_EXPANDED_DECLARATION_DIFFERS')
   result['stubSourceBinding']={'sourceFiles':stub['sourceFiles'],'builderSha256':stub['builderSha256'],'compilerSha256':stub['compilerSha256'],'compilerFullShaIndependentlyRead':True,'stubOpaqueSemantics':'UNKNOWN'}
  else:need(side['stub'] is None and pin['stub'] is None and side['stubRecompiledFromOriginalSource'] is False,'MAC_UNEXPECTED_STUB_DECLARATION')
  result['metadataBinding']={'marker':marker,'buildIdentity':identity,'provenanceSha256':sha(provraw),'bootstrapSha256':sha(inputsraw),'oldRepackRemoved':True,'noncleanupBootstrapDataSemanticallyExact':True,'appPackageRawBytesPreserved':True}
  result['riskBoundary']={'newOrChangedMetadataAndNewSourcePathPatternFindings':generic.findings,'unchangedOpaqueObjectCount':sum(row['relativePath'] in same and row['format'].get('opaqueSemanticInterpretation')=='UNDETERMINED' for row in outer),'opaqueSemantics':'UNKNOWN_NOT_CLEARED_BY_IDENTICAL_SHA','unchangedRuntimeGenericAuditRerun':False,'oldKnownHistoryRoutesMustNotCarryForward':True,'foregroundDeviceAndWebexAcceptance':'NOT_RUN'}
  need(reader.snapshot(candidate)==before,'CANDIDATE_STAT_CHANGED_DURING_READ');need(not known.known_hits,'KNOWN_PRIVATE_OR_OLD_HISTORY_ANCHOR_PRESENT')
  result['technicalGateStatus']='PASS_SCOPED_SOURCE_METADATA_DELTA_AND_KNOWN_ANCHORS';result['status']['local']='LOCAL_VERIFIED_WITH_LIMITS';exitcode=3
 except Exception as error:
  result['technicalGateStatus']='FAILED_OR_INCOMPLETE';result['failure']={'type':type(error).__name__,'code':str(error) if isinstance(error,GateError) or reader and isinstance(error,reader.GateError) or delta and isinstance(error,delta.GateError) else 'PRIVATE_VALUE_OR_PATH_WITHHELD','stack':[{'file':Path(f.filename).name,'line':f.lineno,'function':f.name} for f in traceback.extract_tb(error.__traceback__)]};exitcode=2
 if known is not None:result['knownReferenceScan']={'count':len(known.known_hits),'findings':known.known_hits,'scannedBytesByRangeBase':dict(known.scanned_bytes),'rawValuesEmitted':False}
 result.update(exitCode=exitcode,finishedUtc=datetime.datetime.now(datetime.timezone.utc).isoformat(),seconds=round(time.monotonic()-timer,3))
 if groups and reader:result=reader.redact_output(result,delta.redaction_needles(groups))
 raw=packed(result)
 for group in groups:
  for token in delta.string_variants(group):need(token.encode().lower() not in raw.lower(),'OUTPUT_PRIVATE_TOKEN_REDACTION_FAILURE')
 output.write_bytes(raw);print(json.dumps({'exitCode':exitcode,'output':output.name,'bytes':len(raw),'sha256':sha(raw),'technicalGateStatus':result['technicalGateStatus']}));return exitcode
if __name__=='__main__':sys.exit(main())
