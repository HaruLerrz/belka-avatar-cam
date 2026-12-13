"""Native720p patch-atlas worker. No camera/UI/network/download or base-bank dependency."""
from __future__ import annotations
import argparse,contextlib,datetime,hashlib,json,math,os,re,shutil,stat,sys,time,traceback,zipfile
from pathlib import Path
sys.dont_write_bytecode=True
MODULE_ROOT=Path(os.path.abspath(__file__)).parent
LIGHT_RENDERER_SHA256='5420b8f718494f71a0020dce11afb545ec6353bb1b5c14d1b37c5b3c41f314db'
NATIVE_MATH_SHA256='390341dc7b1b66e8241302d1d68a29f796357da82a9a0f6dfdfe623d8858705d'
SPEECH_TEMPLATE_SHA256='8dc64513e7879a71609c57568929f3311e8af100cb26aa25212ff46953903478'
SPEECH_TEMPLATE_BYTES=11056
CORE_PINS={'bank.py':'9e45cabd0597f1f0eaf183b5a8bfcf13ce1fde0d44c95da79815d77ed56cc098','bank_math.py':'b54192edc1a00f9c0e0870804df7436e7ad99bcf6de5e210f131cafc7ba94d27','neutral_math.py':'5c1c140fbcd4e0e56cf7eafe584abfc10dc54377eeaafd37d08f75a435ad8adc','proof.py':'a92bb09fed64eda98c2d7c47ffa516c506c4fdca9254483263110c1e70eba781','render_core.py':'6bc77b62a33642fbf9a7ce4b3764b9e102570977e99ac6aab62588a818384001'}

def normal(path):
 p=Path(os.path.abspath(path))
 for q in [*reversed(p.parents),p]:
  try:s=q.lstat()
  except FileNotFoundError:continue
  if stat.S_ISLNK(s.st_mode) or getattr(s,'st_file_attributes',0)&0x400:raise ValueError('Reparse path refused')
 return p

def within(root,path):
 root,path=normal(root),normal(path)
 if path==root or not path.is_relative_to(root):raise ValueError('Path must stay within owned root')
 return path

def sha(file):
 h=hashlib.sha256()
 with Path(file).open('rb') as f:
  while b:=f.read(1024*1024):h.update(b)
 return h.hexdigest()

# JSON wire output stays ASCII even under a Windows legacy stdout encoding.
def emit(event,**values):print(json.dumps(dict(event=event,**values),ensure_ascii=True,allow_nan=False),flush=True)
def write_json(path,value):
 pending=path.with_name(path.name+'.pending');pending.write_text(json.dumps(value,ensure_ascii=False,indent=2,allow_nan=False)+'\n',encoding='utf8');os.replace(pending,path)
def rgba_hash(image):return hashlib.sha256(image.convert('RGBA').tobytes()).hexdigest()

def validate_source_binding(source_id,source_sha256):
 if not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}',source_id) or not re.fullmatch(r'[0-9a-f]{64}',source_sha256):raise ValueError('Invalid bound native source identifier')

def lip_shape_values(p):
 values=[]
 for name,low,high in (("lipPouting",0.,.06),("lipPursing",0.,12.),("lipCloseOpen",-8.,0.)):
  value=p.get(name,0.)
  if type(value) not in (int,float) or not math.isfinite(value) or not low<=value<=high:raise ValueError("Native lip shape exceeds bound: "+name)
  values.append(float(value))
 if any(values) and any(p.get(k,0)!=0 for k in ("pitchDegrees","yawDegrees","rollDegrees","eyeballX","eyeballY","eyeClosure","smile","wink","eyebrow")):raise ValueError("Native lip shapes must stay local with head, eyes and smile still")
 return tuple(values)

def apply_smile_expression(delta,p):
 smile=p.get('smile',0)
 if type(smile) not in (int,float) or not math.isfinite(smile) or not -.30<=smile<=.60:raise ValueError('Idle expression smile exceeds bound')
 if smile and (any(p.get(k,0)!=0 for k in ('pitchDegrees','yawDegrees','rollDegrees','eyeballX','eyeballY','wink','eyebrow','lipPouting','lipPursing','lipCloseOpen')) or p.get('lipTargetRatio') is not None or 'lipExpressionDelta18' in p):raise ValueError('Idle expression cannot mix with head, gaze or speech')
 # LivePortrait9b294b3d0536135442ea73cb01e6cb3ca7029dd3, src/gradio_pipeline.py
 # update_delta_new_smile L61-71; existing upstream license applies, source-relative.
 for index,axis,coefficient in ((20,1,-.01),(14,1,-.02),(17,1,.0065),(17,2,.003),(13,1,-.00275),(16,1,-.00275),(3,1,-.0035),(7,1,-.0035)):
  delta[0,index,axis]+=smile*coefficient
 return delta

def apply_profile_expression(delta,p,profile_bias,lip_target=None):
 """Trusted baked profile channel, independent of the legacy idle smile input.
 Source expression, source-relative lip motion and this fixed profile delta are
 summed before a single stitching/warping/decoding pass. Shared lip indices are
 intentional; no RGB/pose overlay is used.
 """
 if type(profile_bias)not in(int,float)or not math.isfinite(profile_bias)or profile_bias not in (0.,.25,.60,-.30):raise ValueError('Unknown fixed expression profile bias')
 if profile_bias==0:return delta
 if lip_target is not None or p.get('lipTargetRatio')is not None or any(p.get(k,0)!=0 for k in ('smile','wink','eyebrow','lipPouting','lipPursing','lipCloseOpen')):raise ValueError('Baked profile cannot mix idle smile, scalar or manual lip shapes')
 return apply_smile_expression(delta,{'smile':profile_bias})

def apply_lip_shape(delta,p):
 """Edit caller-owned expression clone using pinned official gradio rules L93-116.
 No grin, teeth paint, personal tracking or inferred phoneme controls.
 """
 pout,purse,close_open=lip_shape_values(p)
 if pout:delta[0,19,0]+=pout
 if purse:
  delta[0,14,1]+=purse*.001;delta[0,3,1]+=purse*-.0005;delta[0,7,1]+=purse*-.0005;delta[0,17,2]+=purse*-.0005
 if close_open:
  delta[0,19,1]+=close_open*.001;delta[0,19,2]+=close_open*.0001;delta[0,17,1]+=close_open*-.0001
 return delta

LIP_EXPRESSION_INDICES=(6,12,14,17,19,20)
LIP_EXPRESSION_BOUND=.08

def lip_expression_values(p):
 if 'lipExpressionDelta18' not in p:return None
 values=p['lipExpressionDelta18']
 if not isinstance(values,(list,tuple)) or len(values)!=18 or any(type(v) not in (int,float) or not math.isfinite(v) or abs(v)>LIP_EXPRESSION_BOUND for v in values):raise ValueError("Bounded finite18D lip expression required")
 if any(p.get(k,0)!=0 for k in ("pitchDegrees","yawDegrees","rollDegrees","eyeballX","eyeballY","eyeClosure","smile","wink","eyebrow","lipPouting","lipPursing","lipCloseOpen")) or p.get('lipTargetRatio') is not None:raise ValueError("Lip motion cannot mix with head, eyes, smile or scalar shapes")
 return tuple(float(v) for v in values)

def apply_lip_expression(delta,p):
 """Source-relative delta on pinned official lip-only indices; no driver pose/eyes."""
 values=lip_expression_values(p)
 if values is not None:
  for row,index in enumerate(LIP_EXPRESSION_INDICES):
   for axis in range(3):
    value=values[row*3+axis]
    if value:delta[0,index,axis]+=value
 return delta

def validate_lip_target(control,baseline,target,normal_peak,calibration=False):
 lip_shape_values(control)
 if lip_expression_values(control) is not None:raise ValueError('Lip motion cannot use a scalar retarget')
 if any(control.get(k,0)!=0 for k in ('pitchDegrees','yawDegrees','rollDegrees','eyeballX','eyeballY','eyeClosure','smile','wink','eyebrow')) or not math.isfinite(target) or not baseline<=target<=(.20 if calibration else normal_peak):raise ValueError('Native speaking must be local, neutral and photo bounded')

def load_math():
 file=normal(MODULE_ROOT/'native_math.py')
 if sha(file)!=NATIVE_MATH_SHA256:raise ValueError('Fixed native math SHA differs')
 sys.path.insert(0,str(MODULE_ROOT));import native_math
 return native_math

def load_speech_template(limits):
 file=normal(MODULE_ROOT/'speech-motion-v4.json')
 if not file.is_file() or file.stat().st_size!=SPEECH_TEMPLATE_BYTES or sha(file)!=SPEECH_TEMPLATE_SHA256:raise ValueError('Fixed lip motion template SHA/bytes differs')
 return limits.validate_speech_template(json.loads(file.read_text(encoding='utf-8')))

