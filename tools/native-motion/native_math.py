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

def speaking_controls(index,source_sha256,baseline):
 if type(index) is not int or not 0<=index<SPEAKING_FRAMES:raise ValueError('Invalid native speaking frame')
 if len(source_sha256)!=64 or any(c not in '0123456789abcdef' for c in source_sha256):raise ValueError('Invalid native source SHA')
 peak=photo_lip_peak(baseline);t=index/SPEAKING_FPS;rng=random.Random(int(source_sha256[:16],16));opening=0.
 for center,width,gain in ((.38,.34,1.),(.84,.30,.57),(1.24,.36,.85),(1.81,.42,.66),(2.25,.30,.95),(2.73,.38,.64),(3.19,.34,.88),(3.61,.30,.55)):
  center+=rng.uniform(-.045,.045);gain*=rng.uniform(.88,1.);x=(t-center)/(width/2)
  if abs(x)<1:opening=max(opening,gain*.5*(1+math.cos(math.pi*x)))
 p=zero();p.update(frame=index,timeSeconds=t,lipTargetRatio=baseline+(peak-baseline)*opening,mouthOpening=opening,audioSynchronized=False)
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
