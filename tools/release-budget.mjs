/** Enforce local release storage before writing a new delivery. */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
export const MAX_DELIVERY_BYTES=200_000_000;
export const MAX_RELEASE_BYTES=1_200_000_000;
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','release');
export function releaseBytes(root=ROOT){
 const resolved=path.resolve(root);if(resolved!==ROOT)throw new Error('Release budget only covers the project release folder');
 if(!fs.existsSync(resolved))return 0;
 let total=0;const pending=[resolved];
 while(pending.length){for(const item of fs.readdirSync(pending.pop(),{withFileTypes:true})){const file=path.join(item.parentPath,item.name),stat=fs.lstatSync(file);if(stat.isSymbolicLink())throw new Error('Release folder contains a reparse path');if(stat.isDirectory())pending.push(file);else if(stat.isFile())total+=stat.size;else throw new Error('Unknown release entry');}}
 return total;
}
export function assertReleaseBudget(proposedBytes){
 if(!Number.isSafeInteger(proposedBytes)||proposedBytes<0)throw new Error('Delivery size must be measured before writing');
 if(proposedBytes>MAX_DELIVERY_BYTES)throw new Error('Delivery exceeds 200 MB; revise the package before producing it');
 const existing=releaseBytes();if(existing+proposedBytes>MAX_RELEASE_BYTES)throw new Error('Release folder would exceed 1.2 GB; retire superseded artifacts before producing another');
 return {existingBytes:existing,proposedBytes,maxDeliveryBytes:MAX_DELIVERY_BYTES,maxReleaseBytes:MAX_RELEASE_BYTES};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify({releaseBytes:releaseBytes(),maxDeliveryBytes:MAX_DELIVERY_BYTES,maxReleaseBytes:MAX_RELEASE_BYTES}));
