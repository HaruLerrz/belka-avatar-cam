import assert from 'node:assert/strict';import test from 'node:test';
import {cameraSceneInstructions} from '../src/camera-scene-instructions.js';
import {assetInstructions,assetCorrectionInstructions}from'../src/prepared-bundle.js';
import type{SourceMetadata}from'../src/asset-plan.js';
const source:SourceMetadata={source_id:'generic-a',source_sha256:'a'.repeat(64),canonical:{width:1280,height:720}};
test('repair and true layers share exactly the same positive photographic construction process',()=>{
 const common=cameraSceneInstructions();for(const goal of ['photo-repair','body-layer']as const){const p=assetInstructions(source,goal);assert.equal(p.split(common).length,2);assert(p.indexOf('【先建立廣角與完整場景】')<p.indexOf('【用場景可用光共同重建】'));assert(p.indexOf('【用場景可用光共同重建】')<p.indexOf('【檢查投影、留量後再交付】'));assert(p.indexOf('最後才依本次交付要求')<p.indexOf(goal==='body-layer'?'分層交付規則':'交付規則：'));}});
test('intent reconstructs a whole scene from available light instead of preserving portrait lighting or adding noise',()=>{
 const p=cameraSceneInstructions();for(const t of ['固定機位取到的一幀','窗戶、燈具或螢幕選擇可用光','再共同重建人物與房間','身份保留不等於保留原照片的打光','不用棚拍補光','不一律壓暗','不能用加噪點','最後才依本次交付要求'])assert(p.includes(t),t);
});
test('one photography policy is independent of identity skin tone room exposure and private reference composition',()=>{
 const b={...source,source_id:'unrelated-b',source_sha256:'b'.repeat(64)};for(const goal of ['photo-repair','body-layer']as const)assert.equal(assetInstructions(source,goal).split('以下 JSON')[0],assetInstructions(b,goal).split('以下 JSON')[0]);
 const p=cameraSceneInstructions();for(const t of ['不以某個人的臉、房間','不指定固定的臉部位置、大小百分比或坐姿','不要求固定物件、興趣或家具樣式','不要共用套版背景'])assert(p.includes(t),t);assert.doesNotMatch(p,/倉庫|紙箱|統一長髮|固定眼鏡款式|22–26%|39–46%|56–62%/);
});
test('neutral identity and delivery protections survive shared intent and correction dispatch',()=>{
 for(const goal of ['photo-repair','body-layer']as const){const p=assetInstructions(source,goal),correction=assetCorrectionInstructions(source,'檔案不完整',goal);for(const t of ['中性閉嘴','不微笑','不露齒','不做收唇親吻表情'])assert(p.includes(t));assert(correction.includes(cameraSceneInstructions()));}
 const pair=assetInstructions(source,'body-layer'),single=assetInstructions(source,'photo-repair');for(const t of ['真正的 alpha 透明通道','相同的完整畫布','每個像素都必須不透明','人物層不得包含椅背','任何正常檔名','不需要 JSON'])assert(pair.includes(t),t);assert(single.includes('一張完整不透明 PNG，由程式自動關聯至目前原圖'));assert(single.includes('source.canonical 永遠描述原始 source.png'));assert(single.includes(source.source_sha256));assert(!pair.includes(source.source_sha256));
});

test('projection and genuine overscan are primary; crop is a viewport rather than a camera-position substitute',()=>{
 const p=cameraSceneInstructions();assert(p.indexOf('近距離廣角投影')<p.indexOf('【用場景可用光共同重建】'));for(const text of ['近距離廣角透視','不要把相機移遠再用長焦','不能靠事後2D裁切','像素更多不等於視野更大','上下左右可移動取景空間','不在人物或椅桌邊緣緊裁','不要預先裁成1280×720'])assert(p.includes(text),text);
});
test('single and pair keep larger originals for in-app reframing without external editing or independent layer transforms',()=>{
 for(const goal of ['photo-repair','body-layer']as const){const p=assetInstructions(source,goal);assert(p.includes('保存原始完整素材'));assert(p.includes('在程式中拖曳與縮放選取鏡頭取景'));assert(p.includes('較大原生完整畫布'));assert(p.includes('黑邊'));}const p=assetInstructions(source,'body-layer');assert(p.includes('相同的完整畫布'));assert(p.includes('不需要手工對齊'));assert(!p.includes('優先1280×720'));
});

test('shared scene is internal webcam POV rather than an external portrait showing a laptop',()=>{
 const common=cameraSceneInstructions();for(const text of ['由筆電螢幕上緣的內建 webcam 本身拍出','觀看者就是這個鏡頭','承載此鏡頭的筆電、螢幕背面及鏡頭本體都在取景外','不是外部攝影師','可合理包含桌邊'])assert(common.includes(text),text);for(const goal of ['photo-repair','body-layer']as const)assert(assetInstructions(source,goal).includes(common));
});
