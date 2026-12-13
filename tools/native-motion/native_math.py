"""Native camera v5 controls; pure math, no runtime/model imports."""
import math,random
RECIPE_VERSION='lp-native-camera-v5'
WIDTH,HEIGHT=1280,720
ACTION_FPS,ACTION_FRAMES=8,17
SPEAKING_FPS,SPEAKING_FRAMES=12,49
IDLE_FRAMES=8
IDLE_FPS=12
DECODED_LIMIT=96*1024*1024
ATLAS_PIXELS_LIMIT=16*1024*1024
PNG_BYTES_LIMIT=32*1024*1024
PHOTO_PEAK_CAP,PHOTO_PEAK_DELTA=.14,.09

def zero():
 return dict(pitchDegrees=0.,yawDegrees=0.,rollDegrees=0.,eyeballX=0.,eyeballY=0.,eyeClosure=0.,smile=0.,wink=0.,eyebrow=0.)

def action_controls(action,index):
 if action not in ('nod','look-left','look-right') or type(index) is not int or not 0<=index<ACTION_FRAMES:raise ValueError('Invalid native action/frame')
 p=zero()
 if index in (0,ACTION_FRAMES-1):return p
 gain=math.sin(math.pi*index/(ACTION_FRAMES-1))**2
 if action=='nod':p['pitchDegrees']=4.*gain
 else:
  sign=-1 if action=='look-left' else 1
  # Subject-relative: retain legacy head yaw; eye sign is the opposite convention.
  p.update(yawDegrees=sign*3.*gain,eyeballX=-sign*14.*gain)
 return p

def idle_controls(index):
 if type(index) is not int or not 0<=index<IDLE_FRAMES:raise ValueError('Invalid native idle state')
 p=zero()
 if index==1:p['eyeClosure']=.85
 elif index==2:p['eyeClosure']=.531
 elif index==3:p.update(yawDegrees=-.4,pitchDegrees=.2)
 elif index==4:p.update(yawDegrees=.35,pitchDegrees=-.15)
 elif index==5:p['eyeClosure']=.25
 elif index==6:p['eyeClosure']=.7
 return p

def photo_lip_peak(source_lip_ratio):
 if not isinstance(source_lip_ratio,(int,float)) or not math.isfinite(source_lip_ratio) or not 0<=source_lip_ratio<=.08:raise ValueError('Invalid closed-mouth photo baseline')
 return min(PHOTO_PEAK_CAP,source_lip_ratio+PHOTO_PEAK_DELTA)

SPEAKING_VERSION='lp-speaking-phrases-v4'
SPEECH_LIP_INDICES=(6,12,14,17,19,20)
SPEECH_DELTA_BOUND=.08
SPEECH_GAIN=.35

def validate_speech_template(value):
 if not isinstance(value,dict) or set(value)!={'schema_version','kind','speaking_version','source','model','sampling','lip_indices','gain','storage','samples','phrase_windows','phrase_intervals','neutral_frames'}:raise ValueError('Invalid lip motion template fields')
 if value['schema_version']!='1.0.0' or value['kind']!='belka-lip-motion-template' or value['speaking_version']!=SPEAKING_VERSION or value['storage']!='rounded-decimal-6':raise ValueError('Invalid lip motion template version')
 if value['source']!={'page':'https://commons.wikimedia.org/wiki/File:Wikimedia.webm','url':'https://upload.wikimedia.org/wikipedia/commons/b/bc/Wikimedia.webm','author':'OJjnr','license':'CC0-1.0','video_sha256':'40f4a0836f734e56580baa01cca5781c2bc1df8c381876ce35eee712471a41b5'}:raise ValueError('Invalid lip motion source provenance')
 if value['model']!={'source_revision':'9b294b3d0536135442ea73cb01e6cb3ca7029dd3','manifest_sha256':'1e50a628c13e041b0f3a849a0f60ea005500ef5986171c09daf7f7e754d87e33','motion_graph_sha256':'4266c188e8cc2d1928f0961f2e79aa31f00ecf6531a57dad6069de507dbd5587'}:raise ValueError('Invalid lip motion model provenance')
 if value['sampling']!={'fps_num':24000,'fps_den':1001,'start_frame':0,'frame_count':65} or value['lip_indices']!=list(SPEECH_LIP_INDICES) or type(value['gain']) not in (int,float) or value['gain']!=SPEECH_GAIN:raise ValueError('Invalid lip motion sampling')
 samples=value['samples']
 if not isinstance(samples,list) or len(samples)!=65 or any(not isinstance(row,list) or len(row)!=18 or any(type(v) not in (int,float) or not math.isfinite(v) or abs(v)>SPEECH_DELTA_BOUND for v in row)for row in samples) or any(samples[0]):raise ValueError('Invalid bounded lip motion samples')
 if value['phrase_windows']!=[[0,13],[13,36],[28,48],[43,64]] or value['phrase_intervals']!=12 or value['neutral_frames']!=[0,12,24,36,48]:raise ValueError('Invalid authored speech phrase windows/anchors')
 return value

