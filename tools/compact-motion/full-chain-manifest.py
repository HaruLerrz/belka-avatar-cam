"""Emit a portable seven-graph manifest; no images, host paths or download URL claims."""
import argparse,hashlib,importlib.util,json
from pathlib import Path
spec=importlib.util.spec_from_file_location('full_chain_common',Path(__file__).with_name('full-chain-common.py'));c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)

def main():
 ap=argparse.ArgumentParser();ap.add_argument('--proof',type=Path,required=True);args=ap.parse_args();folder=c.plain(args.proof);budget=c.Budget(folder);e=json.loads((folder/'export-evidence.json').read_text());roles=('appearance','motion','stitch','eye','lip','warping','generator')
 if set(e['models'])!=set(roles):raise ValueError('Exactly seven expected network roles required')
 models={}
 for name in roles:
  row=e['models'][name];file=folder/row['file']
  if row['file']!=name+'.onnx' or row.get('storage',{}).get('kind')!='fp16-initializers-cast-to-fp32' or file.stat().st_size!=row['bytes'] or c.sha(file)!=row['sha256']:raise ValueError('Storage graph binding differs: '+name)
  models[name]={key:row[key] for key in ('file','bytes','sha256','inputs','outputs')}
 value={'schemaVersion':1,'kind':'belka-liveportrait-onnx-models','modelSetRevision':'lp-onnx-fp16-storage-v1','sourceRevision':'9b294b3d0536135442ea73cb01e6cb3ca7029dd3','storage':'fp16-initializers-cast-to-fp32','opset':20,'irVersion':10,'models':models,'officialWeights':e['officialReference']['modelInputs']}
 data=(json.dumps(value,indent=2,ensure_ascii=False)+'\n').encode('utf8');file=folder/'model-manifest.json'
 if file.exists():
  if file.read_bytes()!=data:raise ValueError('Do not overwrite a different model manifest')
 else:budget.write(file,data)
 print(json.dumps({'manifest':str(file),'manifestBytes':len(data),'manifestSha256':hashlib.sha256(data).hexdigest(),'modelBytes':sum(x['bytes'] for x in models.values()),'models':models,'status':'metadata bound; numerical/provider evidence remains separate'}))
if __name__=='__main__':main()
