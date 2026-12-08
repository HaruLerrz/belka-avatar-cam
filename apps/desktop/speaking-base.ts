import {createHash} from 'node:crypto';
import type {MotionBundle} from '../../packages/avatar-core/src/motion-bundle.js';
import type {SourceMetadata} from './shared.js';
/** Source IDs are aliases; only identical canonical pixels and dimensions permit reuse. */
export function reusableSpeakingBase(bundle:MotionBundle|undefined,source:SourceMetadata):MotionBundle|undefined {
 if(!bundle||bundle.manifest.source.source_sha256!==source.source_sha256||bundle.manifest.source.canonical.width!==source.canonical.width||bundle.manifest.source.canonical.height!==source.canonical.height||createHash('sha256').update(bundle.sourcePng).digest('hex')!==source.source_sha256)return undefined;
 if(bundle.manifest.source.source_id===source.source_id)return bundle;
 return {...bundle,manifest:{...bundle.manifest,source:{...source,canonical:{...source.canonical}}}};
}

/** Retain the source and four required atlases when upgrading an older optional speaking recipe. */
export function requiredMotionBase(bundle:MotionBundle):MotionBundle {
 const {speaking:_speaking,...atlases}=bundle.atlases;
 const {speaking:_count,...distinctFrames}=bundle.stats.distinctFrames;
 return {...bundle,manifest:{...bundle.manifest,clips:bundle.manifest.clips.filter(clip=>clip.id!=='speaking')},atlases,stats:{...bundle.stats,distinctFrames}};
}
