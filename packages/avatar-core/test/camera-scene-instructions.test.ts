import assert from 'node:assert/strict';import test from 'node:test';
import {cameraSceneInstructions} from '../src/camera-scene-instructions.js';
import {assetInstructions,assetCorrectionInstructions}from'../src/prepared-bundle.js';
import type{SourceMetadata}from'../src/asset-plan.js';
const source:SourceMetadata={source_id:'generic-a',source_sha256:'a'.repeat(64),canonical:{width:1280,height:720}};
test('stage one alone constructs the complete camera scene and requires approval before splitting',()=>{
 const common=cameraSceneInstructions(),single=assetInstructions(source,'photo-repair'),pair=assetInstructions(source,'body-layer');assert.equal(single.split(common).length,2);assert(!pair.includes(common));
 assert(single.indexOf('【先建立廣角與完整場景】')<single.indexOf('【用場景可用光共同重建】'));assert(single.indexOf('【用場景可用光共同重建】')<single.indexOf('【檢查投影、留量後再交付】'));
 for(const t of ['第1階段','只交回一張完整不透明 PNG','先確認完整畫面','這張已確認圖','本次不要直接交分層'])assert(single.includes(t),t);assert(!single.includes('若採進階分層'));assert(!single.includes('以下 JSON'));assert(!single.includes(source.source_sha256));
});
test('camera construction uses ordinary shared lighting without preserving portrait lighting or adding noise',()=>{
 const p=cameraSceneInstructions();for(const t of ['固定機位取到的一幀','窗戶、燈具或螢幕選擇可用光','再共同重建人物與房間','保留人物特徵，依新場景調整打光','不用棚拍補光','不一律壓暗','不能用加噪點'])assert(p.includes(t),t);
});
test('both stages are generic across identities but only stage one may redesign camera and room',()=>{
 const b={...source,source_id:'unrelated-b',source_sha256:'b'.repeat(64)};for(const goal of ['photo-repair','body-layer']as const)assert.equal(assetInstructions(source,goal),assetInstructions(b,goal));
 const p=cameraSceneInstructions();for(const t of ['不以某個人的臉、房間','不指定固定的臉部位置、大小百分比或坐姿','不要求固定物件、興趣或家具樣式','不要共用套版背景'])assert(p.includes(t),t);assert.doesNotMatch(p,/倉庫|紙箱|統一長髮|固定眼鏡款式|22–26%|39–46%|56–62%/);
});
test('neutral identity no-JSON and no-manual-edit protections survive separate correction dispatch',()=>{
 for(const goal of ['photo-repair','body-layer']as const){const p=assetInstructions(source,goal),correction=assetCorrectionInstructions(source,'檔案不完整',goal);for(const t of ['中性閉嘴','不微笑','不露齒','不做收唇親吻表情'])assert(p.includes(t));assert(correction.startsWith(p));}
 const single=assetInstructions(source,'photo-repair');assert(single.includes('一張完整不透明 PNG'));for(const goal of ['photo-repair','body-layer']as const)for(const value of [assetInstructions(source,goal),assetCorrectionInstructions(source,'JSON source_id schema canonical '+source.source_sha256+'。背景仍透明',goal)]){assert.doesNotMatch(value,/json|schema|source_id|source_sha|canonical|metadata|\bhash\b|sha-?256/i);assert(!value.includes(source.source_sha256));}
 const splitCorrection=assetCorrectionInstructions(source,'背景仍有人','body-layer');assert(splitCorrection.includes('不重生第1階段'));assert(!splitCorrection.includes(cameraSceneInstructions()));
});
test('projection and genuine overscan precede crop; stage two keeps exactly that full approved canvas',()=>{
 const p=cameraSceneInstructions();assert(p.indexOf('近距離廣角投影')<p.indexOf('【用場景可用光共同重建】'));for(const t of ['近距離廣角透視','不要把相機移遠再用長焦','不能靠事後2D裁切','擴展鏡頭視野，避免只增加像素','上下左右可移動取景空間','不在人物或椅桌邊緣緊裁','不要預先裁成1280×720'])assert(p.includes(t),t);
 for(const goal of ['photo-repair','body-layer']as const)assert(assetInstructions(source,goal).includes('在程式中拖曳與縮放選取鏡頭取景'));assert(assetInstructions(source,'body-layer').includes('完整保留原圖的寬高'));
});
test('stage-one scene uses internal webcam POV and cannot show its own carrier laptop',()=>{
 const common=cameraSceneInstructions();for(const t of ['由筆電螢幕上緣的內建 webcam 本身拍出','觀看者就是這個鏡頭','承載此鏡頭的筆電、螢幕背面及鏡頭本體都在取景外','不是外部攝影師','可合理包含桌邊'])assert(common.includes(t),t);assert(assetInstructions(source,'photo-repair').includes(common));
});
