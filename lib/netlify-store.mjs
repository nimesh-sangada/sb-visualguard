import {getStore} from '@netlify/blobs';
export function cloudStore(){return getStore({name:process.env.VG_STORE_NAME||'visualguard-v1',consistency:'strong'})}
