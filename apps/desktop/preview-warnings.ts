const previewCheck = '請在預覽中檢查眨眼、嘴型和人物邊緣，並確認背景保持固定。';

// A restored avatar can contain messages saved by an older app. Translate only
// the known notices at display time. The original backup stays intact.
const earlierNotices: ReadonlyArray<readonly [string, string, string]> = [
  ['已核對來源、圖集雜湊、實際尺寸與共用中性首尾', '完整動態品質。', previewCheck],
  ['播放使用預生成影格，不需 Python 或 CUDA', 'GUI、目標平台或會議軟體', previewCheck],
  ['程式已依實際透明度關聯人物與背景', '統一畫布並提供預覽。', '請檢查人物、椅子和背景的對齊位置。'],
  ['閉眼圖僅通過格式檢查', '請先測試眨眼。', '請在預覽中測試眨眼，檢查眼皮位置和雙眼閉合的效果。'],
  ['程式關聯至目前原圖', '身份已驗證。', '這張 PNG 沒有 AI 來源回執。請比對原圖，確認是同一人。'],
  ['請預覽眨眼，確認閉眼外觀', '身份與視覺品質。', '請預覽眨眼，檢查雙眼閉合時的位置、眼角與皮膚邊緣。'],
];

export function previewWarnings(warnings: readonly string[]): string[] {
  const result: string[] = [];
  for (const text of warnings) {
    const match = earlierNotices.find(([prefix, detail]) => text.startsWith(prefix) && text.includes(detail, prefix.length));
    const message = match?.[2] ?? text;
    if (message !== previewCheck || !result.includes(message)) result.push(message);
  }
  return result;
}
