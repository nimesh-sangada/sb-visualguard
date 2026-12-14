import {getStore} from '@netlify/blobs';
import {neon} from '@neondatabase/serverless';
import {neonStore} from './neon-store.mjs';
export function cloudStore(){const name=process.env.VG_STORE_NAME||'visualguard-v1';const blobs=getStore({name,consistency:'strong'});if(!process.env.DATABASE_URL)throw Error('Set DATABASE_URL and initialize Neon schema.');return neonStore(neon(process.env.DATABASE_URL),blobs,name)}
