import {comparePNG} from './png.mjs';
// Local compute service: compare original PNG bytes without sending client screenshots to another vendor.
export function compareScreenshots(before,after,threshold=24){return comparePNG(before,after,threshold)}
