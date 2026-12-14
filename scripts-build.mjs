import {access,readdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
for(const p of ['public/index.html','public/app.js','public/styles.css','netlify/functions/api.mjs','netlify/functions/run-background.mjs']) await access(p);
const files=['public/app.js','local.mjs',...(await readdir('lib')).filter(f=>f.endsWith('.mjs')).map(f=>'lib/'+f),...(await readdir('netlify/functions')).filter(f=>f.endsWith('.mjs')).map(f=>'netlify/functions/'+f)];
for(const f of files){const res=spawnSync(process.execPath,['--check',f],{stdio:'inherit'});if(res.status!==0)throw Error('Syntax check failed: '+f)}
console.log('Static assets and JavaScript syntax verified; Netlify bundles functions separately.');
