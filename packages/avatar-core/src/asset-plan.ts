import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../../schemas/asset-plan.schema.json' with { type: 'json' };

export type RegionId = 'eye_image_left' | 'eye_image_right' | 'mouth' | 'background_gap';
export type AssetKind = 'closed_eye' | 'mouth_open_small' | 'background_fill';
export type ReviewReason =
  | 'unknown_geometry' | 'low_confidence_region' | 'missing_region'
  | 'occluded_region' | 'multiple_faces' | 'unsupported_source';

export interface SourceMetadata {
  readonly source_id: string;
  readonly source_sha256: string;
  readonly canonical: { readonly width: number; readonly height: number };
}

export interface AssetRequirement {
  readonly kind: AssetKind;
  readonly region_id: RegionId;
}

export interface RegionContext {
  readonly region_id: RegionId;
  readonly geometryConfirmed: boolean;
  readonly confidence: 'sufficient' | 'low';
  readonly occluded: boolean;
}

/** Supplied only after the caller has verified the actual file, dimensions and mask alignment. */
export interface VerifiedAssetReference extends AssetRequirement {
  readonly source_id: string;
  readonly source_sha256: string;
}

export interface AssetPlanContext {
  readonly lockedSource: SourceMetadata;
  /** Recompute from the current canonical file before calling; never copy from the model response. */
  readonly currentSource: SourceMetadata;
  readonly regions: readonly RegionContext[];
  readonly requirements: readonly AssetRequirement[];
  readonly verifiedAssets: readonly VerifiedAssetReference[];
  readonly sourceReviewReasons?: readonly ('multiple_faces' | 'unsupported_source')[];
}

export interface AssetRequest extends AssetRequirement {
  readonly asset_id: string;
}

export interface AssetPlan extends SourceMetadata {
  readonly schema_version: '1.0.0';
  readonly status: 'ready' | 'needs_assets' | 'needs_review';
  readonly motion_profile: 'subtle';
  readonly asset_requests: readonly AssetRequest[];
  readonly review_reasons: readonly ReviewReason[];
}

export interface PlanValidationError {
  readonly path: string;
  readonly reason: string;
}

export type AssetPlanValidation =
  | { readonly valid: true; readonly plan: AssetPlan }
  | { readonly valid: false; readonly errors: readonly PlanValidationError[] };

// The existing schema constrains array types outside its conditional subschemas.
// Disable only Ajv's compile-time strictTypes lint; JSON Schema type validation stays active.
const validateSchema = new Ajv2020({ allErrors: true, strict: true, strictTypes: false, ownProperties: true })
  .compile<AssetPlan>(schema);
const sourceFields = ['source_id', 'source_sha256'] as const;
const kindsByRegion: Readonly<Record<RegionId, AssetKind>> = {
  eye_image_left: 'closed_eye',
  eye_image_right: 'closed_eye',
  mouth: 'mouth_open_small',
  background_gap: 'background_fill',
};
const keyOf = (asset: AssetRequirement): string => `${asset.region_id}:${asset.kind}`;
const isPairValid = (asset: AssetRequirement): boolean =>
  Object.hasOwn(kindsByRegion, asset.region_id) && kindsByRegion[asset.region_id] === asset.kind;

