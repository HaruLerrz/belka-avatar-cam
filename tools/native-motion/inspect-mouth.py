"""Read completed mouth candidates; reconstruct old peak and compare true landmarks, no neural generation."""
import argparse,hashlib,json,math,sys
from pathlib import Path
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from native_worker import normal,rgba_hash,write_json
import native_math
from PIL import Image,ImageDraw
import numpy as np
ROOT=Path(__file__).resolve().parents[2]

def main():
 ap=argparse.ArgumentParser();ap.add_argument('--calibration',type=Path,required=True);ap.add_argument('--bank',type=Path,required=True);ap.add_argument('--landmarks',type=Path,required=True);ap.add_argument('--report',action='store_true');args=ap.parse_args()
 out=normal(args.calibration)
 if not out.is_relative_to(ROOT/'artifacts/local/native-motion-proof'):raise ValueError('Fixed calibration root required')
 evidence=json.loads((out/'evidence.json').read_text(encoding='utf8'));source_sha=evidence['sourceSha256'];bank=normal(args.bank);manifest=json.loads((bank/'motion.json').read_text(encoding='utf8'))
 if manifest['source']['source_sha256']!=source_sha:raise ValueError('Comparison bank belongs to a different photo')
 if args.report:
  inputs=json.loads((out/'measurement-inputs.json').read_text());measured=json.loads((out/'landmark-measurements.json').read_text());entries=[]
  for item,result in zip(inputs['images'],measured['images']):
   if item['name']!=result['name'] or item['pngSha256']!=result['pngSha256']:raise ValueError('Measured image binding differs')
   entry={**item,**result}
   if result.get('landmarks'):
    p=result['landmarks'];xy=lambda i:(p[i]['x']*1279,p[i]['y']*719);dist=lambda a,b:math.dist(xy(a),xy(b));gap=dist(13,14);width=dist(61,291)
    eye_mid=tuple(sum(xy(i)[k] for i in (33,133,263,362))/4 for k in (0,1))
    entry['actualMouth']={'coreLipRatio':gap/width,'gapPixels':gap,'verticalGapPixels':xy(14)[1]-xy(13)[1],'widthPixels':width,'upperLip':xy(13),'lowerLip':xy(14),'chin':xy(152),'lowerLipYRelativeEyeMid':xy(14)[1]-eye_mid[1],'chinYRelativeEyeMid':xy(152)[1]-eye_mid[1]}
    weights={}
    for mask_name,file in [('current','mouth-mask.png'),('wide','mouth-mask-wide.png')]:
     mask=np.array(Image.open(out/file));weights[mask_name]={}
     for label,i in [('upperLip',13),('lowerLip',14),('chin',152)]:
      x,y=xy(i);weights[mask_name][label]=int(mask[max(0,min(719,round(y))),max(0,min(1279,round(x)))])
    entry['maskWeightsAtActualOutputFeatures']=weights
   entry.pop('landmarks',None);entries.append(entry)
  rows=[]
  for target in (.07,.10,.13,.16):
   variants={}
   for kind in ('current','wide','unmasked'):
    entry=next(x for x in entries if x.get('targetInputRatio')==target and x.get('variant')==kind);variants[kind]=entry.get('actualMouth')
   rows.append({'targetInputRatio':target,'measuredOutput':variants})
  result={'schemaVersion':1,'sourceSha256':source_sha,'normalPeakInputRatio':evidence['mouthPolicy']['peakTargetRatio'],'neuralCalls':evidence['preparation']['modelRenderCalls'],'seconds':evidence['totalProcessSeconds'],'coreRatioConvention':'distance13-14 / distance61-291 with x*(width-1),y*(height-1); actual detected output, not input slider','comparisonBank':str(bank),'currentNeutralAndCalibrationNeutralRgbaEqual':inputs['neutralRgbaEqual'],'baselineImages':entries[:3],'candidateOutputRows':rows,'images':entries,'teethAssessment':'NOT_AUTOMATICALLY_CLASSIFIED; inspect native mouth contact. Model oral/teeth appearance can be incorrect.','limitations':'MediaPipe measurement has detector fitting/noise; visual mouth opening and appearance still require review. No recording/training/personal motion driver.'}
  write_json(out/'analysis-summary.json',result);print(json.dumps({'analysis':str(out/'analysis-summary.json'),'normalPeakInputRatio':result['normalPeakInputRatio'],'baseline':[{k:x.get(k) for k in ('name','actualMouth')} for x in entries[:3]],'rows':rows}));return
 metadata=json.loads(normal(args.landmarks).read_text(encoding='utf8'));points=metadata['landmarks']
 if metadata['source_sha256']!=source_sha or len(points)!=478:raise ValueError('Genuine source-bound478 required')
 neutral=Image.open(bank/manifest['composition']['neutral']['file']).convert('RGBA');new_neutral=Image.open(out/'neutral.png').convert('RGBA')
 if neutral.size!=(1280,720):raise ValueError('Native bank required')
 entry=next(c for c in manifest['clips'] if c['id']=='speaking');file=bank/entry['file']
 if hashlib.sha256(file.read_bytes()).hexdigest()!=entry['sha256'] or file.stat().st_size>32*1024*1024:raise ValueError('Old speaking atlas SHA/byte bound differs')
 atlas=Image.open(file);r=entry['region'];w,h=r['width'],r['height']
 if atlas.size!=(entry['columns']*w,entry['rows']*h) or atlas.width*atlas.height>16*1024*1024:raise ValueError('Old atlas dimensions differ')
 controls=[native_math.speaking_controls(i,source_sha,evidence['mouthPolicy']['sourceLipRatio']) for i in range(49)];index=max(range(49),key=lambda i:controls[i]['mouthOpening']);x=(index%entry['columns'])*w;y=(index//entry['columns'])*h
 peak=neutral.copy();peak.paste(atlas.crop((x,y,x+w,y+h)),(r['x'],r['y']));peak.save(out/'previous-speaking-peak720.png')
 images=[{'name':'CURRENT neutral','file':str(bank/'neutral.png'),'variant':'baseline-neutral'},{'name':'CURRENT talk peak f'+str(index),'file':str(out/'previous-speaking-peak720.png'),'variant':'baseline-peak','targetInputRatio':controls[index]['lipTargetRatio']},{'name':'CAL neutral','file':str(out/'neutral.png'),'variant':'calibration-neutral'}]
 for variant in ('current','wide','unmasked'):
  for candidate in evidence['calibration']['candidates']:
   ratio=candidate['targetInputRatio'];file=candidate['unmasked720'] if variant=='unmasked' else candidate['variants'][variant]['file'];images.append({'name':str(ratio)+' '+variant,'file':str(out/file),'targetInputRatio':ratio,'variant':variant})
 for item in images:
  p=normal(item['file']);im=Image.open(p)
  if im.size!=(1280,720) or p.stat().st_size>8*1024*1024:raise ValueError('Bounded candidate PNG required')
  item['pngSha256']=hashlib.sha256(p.read_bytes()).hexdigest()
 xs=[p['x']*1279 for p in points[:468]];ys=[p['y']*719 for p in points[:468]];face=(max(0,int(min(xs))-20),max(0,int(min(ys))-20),min(1280,int(max(xs))+21),min(720,int(max(ys))+21))
 broad=evidence['calibration']['wideMaskBox'];mouth=(max(0,broad[0]-12),max(0,broad[1]-10),min(1280,broad[2]+12),min(720,broad[3]+10))
 for label,box in [('face',face),('mouth',mouth)]:
  width,height=box[2]-box[0],box[3]-box[1];cols=4;rows=math.ceil(len(images)/cols);sheet=Image.new('RGB',(cols*width,rows*(height+25)),'#171919');draw=ImageDraw.Draw(sheet)
  for i,item in enumerate(images):
   x=(i%cols)*width;y=(i//cols)*(height+25);draw.text((x+5,y+5),item['name'],fill='white');sheet.paste(Image.open(item['file']).convert('RGB').crop(box),(x,y+25))
  sheet.save(out/('native-'+label+'-contact.png'))
 write_json(out/'measurement-inputs.json',{'schemaVersion':1,'sourceSha256':source_sha,'oldPeakFrame':index,'neutralRgbaEqual':rgba_hash(neutral)==rgba_hash(new_neutral),'faceCropNative':list(face),'mouthCropNative':list(mouth),'images':images})
 print(json.dumps({'images':len(images),'oldPeakFrame':index,'neutralRgbaEqual':rgba_hash(neutral)==rgba_hash(new_neutral),'faceContact':str(out/'native-face-contact.png'),'mouthContact':str(out/'native-mouth-contact.png')}))
if __name__=='__main__':main()
