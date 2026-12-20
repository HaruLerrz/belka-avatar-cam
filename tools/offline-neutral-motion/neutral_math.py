"""Pure, deterministic geometry/control helpers for the offline human proof."""
from __future__ import annotations
import math
from typing import Sequence

SOURCE_REVISION = "9b294b3d0536135442ea73cb01e6cb3ca7029dd3"
FPS, FRAME_COUNT, DURATION_SECONDS = 6, 96, 16
CONTROL_VERSION = "v2-two-closed-sample-blink"
FACE_OVAL = (10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109)
MODEL_INPUTS = {
 "liveportrait/base_models/appearance_feature_extractor.pth": (3387959,"5279bb8654293dbdf327030b397f107237dd9212fb11dd75b83dfb635211ceb5"),
 "liveportrait/base_models/motion_extractor.pth": (112545506,"251e6a94ad667a1d0c69526d292677165110ef7f0cf0f6d199f0e414e8aa0ca5"),
 "liveportrait/base_models/warping_module.pth": (182180086,"2f61a6f265fe344f14132364859a78bdbbc2068577170693da57fb96d636e282"),
 "liveportrait/base_models/spade_generator.pth": (221813590,"4780afc7909a9f84e24c01d73b31a555ef651521a1fe3b2429bd04534d992aee"),
 "liveportrait/retargeting_models/stitching_retargeting_module.pth": (2393098,"3652d5a3f95099141a56986aaddec92fadf0a73c87a20fac9a2c07c32b28b611"),
}

def smooth(x: float) -> float:
 x=min(1.,max(0.,x));return x*x*(3.-2.*x)

def hold(t: float,start: float,end: float,ramp: float=.4) -> float:
 return smooth((t-start)/ramp)*(1.-smooth((t-end+ramp)/ramp))

def controls(frame: int) -> dict:
 if type(frame) is not int or not 0<=frame<FRAME_COUNT:raise ValueError("Invalid proof frame")
 t=frame/FPS
 closure=max(hold(t,2.,2.+3/FPS,1/FPS),hold(t,13.,13.+3/FPS,1/FPS))
 nod=6.*math.sin(math.pi*(t-4.)/3.)**2 if 4.<=t<=7. else 0.
 left,right=hold(t,7.5,10.),hold(t,10.,12.5)
 label="neutral"
 if closure>0:label="blink-one" if t<4 else "blink-two"
 elif 4<=t<=7:label="nod"
 elif left>0:label="look-image-left"
 elif right>0:label="look-image-right"
 return dict(frame=frame,timeSeconds=t,label=label,pitchDegrees=nod,yawDegrees=3.*(right-left),rollDegrees=0.,
             eyeClosure=closure,eyeballX=14.*(right-left),eyeballY=0.,smile=0.,wink=0.,eyebrow=0.,
             lipVariation0=0.,lipVariation1=0.,lipVariation2=0.,lipVariation3=0.,lipRetargeting=False)

def points_from_json(value: dict,width: int,height: int) -> list[tuple[float,float]]:
 points=value.get("landmarks")
 if points is None and "faceLandmarks" in value:
  if len(value["faceLandmarks"])!=1:raise ValueError("Exactly one face required")
  points=value["faceLandmarks"][0]
 if not isinstance(points,list) or not 468<=len(points)<=478:raise ValueError("Full 468/478 normalized MediaPipe landmarks required")
 for key,expected in (("width",width),("height",height)):
  if key in value and value[key]!=expected:raise ValueError("Landmark canonical dimensions differ from image")
 result=[]
 for p in points:
  x,y=(p["x"],p["y"]) if isinstance(p,dict) else p[:2]
  if not all(isinstance(v,(int,float)) and math.isfinite(v) and 0<=v<=1 for v in (x,y)):
   raise ValueError("Landmarks must be normalized finite canvas coordinates")
  result.append((x*(width-1),y*(height-1)))
 return result

def distance(a,b):return math.hypot(a[0]-b[0],a[1]-b[1])

