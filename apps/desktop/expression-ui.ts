import type {ExpressionFamilyLevel,ExpressionFamilyState} from './shared.js';
export const EXPRESSION_LABELS:Readonly<Record<ExpressionFamilyLevel,string>>={0:'原照',1:'嘴角稍揚',2:'微笑',3:'嘴角放鬆'};
export function expressionUiState(family:ExpressionFamilyState|undefined,ready:boolean,blocked:boolean,outputRunning:boolean){
 const desired=family?.desiredLevel??0,active=family?.activeLevel??0,pending=desired!==active,needsPreparation=Boolean(family?.needsPreparation),busy=blocked||Boolean(family?.busy),label=EXPRESSION_LABELS[desired];
 const status=!ready||!family?'先完成人物，再選擇表情。':busy?'正在準備或切換表情，保留目前畫面。':pending?(needsPreparation?'「'+label+'」的完整動作尚未準備，目前仍使用「'+EXPRESSION_LABELS[active]+'」。請按下方按鈕製作一次。':'「'+label+'」已備妥，按下方按鈕套用。'):'目前使用「'+label+'」；轉頭、眨眼與說話都會沿用。';
 return {desired,active,pending,status,disabled:!ready||busy,showButton:ready&&pending,buttonDisabled:!ready||busy||(needsPreparation&&outputRunning),buttonLabel:needsPreparation?'準備「'+label+'」的全部動作（一次）':'套用「'+label+'」',blockedLevels:([0,1,2,3] as const).filter(level=>outputRunning&&!family?.availableLevels.includes(level))};
}
