import assert from 'node:assert/strict';
import test from 'node:test';
import {bodyLayerInstructions,bodyLayerCorrectionInstructions,bodyLayerPersonInstructions,bodyLayerRoomInstructions,imageDeliveryIssue} from '../src/body-layer-instructions.js';
import {cameraSceneInstructions} from '../src/camera-scene-instructions.js';
import {assetInstructions,assetCorrectionInstructions} from '../src/prepared-bundle.js';
import type {SourceMetadata} from '../src/asset-plan.js';
const source:SourceMetadata={source_id:'approved-full-scene',source_sha256:'a'.repeat(64),canonical:{width:1536,height:1024}};

test('stage two splits only the approved full scene and preserves identity rather than reconstructing it',()=>{
 const s=bodyLayerInstructions(source);assert.equal(assetInstructions(source,'body-layer'),s);
 for(const t of ['第2階段','唯一影像參考必須是這張已確認完整圖','不回頭使用最初的人像照片','本次只拆圖','不重新設計或重新生成另一張鏡頭畫面','不為拆圖重做廣角、光場或房間','同一位本人','臉、表情、髮型','原同畫布位置與像素外觀','相機位置、焦段、透視','打光、色溫、曝光、房間','中性閉嘴','不微笑','不露齒','不做收唇親吻表情','自然髮絲','穿戴配件','不美化或重畫人物','回第1階段重新確認','不能在這次拆圖偷偷修正','保存重用'])assert(s.includes(t),t);
 assert(!s.includes(cameraSceneInstructions()));assert(!s.includes('【先建立廣角與完整場景】'));assert(!s.includes('先從房間的窗戶'));assert(!s.includes(source.source_sha256));
 assert.equal(s,bodyLayerInstructions({...source,source_id:'unrelated-identity',source_sha256:'b'.repeat(64)}));
});
test('normal delivery uses independent alpha-person and opaque-room tool operations on the same canvas',()=>{
 const s=bodyLayerInstructions(source);
 for(const t of ['分兩次獨立影像編輯操作','不要把兩張併成一張','先呼叫影像編輯工具並啟用透明背景輸出','真正的 alpha 透明通道','另一次影像編輯','每個像素都必須不透明','相同的完整畫布','相同像素尺寸','完整保留原圖的寬高','不要把人物緊邊裁切','不需要手工對齊','人物層不得包含椅背','椅子、桌子、家具全部留在第二張背景原位置','不補造被椅桌遮住的身體','不能保留人形透明洞','平面 ZIP','任何正常檔名','與已確認完整圖一起對照','遮住的區域請依鄰近紋理、透視和光線自然補全'])assert(s.includes(t),t);
 assert.doesNotMatch(s,/json|schema|source_id|source_sha|canonical|metadata|\bhash\b|sha-?256/i);
});
test('file inspection is conditional and the user is never asked to inspect or repair exported files',()=>{
 const s=bodyLayerInstructions(source);
 for(const t of ['若你有檔案檢查工具','讀取人物 PNG 的 alpha','若沒有，請正確啟用透明輸出模式','只回報實際檢查過的項目','不要求使用者自行檢查或修檔','不能以實色背景或畫出的棋盤格冒充透明'])assert(s.includes(t),t);
});
test('solid colour is only an intermediate after actual tool failure and must become alpha before final delivery',()=>{
 const s=bodyLayerInstructions(source),fallback=s.indexOf('只有本次工具確實無法直接輸出透明 PNG 時');assert(fallback>s.indexOf('先呼叫影像編輯工具並啟用透明背景輸出'));
 for(const t of ['不與人物重色','中間材料','再用影像工具轉成真正 alpha 後交付','純色底本身不是完成品','不能直接交給程式當人物層','最後一起交付真正透明人物 PNG 與完整不透明空房間 PNG'])assert(s.includes(t),t);
 assert(!s.includes('程式會從這張純色底人物圖去背'));
});
test('correction edits only the failed image but preserves the final two-PNG contract without internal fields',()=>{
 const issue='背景仍有透明像素。\nJSON schema source_sha256 canonical hash '+source.source_sha256+'。\n請補齊無人房間',s=bodyLayerCorrectionInstructions(source,issue);assert.equal(assetCorrectionInstructions(source,issue,'body-layer'),s);
 assert(s.startsWith(bodyLayerInstructions(source)));for(const t of ['只重做失敗的圖','已正確圖片原樣保留','最後仍一併交付真正透明人物 PNG 與完整不透明空房間 PNG','保留已批准的完整場景','不重生第1階段','背景仍有透明像素','請補齊無人房間'])assert(s.includes(t),t);
 assert.doesNotMatch(s,/json|schema|source_id|source_sha|canonical|metadata|\bhash\b|sha-?256/i);assert(!s.includes(source.source_sha256));assert(!s.includes('只需匯入人物'));
 assert.equal(imageDeliveryIssue('x'.repeat(1200)).length,800);assert(!/[\u0000-\u001f\u007f]/.test(imageDeliveryIssue('bad\u0000file\n透明邊緣')));assert(imageDeliveryIssue('JSON source_id invalid').includes('完整畫布'));
});

