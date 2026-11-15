import fs from 'node:fs/promises';
import path from 'node:path';
import {dataDir} from './db';
import {uploadKey} from './upload-key';

const filename=(key:string)=>path.join(dataDir(),'uploads',uploadKey(key));
export const readUpload=(key:string)=>fs.readFile(filename(key));
export async function writeUpload(key:string,bytes:Buffer){
  const file=filename(key);
  await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700});
  await fs.writeFile(file,bytes,{mode:0o600,flag:'wx'});
}
export const deleteUpload=(key:string)=>fs.unlink(filename(key));
