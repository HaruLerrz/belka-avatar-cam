import assert from 'node:assert/strict';
import test from 'node:test';
import {bodyLayerInstructions,bodyLayerCorrectionInstructions,imageDeliveryIssue} from '../src/body-layer-instructions.js';
import {cameraSceneInstructions} from '../src/camera-scene-instructions.js';
import {assetInstructions,assetCorrectionInstructions} from '../src/prepared-bundle.js';
import type {SourceMetadata} from '../src/asset-plan.js';
const source:SourceMetadata={source_id:'approved-full-scene',source_sha256:'a'.repeat(64),canonical:{width:1536,height:1024}};

test('stage two splits only the approved full scene and never repeats stage-one camera construction',()=>{
 const s=bodyLayerInstructions(source);assert.equal(assetInstructions(source,'body-layer'),s);
 for(const t of ['第2階段','唯一影像參考必須是這張已確認完整圖','不回頭使用最初的人像照片','本次只拆圖','不重新設計或重新生成另一張鏡頭畫面','不為拆圖重做廣角、光場或房間','臉、表情、髮型','原同畫布位置與像素外觀','相機位置、焦段、透視','打光、色溫、曝光、房間'])assert(s.includes(t),t);
 assert(!s.includes(cameraSceneInstructions()));assert(!s.includes('【先建立廣角與完整場景】'));assert(!s.includes('先從房間的窗戶'));assert(!s.includes(source.source_sha256));
});
test('approved appearance and full-canvas geometry are preserved in both no-JSON outputs',()=>{
 const s=bodyLayerInstructions(source);
 for(const t of ['相同的完整畫布','相同像素尺寸','完整保留原圖的寬高','不要把人物緊邊裁切','不需要手工對齊','真正的 alpha 透明通道','每個像素都必須不透明','人物層不得包含椅背','椅子、桌子、家具全部留在第二張背景原位置','不補造被椅桌遮住的身體','不能保留人形透明洞','平面 ZIP','任何正常檔名','與已確認完整圖一起對照'])assert(s.includes(t),t);
 assert(!s.includes('result.json'));assert(!s.includes('schema_version'));
});
test('stage two preserves approved neutral identity and ordinary appearance rather than repairing it again',()=>{
 const s=bodyLayerInstructions(source);
 for(const t of ['同一位本人','中性閉嘴','不微笑','不露齒','不做收唇親吻表情','自然髮絲','穿戴配件','無法還原','原圖已有','不美化或重畫人物','回第1階段重新確認','不能在這次拆圖偷偷修正','保存重用'])assert(s.includes(t),t);
 assert.equal(s,bodyLayerInstructions({...source,source_id:'unrelated-identity',source_sha256:'b'.repeat(64)}));
});
test('split correction retries the pair, quotes only image feedback and never teaches receipt fields',()=>{
 const issue='背景仍有透明像素。\nJSON schema source_sha256 canonical hash '+source.source_sha256+'。\n請補齊無人房間',s=bodyLayerCorrectionInstructions(source,issue);assert.equal(assetCorrectionInstructions(source,issue,'body-layer'),s);
 assert(s.startsWith(bodyLayerInstructions(source)));for(const t of ['一次重新交齊真正透明人物 PNG 與完整不透明空背景 PNG','保留已批准的完整場景','不重生第1階段','背景仍有透明像素','請補齊無人房間'])assert(s.includes(t),t);
 assert.doesNotMatch(s,/json|schema|source_id|source_sha|canonical|metadata|\bhash\b|sha-?256/i);assert(!s.includes(source.source_sha256));
 assert.equal(imageDeliveryIssue('x'.repeat(1200)).length,800);assert(!/[\u0000-\u001f\u007f]/.test(imageDeliveryIssue('bad\u0000file\n透明邊緣')));assert(imageDeliveryIssue('JSON source_id invalid').includes('完整畫布'));
});
