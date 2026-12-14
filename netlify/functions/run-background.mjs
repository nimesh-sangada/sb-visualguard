import {cloudStore} from '../../lib/netlify-store.mjs';import {background} from '../../lib/api.mjs';
export default req=>background(req,cloudStore());
export const config={background:true};
