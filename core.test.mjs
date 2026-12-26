import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {parseLockfile,compareLocks,sourceType,MAX_BYTES} from './core.mjs';
const a=readFileSync(new URL('./baseline.json',import.meta.url),'utf8'), b=readFileSync(new URL('./candidate.json',import.meta.url),'utf8');
const read=text=>JSON.parse(text);
const json=obj=>JSON.stringify(obj);
const empty=(fmt=3)=>({lockfileVersion:fmt,packages:{'':{}}});
const pkg=(version='1.0.0',extra={})=>({version,...extra});
const diff=(a,b)=>compareLocks(json(a),json(b));
const row=(report,path)=>report.packages.find(p=>p.path===path);
test('synthetic sample exact package and review counts',()=>{
  const r=compareLocks(a,b);
  assert.deepEqual(r.counts,{baseline:6,candidate:6,added:1,removed:1,changed:4,review:3,rootChanges:3});
  assert.equal(row(r,'node_modules/demo-router').direction,'upgrade: major');
});
test('same snapshot and key reordering produce no semantic changes',()=>{
  assert.equal(compareLocks(a,a).packages.length,0);
  const x=read(a);x.packages=Object.fromEntries(Object.entries(x.packages).reverse());
  assert.equal(compareLocks(a,json(x)).packages.length,0);
});
test('format v2/v3 accepted, legacy dependencies ignored',()=>{
  const x=read(a);x.lockfileVersion=2;x.dependencies={foo:{version:'999'}};
  const r=compareLocks(a,json(x));assert.equal(r.candidateFormat,2);assert.equal(r.packages.length,0);
});
test('scope declaration changes on untouched node correctly marked',()=>{
  const x=empty(),y=empty();x.packages[''].dependencies={foo:'^1'};y.packages[''].devDependencies={foo:'^1'};
  x.packages['node_modules/foo']=pkg();y.packages['node_modules/foo']=pkg();
  const r=diff(x,y);assert.equal(r.direct.length,1);assert.deepEqual(r.packages[0].changes,['root scope']);assert.equal(r.packages[0].role,'direct');
});
test('requested range changes counted without exposing raw range strings',()=>{
  const x=empty(),y=empty();x.packages[''].dependencies={foo:'git+https://user:DO-NOT-EXPORT@example.invalid'};y.packages[''].dependencies={foo:'^2.0.0'};
  const r=diff(x,y);assert.equal(r.direct.length,1);assert.ok(!json(r).includes('DO-NOT-EXPORT'));
});
test('same version altered source and integrity produce review flags',()=>{
  const r=compareLocks(a,b);
  const c=row(r,'node_modules/demo-codec'),u=row(r,'node_modules/demo-util');
  assert.ok(c.review.includes('same version, different integrity'));assert.ok(u.review.includes('same version, different source'));
  assert.ok(u.review.includes('source category changed'));
});
test('URL credentials and raw integrity never leave report',()=>{
  const x=empty(),y=empty();x.packages['node_modules/foo']=pkg('1.0.0',{resolved:'https://user:TOPSECRET@example.invalid/?token=PRIVATE',integrity:'HASHSECRET'});
  y.packages['node_modules/foo']=pkg('git+https://user:VERSIONSECRET@example.invalid',{resolved:'git+https://user:SECONDSECRET@example.invalid/repo',integrity:'HASHSECRET2'});
  const r=diff(x,y);assert.equal(r.packages[0].after,'[non-semver]');
  for(const key of ['TOPSECRET','PRIVATE','HASHSECRET','SECONDSECRET','VERSIONSECRET','example.invalid'])assert.ok(!json(r).includes(key));
});
test('source classification explicit and conservative',()=>{
  assert.equal(sourceType('https://registry.npmjs.org/foo'),'npm registry (HTTPS)');
  assert.equal(sourceType('https://registry.npmjs.org.evil.invalid/x'),'other HTTPS');
  assert.equal(sourceType('http://registry.npmjs.org/foo'),'HTTP (unencrypted)');
  assert.equal(sourceType('git+https://example.invalid/x'),'git');
  assert.equal(sourceType('file:./x'),'local file');
  assert.equal(sourceType('x',true),'local link');
});
test('integrity removal and new HTTP/install script flagged',()=>{
  const x=empty(),y=empty();
  x.packages['node_modules/foo']=pkg('1.0.0',{resolved:'https://registry.npmjs.org/x',integrity:'abc'});
  y.packages['node_modules/foo']=pkg('1.0.1',{resolved:'http://registry.npmjs.org/x',hasInstallScript:true});
  const r=diff(x,y);assert.ok(r.packages[0].review.includes('integrity field removed'));assert.ok(r.packages[0].review.includes('unencrypted HTTP source added/changed'));assert.ok(r.packages[0].review.includes('install-script flag added'));
});
test('nearest nested scoped package root path differs from hoisted copy',()=>{
  const x=empty(),y=empty();for(const t of [x,y]){
    t.packages[''].dependencies={router:'^1.0.0','@scope/util':'^1.0.0'};
    t.packages['node_modules/router']=pkg('1.0.0',{dependencies:{'@scope/util':'^2.0.0'}});
    t.packages['node_modules/@scope/util']=pkg('1.0.0');
    t.packages['node_modules/router/node_modules/@scope/util']=pkg('2.0.0');
  }
  y.packages['node_modules/router/node_modules/@scope/util'].version='2.1.0';
  const r=diff(x,y);assert.equal(r.packages.length,1);assert.equal(r.packages[0].role,'transitive / other');
  assert.deepEqual(r.packages[0].chain,['node_modules/router','node_modules/router/node_modules/@scope/util']);
});
test('static graph handles cycles and unresolved edges without looping',()=>{
  const x=empty();x.packages[''].dependencies={foo:'1'};
  x.packages['node_modules/foo']=pkg('1.0.0',{dependencies:{bar:'1',missing:'1'}});
  x.packages['node_modules/bar']=pkg('1.0.0',{dependencies:{foo:'1'}});
  const r=diff(x,x);assert.equal(r.graph.beforeReachable,2);assert.equal(r.graph.beforeUnresolved,1);
});
test('new transitive package never incorrectly labelled direct because another copy is a direct dependency',()=>{
  const x=empty(),y=empty();x.packages[''].dependencies={foo:'^1'};y.packages[''].dependencies={foo:'^1'};
  x.packages['node_modules/foo']=pkg();y.packages['node_modules/foo']=pkg();y.packages['node_modules/bar/node_modules/foo']=pkg('2.0.0');
  assert.equal(diff(x,y).packages[0].role,'transitive / other');
});
test('package relocation appears as remove/add, installed paths not merged',()=>{
  const x=empty(),y=empty();x.packages['node_modules/foo']=pkg();y.packages['node_modules/bar/node_modules/foo']=pkg();
  const r=diff(x,y);assert.equal(r.counts.added,1);assert.equal(r.counts.removed,1);
});
test('version direction handles downgrade, prerelease and build metadata',()=>{
  for(const [old,v,label] of [['2.1.0','1.9.9','downgrade: major'],['1.1.1','1.1.2','upgrade: patch'],['1.0.0-beta.1','1.0.0','prerelease changed'],['1.0.0+build1','1.0.0+build2','build metadata only']]){
    const x=empty(),y=empty();x.packages['node_modules/foo']=pkg(old);y.packages['node_modules/foo']=pkg(v);
    assert.equal(diff(x,y).packages[0].direction,label);
  }
});
test('workspace paths hidden rather than disclosing directory name',()=>{
  const x=empty(),y=empty();y.packages['internal/customer-secret']=pkg();
  const r=diff(x,y);assert.equal(r.packages[0].path,'[workspace path]');assert.equal(r.graph.afterWorkspace,1);assert.ok(!json(r).includes('customer-secret'));
});
test('malformed lockfile structures and unsafe path strings rejected',()=>{
  for(const invalid of ['{','null','[]','{}','{"lockfileVersion":1,"packages":{"":{}}}','{"lockfileVersion":3,"packages":{}}','{"lockfileVersion":3,"packages":{"":{},"../evil":{}}}','{"lockfileVersion":3,"packages":{"":{},"node_modules/<img>":{}}}','{"lockfileVersion":3,"packages":{"":{},"node_modules/foo":{"integrity":123}}}','{"lockfileVersion":3,"packages":{"":{},"node_modules/foo":{"dev":"yes"}}}','{"lockfileVersion":3,"packages":{"":{"dependencies":{"foo":[]}}}}','{"lockfileVersion":3,"packages":{"":{},"__proto__":{}}}'])
    assert.throws(()=>parseLockfile(invalid));
});
test('input limits and BOM handling',()=>{
  assert.equal(parseLockfile('\uFEFF'+a).version,3);
  assert.throws(()=>parseLockfile('x'.repeat(MAX_BYTES+1)),/8 MiB/);
  const x=empty();for(let i=0;i<20001;i++)x.packages['node_modules/p'+i]=pkg();
  assert.throws(()=>parseLockfile(json(x)),/20,000/);
});
test('CLI valid sample and privacy gate',()=>{
  const cwd=new URL('.',import.meta.url);
  const run=args=>spawnSync(process.execPath,['cli.mjs',...args],{cwd,encoding:'utf8'});
  const r=run(['baseline.json','candidate.json']);assert.equal(r.status,0);assert.equal(JSON.parse(r.stdout).counts.review,3);
  assert.equal(run(['baseline.json','candidate.json','--fail-on-review']).status,2);
  assert.equal(run(['baseline.json','baseline.json','--fail-on-review']).status,0);
  assert.equal(run(['not-a-file','candidate.json']).status,1);
});
test('workspace substring cannot masquerade as node_modules boundary',()=>{
  const text=JSON.stringify({lockfileVersion:3,packages:{'':{},'xnode_modules/private':{version:'1.0.0'}}});
  const result=compareLocks(JSON.stringify({lockfileVersion:3,packages:{'':{}}}),text);
  assert.equal(result.graph.afterWorkspace,1);
  assert.equal(result.packages[0].role,'workspace');
  assert.equal(result.packages[0].path,'[workspace path]');
});
