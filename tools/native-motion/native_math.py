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

SPEAKING_VERSION='lp-speaking-shapes-v2'
SPEAKING_LIP_CAP,SPEAKING_LIP_DELTA=.08,.04
# Generic vocabulary only, not phonemes or a personal/audio-derived driver.
# Pouting stays zero: the official implicit kp19.x edit laterally shifts mouths.
# Keep pursing/close/open; do not compensate positions or tune to an individual face.
# Each tuple is frame, relative opening, official pouting, pursing, close/open.
SPEAKING_KEYS=((0,0.,0.,0.,0.),(4,.025,0.,0.,0.),(8,.04,0.,8.,0.),(12,0.,0.,4.,-8.),(16,.02,0.,12.,0.),(20,.025,0.,0.,0.),(24,0.,0.,4.,-8.),(29,.04,0.,8.,0.),(34,.025,0.,0.,0.),(38,.02,0.,12.,0.),(43,0.,0.,4.,-8.),(48,0.,0.,0.,0.))

def speaking_lip_peak(baseline):
 if type(baseline) not in (int,float) or not math.isfinite(baseline) or not 0<=baseline<=.08:raise ValueError('Invalid speaking photo baseline')
 return min(SPEAKING_LIP_CAP,baseline+SPEAKING_LIP_DELTA)

def speaking_controls(index,source_sha256,baseline):
 if type(index) is not int or not 0<=index<SPEAKING_FRAMES:raise ValueError('Invalid native speaking frame')
 if len(source_sha256)!=64 or any(c not in '0123456789abcdef' for c in source_sha256):raise ValueError('Invalid native source SHA')
 speaking_lip_peak(baseline)
 left,right=next((a,b) for a,b in zip(SPEAKING_KEYS,SPEAKING_KEYS[1:]) if a[0]<=index<=b[0])
 blend=(1-math.cos(math.pi*(index-left[0])/(right[0]-left[0])))*.5
 opening,pouting,pursing,close_open=(a+(b-a)*blend for a,b in zip(left[1:],right[1:]))
 p=zero();p.update(frame=index,timeSeconds=index/SPEAKING_FPS,lipTargetRatio=min(SPEAKING_LIP_CAP,baseline+opening),lipPouting=pouting,lipPursing=pursing,lipCloseOpen=close_open,mouthOpening=opening/SPEAKING_LIP_DELTA,audioSynchronized=False,speakingVersion=SPEAKING_VERSION)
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
