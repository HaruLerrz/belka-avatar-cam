/** One-use, main-owned handoff from the disk parser to document metadata validation.
 * IPC documents are structured clones and cannot match the captured identity.
 * A digest/source mismatch consumes the ticket and forces ordinary full parsing.
 */
import type {SourceMetadata} from '../../packages/avatar-core/src/asset-plan.js';
import {importMotionBundle,motionBundleDigest,type MotionBundle,type MotionBundleImportOptions} from '../../packages/avatar-core/src/motion-bundle.js';
export function createStartupBundleHandoff(decodePng:MotionBundleImportOptions['decodePng']){
 let ticket:{bundle:MotionBundle;digest:string;source:string}|undefined;
 return {
  read(files:Parameters<typeof importMotionBundle>[0],source:SourceMetadata):MotionBundle{
   ticket=undefined;
   const bundle=importMotionBundle(files,{decodePng,expectedSource:source});
   ticket={bundle,digest:motionBundleDigest(bundle),source:JSON.stringify(bundle.manifest.source)};
   return bundle;
  },
  take(bundle:MotionBundle,source:SourceMetadata):MotionBundle|undefined{
   const captured=ticket;ticket=undefined;
   if(!captured||captured.bundle!==bundle||captured.source!==JSON.stringify(source)||captured.digest!==motionBundleDigest(bundle))return undefined;
   return bundle;
  },
  clear(){ticket=undefined;}
 };
}
