// Lockfile Lens Local: read-only semantic comparison of npm lockfile v2/v3.
// npm install paths are identities, not merely package names.
export const MAX_BYTES = 8 * 1024 * 1024;
export const MAX_PACKAGES = 20_000;
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const categories=['dependencies','devDependencies','optionalDependencies','peerDependencies'];
const flags=['dev','optional','devOptional','inBundle','hasInstallScript','link','hasShrinkwrap'];
const packageName = /^(?:@[a-zA-Z0-9._~-]+\/)?[a-zA-Z0-9._~-]+$/;
const safeVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const safeSegment = x => !!x && x!=='.' && x!=='..' && x!=='__proto__' && x!=='prototype' && x!=='constructor' && /^[a-zA-Z0-9@._~-]+$/.test(x);
function validPath(path){
  return path.length<=2048 && path.split('/').every(safeSegment);
}
function installedBoundary(path) {
  const match=/(^|\/)node_modules\//.exec(path);
  return match?match.index+match[1].length:-1;
}
function displayPath(path) {
  // Hide workspace directory names; paths can still reveal package names.
  const nm=installedBoundary(path);
  return nm>=0?path.slice(nm):'[workspace path]';
}
function parseDeclaration(obj,category){
  if(!own(obj,category))return new Map();
  if(!record(obj[category]))throw new Error('Invalid dependency declaration map.');
  const rows=Object.entries(obj[category]);
  if(rows.length>MAX_PACKAGES)throw new Error('Too many dependency entries.');
  for(const [name,value] of rows){
    if(!packageName.test(name) || name.length>214 || typeof value!=='string' || value.length>4096)
      throw new Error('Invalid dependency declaration.');
  }
  return new Map(rows);
}
export function parseLockfile(text){
  if(typeof text!=='string' || text.length>MAX_BYTES || new TextEncoder().encode(text).length>MAX_BYTES)
    throw new Error('Input exceeds the 8 MiB limit.');
  let doc;
  try { doc=JSON.parse(text.replace(/^\uFEFF/,'')); } catch{throw new Error('Invalid JSON lockfile.');}
  if(!record(doc)||![2,3].includes(doc.lockfileVersion)||!record(doc.packages)||!own(doc.packages,'')||!record(doc.packages['']))
    throw new Error('Expected npm package-lock v2/v3 including packages and the root entry.');
  const rows=Object.entries(doc.packages);
  if(rows.length-1>MAX_PACKAGES)throw new Error('Input exceeds the 20,000 package entry limit.');
  const root=doc.packages[''];
  const declarations=Object.fromEntries(categories.map(c=>[c,parseDeclaration(root,c)]));
  const entries=new Map();
  let workspaceEntries=0;
  let edgeBudget=100_000;
  for(const [path,p] of rows){
    if(path==='')continue;
    if(!validPath(path)||!record(p))throw new Error('Invalid relative package path or entry.');
    for(const k of ['version','resolved','integrity','name']){
      if(own(p,k)&&(typeof p[k]!=='string'||p[k].length>4096))throw new Error('Invalid package metadata.');
    }
    for(const k of flags)if(own(p,k)&&typeof p[k]!=='boolean')throw new Error('Invalid package flag.');
    const deps=Object.fromEntries(categories.map(c=>[c,parseDeclaration(p,c)]));
    edgeBudget-=Object.values(deps).reduce((sum,v)=>sum+v.size,0);
    if(edgeBudget<0) throw new Error('Too many dependency declarations.');
    if(installedBoundary(path)<0)workspaceEntries++;
    entries.set(path,{...p,deps});
  }
  return {version:doc.lockfileVersion,declarations,entries,workspaceEntries};
}
export function sourceType(resolved,link=false){
  if(link)return 'local link';
  if(resolved===undefined||resolved==='')return 'unspecified';
  if(/^file:|^\.\.?\/|^\//i.test(resolved))return 'local file';
  if(/^git[+:]|^git@|^ssh:|^github:|^gitlab:|^bitbucket:/i.test(resolved))return 'git';
  try {
    const u=new URL(resolved);
    if(u.protocol==='https:')return u.hostname==='registry.npmjs.org'?'npm registry (HTTPS)':'other HTTPS';
    if(u.protocol==='http:')return 'HTTP (unencrypted)';
  } catch{}
  return 'other source';
}
const viewVersion = p => p?.version===undefined?'—':safeVersion.test(p.version)?p.version:'[non-semver]';
const same = (a,b) => a===b;
const sorted = set => [...set].sort((a,b)=>a<b?-1:a>b?1:0);
function namesForRoot(lock){
  const out=new Map();
  for(const c of categories)for(const [n,s] of lock.declarations[c]){
    if(!out.has(n))out.set(n,{});
    out.get(n)[c]=s;
  }
  return out;
}
function directScopes(lock,path){
  if(!path.startsWith('node_modules/'))return [];
  const n=path.slice(13);
  if(!packageName.test(n))return [];
  return categories.filter(c=>lock.declarations[c].has(n));
}
// Static nearest-ancestor installed-path lookup for regular dependencies. Does not
// emulate npm peer hoisting, symlinks, exports, or workspace linking.
function resolvePath(lock,path,name){
  let base=path;
  while(base!==null){
    const candidate=(base?base+'/':'')+'node_modules/'+name;
    if(lock.entries.has(candidate))return candidate;
    const i=base.lastIndexOf('/node_modules/');
    if(i>=0)base=base.slice(0,i);
    else if(base)base='';
    else base=null;
  }
  return null;
}
function graph(lock){
  const parents=new Map(),edges=new Map();
  let unresolved=0;
  const roots=namesForRoot(lock);
  const queue=[];
  for(const n of sorted(roots.keys())){
    const path=resolvePath(lock,'',n);
    if(!path){unresolved++;continue;}
    if(!parents.has(path)){parents.set(path,null);queue.push(path);}
  }
  for(const [path,p] of lock.entries){
    if(p.link||installedBoundary(path)<0)continue;
    const deps=new Set([...p.deps.dependencies.keys(),...p.deps.optionalDependencies.keys()]);
    const next=[];
    for(const n of sorted(deps)){
      const child=resolvePath(lock,path,n);
      if(child)next.push(child);else unresolved++;
    }
    edges.set(path,next);
  }
  for(let i=0;i<queue.length;i++){
    const parent=queue[i];
    for(const child of edges.get(parent)||[]){
      if(parents.has(child))continue;
      parents.set(child,parent);queue.push(child);
    }
  }
  return {parents,unresolved,reachable:parents.size};
}
function pathChain(g,path){
  if(!g.parents.has(path))return [];
  const result=[];
  let p=path;
  while(p!==null && result.length<20){result.unshift(displayPath(p));p=g.parents.get(p);}
  if(p!==null)result.unshift('…');
  return result;
}
function releaseDirection(a,b){
  if(!a || !b || !safeVersion.test(a) || !safeVersion.test(b))return 'non-semver / unknown';
  const strip = x=>x.split('+')[0];
  const parse = x => {const [base,...rest]=strip(x).split('-');return [base.split('.').map(BigInt),rest.join('-')?rest.join('-').split('.'):null];};
  const [aa,ap]=parse(a),[bb,bp]=parse(b);
  for(let i=0;i<3;i++)if(aa[i]!==bb[i])return (bb[i]>aa[i]?'upgrade: ':'downgrade: ')+['major','minor','patch'][i];
  if(JSON.stringify(ap)===JSON.stringify(bp))return 'build metadata only';
  // This is a label, not a semver ordering claim for prerelease identifiers.
  return 'prerelease changed';
}
function mapEqual(a,b){
  return a.size===b.size&&[...a].every(([k,v])=>b.get(k)===v);
}
function metadataChanges(a,b){
  if(!a||!b)return [];
  const changes=[];
  for(const key of ['version','resolved','integrity','name'])if(!same(a[key],b[key]))changes.push(key==='resolved'?'source':key);
  for(const key of flags)if(Boolean(a[key])!==Boolean(b[key]))changes.push(key);
  for(const c of categories)if(!mapEqual(a.deps[c],b.deps[c]))changes.push(c);
  return changes;
}
function riskReasons(a,b,changes,status){
  if(!b)return [];
  const reason=[];
  const oldType=a?sourceType(a.resolved,a.link):'—';
  const newType=sourceType(b.resolved,b.link);
  if(newType==='HTTP (unencrypted)' && (!a || changes.includes('source')))reason.push('unencrypted HTTP source added/changed');
  if((status==='added'||changes.includes('source')||changes.includes('link'))&&['git','local file','local link','other source','other HTTPS'].includes(newType))reason.push('non-default source added/changed');
  if(a && oldType!==newType)reason.push('source category changed');
  if(a&&changes.includes('source')&&a.version===b.version)reason.push('same version, different source');
  if(a&&changes.includes('integrity')&&a.version===b.version)reason.push('same version, different integrity');
  if(a?.integrity&&!b.integrity)reason.push('integrity field removed');
  if(b.hasInstallScript&&!a?.hasInstallScript)reason.push('install-script flag added');
  // No integrity field for local links / Git is common; avoid a blanket alert.
  if((status==='added'||changes.includes('source'))&&newType==='npm registry (HTTPS)'&&!b.integrity)reason.push('registry entry has no integrity field');
  return reason;
}
export function compareLocks(baseline,candidate){
  const before=typeof baseline==='string'?parseLockfile(baseline):baseline;
  const after=typeof candidate==='string'?parseLockfile(candidate):candidate;
  const bg=graph(before),ag=graph(after);
  const direct=[];
  const bd=namesForRoot(before),ad=namesForRoot(after);
  for(const name of sorted(new Set([...bd.keys(),...ad.keys()]))){
    const a=bd.get(name),b=ad.get(name);
    if(a&&b&&categories.every(c=>a[c]===b[c]))continue;
    direct.push({name,status:!a?'added':!b?'removed':'changed',before:a?Object.keys(a):[],after:b?Object.keys(b):[]});
  }
  const packages=[];
  for(const path of sorted(new Set([...before.entries.keys(),...after.entries.keys()]))){
    const a=before.entries.get(path),b=after.entries.get(path);
    const changes=metadataChanges(a,b);
    // Root declaration scope changes can matter even if installed entry is untouched.
    const dsA=a?directScopes(before,path):[],dsB=b?directScopes(after,path):[];
    if(a&&b&&JSON.stringify(dsA)!==JSON.stringify(dsB))changes.push('root scope');
    if(a&&b&&!changes.length)continue;
    const status=!a?'added':!b?'removed':'changed';
    packages.push({
      path:displayPath(path),status,role:(dsA.length||dsB.length)?'direct':installedBoundary(path)>=0?'transitive / other':'workspace',
      before:viewVersion(a),after:viewVersion(b),
      direction:a&&b&&changes.includes('version')?releaseDirection(a.version,b.version):null,
      previousSource:a?sourceType(a.resolved,a.link):'—',source:b?sourceType(b.resolved,b.link):'—',
      changes,review:riskReasons(a,b,changes,status),
      chain:pathChain(b?ag:bg,path)
    });
  }
  const count=status=>packages.filter(p=>p.status===status).length;
  return {schemaVersion:1,baselineFormat:before.version,candidateFormat:after.version,
    counts:{baseline:before.entries.size,candidate:after.entries.size,added:count('added'),removed:count('removed'),changed:count('changed'),review:packages.filter(p=>p.review.length).length,rootChanges:direct.length},
    graph:{beforeReachable:bg.reachable,afterReachable:ag.reachable,beforeUnresolved:bg.unresolved,afterUnresolved:ag.unresolved,beforeWorkspace:before.workspaceEntries,afterWorkspace:after.workspaceEntries},
    direct,packages};
}
