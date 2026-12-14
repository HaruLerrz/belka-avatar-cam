import type {SourceMetadata} from './asset-plan.js';
/** Stage 2 only. Trusted main supplies the already approved full scene and binds returned layers. */
export function bodyLayerInstructions(source:SourceMetadata):string {
 return `你是已確認鏡頭畫面的拆圖助理。這是第2階段，本次只拆圖，不重新設計或重新生成另一張鏡頭畫面。唯一影像參考必須是這張已確認完整圖，不回頭使用最初的人像照片；來源為 ${source.canonical.width}×${source.canonical.height}。

保留同一位本人、臉、表情、髮型、自然髮絲、服裝、穿戴配件、姿勢及其原同畫布位置與像素外觀；保留原圖已有的中性閉嘴、不微笑、不露齒、不做收唇親吻表情。相機位置、焦段、透視、人物比例、打光、色溫、曝光、房間、家具配置維持原樣，不美化或重畫人物，不為拆圖重做廣角、光場或房間。原圖若仍需修改，須回第1階段重新確認，不能在這次拆圖偷偷修正。

請分兩次獨立影像編輯操作，不要把兩張併成一張：
1. 人物：先呼叫影像編輯工具並啟用透明背景輸出，交付具有真正的 alpha 透明通道的人物 PNG。人物層不得包含椅背、椅腳、桌子、家具或房間物件；椅子、桌子、家具全部留在第二張背景原位置。不補造被椅桌遮住的身體，保留自然髮絲及衣物邊緣，不加光暈。必須使用工具的透明輸出模式，不能以實色背景或畫出的棋盤格冒充透明。
2. 空房間：另一次影像編輯仍使用同一張已確認完整圖，只移除人物、人物倒影、殘影、髮絲殘留及人物投射的陰影，合理補全原本遮住的房間。椅桌與其他房間物件的原位置、外觀及自身陰影保留；不重排家具、不改可見背景。每個像素都必須不透明，不能保留人形透明洞。補全無法還原原圖看不到的真實細節，不宣稱精確復原。

兩張使用相同的完整畫布、相同像素尺寸，完整保留原圖的寬高、取景與上下左右留量。不要把人物緊邊裁切、另行放大、鏡像、挪動或分別縮放。不需要手工對齊；使用者可在程式中拖曳與縮放選取鏡頭取景，原始完整素材由程式保留。
若你有檔案檢查工具，請讀取人物 PNG 的 alpha 確認人物外確有透明像素；若沒有，請正確啟用透明輸出模式，不宣稱已讀檔驗證，也不要求使用者自行檢查或修檔。
只有本次工具確實無法直接輸出透明 PNG 時，才以不與人物重色的單一高對比純色底作最低限度的中間材料，再用影像工具轉成真正 alpha 後交付；純色底本身不是完成品，不能直接交給程式當人物層。
最後一起交付真正透明人物 PNG 與完整不透明空房間 PNG，或只包含這兩張 PNG 的平面 ZIP，可使用任何正常檔名。兩張圖與已確認完整圖一起對照；拆圖有誤時只重做失敗的圖，保留已正確圖片，最後仍一併交付兩張。不要重生已確認完整場景；確認後固定保存重用。
`;
}
/** Shared approved canvas only; each operation below has exactly one output mode. */
function bodyLayerReferenceInstructions(source:SourceMetadata):string {
 return `這是第2階段拆圖。唯一影像參考必須是已確認完整場景 PNG（${source.canonical.width}×${source.canonical.height}），不回頭使用最初的人像照片，不重生第1階段。使用相同的完整畫布與原像素尺寸，完整保留原圖的寬高及留量；不裁切、縮放、置中、鏡像或挪動內容，保持相機位置、焦段、透視、構圖、打光、色溫、曝光與房間配置。`;
}
/** One independent image-tool operation: true-alpha person only. */
export function bodyLayerPersonInstructions(source:SourceMetadata):string {
 return bodyLayerReferenceInstructions(source)+`
本次只產出一張真正透明人物 PNG，不產空房間圖。請獨立呼叫影像編輯工具並啟用透明背景輸出，讓人物以外具有真正的 alpha 透明通道，不以預覽外觀代替輸出設定。
保留原圖同一位本人、臉、髮型、自然髮絲、服裝、穿戴配件、姿勢與原同畫布位置及像素外觀；維持中性閉嘴、不微笑、不露齒、不做收唇親吻表情，不重新美化或重畫人物。只保留真正可見的人物，不補造被物件遮住的身體；椅背、椅腳、桌子、家具及房間物件不屬於人物層，不得帶入。保留自然邊緣，不加光暈，不能以實色背景或畫出的棋盤格冒充透明。
若你有檔案檢查工具，請讀取輸出 PNG 的 alpha 確認人物外確有透明像素；若沒有，請正確啟用透明輸出模式，不宣稱已讀檔驗證，也不要求使用者自行檢查或修檔。只有本次工具確實無法直接輸出時，才以不與人物重色的單一高對比純色底作中間材料，再用影像工具轉成真正 alpha 後交付；純色底不是完成品，不能直接交給程式當人物層。
這次只回傳一張實際可下載的人物 PNG，可使用任何正常檔名；已正確的空房間圖原樣保留，不在本次重新生成。最後仍須將真正透明人物 PNG 與完整不透明空房間 PNG 一起匯入程式，或一起放入只含兩張 PNG 的平面 ZIP。
`;
}
/** Another independent image-tool operation: opaque empty room only. */
export function bodyLayerRoomInstructions(source:SourceMetadata):string {
 return bodyLayerReferenceInstructions(source)+`
本次只產出一張完整不透明空房間 PNG，不產人物圖。請獨立呼叫影像編輯工具並使用不透明輸出，不啟用透明背景；最後每個像素都必須不透明。
只移除所有人物、人物倒影、人形殘影、髮絲殘留及人物投射的陰影，合理補全原本被人物遮住的房間，不能留下人形空洞，也不能再生成任何人物。椅背、椅腳、桌子、家具與其他房間物件全部保留在原位置，維持原外觀及其自身陰影；不新增或重排家具，不改原圖可見背景。補全無法還原原圖看不到的真實細節，不宣稱精確復原。
若你有檔案檢查工具，請確認輸出 PNG 沒有透明像素；若沒有，請正確使用不透明輸出模式，不宣稱已讀檔驗證，也不要求使用者自行檢查或修檔。
這次只回傳一張實際可下載的空房間 PNG，可使用任何正常檔名；已正確的人物圖原樣保留，不在本次重新生成。最後仍須將真正透明人物 PNG 與完整不透明空房間 PNG 一起匯入程式，或一起放入只含兩張 PNG 的平面 ZIP。
`;
}
/** Keep only image-delivery feedback in the copied instruction, not internal receipts or diagnostics. */
export function imageDeliveryIssue(issue:string):string {
 const parts=issue.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g,' ').split(/[\r\n。；]+/);
 return parts.filter(part=>!/(?:json|schema|source[_ .]|canonical|metadata|sha-?256|\bhash\b|[a-f0-9]{64}|https?:\/\/|雜湊|回執|欄位)/i.test(part)).map(part=>part.replace(/[「」]/g,'').trim()).filter(Boolean).join('；').slice(0,800)||'請檢查完整畫布、透明度與兩張圖片是否齊全。';
}
export function bodyLayerCorrectionInstructions(source:SourceMetadata,issue:string):string {
 return bodyLayerInstructions(source)+'\n拆圖修正：只重做失敗的圖，已正確圖片原樣保留；人物仍須獨立呼叫影像編輯工具並啟用透明輸出，不能只改預覽外觀。最後仍一併交付真正透明人物 PNG 與完整不透明空房間 PNG。保留已批准的完整場景，不重生第1階段，不換臉、服裝、構圖、透視、光線或房間。檢查附註：\n「'+imageDeliveryIssue(issue)+'」\n';
}
