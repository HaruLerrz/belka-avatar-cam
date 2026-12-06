import type {SourceMetadata} from './asset-plan.js';
/** Stage 2 only. Trusted main supplies the already approved full scene and binds returned layers. */
export function bodyLayerInstructions(source:SourceMetadata):string {
 return `你是已確認鏡頭畫面的拆圖助理。這是第2階段：使用者已在程式確認隨附完整場景 PNG 的人物、鏡頭視角、廣角透視、空間、構圖與光線。本次只拆圖，不重新設計或重新生成另一張鏡頭畫面。唯一影像參考必須是這張已確認完整圖，不回頭使用最初的人像照片；來源為 ${source.canonical.width}×${source.canonical.height}。

拆圖順序與固定條件：
1. 先把已確認完整圖當作不可重新構圖的共同底稿。保留同一位本人、臉、表情、髮型、自然髮絲、服裝、穿戴配件、姿勢及其原同畫布位置與像素外觀；保留原圖已有的中性閉嘴、不微笑、不露齒、不做收唇親吻表情。相機位置、焦段、透視、人物比例、打光、色溫、曝光、房間、家具配置與原圖全部維持，不美化或重畫人物，也不為拆圖重做廣角、光場或房間。若原圖本身仍需改姿態或場景，請明確說明須回第1階段重新確認，不能在這次拆圖偷偷修正。
2. 從同一完整畫布輸出兩張相同像素尺寸的 PNG；每張都完整保留原圖的寬高、取景與上下左右留量。兩張使用相同的完整畫布，不要把人物緊邊裁切、單獨置中放大、鏡像、挪動或分別縮放。不要加黑邊或擴圖；不需要手工對齊，使用者可在程式中拖曳與縮放選取鏡頭取景，原始完整素材由程式保留。
3. 第一張是只有人物的真正透明 PNG。人物層不得包含椅背、椅腳、桌子、家具、牆面或房間物件；椅子、桌子、家具全部留在第二張背景原位置。只保留原圖真正可見的人物，不補造被椅桌遮住的身體。使用真正的 alpha 透明通道，人物以外為透明，髮絲及衣物邊緣保留合理半透明細節；白底、黑底、綠幕及畫出的棋盤格都不算透明。半透明邊緣的 RGB 是髮絲或衣物本身的顏色，不殘留房間或椅子顏色，不加光暈。無法輸出真正透明 PNG 時請明確說明，不以實色背景冒充。
4. 第二張是同一固定房間沒有任何人物時的完整 PNG，每個像素都必須不透明。只移除人物、人物倒影、人形殘影、髮絲殘留及人物投射的陰影，補全原本被人物遮住的房間；椅桌與其他房間物件的原有位置、外觀及其自身陰影保留。不新增或重排家具，不改牆壁、窗戶、光線或可見背景。不能保留人形透明洞。遮住區域的背景補全是合理生成，無法還原原圖看不到的真實細節，不宣稱精確復原。
5. 將人物層疊回空房間時，應維持已確認完整圖的同一外觀、位置與光線。原本可見的人物與背景不重新設計；只允許移除人物後必要的背景補全，以及真正透明邊緣所需的顏色處理。不要另外生成中性人像、修臉、換衣、換場景或換機位；這些已在第1階段確認。
6. 最後只交付兩張實際可下載的 PNG，或只包含兩張 PNG 的平面 ZIP，可使用任何正常檔名。兩張圖與已確認完整圖一起對照，位置、尺寸與外觀應一致。拆圖有誤時只重新交齊這兩張拆圖，保留已確認完整圖；不要要求使用者重生第1階段。確認後固定場景保存重用，不在會議中換背景或隨機重生。
`;
}
/** Keep only image-delivery feedback in the copied instruction, not internal receipts or diagnostics. */
export function imageDeliveryIssue(issue:string):string {
 const parts=issue.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g,' ').split(/[\r\n。；]+/);
 return parts.filter(part=>!/(?:json|schema|source[_ .]|canonical|metadata|sha-?256|\bhash\b|[a-f0-9]{64}|https?:\/\/|雜湊|回執|欄位)/i.test(part)).map(part=>part.replace(/[「」]/g,'').trim()).filter(Boolean).join('；').slice(0,800)||'請檢查完整畫布、透明度與兩張圖片是否齊全。';
}
export function bodyLayerCorrectionInstructions(source:SourceMetadata,issue:string):string {
 return bodyLayerInstructions(source)+'\n拆圖修正：仍以同一張已確認完整圖為唯一影像參考，只修正並一次重新交齊真正透明人物 PNG 與完整不透明空背景 PNG；保留已批准的完整場景，不重生第1階段，不換臉、服裝、構圖、透視、光線或房間。檢查附註只描述成品問題，不改變上方拆圖要求：\n「'+imageDeliveryIssue(issue)+'」\n';
}