def load_base_neutral(input_root,file,expected_rgba_sha256):
 from PIL import Image
 if not isinstance(expected_rgba_sha256,str) or not re.fullmatch('[a-f0-9]{64}',expected_rgba_sha256):raise ValueError('Exact base neutral RGBA SHA required')
 file=within(input_root,file)
 if not file.is_file() or not 0<file.stat().st_size<=8*1024*1024:raise ValueError('Bounded base neutral PNG required')
 with Image.open(file) as image:
  if image.format!='PNG' or image.size!=(1280,720):raise ValueError('Base neutral must be native1280x720 PNG')
  image.load();result=image.convert('RGBA')
 if result.getchannel('A').getextrema()!=(255,255) or rgba_hash(result)!=expected_rgba_sha256:raise ValueError('Base neutral RGBA binding differs')
 return result

def validate_head_region(values):
 if not isinstance(values,(list,tuple)) or len(values)!=4 or any(type(v) is not int for v in values):raise ValueError('Four integer base look region values required')
 x,y,w,h=values
 if min(x,y)<0 or min(w,h)<1 or x+w>1280 or y+h>720:raise ValueError('Base look region outside native frame')
 return dict(x=x,y=y,width=w,height=h)

def load_base_look(input_root,file,expected_sha,values,neutral):
 from PIL import Image
 if not isinstance(expected_sha,str) or not re.fullmatch('[a-f0-9]{64}',expected_sha):raise ValueError('Exact base look PNG SHA required')
 region=validate_head_region(values);file=within(input_root,file)
 if not file.is_file() or not 0<file.stat().st_size<=32*1024*1024 or sha(file)!=expected_sha:raise ValueError('Base look PNG size/SHA differs')
 with Image.open(file) as image:
  if image.format!='PNG' or image.size!=(region['width']*4,region['height']*4) or max(image.size)>16384 or image.width*image.height>16*1024*1024:raise ValueError('Base look PNG must be bound16cell4x4 native head patches')
  image.load();atlas=image.convert('RGBA')
 if atlas.getchannel('A').getextrema()!=(255,255):raise ValueError('Base look patches must be opaque')
 anchor=crop_region(neutral,region);w,h=region['width'],region['height']
 for i in (0,15):
  if rgba_hash(atlas.crop(((i%4)*w,(i//4)*h,(i%4+1)*w,(i//4+1)*h)))!=rgba_hash(anchor):raise ValueError('Base look endpoints differ from trusted neutral crop')
 return atlas,region

def load_base_idle(input_root,file,expected_sha,values,columns,neutral):
 from PIL import Image
 if type(columns)is not int or not 1<=columns<=8 or not isinstance(expected_sha,str) or not re.fullmatch('[a-f0-9]{64}',expected_sha):raise ValueError('Exact bound idle descriptor required')
 region=validate_head_region(values);file=within(input_root,file);rows=math.ceil(8/columns)
 if not file.is_file() or not 0<file.stat().st_size<=32*1024*1024 or sha(file)!=expected_sha:raise ValueError('Base idle size/SHA differs')
 with Image.open(file) as image:
  if image.format!='PNG' or image.size!=(region['width']*columns,region['height']*rows) or image.width*image.height*4>96*1024*1024:raise ValueError('Base idle layout exceeds bound')
  image.load();atlas=image.convert('RGBA')
 if atlas.getchannel('A').getextrema()!=(255,255):raise ValueError('Base idle must be opaque')
 anchor=crop_region(neutral,region);w,h=region['width'],region['height']
 for i in (0,7):
  if rgba_hash(atlas.crop((i%columns*w,i//columns*h,i%columns*w+w,i//columns*h+h)))!=rgba_hash(anchor):raise ValueError('Base idle anchors differ from neutral')
 return atlas,region

def reconstruct_idle(atlas,region,columns,index,neutral):
 w,h=region['width'],region['height'];frame=neutral.copy();frame.paste(atlas.crop((index%columns*w,index//columns*h,index%columns*w+w,index//columns*h+h)),(region['x'],region['y']));return frame

def load_base_expression(input_root,file,expected_sha,values,idle_atlas,idle_region,idle_columns,neutral,limits):
 """Trusted v1 reuse still verifies PNG SHA, small ROI and exact original blink row."""
 from PIL import Image
 if not isinstance(expected_sha,str) or not re.fullmatch('[a-f0-9]{64}',expected_sha):raise ValueError('Bound expression SHA required')
 region=validate_head_region(values);x,y,w,h=[region[k]for k in ('x','y','width','height')];head=idle_region
 if x<head['x'] or y<head['y'] or x+w>head['x']+head['width'] or y+h>head['y']+head['height']:raise ValueError('Reused expression must remain inside bound idle region')
 file=within(input_root,file)
 if not file.is_file() or not 0<file.stat().st_size<=32*1024*1024 or sha(file)!=expected_sha:raise ValueError('Base expression size/SHA differs')
 with Image.open(file)as image:
  if image.format!='PNG' or image.size!=(w*4,h*3) or image.width*image.height*4>limits.DECODED_LIMIT:raise ValueError('Reused expression must be original12cellv1')
  image.load();atlas=image.convert('RGBA')
 if atlas.getchannel('A').getextrema()!=(255,255):raise ValueError('Reused expression must be opaque')
 for col,index in enumerate(limits.EXPRESSION_IDLE_FRAMES):
  expected=crop_region(reconstruct_idle(idle_atlas,idle_region,idle_columns,index,neutral),region)
  if rgba_hash(atlas.crop((col*w,0,(col+1)*w,h)))!=rgba_hash(expected):raise ValueError('Reused expression original blink row differs from trusted idle')
 opens={rgba_hash(atlas.crop((0,row*h,w,(row+1)*h)))for row in range(3)}
 if len(opens)!=3:raise ValueError('Reused expression lacks original three distinct states')
 return atlas,region

def pack_expression(out,frames,neutral,region,limits,available):
 from PIL import Image
 if len(frames)!=limits.EXPRESSION_FRAMES or rgba_hash(frames[0])!=rgba_hash(neutral):raise ValueError('Expression needs16bound states and exact original anchor')
 w,h=region['width'],region['height'];count=limits.EXPRESSION_FRAMES;rows=count//4;decoded=w*h*count*4
 if decoded>available:raise NativeDecodedBudgetError('Expression decoded atlas exceeds96MiB remaining budget before allocation: requiredBytes='+str(decoded)+' availableBytes='+str(available))
 if 4*w*rows*h>limits.ATLAS_PIXELS_LIMIT:raise ValueError('Expression atlas pixel limit exceeded')
 atlas=Image.new('RGBA',(w*4,h*rows))
 for i,frame in enumerate(frames):atlas.paste(crop_region(frame,region),(i%4*w,i//4*h))
 file=out/'expression.png';atlas.save(file)
 if file.stat().st_size>limits.PNG_BYTES_LIMIT:raise ValueError('Expression PNG byte limit exceeded')
 return {'id':'expression','file':file.name,'sha256':sha(file),'frame_count':count,'fps':12,'columns':4,'rows':rows,'region':region,'neutral_frame_sha256':rgba_hash(crop_region(neutral,region))},decoded

def reconstruct_head(atlas,region,index,neutral):
 w,h=region['width'],region['height'];frame=neutral.copy();frame.paste(atlas.crop(((index%4)*w,(index//4)*h,(index%4+1)*w,(index//4+1)*h)),(region['x'],region['y']));return frame

def eye_overlay_region(eyes,head,limits):
 box=eyes.getbbox()
 if box is None:raise ValueError('Empty native eye mask')
 x0,y0=box[0]//2*2,box[1]//2*2;x1,y1=(box[2]+1)//2*2,(box[3]+1)//2*2
 region=dict(x=x0,y=y0,width=x1-x0,height=y1-y0);w,h=region['width'],region['height']
 if w>limits.LOOK_CAMERA_MAX_WIDTH or h>limits.LOOK_CAMERA_MAX_HEIGHT or w*h>limits.LOOK_CAMERA_MAX_AREA or w*h*16*4>limits.LOOK_CAMERA_MAX_DECODED:raise ValueError('Native eye overlay exceeds small4MiB budget; prepare a less close source photo')
 if x0<head['x'] or y0<head['y'] or x1>head['x']+head['width'] or y1>head['y']+head['height'] or h>head['height']*.5 or w*h>head['width']*head['height']*.4:raise ValueError('Native eye overlay must remain small and inside the bound head patches')
 return region

def select_neutral_anchor(source,neural,mode='neural'):
 if source.size!=neural.size:raise ValueError('Native anchor dimensions differ')
 if mode not in ('source','neural'):raise ValueError('Unknown native anchor')
 return neural if mode=='neural' else source

def changed_region(neutral,frames):
 import numpy as np
 base=np.asarray(neutral.convert('RGBA'));changed=np.zeros(base.shape[:2],dtype=bool)
 for frame in frames:
  if frame.size!=neutral.size:raise ValueError('Native frame dimensions differ')
  changed|=np.any(np.asarray(frame.convert('RGBA'))!=base,axis=2)
 ys,xs=np.nonzero(changed)
 if not len(xs):raise ValueError('Native clip has no actual changed pixels')
 # Even bounds avoid row/pixel ambiguity in downstream native pipelines.
 x0=int(xs.min())//2*2;y0=int(ys.min())//2*2
 x1=min(neutral.width,(int(xs.max())+2)//2*2);y1=min(neutral.height,(int(ys.max())+2)//2*2)
 return dict(x=x0,y=y0,width=x1-x0,height=y1-y0)

def crop_region(image,region):
 x,y,w,h=(region[k] for k in ('x','y','width','height'))
 return image.crop((x,y,x+w,y+h)).convert('RGBA')

class NativeDecodedBudgetError(ValueError):
 pass

def atlas_layout(name,count,width,height,limits):
 if type(count) is not int or not 1<=count<=240 or min(width,height)<1:raise ValueError('Invalid native atlas layout inputs')
 fixed={('speaking',49):(7,7),('look-control',16):(4,4),('look-camera',16):(4,4)}.get((name,count))
 grids=[fixed] if fixed else [(columns,math.ceil(count/columns))for columns in range(1,count+1)]
 candidates=[]
 for columns,rows in grids:
  aw,ah=columns*width,rows*height
  if max(aw,ah)<=16384 and aw*ah<=limits.ATLAS_PIXELS_LIMIT:candidates.append((columns*rows-count,max(aw,ah),abs(aw-ah),-columns,columns,rows))
 if not candidates:raise ValueError('Native atlas pixel bound exceeded')
 # Prefer lossless exact-cell layouts. Prime17-action frames previously occupied
 # twenty large cells; no neural pixels, frame counts or authored timing change.
 *_,columns,rows=min(candidates)
 return columns,rows

def full_decoded_plan(renderer,eyes,mouth,limits,with_look_control,with_look_camera,reserve_bytes=0):
 import numpy as np
 if type(reserve_bytes)is not int or reserve_bytes not in (0,1280*720*4):raise ValueError('Invalid fixed layered decode reserve')
 mask=np.asarray(renderer.mask_orig)
 if mask.ndim==3 and mask.shape[2]in(1,3):
  if mask.shape[2]==3 and (not np.array_equal(mask[:,:,0],mask[:,:,1]) or not np.array_equal(mask[:,:,0],mask[:,:,2])):raise ValueError('Native pasteback support must be grayscale')
  mask=mask[:,:,0]
 if mask.ndim!=2 or mask.shape!=renderer.original.shape[:2] or not np.all(np.isfinite(mask)):raise ValueError('Invalid native pasteback support')
 ys,xs=np.nonzero(mask>0)
 if not len(xs):raise ValueError('Empty native pasteback support')
 sx,sy,cw,ch=renderer.geometry['outputViewport']
 # All generated head changes stay within the one immutable pasteback mask.
 # Four native pixels cover the bicubic viewport kernel and even-bound rounding.
 x0=max(0,int(math.floor((int(xs.min())-sx)*1280/cw))-4)//2*2
 y0=max(0,int(math.floor((int(ys.min())-sy)*720/ch))-4)//2*2
 x1=min(1280,(int(math.ceil((int(xs.max())+1-sx)*1280/cw))+5)//2*2)
 y1=min(720,(int(math.ceil((int(ys.max())+1-sy)*720/ch))+5)//2*2)
 head={'x':x0,'y':y0,'width':x1-x0,'height':y1-y0}
 if head['width']<1 or head['height']<1:raise ValueError('Native pasteback is outside viewport')
 def region_for(mask):
  box=mask.getbbox()
  if box is None:raise ValueError('Empty native local mask')
  return {'width':min(1280,(box[2]+1)//2*2)-box[0]//2*2,'height':min(720,(box[3]+1)//2*2)-box[1]//2*2}
 specs=[('idle',limits.IDLE_FRAMES,head),('nod',limits.ACTION_FRAMES,head),('look-left',limits.ACTION_FRAMES,head),('look-right',limits.ACTION_FRAMES,head),('speaking',limits.SPEAKING_FRAMES,region_for(mouth))]
 if with_look_control:specs.append(('look-control',limits.LOOK_CONTROL_FRAMES,head))
 if with_look_camera:specs.append(('look-camera',16,eye_overlay_region(eyes,head,limits)))
 source_bytes=renderer.source.width*renderer.source.height*4;total=source_bytes+1280*720*4+reserve_bytes;clips=[]
 for name,count,region in specs:
  columns,rows=atlas_layout(name,count,region['width'],region['height'],limits);decoded=columns*rows*region['width']*region['height']*4;total+=decoded;clips.append({'id':name,'frameCount':count,'columns':columns,'rows':rows,'regionUpperBound':region,'decodedUpperBoundBytes':decoded})
 return {'method':'immutable-pasteback-support-upper-bound-v1','beforeFirstNeuralFrame':True,'sourceBytes':source_bytes,'neutralBytes':1280*720*4,'reservedLayerBytes':reserve_bytes,'clips':clips,'requiredUpperBoundBytes':total,'limitBytes':limits.DECODED_LIMIT,'fits':total<=limits.DECODED_LIMIT}

def pack_clip(out,name,frames,fps,neutral,limits,*,region_override=None,remaining_decoded=None):
 from PIL import Image
 if rgba_hash(frames[0])!=rgba_hash(neutral) or rgba_hash(frames[-1])!=rgba_hash(neutral):raise ValueError('Native clip endpoints must be exact neutral')
 if region_override is not None and (name!='look-camera' or len(frames)!=16 or fps!=12):raise ValueError('Fixed eye overlay region is only for look-camera16@12')
 region=changed_region(neutral,frames) if region_override is None else validate_head_region([region_override[k]for k in ('x','y','width','height')]);anchor=crop_region(neutral,region);count=len(frames)
 if name=='look-camera' and (region['width']>limits.LOOK_CAMERA_MAX_WIDTH or region['height']>limits.LOOK_CAMERA_MAX_HEIGHT or region['width']*region['height']>limits.LOOK_CAMERA_MAX_AREA or region['width']*region['height']*16*4>limits.LOOK_CAMERA_MAX_DECODED):raise ValueError('Look-camera atlas exceeds4MiB eye budget')
 columns,rows=atlas_layout(name,count,region['width'],region['height'],limits)
 aw,ah=columns*region['width'],rows*region['height'];decoded=aw*ah*4
 if max(aw,ah)>16384 or aw*ah>limits.ATLAS_PIXELS_LIMIT:raise ValueError('Native atlas pixel bound exceeded')
 if remaining_decoded is not None and (type(remaining_decoded)is not int or decoded>remaining_decoded):raise NativeDecodedBudgetError('Native decoded atlas budget exceeds96MiB: clip='+name+' requiredBytes='+str(decoded)+' availableBytes='+str(remaining_decoded)+' limitBytes='+str(limits.DECODED_LIMIT))
 atlas=Image.new('RGBA',(aw,ah))
 for i in range(columns*rows):atlas.paste(crop_region(frames[i],region) if i<count else anchor,((i%columns)*region['width'],(i//columns)*region['height']))
 digest=rgba_hash(anchor)
 for i in [0,*range(count-1,columns*rows)]:
  x=(i%columns)*region['width'];y=(i//columns)*region['height']
  if rgba_hash(atlas.crop((x,y,x+region['width'],y+region['height'])))!=digest:raise ValueError('Native endpoint/padding crop differs')
 file=out/(name+'.png');atlas.save(file)
 if file.stat().st_size>limits.PNG_BYTES_LIMIT:raise ValueError('Native encoded PNG byte bound exceeded')
 return {'id':name,'file':file.name,'sha256':sha(file),'frame_count':count,'fps':fps,'columns':columns,'rows':rows,'region':region,'neutral_frame_sha256':digest},decoded

def local_masks(renderer):
 from PIL import Image,ImageDraw,ImageFilter
 sx,sy,cw,ch=renderer.geometry['outputViewport']
 def point(index):
  x,y=renderer.points[index];return ((x-sx)*1280/cw,(y-sy)*720/ch)
 eyes=Image.new('L',(1280,720));draw=ImageDraw.Draw(eyes);boxes=[]
 for a,b,t,d in ((33,133,159,145),(263,362,386,374)):
  left,right,top,bottom=map(point,(a,b,t,d));w=math.dist(left,right);cx=(left[0]+right[0])/2;cy=(top[1]+bottom[1])/2
  box=(max(0,int(cx-w*.78)),max(0,int(cy-w*.33)),min(1280,int(cx+w*.78)+1),min(720,int(cy+w*.33)+1))
  if box[2]-box[0]<12 or box[3]-box[1]<8:raise ValueError('Native eye ROI too small')
  draw.ellipse(box,fill=255);boxes.append(list(box))
 eyes=eyes.filter(ImageFilter.GaussianBlur(1.6))
 l,r,u,d=map(point,(61,291,13,14));w=math.dist(l,r);cx=(l[0]+r[0])/2;cy=(u[1]+d[1])/2
 box=(max(0,int(cx-w*.90)),max(0,int(cy-w*.36)),min(1280,int(cx+w*.90)+1),min(720,int(cy+w*.76)+1))
 if box[2]-box[0]<20 or box[3]-box[1]<12:raise ValueError('Native mouth ROI too small')
 mouth=Image.new('L',(1280,720));ImageDraw.Draw(mouth).ellipse(box,fill=255);mouth=mouth.filter(ImageFilter.GaussianBlur(2.))
 return eyes,mouth,{'eyeRegions':boxes,'mouthLowerFaceRegion':list(box),'eyeFeatherSigma':1.6,'mouthFeatherSigma':2.}

def composite_local(neural,neutral,mask):
 from PIL import Image
 import numpy as np
 result=Image.composite(neural,neutral,mask).convert('RGBA')
 a,b,w=np.asarray(result),np.asarray(neutral),np.asarray(mask)
 if np.any(a[w==0]!=b[w==0]):raise ValueError('Local neural patch changed outside mask')
 return result

def contact(out,items):
 from PIL import Image,ImageDraw
 cols=3;rows=math.ceil(len(items)/cols);sheet=Image.new('RGB',(cols*640,rows*386),'#171919');draw=ImageDraw.Draw(sheet)
 for i,(label,frame) in enumerate(items):
  x=(i%cols)*640;y=(i//cols)*386;draw.text((x+8,y+6),label,fill='white');sheet.paste(frame.convert('RGB').resize((640,360),Image.Resampling.LANCZOS),(x,y+26))
 sheet.save(out/'proof-contact.png')

def main():
 ap=argparse.ArgumentParser(description=__doc__)
 for key in ('core-root','source-root','source-receipt','models-root','models-receipt','input-root','image','landmarks','output-root','output'):ap.add_argument('--'+key,type=Path,required=True)
 ap.add_argument('--source-id',required=True);ap.add_argument('--source-sha256',required=True);ap.add_argument('--device',choices=('cpu','cuda','directml'),required=True);ap.add_argument('--engine',choices=('torch','onnx'),default='torch');ap.add_argument('--device-id',default='auto')
 ap.add_argument('--decoded-reserve-bytes',type=int,choices=(0,1280*720*4),default=0)
 ap.add_argument('--threads',type=int,default=4);ap.add_argument('--phase',choices=('proof','calibrate','blink-calibrate','look-control-proof','look-control','look-camera','speaking','expression','profile','generate'),default='generate');ap.add_argument('--neutral-anchor',choices=('source','neural'),default='neural')
 ap.add_argument('--with-look-control',action='store_true');ap.add_argument('--with-look-camera',action='store_true');ap.add_argument('--base-look-control',type=Path);ap.add_argument('--base-look-sha256');ap.add_argument('--base-look-region',nargs=4,type=int);ap.add_argument('--base-neutral',type=Path);ap.add_argument('--base-neutral-rgba-sha256')
 ap.add_argument('--expression-profile-level',type=int,choices=(1,2,3));ap.add_argument('--base-bundle-sha256');ap.add_argument('--base-neutral-sha256')
 ap.add_argument('--base-expression',type=Path);ap.add_argument('--base-expression-sha256');ap.add_argument('--base-expression-region',nargs=4,type=int)
 ap.add_argument('--base-idle',type=Path);ap.add_argument('--base-idle-sha256');ap.add_argument('--base-idle-region',nargs=4,type=int);ap.add_argument('--base-idle-columns',type=int);ap.add_argument('--available-decoded-bytes',type=int)
 args=ap.parse_args();out=None;e=None;started=time.perf_counter()
 try:
  limits=load_math()
  speech_template=load_speech_template(limits) if args.phase in ('speaking','generate','profile') else None
  validate_source_binding(args.source_id,args.source_sha256)
  profile_phase=args.phase=='profile';profile_inputs=(args.expression_profile_level is not None,args.base_bundle_sha256 is not None,args.base_neutral_sha256 is not None)
  if profile_phase!=all(profile_inputs)or not profile_phase and any(profile_inputs):raise ValueError('Profile phase requires exactly level and two trusted parent hashes')
  profile_meta=None;profile_bias=0.
  if profile_phase:
   if any(not isinstance(v,str)or not re.fullmatch('[a-f0-9]{64}',v)for v in (args.base_bundle_sha256,args.base_neutral_sha256)):raise ValueError('Profile parent SHA format differs')
   if not args.with_look_control or not args.with_look_camera or args.neutral_anchor!='neural':raise ValueError('Profile requires full7clip and neural biased neutral')
   profile_bias=limits.expression_profile_bias(args.expression_profile_level);profile_meta={'version':limits.EXPRESSION_PROFILE_VERSION,'level':args.expression_profile_level,'base_bundle_sha256':args.base_bundle_sha256,'base_neutral_sha256':args.base_neutral_sha256}

  if not 1<=args.threads<=16:raise ValueError('Invalid native thread count')
  look_phase=args.phase in ('look-control','look-control-proof');speaking_phase=args.phase=='speaking';camera_phase=args.phase=='look-camera';expression_phase=args.phase=='expression';addon_phase=look_phase or speaking_phase or camera_phase or expression_phase
  if args.with_look_camera and (args.phase not in ('generate','profile') or not args.with_look_control):raise ValueError('with-look-camera requires full generation with-look-control')
  look_inputs=(args.base_look_control is not None,args.base_look_sha256 is not None,args.base_look_region is not None)
  if camera_phase!=all(look_inputs) or not camera_phase and any(look_inputs):raise ValueError('Look-camera phase requires exactly bound base look PNG, SHA and region')
  if args.with_look_control and args.phase not in ('generate','profile'):raise ValueError('with-look-control is only for full generation')
  if addon_phase!=(args.base_neutral is not None and args.base_neutral_rgba_sha256 is not None) or not addon_phase and (args.base_neutral is not None or args.base_neutral_rgba_sha256 is not None):raise ValueError('Native addon phase requires exactly the bound base neutral inputs')
  bound_neutral=load_base_neutral(args.input_root,args.base_neutral,args.base_neutral_rgba_sha256) if addon_phase else None
  base_look_atlas,base_look_region=load_base_look(args.input_root,args.base_look_control,args.base_look_sha256,args.base_look_region,bound_neutral) if camera_phase else (None,None)
  idle_inputs=(args.base_idle is not None,args.base_idle_sha256 is not None,args.base_idle_region is not None,args.base_idle_columns is not None,args.available_decoded_bytes is not None)
  if expression_phase!=all(idle_inputs) or not expression_phase and any(idle_inputs):raise ValueError('Expression phase requires exactly bound idle and remaining budget')
  if expression_phase:
   if type(args.available_decoded_bytes)is not int or not 0<args.available_decoded_bytes<=limits.DECODED_LIMIT:raise ValueError('Invalid expression remaining decoded budget')
   base_idle_atlas,base_idle_region=load_base_idle(args.input_root,args.base_idle,args.base_idle_sha256,args.base_idle_region,args.base_idle_columns,bound_neutral)
  expression_inputs=(args.base_expression is not None,args.base_expression_sha256 is not None,args.base_expression_region is not None)
  if any(expression_inputs) and (not expression_phase or not all(expression_inputs)):raise ValueError('Expression reuse requires all three bound inputs in expression phase')
  base_expression_atlas=None;expression_region=base_idle_region if expression_phase else None
  if expression_phase and all(expression_inputs):base_expression_atlas,expression_region=load_base_expression(args.input_root,args.base_expression,args.base_expression_sha256,args.base_expression_region,base_idle_atlas,base_idle_region,args.base_idle_columns,bound_neutral,limits)
  if expression_phase and expression_region['width']*expression_region['height']*limits.EXPRESSION_FRAMES*4>args.available_decoded_bytes:raise NativeDecodedBudgetError('Expression decoded atlas exceeds96MiB remaining budget before inference')
  core=normal(args.core_root)
  for name,digest in CORE_PINS.items():
   if sha(normal(core/name))!=digest:raise ValueError('Verified runtime core changed: '+name)
  image,landmarks=within(args.input_root,args.image),within(args.input_root,args.landmarks)
  if image.stat().st_size>20*1024*1024 or landmarks.stat().st_size>512*1024:raise ValueError('Native input byte bound exceeded')
  if sha(image)!=args.source_sha256:raise ValueError('Native source SHA differs')
  out=within(args.output_root,args.output)
  if out.exists():raise ValueError('Fresh native output directory required')
  out.mkdir(parents=True,exist_ok=False)
  e={'schemaVersion':1,'status':'running','phase':args.phase,'recipeVersion':limits.RECIPE_VERSION,'pid':os.getpid(),'sourceId':args.source_id,'sourceSha256':args.source_sha256,'startedUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'neutralAnchor':args.neutral_anchor,'actions':{'GUIOpened':False,'cameraOpened':False,'microphoneOpened':False,'networkUsed':False,'runtimeModified':False,'baseBankUsed':False},'corePins':CORE_PINS,'frames':[],'qualityAcceptance':'PENDING human review; model appearance/teeth are not guaranteed by format checks'}
  write_json(out/'evidence.json',e)
  # Deny sockets before model/source imports. No child processes or download helpers exist here.
  def audit(event,values):
   if event=='socket.connect':raise RuntimeError('Native worker refuses network connections')
  sys.addaudithook(audit)
  sys.path.insert(0,str(core));from render_core import HumanRenderer
  from PIL import Image
  emit('progress',stage='initializing',message='正在準備原生720p照片特徵…',progress=0.)
  class NativeRenderer(HumanRenderer):
   def initialize_lips(self):
    self.lip_baseline=float(self.ratios['lipGapRatio'])
    with self.torch.inference_mode():
     ratio=self.torch.tensor([[self.lip_baseline,self.lip_baseline]],dtype=self.torch.float32,device=self.wrapper.device)
     self.neutral_lip_delta=self.wrapper.retarget_lip(self.source_kp,ratio)
   def native_from_full(self,full):
    sx,sy,cw,ch=self.geometry['outputViewport']
    if tuple(full.shape[:2])==(720,1280) and [sx,sy,cw,ch]==[0,0,1280,720]:return Image.fromarray(full).convert('RGBA')
    return Image.fromarray(full).transform((1280,720),Image.Transform.EXTENT,(sx,sy,sx+cw,sy+ch),resample=Image.Resampling.BICUBIC).convert('RGBA')
   def native(self,p,lip_target=None,*,profile_bias=0.):
    if any(p.get(k,0)!=0 for k in ('wink','eyebrow')):raise ValueError('Native expression control forbidden')
    torch,info=self.torch,self.info;before=time.perf_counter()
    with torch.inference_mode():
     rotation=self.rotation(info['pitch']+p.get('pitchDegrees',0),info['yaw']+p.get('yawDegrees',0),info['roll']+p.get('rollDegrees',0))
     if lip_expression_values(p) is not None and lip_target is not None:raise ValueError('Lip motion cannot use a scalar retarget')
     delta=apply_profile_expression(apply_smile_expression(apply_lip_expression(apply_lip_shape(info['exp'].clone(),p),p),p),p,profile_bias,lip_target);gx,gy=p.get('eyeballX',0),p.get('eyeballY',0)
     if abs(gx)>14 or gy!=0:raise ValueError('Native gaze control exceeds bound')
     delta[0,11,0]+=gx*(.0007 if gx>0 else .001);delta[0,15,0]+=gx*(.001 if gx>0 else .0007)
     driven=info['scale'][...,None]*(info['kp']@rotation+delta)+info['t'][:,None,:]
     closure=float(p.get('eyeClosure',0))
     if not 0<=closure<=1:raise ValueError('Native eye closure exceeds bound')
     if closure>0:
      left,right=self.ratios['eyeRatios'];target=self.ratios['targetOpenEyeRatio']*(1-closure)
      ratio=torch.tensor([[left,right,target]],dtype=torch.float32,device=self.wrapper.device);driven=driven+self.wrapper.retarget_eye(self.source_kp,ratio)
     if lip_target is not None:
      validate_lip_target(p,self.lip_baseline,lip_target,limits.photo_lip_peak(self.lip_baseline),args.phase=='calibrate')
      ratio=torch.tensor([[self.lip_baseline,lip_target]],dtype=torch.float32,device=self.wrapper.device)
      driven=driven+self.wrapper.retarget_lip(self.source_kp,ratio)-self.neutral_lip_delta
     driven=self.wrapper.stitching(self.source_kp,driven)
     raw=self.wrapper.parse_output(self.wrapper.warp_decode(self.feature,self.source_kp,driven)['out'])[0]
    if self.device=='cuda':torch.cuda.synchronize()
    if raw.shape!=(512,512,3) or float(raw.mean())<3:raise ValueError('Invalid native raw512 result')
    full=self.paste_back(raw,self.inverse,self.original,self.mask_orig);output=self.native_from_full(full);self.render_calls+=1
    return output,Image.fromarray(raw),{'renderSeconds':time.perf_counter()-before,'rawNeuralSize':[512,512],'nativeFromOriginalPasteBack':True,'resized320Used':False,'lipTargetRatio':lip_target,'profileBias':profile_bias}
  with contextlib.redirect_stdout(sys.stderr):
   if args.engine=='onnx':
    light_root=normal(MODULE_ROOT.parent/'light-motion')
    if sha(normal(light_root/'light_renderer.py'))!=LIGHT_RENDERER_SHA256:raise ValueError('Fixed light renderer SHA differs')
    sys.path.insert(0,str(light_root));from light_renderer import LightRenderer
    if args.device_id!='auto' and (not args.device_id.isdigit() or not 0<=int(args.device_id)<=15):raise ValueError('Invalid bounded light device index')
    renderer=LightRenderer(normal(args.source_root),normal(args.source_receipt),normal(args.models_root),normal(args.models_receipt),image,landmarks,args.source_sha256,args.device,args.threads,device_id=None if args.device_id=='auto' else int(args.device_id),core_root=core)
   else:
    if args.device=='directml':raise ValueError('DirectML requires the lightweight engine')
    renderer=NativeRenderer(normal(args.source_root),normal(args.source_receipt),normal(args.models_root),normal(args.models_receipt),image,landmarks,args.source_sha256,args.device,args.threads)
   renderer.initialize_lips()
  if args.engine=='onnx':emit('progress',stage='light-device',message='輕量製作使用 '+str(getattr(renderer,'device_label',renderer.device))+('。'+renderer.fallback_reason if getattr(renderer,'fallback_reason',None) else ''),progress=.01)
  original=renderer.native_from_full(renderer.original)
  eyes,mouth,regions=local_masks(renderer)
  if args.phase in ('generate','profile'):
   plan=full_decoded_plan(renderer,eyes,mouth,limits,args.with_look_control,args.with_look_camera,args.decoded_reserve_bytes);e['decodedBudgetPlan']=plan;write_json(out/'evidence.json',e)
   if not plan['fits']:raise NativeDecodedBudgetError('Native complete decoded budget exceeds96MiB before rendering: requiredUpperBoundBytes='+str(plan['requiredUpperBoundBytes'])+' limitBytes='+str(plan['limitBytes'])+' reservedLayerBytes='+str(plan['reservedLayerBytes']))
   emit('progress',stage='budget-checked',message='完整動作與分層資料容量已檢查，開始製作人物…',progress=.015)
  if addon_phase:
   neutral=bound_neutral;neural_neutral=bound_neutral;e['baseNeutral']={'pngSha256':sha(args.base_neutral),'rgbaSha256':rgba_hash(neutral),'preservedOriginalBytes':True};e['neutralAnchor']='trusted-base-neutral'
  else:
   with contextlib.redirect_stdout(sys.stderr):neural_neutral,neutral_raw,details=renderer.native(limits.zero(),profile_bias=profile_bias)
   neutral=select_neutral_anchor(original,neural_neutral,args.neutral_anchor)
   original.save(out/'source-anchor-1280.png');neural_neutral.save(out/'neural-neutral-1280.png');neutral_raw.save(out/'neutral-raw512.png');neutral.save(out/'neutral.png')
  eyes.save(out/'eye-mask.png');mouth.save(out/'mouth-mask.png')
  e.update(maskRegions=regions,fullNeutralRgbaSha256=rgba_hash(neutral),sourceAnchorRgbaSha256=rgba_hash(original),neuralNeutralRgbaSha256=rgba_hash(neural_neutral),sourceCanonicalSize=list(renderer.source.size),nativePipeline='raw512 -> original-size paste_back -> original viewport1280x720; no320 intermediate',mouthPolicy={'sourceLipRatio':renderer.lip_baseline,'peakTargetRatio':limits.photo_lip_peak(renderer.lip_baseline),'cap':limits.PHOTO_PEAK_CAP,'delta':limits.PHOTO_PEAK_DELTA,'noAutomaticHeadEyeBlink':True,'manualTeethTextureOrPainting':False,'neuralAppearanceRequiresReview':True})
  if profile_meta is not None:e['expressionProfile']={**profile_meta,'bias':profile_bias,'singleJointLatentPass':True,'neutralHeadSpeechGazeSameBias':True,'idleExpressionAtlasIncluded':False,'neutralRender':details}
  if speech_template is not None:e['mouthPolicy']={'sourceLipRatio':renderer.lip_baseline,'version':limits.SPEAKING_VERSION,'templateSha256':SPEECH_TEMPLATE_SHA256,'control':'source-relative18D-lip-only-expression','lipIndices':list(limits.SPEECH_LIP_INDICES),'maxRawTemplateDelta':limits.SPEECH_DELTA_BOUND,'gain':limits.SPEECH_GAIN,'driverPrefixSeconds':[0,64*1001/24000],'phraseWindows':speech_template['phrase_windows'],'neutralFrames':speech_template['neutral_frames'],'personSpecificTuning':False,'driverPoseEyesAppearanceTransferred':False,'pouting':0,'pursing':0,'grin':0,'audioSynchronized':False,'manualTeethTextureOrPainting':False,'neuralAppearanceRequiresReview':True}
  def render(p,kind,lip_target=None):
   if lip_target is not None:validate_lip_target(p,renderer.lip_baseline,lip_target,limits.photo_lip_peak(renderer.lip_baseline),args.phase=='calibrate')
   with contextlib.redirect_stdout(sys.stderr):frame,raw,diag=renderer.native(p,lip_target,profile_bias=profile_bias)
   if kind=='eye':frame=composite_local(frame,neutral,eyes)
   elif kind=='mouth':frame=composite_local(frame,neutral,mouth)
   e['frames'].append(dict(kind=kind,control=p,**diag));return frame,raw
  if look_phase:
   indices=(3,12,5) if args.phase=='look-control-proof' else range(1,15);frames=[neutral];items=[('BASE neutral; unchanged',neutral)];controls=[]
   for i,index in enumerate(indices):
    p=limits.look_control_controls(index);frame,raw=render(p,'head');frames.append(frame);controls.append({'frame':index,'x':limits.LOOK_CONTROL_POINTS[index][0],'y':limits.LOOK_CONTROL_POINTS[index][1],'control':p});label='look-'+str(index).zfill(2);frame.save(out/(label+'-native720.png'));raw.save(out/(label+'-raw512.png'));items.append((label+' x/y '+str(limits.LOOK_CONTROL_POINTS[index]),frame))
    emit('progress',stage='look-control',message='正在製作可保持的原生抬低頭與左右姿態…',progress=.05+.85*(i+1)/len(indices),frame=index,total=len(indices),completed=i+1)
   contact(out,items);e['lookControl']={'version':limits.LOOK_CONTROL_VERSION,'grid':limits.look_control_grid(),'controls':controls,'headPitchOnlyVertical':True,'independentVerticalEyeGaze':False,'speakingAndBlinkDisabledWhileAiming':True,'neutralGeneratedAgain':False,'baseNeutralRgbaSha256':rgba_hash(neutral),'allSourceFramesNative1280x720':True}
   if args.phase=='look-control':
    frames.append(neutral);clip,decoded=pack_clip(out,'look-control',frames,limits.LOOK_CONTROL_FPS,neutral,limits)
    if decoded+1280*720*4>limits.DECODED_LIMIT:raise ValueError('Look-control standalone decoded budget exceeded')
    from neutral_math import SOURCE_REVISION
    addon={'schema_version':'1.0.0','kind':'belka-look-control-addon','source':{'source_id':args.source_id,'source_sha256':args.source_sha256,'canonical':{'width':renderer.source.width,'height':renderer.source.height}},'frame':{'width':1280,'height':720},'neutral_frame_sha256':rgba_hash(neutral),'preparation':{'engine':'LivePortrait','source_revision':SOURCE_REVISION,'model_manifest_sha256':renderer.model_manifest_sha256,'recipe_version':limits.RECIPE_VERSION,'look_control_version':limits.LOOK_CONTROL_VERSION},'clip':clip,'look_control':limits.look_control_grid()}
    write_json(out/'look-control.json',addon)
    with zipfile.ZipFile(out/'motion.zip','x',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as archive:
     for name in ('look-control.json','look-control.png'):archive.write(out/name,name)
    if (out/'motion.zip').stat().st_size>32*1024*1024:raise ValueError('Look-control ZIP byte bound exceeded')
    with zipfile.ZipFile(out/'motion.zip') as archive:
     if len(archive.namelist())!=2 or set(archive.namelist())!={'look-control.json','look-control.png'} or archive.testzip() is not None:raise ValueError('Look-control ZIP contents invalid')
    e.update(status='look-control-generated-awaiting-visual-review',clip=clip,addonDecodedAtlasBytes=decoded,package={'path':str(out/'motion.zip'),'bytes':(out/'motion.zip').stat().st_size,'sha256':sha(out/'motion.zip'),'members':['look-control.json','look-control.png']},neutralEndpointsAndPaddingVerified=True)
   else:e['status']='look-control-three-pose-proof-awaiting-visual-review'
  elif camera_phase:
   region=eye_overlay_region(eyes,base_look_region,limits);frames=[neutral];curve=[limits.look_camera_controls(0)]
   for index in range(1,15):
    p=limits.look_camera_controls(index);neural,_=render(p,'head');head=reconstruct_head(base_look_atlas,base_look_region,index,neutral);frame=composite_local(neural,head,eyes);frames.append(frame);curve.append(p)
    emit('progress',stage='look-camera',message='正在製作轉頭時保持原照片視線的眼區素材…',progress=.05+.85*index/14,frame=index,total=14,completed=index)
   frames.append(neutral);curve.append(limits.look_camera_controls(15));clip,decoded=pack_clip(out,'look-camera',frames,12,neutral,limits,region_override=region)
   if decoded+base_look_atlas.width*base_look_atlas.height*4+1280*720*4>limits.DECODED_LIMIT:raise ValueError('Look-camera standalone decoded budget exceeded')
   from neutral_math import SOURCE_REVISION
   addon={'schema_version':'1.0.0','kind':'belka-look-camera-addon','source':{'source_id':args.source_id,'source_sha256':args.source_sha256,'canonical':{'width':renderer.source.width,'height':renderer.source.height}},'frame':{'width':1280,'height':720},'neutral_frame_sha256':rgba_hash(neutral),'preparation':{'engine':'LivePortrait','source_revision':SOURCE_REVISION,'model_manifest_sha256':renderer.model_manifest_sha256,'recipe_version':limits.RECIPE_VERSION,'look_gaze_version':limits.LOOK_GAZE_VERSION},'base_look_sha256':args.base_look_sha256,'clip':clip}
   write_json(out/'look-camera.json',addon);write_json(out/'controls.json',{'look-camera':curve})
   with zipfile.ZipFile(out/'motion.zip','x',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as archive:
    for name in ('look-camera.json','look-camera.png'):archive.write(out/name,name)
   if (out/'motion.zip').stat().st_size>32*1024*1024:raise ValueError('Look-camera ZIP byte bound exceeded')
   with zipfile.ZipFile(out/'motion.zip')as archive:
    if len(archive.namelist())!=2 or set(archive.namelist())!={'look-camera.json','look-camera.png'}or archive.testzip() is not None:raise ValueError('Look-camera ZIP contents invalid')
   contact(out,[('camera gaze resource '+str(i),frames[i])for i in (0,3,6,9,12,15)])
   e.update(status='look-camera-generated-awaiting-visual-review',clip=clip,addonDecodedAtlasBytes=decoded,package={'path':str(out/'motion.zip'),'bytes':(out/'motion.zip').stat().st_size,'sha256':sha(out/'motion.zip'),'members':['look-camera.json','look-camera.png']},gaze={'version':limits.LOOK_GAZE_VERSION,'mode':'preserve-source-gaze-eyeX0-eyeY0','calibrated3DCameraGaze':False,'baseLookSha256':args.base_look_sha256,'outsideEyeMaskExactOriginalHeadEveryFrame':True,'neutralGeneratedAgain':False},neutralEndpointsAndPaddingVerified=True)
  elif expression_phase:
   frames=[reconstruct_idle(base_expression_atlas,expression_region,4,index,neutral)for index in range(12)] if base_expression_atlas is not None else [reconstruct_idle(base_idle_atlas,base_idle_region,args.base_idle_columns,index,neutral)for index in limits.EXPRESSION_IDLE_FRAMES]
   controls=[limits.expression_controls(i)for i in range(len(frames))];items=[('original; exact saved anchor',frames[0])];new_calls=limits.EXPRESSION_FRAMES-len(frames);first_new=len(frames)
   for index in range(first_new,limits.EXPRESSION_FRAMES):
    p=limits.expression_controls(index)
    with contextlib.redirect_stdout(sys.stderr):neural,raw,diag=renderer.native(p)
    frame=neutral.copy();frame.paste(crop_region(neural,expression_region),(expression_region['x'],expression_region['y']));frames.append(frame);controls.append(p);e['frames'].append(dict(kind='expression',control=p,**diag))
    if index%4==0:frame.save(out/('expression-level-'+str(index//4)+'-native720.png'));raw.save(out/('expression-level-'+str(index//4)+'-raw512.png'));items.append(('smile scalar '+str(p['smile'])+'; not measured emotion',frame))
    emit('progress',stage='expression',message='正在製作待機表情與各自眨眼…',progress=.05+.85*(index-first_new+1)/new_calls,clip='expression',frame=index,total=new_calls,completed=index-first_new+1)
   clip,decoded=pack_expression(out,frames,neutral,expression_region,limits,args.available_decoded_bytes)
   from neutral_math import SOURCE_REVISION
   addon={'schema_version':'1.0.0','kind':'belka-expression-addon','source':{'source_id':args.source_id,'source_sha256':args.source_sha256,'canonical':{'width':renderer.source.width,'height':renderer.source.height}},'frame':{'width':1280,'height':720},'neutral_frame_sha256':rgba_hash(neutral),'preparation':{'engine':'LivePortrait','source_revision':SOURCE_REVISION,'model_manifest_sha256':renderer.model_manifest_sha256,'recipe_version':limits.RECIPE_VERSION,'expression_version':limits.EXPRESSION_VERSION},'base_idle_sha256':args.base_idle_sha256,'clip':clip}
   write_json(out/'expression.json',addon);write_json(out/'expression-controls.json',controls);contact(out,items)
   with zipfile.ZipFile(out/'motion.zip','x',compression=zipfile.ZIP_DEFLATED,compresslevel=6)as z:
    for name in ('expression.json','expression.png'):z.write(out/name,name)
   if (out/'motion.zip').stat().st_size>32*1024*1024:raise ValueError('Expression ZIP byte bound exceeded')
   e.update(status='expression-generated-awaiting-visual-review',clip=clip,addonDecodedAtlasBytes=decoded,availableDecodedBytes=args.available_decoded_bytes,expression={'version':limits.EXPRESSION_VERSION,'amounts':list(limits.EXPRESSION_AMOUNTS),'closures':list(limits.EXPRESSION_CLOSURES),'sourceRelative':True,'idleOnly':True,'originalBlinkFramesCopied':list(limits.EXPRESSION_IDLE_FRAMES),'baseIdleSha256':args.base_idle_sha256,'neuralCalls':new_calls,'reusedExpressionSha256':args.base_expression_sha256,'reusedExistingCells':first_new,'relaxedEmotionClaimed':False},package={'path':str(out/'motion.zip'),'bytes':(out/'motion.zip').stat().st_size,'sha256':sha(out/'motion.zip'),'members':['expression.json','expression.png']})
  elif speaking_phase:
   frames=[];curve=[]
   for index in range(limits.SPEAKING_FRAMES):
    p=limits.speaking_controls(index,args.source_sha256,renderer.lip_baseline,speech_template)
    frame=neutral.copy() if not any(p['lipExpressionDelta18']) else render(p,'mouth')[0]
    frames.append(frame);curve.append(p)
    emit('progress',stage='speaking',message='正在製作自然開合與閉口間隙的說話素材…',progress=.05+.85*(index+1)/limits.SPEAKING_FRAMES,frame=index,total=limits.SPEAKING_FRAMES,completed=index+1)
   clip,decoded=pack_clip(out,'speaking',frames,limits.SPEAKING_FPS,neutral,limits)
   if (clip['columns'],clip['rows'])!=(7,7) or decoded+1280*720*4>limits.DECODED_LIMIT:raise ValueError('Speaking addon layout or decoded budget exceeded')
   from neutral_math import SOURCE_REVISION
   addon={'schema_version':'1.0.0','kind':'belka-speaking-addon','source':{'source_id':args.source_id,'source_sha256':args.source_sha256,'canonical':{'width':renderer.source.width,'height':renderer.source.height}},'frame':{'width':1280,'height':720},'neutral_frame_sha256':rgba_hash(neutral),'preparation':{'engine':'LivePortrait','source_revision':SOURCE_REVISION,'model_manifest_sha256':renderer.model_manifest_sha256,'recipe_version':limits.RECIPE_VERSION,'speaking_version':limits.SPEAKING_VERSION},'clip':clip}
   write_json(out/'speaking.json',addon);write_json(out/'controls.json',{'speaking':curve})
   with zipfile.ZipFile(out/'motion.zip','x',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as archive:
    for name in ('speaking.json','speaking.png'):archive.write(out/name,name)
   if (out/'motion.zip').stat().st_size>32*1024*1024:raise ValueError('Speaking ZIP byte bound exceeded')
   with zipfile.ZipFile(out/'motion.zip') as archive:
    if len(archive.namelist())!=2 or set(archive.namelist())!={'speaking.json','speaking.png'} or archive.testzip() is not None:raise ValueError('Speaking ZIP contents invalid')
   contact(out,[('speaking frame '+str(i),frames[i])for i in (0,3,6,9,12,15,18,21,24,27,30,33,36,39,42,45,48)])
   e.update(status='speaking-generated-awaiting-visual-review',speakingVersion=limits.SPEAKING_VERSION,clip=clip,addonDecodedAtlasBytes=decoded,package={'path':str(out/'motion.zip'),'bytes':(out/'motion.zip').stat().st_size,'sha256':sha(out/'motion.zip'),'members':['speaking.json','speaking.png']},neutralEndpointsAndPaddingVerified=True,speaking={'version':limits.SPEAKING_VERSION,'neutralGeneratedAgain':False,'baseNeutralRgbaSha256':rgba_hash(neutral),'headEyeSmileAndGrinZero':True,'audioSynchronized':False,'samePublicLipMotionForEveryPhoto':True,'templateSha256':SPEECH_TEMPLATE_SHA256,'driverHeadEyesAppearanceNotTransferred':True})
  elif args.phase=='blink-calibrate':
   # Four bounded eye-only calls; normal authored states, mouth policy and recipe are untouched.
   from PIL import ImageDraw
   closures=(.25,.7,.85,1.);items=[('SOURCE original',original),('NEURAL neutral',neural_neutral)];candidates=[]
   boxes=regions['eyeRegions'];eye_box=(max(0,min(b[0] for b in boxes)-12),max(0,min(b[1] for b in boxes)-12),min(1280,max(b[2] for b in boxes)+12),min(720,max(b[3] for b in boxes)+12))
   for i,closure in enumerate(closures):
    p=limits.zero();p['eyeClosure']=closure;frame,raw=render(p,'eye');name='blink-'+str(round(closure*1000)).zfill(3)+'.png';frame.save(out/name);items.append(('closure '+str(closure),frame))
    candidates.append({'closureInputScalar':closure,'file':name,'pngSha256':sha(out/name),'rgbaSha256':rgba_hash(frame),'outsideEyeMaskPixelsChanged':0})
    emit('progress',stage='blink-calibrating',message='正在比較少量眼皮狀態與短眨眼…',progress=.10+.85*(i+1)/len(closures),total=len(closures),completed=i+1)
   ew,eh=eye_box[2]-eye_box[0],eye_box[3]-eye_box[1];sheet=Image.new('RGB',(ew*len(items),eh+24),'#171919');draw=ImageDraw.Draw(sheet)
   for i,(label,frame) in enumerate(items):draw.text((i*ew+4,4),label,fill='white');sheet.paste(frame.convert('RGB').crop(eye_box),(i*ew,24))
   sheet.save(out/'blink-eye-contact-native.png');contact(out,items)
   e.update(status='blink-calibration-generated-awaiting-sequence-review',blinkCalibration={'debugOnly':True,'normalPhotoPolicyUnchanged':True,'normalRecipeUnchanged':True,'inputScalarIsMeasuredOutputGap':False,'closures':list(closures),'eyeBox':list(eye_box),'eyeContactScale':1,'candidates':candidates,'temporalPolicyProposal':{'closingSeconds':.07,'reopeningSeconds':.18,'independentOfOutputFps':True,'lowFpsMayMissBlink':True,'catchUpOrStretchedClosedTick':False}})
   write_json(out/'blink-calibration.json',e['blinkCalibration'])
  elif args.phase=='calibrate':
   # Debug-only bounded targets. Normal photo policy/recipe remains unchanged.
   from PIL import ImageDraw,ImageFilter
   sx,sy,cw,ch=renderer.geometry['outputViewport']
   def native_point(index):
    x,y=renderer.points[index];return ((x-sx)*1280/cw,(y-sy)*720/ch)
   left,right,upper,lower,chin=map(native_point,(61,291,13,14,152));mw=math.dist(left,right);cx=(left[0]+right[0])/2;cy=(upper[1]+lower[1])/2
   broad_box=(max(0,int(cx-mw*1.25)),max(0,int(cy-mw*.52)),min(1280,int(cx+mw*1.25)+1),min(720,int(max(chin[1]+mw*.12,cy+mw*1.35))+1))
   broad=Image.new('L',(1280,720));ImageDraw.Draw(broad).ellipse(broad_box,fill=255);broad=broad.filter(ImageFilter.GaussianBlur(3.));broad.save(out/'mouth-mask-wide.png')
   masks={'current':mouth,'wide':broad};targets=(.07,.10,.13,.16);candidates=[]
   for i,target in enumerate(targets):
    with contextlib.redirect_stdout(sys.stderr):neural,raw,diag=renderer.native(limits.zero(),target)
    name='target-'+str(round(target*1000)).zfill(3);raw.save(out/(name+'-raw512.png'));neural.save(out/(name+'-unmasked720.png'))
    variants={}
    for mask_name,mask in masks.items():
     frame=composite_local(neural,neutral,mask);file=out/(name+'-'+mask_name+'720.png');frame.save(file);variants[mask_name]={'file':file.name,'pngSha256':sha(file),'rgbaSha256':rgba_hash(frame),'outsideMaskPixelsChanged':0}
    candidates.append({'targetInputRatio':target,'raw512':name+'-raw512.png','unmasked720':name+'-unmasked720.png','variants':variants,**diag})
    emit('progress',stage='calibrating',message='正在比較少量實際嘴型與下唇範圍…',progress=.10+.85*(i+1)/len(targets),total=len(targets),completed=i+1)
   e.update(status='calibration-generated-awaiting-visual-review',calibration={'debugOnly':True,'normalPhotoPolicyUnchanged':True,'inputScalarIsMeasuredOutputGap':False,'targets':list(targets),'wideMaskBox':list(broad_box),'wideMaskFeatherSigma':3.,'candidates':candidates,'sourceMouthPoints':{'left':left,'right':right,'upper':upper,'lower':lower,'chin':chin}})
   write_json(out/'calibration.json',e['calibration'])
  elif args.phase=='proof':
   items=[('SOURCE anchor original1280',original),('NEURAL neutral1280',neural_neutral)];specs=[]
   for name,control,kind in [('subject-left-peak',limits.action_controls('look-left',8),'head'),('subject-right-peak',limits.action_controls('look-right',8),'head'),('nod-peak',limits.action_controls('nod',8),'head'),('eye-closed',limits.idle_controls(1),'eye'),('eye-half-0531',limits.idle_controls(2),'eye'),('small-pose-a',limits.idle_controls(3),'head'),('small-pose-b',limits.idle_controls(4),'head')]:specs.append((name,control,kind,None))
   baseline=renderer.lip_baseline;peak=limits.photo_lip_peak(baseline)
   for name,target in [('mouth-mid',baseline+(peak-baseline)*.5),('mouth-peak',peak)]:specs.append((name,limits.zero(),'mouth',target))
   for i,(name,p,kind,target) in enumerate(specs):
    frame,raw=render(p,kind,target);frame.save(out/(name+'.png'));raw.save(out/(name+'-raw512.png'));items.append((name,frame));e['frames'][-1]['file']=name+'.png'
    emit('progress',stage='proof',message='正在檢查原生方向、眼皮與局部嘴型…',progress=.10+.85*(i+1)/len(specs),frame=i,total=len(specs),completed=i+1)
   contact(out,items);e['status']='proof-generated-awaiting-visual-review'
  else:
   decoded=renderer.source.width*renderer.source.height*4+1280*720*4;clips=[];curves={}
   import numpy as np
   original_pixels=np.asarray(original);source_changes=np.any(np.asarray(neutral)!=original_pixels,axis=2)
   clip_specs=[('idle',limits.IDLE_FRAMES,limits.IDLE_FPS),('nod',limits.ACTION_FRAMES,limits.ACTION_FPS),('look-left',limits.ACTION_FRAMES,limits.ACTION_FPS),('look-right',limits.ACTION_FRAMES,limits.ACTION_FPS),('speaking',limits.SPEAKING_FRAMES,limits.SPEAKING_FPS)]
   if args.with_look_control:clip_specs.append(('look-control',limits.LOOK_CONTROL_FRAMES,limits.LOOK_CONTROL_FPS))
   total=sum(count for _,count,_ in clip_specs)+(16 if args.with_look_camera else 0);completed=0;base_look_frames=None
   for name,count,fps in clip_specs:
    frames=[];curve=[]
    for i in range(count):
     p=limits.look_control_controls(i) if name=='look-control' else limits.idle_controls(i) if name=='idle' else limits.speaking_controls(i,args.source_sha256,renderer.lip_baseline,speech_template) if name=='speaking' else limits.action_controls(name,i)
     if i in (0,count-1) or name=='speaking' and not any(p['lipExpressionDelta18']):frame=neutral.copy()
     else:
      kind='eye' if name=='idle' and i in (1,2,5,6) else 'mouth' if name=='speaking' else 'head'
      frame,_=render(p,kind)
     source_changes|=np.any(np.asarray(frame)!=original_pixels,axis=2)
     frames.append(frame);curve.append(p);completed+=1
     emit('progress',stage='rendering',message='正在製作原生720p局部動態…',progress=.05+.85*completed/total,clip=name,frame=i,total=total,completed=completed)
    clip,clip_decoded=pack_clip(out,name,frames,fps,neutral,limits,remaining_decoded=limits.DECODED_LIMIT-decoded-args.decoded_reserve_bytes);decoded+=clip_decoded
    if decoded>limits.DECODED_LIMIT:raise ValueError('Native complete decoded budget exceeds96MiB')
    clips.append(clip);curves[name]=curve
    if name=='look-control':base_look_frames=frames
   if args.with_look_camera:
    head_clip=next(c for c in clips if c['id']=='look-control');region=eye_overlay_region(eyes,head_clip['region'],limits);camera_frames=[neutral];curve=[limits.look_camera_controls(0)];completed+=2
    for index in range(1,15):
     p=limits.look_camera_controls(index);neural,_=render(p,'head');camera_frames.append(composite_local(neural,base_look_frames[index],eyes));curve.append(p);completed+=1
     emit('progress',stage='look-camera',message='正在製作轉頭時保持原照片視線的眼區素材…',progress=.05+.85*completed/total,frame=index,total=total,completed=completed)
    camera_frames.append(neutral);curve.append(limits.look_camera_controls(15));clip,extra=pack_clip(out,'look-camera',camera_frames,12,neutral,limits,region_override=region,remaining_decoded=limits.DECODED_LIMIT-decoded-args.decoded_reserve_bytes);decoded+=extra
    if decoded>limits.DECODED_LIMIT:raise ValueError('Native complete decoded budget exceeds96MiB')
    clips.append(clip);curves['look-camera']=curve;e['gaze']={'version':limits.LOOK_GAZE_VERSION,'mode':'preserve-source-gaze-eyeX0-eyeY0','calibrated3DCameraGaze':False,'outsideEyeMaskExactOriginalHeadEveryFrame':True}
   shutil.copyfile(image,out/'source.png')
   from neutral_math import SOURCE_REVISION
   manifest={'schema_version':'1.0.0','kind':'belka-motion-bundle','source':{'source_id':args.source_id,'source_sha256':args.source_sha256,'canonical':{'width':renderer.source.width,'height':renderer.source.height}},'frame':{'width':1280,'height':720},'neutral_frame_sha256':rgba_hash(neutral),'composition':{'mode':'native-patches-v1','neutral':{'file':'neutral.png','sha256':sha(out/'neutral.png')},'direction_semantics':'subject-relative'},'preparation':{'engine':'LivePortrait','source_revision':SOURCE_REVISION,'model_manifest_sha256':renderer.model_manifest_sha256,'recipe_version':limits.RECIPE_VERSION,'speaking_version':limits.SPEAKING_VERSION},'clips':clips}
   if profile_meta is not None:manifest['preparation']['expression_profile']=profile_meta
   if args.with_look_control:manifest['preparation']['look_control_version']=limits.LOOK_CONTROL_VERSION;manifest['look_control']=limits.look_control_grid()
   if args.with_look_camera:manifest['preparation']['look_gaze_version']=limits.LOOK_GAZE_VERSION;manifest['look_camera']={'base_look_sha256':sha(out/'look-control.png')}
   write_json(out/'motion.json',manifest);write_json(out/'controls.json',curves)
   names=['motion.json','source.png','neutral.png','idle.png','nod.png','look-left.png','look-right.png','speaking.png']+(['look-control.png'] if args.with_look_control else [])+(['look-camera.png'] if args.with_look_camera else []);pack=out/'motion.zip'
   with zipfile.ZipFile(pack,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
    for name in names:z.write(out/name,name)
   if pack.stat().st_size>32*1024*1024:raise ValueError('Native ZIP encoded byte bound exceeded')
   with zipfile.ZipFile(pack) as z:
    if set(z.namelist())!=set(names) or len(z.namelist())!=len(names) or z.testzip() is not None:raise ValueError('Native ZIP contents invalid')
   ys,xs=np.nonzero(source_changes);source_bbox=[int(xs.min()),int(ys.min()),int(xs.max())+1,int(ys.max())+1] if len(xs) else None
   e['sourcePixelPreservation']={'actualUnionChangedBBox':source_bbox,'changedPixelCount':int(np.count_nonzero(source_changes)),'totalPixelCount':1280*720,'allPixelsOutsideBBoxExactOriginal':True,'meaning':'Measured union across neutral and every generated frame; bounds include source-to-neural reconstruction. Not a semantic background detector.'}
   e.update(status='generated-awaiting-visual-review',decodedRGBABytes=decoded,decodedReservedLayerBytes=args.decoded_reserve_bytes,package={'path':str(pack),'bytes':pack.stat().st_size,'sha256':sha(pack),'members':names},clips=clips,neutralEndpointsAndPaddingVerified=True)
  e.update(totalProcessSeconds=time.perf_counter()-started,finishedUtc=datetime.datetime.now(datetime.timezone.utc).isoformat(),preparation=renderer.provenance(),workerInputs=[{'name':f,'sha256':sha(MODULE_ROOT/f)} for f in ('native_worker.py','native_math.py')]+([{'name':'../light-motion/light_renderer.py','sha256':sha(MODULE_ROOT.parent/'light-motion'/'light_renderer.py')}] if args.engine=='onnx' else []));write_json(out/'evidence.json',e)
  emit('complete',packPath=str(out/'motion.zip') if args.phase in ('generate','profile','look-control','look-camera','speaking','expression') else None,evidencePath=str(out/'evidence.json'),sourceId=args.source_id,sourceSha256=args.source_sha256,manifestPath=str(out/'motion.json') if args.phase in ('generate','profile') else str(out/'look-control.json') if args.phase=='look-control' else str(out/'look-camera.json') if args.phase=='look-camera' else str(out/'speaking.json') if args.phase=='speaking' else str(out/'expression.json') if args.phase=='expression' else None);return 0
 except BaseException as error:
  if out is not None and e is not None:e.update(status='failed',error={'type':type(error).__name__,'message':str(error),'traceback':traceback.format_exc()});write_json(out/'evidence.json',e)
  print(traceback.format_exc(),file=sys.stderr);emit('failed',code=type(error).__name__,message=str(error));return 1
if __name__=='__main__':raise SystemExit(main())
