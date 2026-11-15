import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {uploadKey} from '../src/lib/upload-key';

// Operator-only transfer. The destination must be private and have no active
// writers. Existing immutable objects are read and compared, never replaced.
const [source,bucket,output,...extra]=process.argv.slice(2);
if(!source||!bucket||!output||extra.length||!/^wanderlust-(?:staging|production|rehearsal|restore)-uploads$/.test(bucket))throw new Error('Usage: tsx scripts/transfer-cloudflare-media.ts VERIFIED_EXPORT WANDERLUST_BUCKET NEW_PRIVATE_READBACK_DIRECTORY');
const manifest=JSON.parse(await fs.readFile(path.join(source,'manifest.json'),'utf8')) as {objects:Record<string,{bytes:number;sha256:string}>};
const hash=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
const names=Object.keys(manifest.objects);
for(const name of names){
  uploadKey(name);if(!name.endsWith('.webp'))throw new Error('Review the MIME type of a non-WebP source object.');
  const bytes=await fs.readFile(path.join(source,'uploads',name)),expected=manifest.objects[name];
  if(bytes.length!==expected.bytes||hash(bytes)!==expected.sha256)throw new Error('Source media does not match its verified manifest.');
}
await fs.mkdir(output,{mode:0o700});await fs.mkdir(path.join(output,'uploads'),{mode:0o700});
const run=async(args:string[])=>promisify(execFile)(process.execPath,['node_modules/wrangler/bin/wrangler.js','r2','object',...args,'--remote','--env',''],{timeout:60_000,maxBuffer:1024*1024});
let uploaded=0,existing=0,verified=0;
for(const name of names){
  const object=bucket+'/'+name,target=path.join(output,'uploads',name);
  try{await run(['get',object,'--file',target]);existing++;}
  catch(error){
    if(!String((error as {stderr?:string}).stderr).includes('The specified key does not exist.'))throw new Error('R2 read failed; transfer stopped without replacing existing objects.');
    try{await run(['put',object,'--file',path.join(source,'uploads',name),'--content-type','image/webp','--cache-control','private, no-store']);uploaded++;await run(['get',object,'--file',target]);}
    catch{throw new Error('R2 upload/readback failed; keep this partial output for inspection.');}
  }
  await fs.chmod(target,0o600);
  const bytes=await fs.readFile(target),expected=manifest.objects[name];
  if(bytes.length!==expected.bytes||hash(bytes)!==expected.sha256)throw new Error('R2 object differs from the source; it was not overwritten.');
  verified++;if(verified%10===0)console.log(`${verified}/${names.length} cloud media objects verified`);
}
const result={bucket,uploaded,existing,verified,allBytesAndHashesMatch:true};
await fs.writeFile(path.join(output,'media-verification.json'),JSON.stringify(result,null,2)+'\n',{mode:0o600,flag:'wx'});
console.log(JSON.stringify(result));
