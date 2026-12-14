import {cloudStore} from '../../lib/netlify-store.mjs';import {api} from '../../lib/api.mjs';
export default async req=>{try{return await api(req,cloudStore())}catch{return Response.json({error:'Storage initialization failed. Verify DATABASE_URL and Neon schema.'},{status:503})}};
