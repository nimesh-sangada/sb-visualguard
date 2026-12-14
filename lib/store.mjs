import {randomUUID} from 'node:crypto';
export const id=()=>randomUUID();
export const empty=()=>({projects:[],runs:[],audit:[]});
export async function state(store){return (await store.getWithMetadata('workspace',{type:'json'}))?.data??empty()}
export async function update(store,fn){for(let i=0;i<15;i++){const old=await store.getWithMetadata('workspace',{type:'json'});const s=old?.data??empty();const result=fn(s);const res=await store.setJSON('workspace',s,old?{onlyIfMatch:old.etag}:{onlyIfNew:true});if(res.modified)return result;}throw new Error('Workspace busy; retry.');}
export function audit(s,actor,action,details){s.audit.unshift({at:new Date().toISOString(),actor,action,details});s.audit=s.audit.slice(0,300)}