/** Validates a preparation plan only. A valid/ready plan does not prove images or an avatar exist. */
export function validateAssetPlan(input: unknown, context: AssetPlanContext): AssetPlanValidation {
  if (!validateSchema(input)) {
    return {
      valid: false,
      errors: (validateSchema.errors ?? []).map((error) => ({
        path: (() => {
          const property: unknown = error.params['additionalProperty'] ?? error.params['missingProperty'];
          const suffix = typeof property === 'string' ? `/${property.replaceAll('~', '~0').replaceAll('/', '~1')}` : '';
          return `${error.instancePath}${suffix}` || '/';
        })(),
        reason: `格式不符：${error.message ?? error.keyword}`,
      })),
    };
  }

  const errors: PlanValidationError[] = [];
  const fail = (path: string, reason: string): void => { errors.push({ path, reason }); };
  const compareSources = (actual: SourceMetadata, expected: SourceMetadata, prefix: string): void => {
    for (const field of sourceFields) {
      if (actual[field] !== expected[field]) fail(`${prefix}/${field}`, '來源與鎖定資料不符。');
    }
    for (const field of ['width', 'height'] as const) {
      if (actual.canonical[field] !== expected.canonical[field]) {
        fail(`${prefix}/canonical/${field}`, '圖片尺寸與鎖定資料不符。');
      }
    }
  };
  compareSources(context.currentSource, context.lockedSource, '/context/currentSource');
  compareSources(input, context.lockedSource, '');

  const regions = new Map<RegionId, RegionContext>();
  context.regions.forEach((region, index) => {
    if (regions.has(region.region_id)) fail(`/context/regions/${index}/region_id`, '區域識別碼重複。');
    regions.set(region.region_id, region);
  });
  const requiredKeys = new Set<string>();
  const reasons = new Set<ReviewReason>(context.sourceReviewReasons ?? []);
  const availableKeys = new Set<string>();
  context.verifiedAssets.forEach((asset, index) => {
    if (asset.source_id !== context.lockedSource.source_id || asset.source_sha256 !== context.lockedSource.source_sha256) {
      fail(`/context/verifiedAssets/${index}`, '素材回執屬於其他來源，請重新驗證檔案。');
      return;
    }
    if (!isPairValid(asset) || !regions.has(asset.region_id)) {
      fail(`/context/verifiedAssets/${index}/region_id`, '素材回執的區域不存在或與種類不符。');
      return;
    }
    availableKeys.add(keyOf(asset));
  });

  const executableMissing = new Set<string>();
  context.requirements.forEach((requirement, index) => {
    const key = keyOf(requirement);
    if (!isPairValid(requirement)) fail(`/context/requirements/${index}`, '素材種類與區域不符。');
    if (requiredKeys.has(key)) fail(`/context/requirements/${index}`, '素材需求重複。');
    requiredKeys.add(key);
    const region = regions.get(requirement.region_id);
    if (!region) {
      reasons.add('missing_region');
      return;
    }
    if (!region.geometryConfirmed) reasons.add('unknown_geometry');
    if (region.confidence === 'low') reasons.add('low_confidence_region');
    if (region.occluded) reasons.add('occluded_region');
    if (region.geometryConfirmed && region.confidence === 'sufficient' && !region.occluded && !availableKeys.has(key)) {
      executableMissing.add(key);
    }
  });

  const assetIds = new Set<string>();
  const requestedRegions = new Set<RegionId>();
  const requestedKeys = new Set<string>();
  input.asset_requests.forEach((request, index) => {
    const prefix = `/asset_requests/${index}`;
    if (assetIds.has(request.asset_id)) fail(`${prefix}/asset_id`, '素材識別碼必須跨項唯一。');
    assetIds.add(request.asset_id);
    if (requestedRegions.has(request.region_id)) fail(`${prefix}/region_id`, '同一區域至多一項素材請求。');
    requestedRegions.add(request.region_id);
    const key = keyOf(request);
    requestedKeys.add(key);
    if (!requiredKeys.has(key)) fail(prefix, '此素材不在本次需求內。');
    if (availableKeys.has(key)) fail(prefix, '已有通過檔案驗證的素材，無須重複請求。');
    const region = regions.get(request.region_id);
    if (!region) fail(`${prefix}/region_id`, '來源中找不到此區域。');
    else if (!region.geometryConfirmed || region.confidence === 'low' || region.occluded) {
      fail(`${prefix}/region_id`, '區域尚需覆核，無法作為可執行的素材請求。');
    }
  });

  const actualReasons = new Set(input.review_reasons);
  for (const reason of reasons) {
    if (!actualReasons.has(reason)) fail('/review_reasons', `缺少依輸入判定的覆核原因：${reason}。`);
  }
  for (const reason of actualReasons) {
    if (!reasons.has(reason)) fail('/review_reasons', `覆核原因未獲輸入資料支持：${reason}。`);
  }
  const expectedStatus = reasons.size > 0 ? 'needs_review' : executableMissing.size > 0 ? 'needs_assets' : 'ready';
  if (input.status !== expectedStatus) fail('/status', `依本次需求，狀態應為 ${expectedStatus}。`);
  // While review is pending the model may retain a subset of the other, confirmed requests.
  if (expectedStatus !== 'needs_review') {
    for (const key of executableMissing) {
      if (!requestedKeys.has(key)) fail('/asset_requests', `尚缺必要素材請求：${key}。`);
    }
  }

  if (errors.length > 0) return { valid: false, errors };
  // Return a fresh value so later edits to the untrusted response cannot change the accepted plan.
  return {
    valid: true,
    plan: {
      schema_version: input.schema_version,
      source_id: input.source_id,
      source_sha256: input.source_sha256,
      canonical: { ...input.canonical },
      status: input.status,
      motion_profile: input.motion_profile,
      asset_requests: input.asset_requests.map((request) => ({ ...request })),
      review_reasons: [...input.review_reasons],
    },
  };
}