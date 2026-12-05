/** Broad geometric framing gate only; a person's reference pose is not a universal camera specification.
 * Passing does not establish camera realism or identity. */
export const SOURCE_FRAMING_VERSION='source-framing-1' as const;
export const DEFAULT_SOURCE_FRAMING_POLICY=Object.freeze({maxFaceHeightRatio:.56,maxFaceWidthRatio:.30,minFaceCenterY:.30});
export interface FramingLandmark {readonly x:number;readonly y:number}
export interface SourceFramingPolicy {readonly maxFaceHeightRatio?:number;readonly maxFaceWidthRatio?:number;readonly minFaceCenterY?:number}
export interface SourceFramingInput {readonly width:number;readonly height:number;readonly landmarks:readonly FramingLandmark[];readonly policy?:SourceFramingPolicy}
export interface SourceFramingAssessment {
 readonly version:typeof SOURCE_FRAMING_VERSION;readonly requiresRepair:boolean;readonly reasons:readonly ('too-close'|'cropped-face'|'face-too-high')[];
 readonly predictedViewport:Readonly<{x:number;y:number;width:number;height:number}>;readonly faceCenter:Readonly<{x:number;y:number}>;
 readonly metrics:{
  readonly sourceAspectRatio:number;readonly sourceFaceHeightRatio:number;readonly sourceFaceWidthRatio:number;
  readonly outputFaceHeightRatio:number;readonly outputFaceWidthRatio:number;
  readonly viewport:Readonly<{x:number;y:number;width:number;height:number}>;
  readonly face:Readonly<{x:number;y:number;width:number;height:number}>;
 };
}
/** Same face oval and output viewport as the currently pinned neural crop_geometry. */
const FACE_OVAL=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109] as const;
const clamp=(value:number,min:number,max:number):number=>Math.min(max,Math.max(min,value));
export function assessSourceFraming(input:SourceFramingInput):SourceFramingAssessment {
 const {width,height,landmarks}=input,maxH=input.policy?.maxFaceHeightRatio??DEFAULT_SOURCE_FRAMING_POLICY.maxFaceHeightRatio,maxW=input.policy?.maxFaceWidthRatio??DEFAULT_SOURCE_FRAMING_POLICY.maxFaceWidthRatio,minY=input.policy?.minFaceCenterY??DEFAULT_SOURCE_FRAMING_POLICY.minFaceCenterY;
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>16384||height>16384||width*height>40_000_000||!Array.isArray(landmarks)||landmarks.length<468||landmarks.length>1024||(![maxH,maxW].every(value=>Number.isFinite(value)&&value>0&&value<=1)||!Number.isFinite(minY)||minY<0||minY>1))
  throw new RangeError('影像尺寸、五官資料或構圖檢查設定不完整，請重新分析。');
 const points=FACE_OVAL.map(index=>{const point=landmarks[index];if(!point||!Number.isFinite(point.x)||!Number.isFinite(point.y)||Math.abs(point.x)>10||Math.abs(point.y)>10)throw new RangeError('本機五官座標無法判讀，請重新分析。');return{x:point.x*width,y:point.y*height};});
 const x=Math.min(...points.map(point=>point.x)),y=Math.min(...points.map(point=>point.y)),right=Math.max(...points.map(point=>point.x)),bottom=Math.max(...points.map(point=>point.y)),fw=right-x,fh=bottom-y;
 if(fw<=0||fh<=0)throw new RangeError('本機五官範圍無法判讀，請重新分析。');
 const cropW=Math.min(width,height*16/9),cropH=cropW*9/16;
 // Neural viewport is centered on a point 12% of the face height above the oval center.
 const headX=x+fw*.5,headY=y+fh*.5-.12*fh;
 const viewport={x:clamp(headX-cropW*.5,0,width-cropW),y:clamp(headY-cropH*.44,0,height-cropH),width:cropW,height:cropH};
 const outputFaceHeightRatio=fh/cropH,outputFaceWidthRatio=fw/cropW,reasons:('too-close'|'cropped-face'|'face-too-high')[]=[];
 if(outputFaceHeightRatio>maxH||outputFaceWidthRatio>maxW)reasons.push('too-close');
 if(x<0||y<0||right>width||bottom>height)reasons.push('cropped-face');
 const faceCenter={x:(x+fw*.5-viewport.x)/cropW,y:(y+fh*.5-viewport.y)/cropH};if(faceCenter.y<minY-1e-12)reasons.push('face-too-high'); // Ignore arithmetic roundoff exactly at the placement boundary.
 return{version:SOURCE_FRAMING_VERSION,requiresRepair:reasons.length>0,reasons,predictedViewport:viewport,faceCenter,metrics:{sourceAspectRatio:width/height,sourceFaceHeightRatio:fh/height,sourceFaceWidthRatio:fw/width,outputFaceHeightRatio,outputFaceWidthRatio,viewport,face:{x,y,width:fw,height:fh}}};
}