test('person button requests one independent true-alpha edit and preserves an already correct room',()=>{
 const s=bodyLayerPersonInstructions(source);
 for(const t of ['本次只產出一張真正透明人物 PNG，不產空房間圖','獨立呼叫影像編輯工具並啟用透明背景輸出','真正的 alpha 透明通道','同一位本人','原同畫布位置及像素外觀','中性閉嘴、不微笑、不露齒','椅背、椅腳、桌子、家具及房間物件不屬於人物層','若你有檔案檢查工具','若沒有，請正確啟用透明輸出模式','不要求使用者自行檢查或修檔','中間材料','再用影像工具轉成真正 alpha 後交付','純色底不是完成品','不能直接交給程式當人物層','這次只回傳一張','已正確的空房間圖原樣保留'])assert(s.includes(t),t);
 assert(!s.includes('每個像素都必須不透明'));assert(!s.includes('程式會從這張純色底人物圖去背'));
});
test('room button requests one opaque edit that removes people but keeps the original furniture',()=>{
 const s=bodyLayerRoomInstructions(source);
 for(const t of ['本次只產出一張完整不透明空房間 PNG，不產人物圖','獨立呼叫影像編輯工具並使用不透明輸出','不啟用透明背景','每個像素都必須不透明','只移除所有人物','不能再生成任何人物','椅背、椅腳、桌子、家具與其他房間物件全部保留在原位置','不改原圖可見背景','遮住的區域請依鄰近紋理、透視和光線自然補全','若你有檔案檢查工具','不要求使用者自行檢查或修檔','這次只回傳一張','已正確的人物圖原樣保留'])assert(s.includes(t),t);
 assert(!s.includes('純色底'));assert(!s.includes('啟用透明背景輸出'));assert(!s.includes('保留原圖同一位本人'));
});
test('both single-output instructions bind the approved full canvas and retain the final pair import contract',()=>{
 for(const make of [bodyLayerPersonInstructions,bodyLayerRoomInstructions]){
  const s=make(source);
  for(const t of ['唯一影像參考必須是已確認完整場景 PNG（1536×1024）','不回頭使用最初的人像照片','不重生第1階段','相同的完整畫布與原像素尺寸','不裁切、縮放、置中、鏡像或挪動內容','保持相機位置、焦段、透視、構圖、打光、色溫、曝光與房間配置','最後仍須將真正透明人物 PNG 與完整不透明空房間 PNG 一起匯入程式','只含兩張 PNG 的平面 ZIP'])assert(s.includes(t),t);
  assert.doesNotMatch(s,/json|schema|source_id|source_sha|canonical|metadata|\bhash\b|sha-?256/i);assert(!s.includes(source.source_sha256));assert(!s.includes(cameraSceneInstructions()));
  assert.equal(s,make({...source,source_id:'other-approved-identity',source_sha256:'b'.repeat(64)}));
 }
});
