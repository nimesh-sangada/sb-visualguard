import {cloudStore} from '../../lib/netlify-store.mjs';import {background} from '../../lib/api.mjs';
export default async req=>{try{return await background(req,cloudStore())}catch{console.error('Background storage or capture initialization failed');return Response.json({error:'Background processing failed'},{status:503})}};
export const config={background:true};
