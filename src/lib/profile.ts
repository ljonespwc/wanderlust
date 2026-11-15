import { randomUUID } from 'node:crypto';
import {imageMetadata,imageWebp} from '@/lib/image-tools';
import {writeUpload,deleteUpload} from '@/lib/uploads';
import {first,commit} from '@/lib/sql';
import {query,hasUncertainWrite} from './sql-types';
import {writableGuard} from './sql-access';
import {HttpError} from './errors';
import {avatarFilename} from './avatar-values';
export {avatarFilename} from './avatar-values';
async function writable(){const guard=writableGuard();if(!await first(guard.query))throw guard.error;}
async function updateAvatar(userId:string,image:string|null){
  // Capture the replaced object and change its reference in one transaction.
  const [previous]=await commit([
    query('SELECT image FROM user WHERE id=?',userId),
    query('UPDATE user SET image=?,updatedAt=? WHERE id=?',image,Date.now(),userId)
  ],[writableGuard(),{query:query('SELECT 1 FROM user WHERE id=?',userId),error:new HttpError('Please sign in again.',401)}]);
  return (previous[0] as {image:string|null}).image;
}
async function discard(image:unknown){
  const filename=avatarFilename(image);
  if(filename&&!await first(query('SELECT id FROM user WHERE image=?',String(image)))){
    // A saved avatar remains usable even if removing an older file fails.
    await deleteUpload(filename).catch(()=>{});
  }
}
export async function saveAvatar(userId:string,bytes:Buffer){
  await writable();
  if(bytes.length>12_000_000)throw new HttpError('Choose a photo smaller than 12 MB.',413);
  const metadata=await imageMetadata(bytes).catch(()=>{throw new HttpError('Try a JPEG, PNG, WebP, or AVIF photo.');});
  if(!['jpeg','png','webp','avif','heif','gif'].includes(metadata.format||''))throw new HttpError('Try a JPEG, PNG, WebP, or AVIF photo.');
  const photo=await imageWebp(bytes,{width:512,height:512,cover:true,quality:85}).catch(()=>{throw new HttpError('This photo could not be read. Try a JPEG or PNG version.');});
  const image=`/api/avatar/${randomUUID()}`,filename=avatarFilename(image)!;
  await writeUpload(filename,photo);
  let previous:string|null=null;
  try{
    previous=await updateAvatar(userId,image);
  }catch(error){if(!hasUncertainWrite(error))await deleteUpload(filename).catch(()=>{});throw error;}
  await discard(previous);
  return image;
}
export async function removeAvatar(userId:string){
  const previous=await updateAvatar(userId,null);
  await discard(previous);
}
