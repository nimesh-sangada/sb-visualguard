import {cloudStore} from '../../lib/netlify-store.mjs';import {api} from '../../lib/api.mjs';
export default req=>api(req,cloudStore());
