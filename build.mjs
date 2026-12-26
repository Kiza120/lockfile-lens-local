import {readFileSync,writeFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const core=read('./core.mjs').replace(/^export /gm,'');
const asLiteral=x=>JSON.stringify(x).replaceAll('<','\\u003c').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029');
const demo='const DEMO_BASE='+asLiteral(read('./baseline.json'))+';\nconst DEMO_CANDIDATE='+asLiteral(read('./candidate.json'))+';';
const html=read('./web.template.html').replace('/*CORE*/',()=>core).replace('/*DEMO*/',()=>demo);
writeFileSync(new URL('./index.html',import.meta.url),html);
