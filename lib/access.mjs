import {scryptSync,randomBytes,timingSafeEqual} from 'node:crypto';
export const account=(s,a)=>(s.users||[]).find(u=>u.id===a&&!u.disabled);
export const roleOf=(s,a)=>a==='reviewer'?'reviewer':a==='developer'?'developer':account(s,a)?.role;
export const isAdmin=(s,a)=>['reviewer','admin'].includes(roleOf(s,a));
export const canAccess=(s,a,p)=>!!p&&(isAdmin(s,a)||roleOf(s,a)==='developer'&&(p.owner===a||(p.members||[]).includes(a)||(a==='developer'&&!p.owner)));
export const assertAccess=(s,a,p)=>{if(!canAccess(s,a,p))throw Error('Project unavailable or not assigned.');return p};
export const assertAdmin=(s,a)=>{if(!isAdmin(s,a))throw Error('Admin permission required.')};
export function hashPassword(p){if(typeof p!=='string'||p.length<16||p.length>200)throw Error('Password must be 16–200 characters.');const salt=randomBytes(16).toString('hex');return salt+':'+scryptSync(p,salt,64).toString('hex')}
export function verifyPassword(p,h){try{if(typeof p!=='string'||p.length>200)return false;const [salt,key]=h.split(':');return timingSafeEqual(scryptSync(p,salt,64),Buffer.from(key,'hex'))}catch{return false}}
export const publicUser=u=>({id:u.id,email:u.email,name:u.name,role:u.role,disabled:!!u.disabled});
