import assert from 'node:assert/strict';
import { test } from 'node:test';
import example from '../../../examples/asset-plan.example.json' with { type: 'json' };
import { validateAssetPlan, type AssetPlanContext, type RegionId } from '../src/asset-plan.js';

const clone = <T>(value: T): T => structuredClone(value);
const region = (region_id: RegionId) => ({ region_id, geometryConfirmed: true, confidence: 'sufficient' as const, occluded: false });
function context(): AssetPlanContext {
  const source = { source_id: example.source_id, source_sha256: example.source_sha256, canonical: clone(example.canonical) };
  return {
    lockedSource: clone(source), currentSource: clone(source),
    regions: [region('eye_image_left'), region('eye_image_right'), region('mouth')],
    requirements: [
      { kind: 'closed_eye', region_id: 'eye_image_left' },
      { kind: 'closed_eye', region_id: 'eye_image_right' },
      { kind: 'mouth_open_small', region_id: 'mouth' },
    ],
    verifiedAssets: [],
  };
}
function rejects(input: unknown, ctx: AssetPlanContext, path: string): void {
  const result = validateAssetPlan(input, ctx);
  assert.equal(result.valid, false);
  if (!result.valid) assert.ok(result.errors.some((error) => error.path === path), JSON.stringify(result.errors));
}

test('合成契約範例通過規劃驗證，不代表照片素材已完成', () => {
  const result = validateAssetPlan(example, context());
  assert.equal(result.valid, true);
  if (result.valid) assert.equal(result.plan.status, 'needs_assets');
});

test('拒收未知欄位及不合法的種類區域配對', () => {
  rejects({ ...example, complete: true }, context(), '/complete');
  const badPair = clone(example);
  badPair.asset_requests[0]!.region_id = 'mouth';
  rejects(badPair, context(), '/asset_requests/0/region_id');
});

test('逐項鎖定來源 ID、hash 及寬高', () => {
  rejects({ ...example, source_id: 'other-source' }, context(), '/source_id');
  rejects({ ...example, source_sha256: '1'.repeat(64) }, context(), '/source_sha256');
  for (const field of ['width', 'height'] as const) {
    rejects({ ...example, canonical: { ...example.canonical, [field]: 256 } }, context(), `/canonical/${field}`);
  }
});

test('canonical 檔案重新核對不符時，拒收即使回覆仍匹配原 metadata', () => {
  const ctx = context();
  rejects(example, { ...ctx, currentSource: { ...ctx.currentSource, source_sha256: '1'.repeat(64) } }, '/context/currentSource/source_sha256');
});

test('拒收跨項重複 asset ID 與同區域重複請求', () => {
  const duplicateId = clone(example);
  duplicateId.asset_requests[1]!.asset_id = duplicateId.asset_requests[0]!.asset_id;
  rejects(duplicateId, context(), '/asset_requests/1/asset_id');
  const duplicateRegion = clone(example);
  duplicateRegion.asset_requests[1]!.region_id = 'eye_image_left';
  rejects(duplicateRegion, context(), '/asset_requests/1/region_id');
});

test('未知幾何必須進入覆核，且不能為未知區域派送素材工作', () => {
  const ctx = context();
  const unknown = { ...ctx, regions: ctx.regions.map((item) => ({ ...item, geometryConfirmed: false })) };
  rejects(example, unknown, '/status');
  const review = { ...example, status: 'needs_review', review_reasons: ['unknown_geometry'], asset_requests: [] };
  assert.equal(validateAssetPlan(review, unknown).valid, true);
  rejects({ ...review, asset_requests: example.asset_requests }, unknown, '/asset_requests/0/region_id');
});

test('低信心、遮擋與缺區域均需對應覆核原因', () => {
  const ctx = context();
  const limited = { ...ctx, regions: [{ ...region('eye_image_left'), confidence: 'low' as const }, { ...region('eye_image_right'), occluded: true }] };
  const input = { ...example, status: 'needs_review', asset_requests: [], review_reasons: ['low_confidence_region', 'occluded_region', 'missing_region'] };
  assert.equal(validateAssetPlan(input, limited).valid, true);
  rejects({ ...input, review_reasons: ['missing_region'] }, limited, '/review_reasons');
  rejects({ ...input, review_reasons: [...input.review_reasons, 'multiple_faces'] }, limited, '/review_reasons');
});

test('來源層級的多臉與不支援狀態不可被模型的 ready 蓋掉', () => {
  const ctx = { ...context(), requirements: [], sourceReviewReasons: ['multiple_faces' as const, 'unsupported_source' as const] };
  const input = { ...example, asset_requests: [], status: 'ready', review_reasons: [] };
  rejects(input, ctx, '/status');
  assert.equal(validateAssetPlan({ ...input, status: 'needs_review', review_reasons: [...ctx.sourceReviewReasons] }, ctx).valid, true);
});

test('ready 不可略過仍缺的必要素材，needs_assets 也不能漏掉請求', () => {
  rejects({ ...example, asset_requests: [], status: 'ready' }, context(), '/status');
  rejects({ ...example, asset_requests: example.asset_requests.slice(1) }, context(), '/asset_requests');
});

test('拒收本次不需要的工作及已有已驗證素材的重複工作', () => {
  const ctx = context();
  rejects(example, { ...ctx, requirements: ctx.requirements.slice(1) }, '/asset_requests/0');
  const receipt = { kind: 'closed_eye' as const, region_id: 'eye_image_left' as const, source_id: ctx.lockedSource.source_id, source_sha256: ctx.lockedSource.source_sha256 };
  const withAsset = { ...ctx, verifiedAssets: [receipt] };
  rejects(example, withAsset, '/asset_requests/0');
  assert.equal(validateAssetPlan({ ...example, asset_requests: example.asset_requests.slice(1) }, withAsset).valid, true);
  rejects(example, { ...ctx, verifiedAssets: [{ ...receipt, source_sha256: '1'.repeat(64) }] }, '/context/verifiedAssets/0');
});

test('覆核期間可保留其他已確認區域的工作，不能用未支持的原因取消需求', () => {
  const ctx = context();
  const reviewContext = { ...ctx, regions: ctx.regions.map((item) => item.region_id === 'mouth' ? { ...item, geometryConfirmed: false } : item) };
  assert.equal(validateAssetPlan({ ...example, status: 'needs_review', review_reasons: ['unknown_geometry'], asset_requests: example.asset_requests.slice(0, 1) }, reviewContext).valid, true);
  rejects({ ...example, status: 'needs_review', review_reasons: ['unknown_geometry'] }, ctx, '/review_reasons');
});

test('回傳值與輸入分離，避免驗證後修改回覆影響已接受計畫', () => {
  const input = clone(example);
  const result = validateAssetPlan(input, context());
  assert.equal(result.valid, true);
  input.asset_requests[0]!.asset_id = 'asset_changed';
  input.canonical.width = 123;
  if (result.valid) {
    assert.equal(result.plan.asset_requests[0]!.asset_id, 'asset_eye_image_left_closed');
    assert.equal(result.plan.canonical.width, 512);
  }
});