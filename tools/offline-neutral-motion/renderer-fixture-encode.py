"""Encode actual renderer fixture PNGs using CPU-only codecs; never opens a camera or product app."""
from __future__ import annotations
import argparse,datetime,hashlib,json,shutil,subprocess
from pathlib import Path
from PIL import Image,ImageDraw

def digest(file):return hashlib.sha256(file.read_bytes()).hexdigest()
def run(argv):
 result=subprocess.run(argv,capture_output=True,text=True,timeout=90)
 if result.returncode:raise RuntimeError(result.stderr[-4096:])
 return result

def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('output',type=Path);a=p.parse_args();out=a.output.resolve()
 allowed=Path(__file__).resolve().parents[2]/'artifacts/local/neutral-motion-proof'
 private_root=Path(__file__).resolve().parents[2]/'artifacts/local/real-webcam-reference/20261205'
 ai_root=Path(__file__).resolve().parents[2]/'artifacts/local/ai-bright-photo-proof'
 ai_photo=out.parent.parent==ai_root and out.name=='renderer' and out.parent.name.startswith('ai-photo-renderer-sensor-')
 private=out.is_relative_to(private_root) and out.name=='renderer' and out.parent.name.startswith('private-renderer-sensor-')
 if not out.is_relative_to(allowed) and not private and not ai_photo:raise ValueError('Expected mode-specific ignored proof output')
 evidence=json.loads((out/'evidence.json').read_text(encoding='utf-8-sig'))
 if evidence['status']!='passed':raise ValueError('Do not encode a failed fixture as a passing proof')
 if ai_photo and (evidence.get('sourceMode')!='ai-photo-v3' or evidence.get('sourceProof',{}).get('reviewedSourceSha256')!='2bfdb170af887962170c3e6f74dd809bf213f0ebebdd3ebabb8c9b2ac1f7b76b' or not evidence.get('sensorOutput',{}).get('previewOutputVideoMatched')):raise ValueError('AI mainline source and actual preview/output video proof required')
 ffmpeg=shutil.which('ffmpeg');ffprobe=shutil.which('ffprobe')
 if not ffmpeg or not ffprobe:raise RuntimeError('Existing ffmpeg/ffprobe required; no download')
 receipt={'schemaVersion':1,'status':'running','kind':'actual-hidden-renderer-software-previews','createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'rendererEvidenceSha256':digest(out/'evidence.json'),'notOsCameraEvidence':True,'notRealtimeThroughputBenchmark':True,'notNaturalnessAcceptance':True,'softwareOnly':True,'sourceMode':evidence.get('sourceMode','legacy-public'),'videos':[]}
 for item in evidence['videos']:
  folder=out/item.get('outputDirectory','software-%dfps'%item['fps']);video=folder/('actual-renderer-%dfps.webm'%item['fps'])
  command=[ffmpeg,'-hide_banner','-loglevel','error','-nostdin','-n','-hwaccel','none','-framerate',str(item['fps']),'-i',str(folder/'frames/frame-%03d.png'),'-frames:v',str(item['frames']),'-an','-c:v','libvpx-vp9','-threads','2','-crf','18','-b:v','0','-pix_fmt','yuv420p',str(video)]
  result=run(command);(folder/'ffmpeg-stderr.txt').write_text(result.stderr,encoding='utf-8')
  probe=json.loads(run([ffprobe,'-v','error','-count_frames','-select_streams','v:0','-show_entries','stream=width,height,nb_read_frames,r_frame_rate:format=duration','-of','json',str(video)]).stdout)
  stream=probe['streams'][0]
  if int(stream['nb_read_frames'])!=item['frames'] or stream['width']!=320 or stream['height']!=180:raise RuntimeError('Video metadata mismatch')
  decoded=run([ffmpeg,'-hide_banner','-loglevel','error','-nostdin','-hwaccel','none','-i',str(video),'-an','-f','null','-'])
  receipt['videos'].append({'file':str(video.relative_to(out)),'sha256':digest(video),'bytes':video.stat().st_size,'encodeCommand':command,'probe':probe,'softwareDecodeExitCode':decoded.returncode})
 if evidence.get('sensorOutput'):
  frames=out/'sensor-8fps/frames';sheet=Image.new('RGB',(320*3,210),(15,15,15));draw=ImageDraw.Draw(sheet)
  for i,(index,label) in enumerate([(0,'CALM - AI PHOTO SOURCE3' if ai_photo else 'HISTORICAL LOCAL WEBCAM STILL' if private else 'PUBLIC CLOSEUP - NOT FRAMING ACCEPTANCE'),(80,'MANUAL MOUTH - NO AUDIO SYNC'),(115,'STOPPED - SAME CLOSED ANCHOR')]):
   sheet.paste(Image.open(frames/('frame-%03d.png'%index)).convert('RGB'),(320*i,0));draw.text((320*i+5,188),label,fill='white')
  sheet.save(out/'camera-look-contact.png');receipt['contactSha256']=digest(out/'camera-look-contact.png');receipt['private']=private;receipt['aiPhotoSource']=ai_photo;receipt['status']='passed';(out/'software-preview-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n',encoding='utf-8');print(json.dumps({'status':'passed','receipt':str(out/'software-preview-receipt.json'),'videos':[{k:v for k,v in r.items() if k in ('file','sha256','bytes')}for r in receipt['videos']]}));return
 frames=out/'software-8fps/frames';sheet=Image.new('RGB',(320*4,210),(15,15,15));draw=ImageDraw.Draw(sheet)
 for i,(file,label) in enumerate([('preview-neutral.png','NEUTRAL'),('nod-peak.png','NOD'),('look-left-peak.png','LOOK LEFT'),('look-right-peak.png','LOOK RIGHT')]):
  sheet.paste(Image.open(out/file).convert('RGB'),(320*i,0));draw.text((320*i+8,188),label,fill='white')
 sheet.save(out/'actual-renderer-actions.png')
 strip=Image.new('RGB',(320*4,210),(15,15,15));draw=ImageDraw.Draw(strip)
 for i,index in enumerate((16,17,18,19)):
  strip.paste(Image.open(frames/('frame-%03d.png'%index)).convert('RGB'),(320*i,0));draw.text((320*i+8,188),'8FPS t=%.3fs source=%d'%(index/8,int(index/8*12)),fill='white')
 strip.save(out/'actual-renderer-short-blink-strip.png')
 receipt['status']='passed';receipt['actionSheetSha256']=digest(out/'actual-renderer-actions.png');receipt['blinkStripSha256']=digest(out/'actual-renderer-short-blink-strip.png')
 (out/'software-preview-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n',encoding='utf-8')
 print(json.dumps({'status':'passed','receipt':str(out/'software-preview-receipt.json'),'videos':[{k:v for k,v in r.items() if k in ('file','sha256','bytes')}for r in receipt['videos']]}))
if __name__=='__main__':main()
