import { randomUUID } from 'node:crypto';
import {imageMetadata,imageWebp} from '@/lib/image-tools';
import {writeUpload,deleteUpload} from '@/lib/uploads';
import { db,maintenance } from './db';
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
    await deleteUpload(filename).catch(()=>{});
  }
}
export async function saveAvatar(userId:string,bytes:Buffer){
  writable();
  if(bytes.length>12_000_000)throw new HttpError('Choose a photo smaller than 12 MB.',413);
  const metadata=await imageMetadata(bytes).catch(()=>{throw new HttpError('Try a JPEG, PNG, WebP, or AVIF photo.');});
  if(!['jpeg','png','webp','avif','heif','gif'].includes(metadata.format||''))throw new HttpError('Try a JPEG, PNG, WebP, or AVIF photo.');
  const photo=await imageWebp(bytes,{width:512,height:512,cover:true,quality:85}).catch(()=>{throw new HttpError('This photo could not be read. Try a JPEG or PNG version.');});
  const image=`/api/avatar/${randomUUID()}`,filename=avatarFilename(image)!;
  await writeUpload(filename,photo);
  let previous:string|null=null;
  try{
    db().transaction(()=>{
      writable();
      const person=db().prepare('SELECT image FROM user WHERE id=?').get(userId) as {image:string|null}|undefined;
      if(!person)throw new HttpError('Please sign in again.',401);
      previous=person.image;
      db().prepare('UPDATE user SET image=?,updatedAt=? WHERE id=?').run(image,Date.now(),userId);
    })();
  }catch(error){await deleteUpload(filename).catch(()=>{});throw error;}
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
