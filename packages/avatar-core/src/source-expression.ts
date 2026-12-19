import { SourcePhotoNeedsPreparationError } from './source-photo-error.js';

/** Heuristic guidance only: a low score does not establish a neutral or identity-correct portrait. */
export interface SourceExpressionAssessment {
  readonly policyVersion: 1;
  readonly smileLeft: number;
  readonly smileRight: number;
  readonly jawOpen: number;
  readonly requiresRepair: boolean;
  readonly reasons: readonly ('smile' | 'open-mouth')[];
}

const validScore = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
function assessmentFromScores(smileLeft: number, smileRight: number, jawOpen: number): SourceExpressionAssessment {
  const reasons: ('smile' | 'open-mouth')[] = [];
  if (Math.max(smileLeft, smileRight) >= 0.5 && Math.min(smileLeft, smileRight) >= 0.25) reasons.push('smile');
  if (jawOpen >= 0.25) reasons.push('open-mouth');
  return { policyVersion: 1, smileLeft, smileRight, jawOpen, requiresRepair: reasons.length > 0, reasons };
}

/** Thresholds deliberately identify strong signals for a repair prompt, never certify low scores. */
export function assessSourceExpression(categories: readonly { categoryName: string; score: number }[]): SourceExpressionAssessment {
  const score = (name: string): number => {
    const values = categories.filter(item => item.categoryName === name);
    const value = values[0]?.score;
    if (values.length !== 1 || !validScore(value))
      throw new Error('本機表情分析資料不完整，尚不能確認照片；請檢查本機模型後重試，不必重新生成照片。');
    return value;
  };
  return assessmentFromScores(score('mouthSmileLeft'), score('mouthSmileRight'), score('jawOpen'));
}

/** Recompute the policy for persisted/IPC receipts; stored flags cannot override strong model scores. */
export function isCurrentSourceExpressionAssessment(value: unknown): value is SourceExpressionAssessment {
  if (!value || typeof value !== 'object') return false;
  const stored = value as Partial<SourceExpressionAssessment>;
  if (stored.policyVersion !== 1 || !validScore(stored.smileLeft) || !validScore(stored.smileRight) || !validScore(stored.jawOpen)) return false;
  const expected = assessmentFromScores(stored.smileLeft, stored.smileRight, stored.jawOpen);
  return stored.requiresRepair === expected.requiresRepair && Array.isArray(stored.reasons)
    && stored.reasons.length === expected.reasons.length && expected.reasons.every((reason, index) => stored.reasons![index] === reason);
}

export class PhotoExpressionRepairError extends SourcePhotoNeedsPreparationError {
  constructor(readonly assessment: SourceExpressionAssessment) {
    super('expression', '照片看起來可能' + (assessment.reasons.includes('smile') ? '帶有笑容' : '')
      + (assessment.reasons.length === 2 ? '或' : '') + (assessment.reasons.includes('open-mouth') ? '嘴巴張開' : '')
      + '。製作待機動態需要中性、閉嘴的照片；程式已選擇主要人像修復。可換照片，或複製修正指令並匯出附件交給自己的 AI。模型可能判錯。請對照原圖檢查修復結果。');
    this.name = 'PhotoExpressionRepairError';
  }
}
