"""Bounded manual speaking cadence. No microphone, phoneme or audio synchronization."""
from __future__ import annotations
import math,random

FPS=12
FRAME_COUNT=49
RECIPE_VERSION='lp-neutral-speaking-v3'
MAX_LIP_RATIO=.20
PHOTO_PEAK_CAP=.10
PHOTO_PEAK_DELTA=.04
CALM_IDLE_RECIPE_VERSION='lp-calm-idle-v1'
CALM_IDLE_FRAME_COUNT=193
CALM_EYE_CLOSURES=(.25,1.,.55)

def short_blink(age):
 if age<=0 or age>=.25:return 0.
 def smooth(x):return x*x*(3-2*x)
 if age<.07:return smooth(age/.07)
 if age<=.09:return 1.
 return 1-smooth((age-.09)/.16)

def photo_lip_peak(source_lip_ratio):
 if not isinstance(source_lip_ratio,(int,float)) or not math.isfinite(source_lip_ratio) or not 0<=source_lip_ratio<=.08:raise ValueError('Invalid closed-mouth photo baseline')
 return min(PHOTO_PEAK_CAP,source_lip_ratio+PHOTO_PEAK_DELTA)

def controls(index,source_sha256,source_lip_ratio,peak_ratio=None):
 if type(index) is not int or not 0<=index<FRAME_COUNT:raise ValueError('Invalid speaking frame')
 derived_peak=photo_lip_peak(source_lip_ratio)
 if peak_ratio is None:peak_ratio=derived_peak
 if not 0<=source_lip_ratio<=.08 or not source_lip_ratio<peak_ratio<=MAX_LIP_RATIO:raise ValueError('Invalid bounded lip calibration')
 if len(source_sha256)!=64 or any(c not in '0123456789abcdef' for c in source_sha256):raise ValueError('Invalid source SHA')
 t=index/FPS;rng=random.Random(int(source_sha256[:16],16));opening=0.
 # Portrait-specific, deliberately uneven syllable-like pulses; no relation to real audio.
 for center,width,gain in ((.38,.34,1.),(.84,.30,.57),(1.24,.36,.85),(1.81,.42,.66),(2.25,.30,.95),(2.73,.38,.64),(3.19,.34,.88),(3.61,.30,.55)):
  center+=rng.uniform(-.045,.045);gain*=rng.uniform(.88,1.)
  x=(t-center)/(width/2)
  if abs(x)<1:opening=max(opening,gain*.5*(1+math.cos(math.pi*x)))
 blink_start=round((2.+rng.uniform(-.25,.25))*FPS)/FPS
 return {'frame':index,'timeSeconds':t,'lipTargetRatio':source_lip_ratio+(peak_ratio-source_lip_ratio)*opening,
  'mouthOpening':opening,'pitchDegrees':0.,'yawDegrees':0.,'rollDegrees':0.,'eyeballX':0.,'eyeballY':0.,'bodyMotion':0.,
  'eyeClosure':short_blink(t-blink_start),'smile':0.,'wink':0.,'eyebrow':0.,'audioSynchronized':False}

def calm_blink_schedule(source_sha256):
 if len(source_sha256)!=64 or any(c not in '0123456789abcdef' for c in source_sha256):raise ValueError('Invalid calm source SHA')
 rng=random.Random(int(source_sha256[16:32],16)^0xCA1D1E)
 first=round(rng.uniform(3.6,5.4)*FPS);second=round(rng.uniform(10.6,13.4)*FPS)
 if abs((second-first)-(CALM_IDLE_FRAME_COUNT-1-(second-first)))<FPS:
  second+=FPS if second<12*FPS else -FPS
 return (first,second)

def calm_idle_controls(index,source_sha256):
 if type(index) is not int or not 0<=index<CALM_IDLE_FRAME_COUNT:raise ValueError('Invalid calm idle frame')
 closure=0.
 for start in calm_blink_schedule(source_sha256):
  if start<=index<start+len(CALM_EYE_CLOSURES):closure=CALM_EYE_CLOSURES[index-start]
 return {'frame':index,'timeSeconds':index/FPS,'eyeClosure':closure,'pitchDegrees':0.,'yawDegrees':0.,'rollDegrees':0.,
  'eyeballX':0.,'eyeballY':0.,'bodyMotion':0.,'smile':0.,'wink':0.,'eyebrow':0.,'lipRetargeting':False,
  'lipVariation0':0.,'lipVariation1':0.,'lipVariation2':0.,'lipVariation3':0.}
