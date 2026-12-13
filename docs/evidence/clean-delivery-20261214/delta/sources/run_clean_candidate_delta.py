"""Capture actual hidden delta-verifier exit and local-only raw log hashes."""
from pathlib import Path
import argparse,datetime,hashlib,json,subprocess,sys
def sha(data):return hashlib.sha256(data).hexdigest()
def main():
 p=argparse.ArgumentParser(description=__doc__)
 for key in ['manifest','manifest-sha256','family','target','candidate','sidecar','git-root','dependency-root','baseline-report','reader-source','needle-catalog','private-input','output-dir','attempt']:p.add_argument('--'+key,required=True)
 a=p.parse_args();base=Path(a.output_dir);base.mkdir(parents=True,exist_ok=True)
 stem='delta-'+a.family+'-'+a.target+'-'+a.attempt
 report=base/(stem+'.json');receipt=base/(stem+'.execution.json');stdout=base/(stem+'.stdout.local.log');stderr=base/(stem+'.stderr.local.log')
 if any(path.exists() for path in [report,receipt,stdout,stderr]):
  print(json.dumps({'status':'OUTPUT_EXISTS_NO_OVERWRITE'}));return 2
 tool=Path(__file__).with_name('verify_clean_candidate_delta.py')
 command=[sys.executable,'-B',str(tool)]
 for key in ['manifest','manifest-sha256','family','target','candidate','sidecar','git-root','dependency-root','baseline-report','reader-source','needle-catalog','private-input']:command+=['--'+key,getattr(a,key.replace('-','_'))]
 command+=['--output',str(report)]
 start=datetime.datetime.now(datetime.timezone.utc).isoformat()
 result=subprocess.run(command,stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=False,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
 finish=datetime.datetime.now(datetime.timezone.utc).isoformat()
 stdout.write_bytes(result.stdout);stderr.write_bytes(result.stderr)
 def fileinfo(path):
  data=path.read_bytes();return {'file':path.name,'bytes':len(data),'sha256':sha(data)}
 logical={key:('<'+key.upper().replace('-','_')+'>') for key in ['manifest','candidate','sidecar','git-root','dependency-root','baseline-report','reader-source','needle-catalog','private-input','output']}
 logical.update({'family':a.family,'target':a.target,'manifest-sha256':a.manifest_sha256})
 reproduce=['python','-B','tools/verify_clean_candidate_delta.py']
 for key,value in logical.items():reproduce+=['--'+key,value]
 body={'schemaVersion':1,'kind':'ACTUAL_INDEPENDENT_CLEAN_DELTA_VERIFIER_EXECUTION','family':a.family,'target':a.target,'attempt':a.attempt,'startedUtc':start,'finishedUtc':finish,'actualVerifierExitCode':result.returncode,'tool':fileinfo(tool),'pythonVersion':sys.version,'manifestRawSha256':a.manifest_sha256,'report':fileinfo(report) if report.exists() else {'status':'MISSING'},'stdout':{**fileinfo(stdout),'publicationStatus':'LOCAL_ONLY_NOT_PUBLISHED'},'stderr':{**fileinfo(stderr),'publicationStatus':'LOCAL_ONLY_NOT_PUBLISHED'},'commandForReproduction':reproduce,'targetAppExecuted':False,'foreground':False,'status':{'supervisorBytes':'SUPERVISOR_BYTES_UNVERIFIED','historyExposure':'HISTORY_EXPOSURE_OPEN','publication':'NOT_PUBLISHED'},'wrapperExitPolicy':'Wrapper0 means actual child0or3 collected; actual child exit is recorded separately.'}
 receipt.write_bytes((json.dumps(body,ensure_ascii=False,indent=2)+'\n').encode('utf-8'))
 print(json.dumps({'receipt':receipt.name,'actualVerifierExitCode':result.returncode,'report':body['report'],'stdout':body['stdout'],'stderr':body['stderr']}))
 return 0 if result.returncode in [0,3] else 2
if __name__=='__main__':sys.exit(main())
