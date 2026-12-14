import {createHmac,timingSafeEqual,createHash} from 'node:crypto';
const eq=(a,b)=>timingSafeEqual(createHash('sha256').update(String(a)).digest(),createHash('sha256').update(String(b)).digest());
function secret(){const v=process.env.SESSION_SECRET;if(!v||v.length<32)throw new Error('Set SESSION_SECRET (32+ characters).');return v}
const mac=v=>createHmac('sha256',secret()).update(v).digest('base64url');
export function issue(identity){const raw=Buffer.from(JSON.stringify({role:identity,exp:Date.now()+8*3600000})).toString('base64url');return raw+'.'+mac(raw)}
export function login(role,password){if(!['reviewer','developer'].includes(role))return null;const p=process.env[role.toUpperCase()+'_PASSWORD'];if(!p||p.length<16||!eq(p,password))return null;return issue(role)}
export function actor(req){try{const token=req.headers.get('cookie')?.match(/(?:^|;\s*)vg_session=([^;]+)/)?.[1];if(!token)return null;const [raw,sig]=token.split('.');if(!raw||!sig||!eq(mac(raw),sig))return null;const x=JSON.parse(Buffer.from(raw,'base64url'));return x.exp>Date.now()&&(['reviewer','developer'].includes(x.role)||/^[a-f0-9-]{36}$/.test(x.role))?x.role:null}catch{return null}}
export function cookie(token,local=false){return `vg_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token?28800:0}${local?'':'; Secure'}`}
export const sameOrigin=req=>{const o=req.headers.get('origin');return !o||o===new URL(req.url).origin};
