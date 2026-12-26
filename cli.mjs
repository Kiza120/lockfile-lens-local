#!/usr/bin/env node
import {open} from 'node:fs/promises';
import {compareLocks,MAX_BYTES} from './core.mjs';
function fail(message) { console.error(message);process.exitCode=1; }
async function boundedRead(path){
  const file=await open(path,'r');
  try{
    if(!(await file.stat()).isFile())throw new Error('Expected regular input files.');
    const buffer=Buffer.alloc(MAX_BYTES+1);
    let offset=0;
    while(offset<buffer.length){
      const {bytesRead}=await file.read(buffer,offset,buffer.length-offset,null);
      if(!bytesRead)break; offset+=bytesRead;
    }
    if(offset>MAX_BYTES)throw new Error('Input exceeds the 8 MiB limit.');
    return new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,offset));
  } finally {await file.close();}
}
const args=process.argv.slice(2);
const gate=args.includes('--fail-on-review');
const files=args.filter(x=>x!=='--fail-on-review');
if(args.includes('--help')||args.includes('-h')){
  console.log('Usage: node cli.mjs baseline.json candidate.json [--fail-on-review]\nJSON to stdout. Exit 2 if review signals exist and gate enabled; 1 malformed/unreadable input.');
}else if(files.length!==2||files.some(x=>x.startsWith('--'))) fail('Expected two npm lockfile paths. See --help.');
else try{
  const result=compareLocks(await boundedRead(files[0]),await boundedRead(files[1]));
  console.log(JSON.stringify(result,null,2));
  if(gate&&result.counts.review)process.exitCode=2;
} catch(e){ fail(e.code?'Could not read input files.':e.message); }
