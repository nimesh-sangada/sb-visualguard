import {access} from 'node:fs/promises';
for(const p of ['public/index.html','public/app.js','public/styles.css','netlify/functions/api.mjs','netlify/functions/run-background.mjs']) await access(p);
console.log('Static assets ready; Netlify bundles functions separately.');
