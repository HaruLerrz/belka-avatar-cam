import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
const models = [
 {name:'face_landmarker.task',url:'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',sha256:'64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',size:3758596},
 {name:'selfie_multiclass_256x256.tflite',url:'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite',sha256:'c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0',size:16371837}
];
const folder=path.resolve('local-data/models'); await mkdir(folder,{recursive:true});
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
for (const model of models) {
 const target=path.join(folder,model.name);
 try { const existing=await readFile(target); if(existing.length===model.size&&hash(existing)===model.sha256){console.log('Verified '+model.name);continue;} } catch(error){if(error.code!=='ENOENT')throw error;}
 console.log('Downloading Google '+model.name+' (Apache-2.0)…');
 const response=await fetch(model.url,{signal:AbortSignal.timeout(120000)});
 if(!response.ok)throw new Error('Model download HTTP '+response.status);
 const data=Buffer.from(await response.arrayBuffer());
 if(data.length!==model.size||hash(data)!==model.sha256)throw new Error('Model integrity check failed: '+model.name);
 const temp=target+'.download';try{await writeFile(temp,data);await rename(temp,target);}finally{await rm(temp,{force:true});}
 console.log('Verified '+model.name+' '+model.sha256);
}