def baseline_ratios(points: Sequence) -> dict:
 pairs=((159,145,33,133),(386,374,263,362))
 ratios=[]
 for top,bot,left,right in pairs:
  w=distance(points[left],points[right])
  if w<6:raise ValueError("Source eyes too small for a reliable proof")
  ratios.append(distance(points[top],points[bot])/w)
 mouth_width=distance(points[61],points[291])
 if mouth_width<8:raise ValueError("Source mouth geometry too small")
 lip=distance(points[13],points[14])/mouth_width
 if lip>.08:raise ValueError("Source mouth is visibly open; provide a neutral closed-mouth source")
 if any(not .04<r<.7 for r in ratios):raise ValueError("Source eyes must be open with reliable geometry")
 return {"eyeRatios":ratios,"targetOpenEyeRatio":sum(ratios)/2,"lipGapRatio":lip,
         "ratioConvention":"MediaPipe159-145/33-133;386-374/263-362; analogous vertical/horizontal distances, NOT a 203-index substitution",
         "retargetCalibration":"unvalidated cross-detector scalar equivalence; actual closed/open output must be reviewed"}

def apply_affine(matrix,point):
 x,y=point;return (matrix[0][0]*x+matrix[0][1]*y+matrix[0][2],matrix[1][0]*x+matrix[1][1]*y+matrix[1][2])

def inverse_affine(m):
 a,b,c=m[0];d,e,f=m[1];det=a*e-b*d
 if abs(det)<1e-10:raise ValueError("Degenerate crop transform")
 return [[e/det,-b/det,(b*f-e*c)/det],[-d/det,a/det,(d*c-a*f)/det],[0.,0.,1.]]

def crop_geometry(points: Sequence,width: int,height: int) -> dict:
 eyes=[tuple((points[a][i]+points[b][i])/2 for i in (0,1)) for a,b in ((33,133),(263,362))]
 eyes.sort(key=lambda p:p[0]);dx,dy=eyes[1][0]-eyes[0][0],eyes[1][1]-eyes[0][1]
 length=math.hypot(dx,dy)
 if length<15 or abs(math.atan2(dy,dx))>.35:raise ValueError("Source must be near-frontal and upright")
 u=(dx/length,dy/length);v=(-u[1],u[0])
 projected=[(p[0]*u[0]+p[1]*u[1],p[0]*v[0]+p[1]*v[1]) for p in (points[i] for i in FACE_OVAL)]
 lo=[min(p[i] for p in projected) for i in (0,1)];hi=[max(p[i] for p in projected) for i in (0,1)]
 face_width,face_height=hi[0]-lo[0],hi[1]-lo[1]
 if min(face_width,face_height)<60:raise ValueError("Source face too small")
 side=max(face_width,face_height)*2.3
 c_u=(lo[0]+hi[0])/2;c_v=(lo[1]+hi[1])/2-.125*side
 center=(u[0]*c_u+v[0]*c_v,u[1]*c_u+v[1]*c_v)
 factor=512./side
 matrix=[[u[0]*factor,u[1]*factor,256.-c_u*factor],
         [v[0]*factor,v[1]*factor,256.-c_v*factor],[0.,0.,1.]]
 # Aspect-preserving source-canvas framing, with extra forehead/hair room for this offline proof.
 crop_w=min(width,height*16/9);crop_h=crop_w*9/16
 face_min=[min(points[i][j] for i in FACE_OVAL) for j in (0,1)]
 face_max=[max(points[i][j] for i in FACE_OVAL) for j in (0,1)]
 head_center=((face_min[0]+face_max[0])/2,(face_min[1]+face_max[1])/2-.12*(face_max[1]-face_min[1]))
 sx=min(width-crop_w,max(0.,head_center[0]-.5*crop_w))
 sy=min(height-crop_h,max(0.,head_center[1]-.44*crop_h))
 return {"size":512,"scale":2.3,"verticalRatio":-.125,"center":center,"sideSourcePixels":side,
         "originalToCrop":matrix,"cropToOriginal":inverse_affine(matrix),"headCenter":head_center,
         "outputViewport":[sx,sy,crop_w,crop_h],"outputSize":[320,180],"headAnchorY":.44,"framing":"Proof-only extra top room; preserve full hair/head/shoulders; aspect ratio unchanged"}
