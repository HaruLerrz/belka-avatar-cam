"""12FPS recipes with the user-preferred experimental short-B idle blink."""
import math
from neutral_math import smooth,hold
FPS=12
RECIPE_VERSION="lp-neutral-bank-v2b"
CLIP_DURATIONS={"idle":8.,"nod":3.,"look-left":2.5,"look-right":2.5}

def zero():
 return dict(pitchDegrees=0.,yawDegrees=0.,rollDegrees=0.,eyeballX=0.,eyeballY=0.,eyeClosure=0.,smile=0.,wink=0.,eyebrow=0.,
             lipVariation0=0.,lipVariation1=0.,lipVariation2=0.,lipVariation3=0.,lipRetargeting=False)

def clip_controls(clip,index,blink_enabled=True):
 if clip not in CLIP_DURATIONS:raise ValueError("Unknown clip")
 count=round(CLIP_DURATIONS[clip]*FPS)+1
 if type(index) is not int or not 0<=index<count:raise ValueError("Invalid clip frame")
 p=zero();u=index/(count-1);t=index/FPS
 if index not in (0,count-1):
  if clip=="idle":
   envelope=math.sin(math.pi*u)**2
   p.update(yawDegrees=3.*math.sin(2*math.pi*u)*envelope,pitchDegrees=2.5*math.sin(4*math.pi*u)*envelope,
            rollDegrees=.8*math.sin(2*math.pi*u)*envelope,eyeballX=8.*math.sin(2*math.pi*u)*envelope)
  elif clip=="nod":p["pitchDegrees"]=6.*math.sin(math.pi*u)**2
  else:
   gain=hold(t,0.,CLIP_DURATIONS[clip],.4);sign=-1 if clip=="look-left" else 1
   p.update(yawDegrees=sign*3.*gain,eyeballX=sign*14.*gain)
 if clip=="idle" and blink_enabled and index not in (0,count-1):
  p["eyeClosure"]=max(short_blink(t,2.),short_blink(t,62/FPS))
 return p

def short_blink(time,start=2.):
 # close-fast (~70ms), reopen slower (~180ms); total250ms. At12FPS only1 sample is fullyclosed.
 age=time-start
 if age<=0 or age>=.25:return 0.
 if age<.07:return smooth(age/.07)
 if age<=.09:return 1.
 return 1.-smooth((age-.09)/.16)
