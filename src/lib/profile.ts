import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { db,dataDir,maintenance } from './db';
import { HttpError } from './auth';

export function avatarFilename(image:unknown):string|null {
  if(typeof image!=='string')return null;
  const match=/^\/api\/avatar\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.exec(image);
  return match?`avatar-${match[1]}.webp`:null;
}
function writable(){if(maintenance())throw new HttpError('A backup is in progress. Please try again shortly.',503);}
async function discard(image:unknown){
  const filename=avatarFilename(image);
  if(filename&&!db().prepare('SELECT id FROM user WHERE image=?').get(image)){
    // A saved avatar remains usable even if removing an older file fails.
    await fs.unlink(path.join(dataDir(),'uploads',filename)).catch(()=>{});
  }
}
export async function saveAvatar(userId:string,bytes:Buffer){
  writable();
  if(bytes.length>12_000_000)throw new HttpError('Choose a photo smaller than 12 MB.',413);
  const options={limitInputPixels:40_000_000};
  const metadata=await sharp(bytes,options).metadata().catch(()=>{throw new HttpError('Try a JPEG, PNG, WebP, or AVIF photo.');});
  if(!['jpeg','png','webp','avif','heif','gif'].includes(metadata.format||''))throw new HttpError('Try a JPEG, PNG, WebP, or AVIF photo.');
  const photo=await sharp(bytes,options).rotate().resize(512,512,{fit:'cover',position:'centre'}).webp({quality:85}).toBuffer().catch(()=>{throw new HttpError('This photo could not be read. Try a JPEG or PNG version.');});
  const image=`/api/avatar/${randomUUID()}`,filename=avatarFilename(image)!;
  const directory=path.join(dataDir(),'uploads');await fs.mkdir(directory,{recursive:true,mode:0o700});
  await fs.writeFile(path.join(directory,filename),photo,{mode:0o600,flag:'wx'});
  let previous:string|null=null;
  try{
    db().transaction(()=>{
      writable();
      const person=db().prepare('SELECT image FROM user WHERE id=?').get(userId) as {image:string|null}|undefined;
      if(!person)throw new HttpError('Please sign in again.',401);
      previous=person.image;
      db().prepare('UPDATE user SET image=?,updatedAt=? WHERE id=?').run(image,Date.now(),userId);
    })();
  }catch(error){await fs.unlink(path.join(directory,filename)).catch(()=>{});throw error;}
  await discard(previous);
  return image;
}
export async function removeAvatar(userId:string){
  const previous=db().transaction(()=>{
    writable();
    const person=db().prepare('SELECT image FROM user WHERE id=?').get(userId) as {image:string|null}|undefined;
    if(!person)throw new HttpError('Please sign in again.',401);
    db().prepare('UPDATE user SET image=NULL,updatedAt=? WHERE id=?').run(Date.now(),userId);
    return person.image;
  })();
  await discard(previous);
}