def speaking_controls(index,source_sha256,baseline,template):
 if type(index) is not int or not 0<=index<SPEAKING_FRAMES:raise ValueError('Invalid native speaking frame')
 if not isinstance(source_sha256,str) or len(source_sha256)!=64 or any(c not in '0123456789abcdef' for c in source_sha256):raise ValueError('Invalid native source SHA')
 photo_lip_peak(baseline);validate_speech_template(template)
 # Four distinct contiguous public-motion windows. The same controls are used
 # for every photo: source SHA binds ownership, never face-specific tuning.
 phrase=min(3,index//12);local=index-phrase*12
 start,end=template['phrase_windows'][phrase];position=start+(end-start)*local/12.
 fade=min(1.,local/2.,(12-local)/2.);envelope=fade*fade*(3.-2.*fade)
 lo=min(64,int(position));hi=min(64,lo+1);mix=position-lo
 values=[((1-mix)*a+mix*b)*SPEECH_GAIN*envelope for a,b in zip(template['samples'][lo],template['samples'][hi])]
 p=zero();p.update(frame=index,timeSeconds=index/SPEAKING_FPS,lipExpressionDelta18=values,lipPouting=0.,lipPursing=0.,lipCloseOpen=0.,audioSynchronized=False,speakingVersion=SPEAKING_VERSION,templateFrame=position,phrase=phrase,phraseEnvelope=envelope)

 return p

LOOK_CONTROL_VERSION='lp-look-control-v1'
LOOK_CONTROL_FRAMES,LOOK_CONTROL_FPS=16,12
LOOK_CONTROL_X=(-1.,-.5,0.,.5,1.)
LOOK_CONTROL_Y=(-1.,0.,1.)
LOOK_CONTROL_POINTS=((0.,0.),)+tuple((x,y) for y in LOOK_CONTROL_Y for x in LOOK_CONTROL_X if (x,y)!=(0.,0.))+((0.,0.),)

def look_control_controls(index):
 if type(index) is not int or not 0<=index<LOOK_CONTROL_FRAMES:raise ValueError('Invalid look-control resource index')
 x,y=LOOK_CONTROL_POINTS[index];p=zero();p.update(yawDegrees=x*3.,pitchDegrees=y*2.,eyeballX=-x*14.)
 return p

def look_control_grid():
 return {'x':list(LOOK_CONTROL_X),'y':list(LOOK_CONTROL_Y),'frame_indices':[[1,2,3,4,5],[6,7,0,8,9],[10,11,12,13,14]]}

LOOK_GAZE_VERSION='lp-look-camera-v1'
LOOK_CAMERA_MAX_WIDTH,LOOK_CAMERA_MAX_HEIGHT=384,160
LOOK_CAMERA_MAX_AREA=65536
LOOK_CAMERA_MAX_DECODED=4*1024*1024

def look_camera_controls(index):
 p=look_control_controls(index);p['eyeballX']=0.;p['eyeballY']=0.
 return p

# Source-relative official smile controls, deliberately small and idle-only.
EXPRESSION_VERSION='lp-expression-v2'
EXPRESSION_AMOUNTS=(0.,.25,.60,-.30)
EXPRESSION_CLOSURES=(0.,.25,.531,.7)
EXPRESSION_IDLE_FRAMES=(0,5,2,6)
EXPRESSION_FRAMES,EXPRESSION_FPS=16,12
def expression_controls(index):
 if type(index) is not int or not 0<=index<EXPRESSION_FRAMES:raise ValueError('Invalid expression lookup index')
 p=zero();p.update(smile=EXPRESSION_AMOUNTS[index//4],eyeClosure=EXPRESSION_CLOSURES[index%4]);return p


EXPRESSION_PROFILE_VERSION='lp-expression-profile-v1'
def expression_profile_bias(level):
 if type(level)is not int or level not in (1,2,3):raise ValueError('Expression profile level must be1,2or3')
 return EXPRESSION_AMOUNTS[level]
