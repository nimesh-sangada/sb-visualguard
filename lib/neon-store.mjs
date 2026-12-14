// Neon metadata, private Blob binary artifacts. CAS preserves concurrent writes.
export function neonStore(sql, artifacts, namespace){
 const key=k=>`${namespace}:${k}`;
 return {
 async getWithMetadata(k,{type}={}){const rows=await sql`SELECT value, revision::text AS etag FROM vg_records WHERE key=${key(k)}`;return rows.length?{etag:rows[0].etag,data:type==='json'?rows[0].value:JSON.stringify(rows[0].value)}:null},
 async setJSON(k,v,o={}){const value=JSON.stringify(v);let rows;if(o.onlyIfNew)rows=await sql`INSERT INTO vg_records(key,value) VALUES(${key(k)},${value}::jsonb) ON CONFLICT DO NOTHING RETURNING revision::text AS etag`;else if(o.onlyIfMatch)rows=await sql`UPDATE vg_records SET value=${value}::jsonb,revision=revision+1 WHERE key=${key(k)} AND revision=${o.onlyIfMatch}::bigint RETURNING revision::text AS etag`;else rows=await sql`INSERT INTO vg_records(key,value) VALUES(${key(k)},${value}::jsonb) ON CONFLICT(key) DO UPDATE SET value=excluded.value,revision=vg_records.revision+1 RETURNING revision::text AS etag`;return {modified:!!rows.length,etag:rows[0]?.etag}},
 legacyWorkspace:()=>artifacts.getWithMetadata("workspace",{type:"json"}),set:(k,v)=>artifacts.set(k,v),get:(k,o)=>artifacts.get(k,o)
 }
}
