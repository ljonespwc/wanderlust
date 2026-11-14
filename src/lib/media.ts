import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { db, dataDir, now, maintenance } from './db';
import { getIdea, getTrip } from './store';
import { HttpError } from './auth';
import { recordActivity } from './companion';
import { publicGet } from './public-fetch';
import {previewImageUrls,usablePreviewSize} from './image-preview';
export async function saveImage(bytes:Buffer,tripId:string,ideaId:string|null,alt:string,source='',actorId?:string,makeCover=false) {
  if(maintenance())throw new HttpError('A backup is in progress. Please try again shortly.',503);
  getTrip(tripId);if(ideaId&&getIdea(ideaId).trip_id!==tripId)throw new HttpError('Choose an idea from this trip.');
  if(bytes.length>12_000_000)throw new HttpError('Choose a photo smaller than 12 MB.');
  const metadata=await sharp(bytes,{limitInputPixels:40_000_000}).metadata().catch(()=>{throw new HttpError('This photo could not be read. Try a JPEG, PNG, WebP, or AVIF image.');});
  if(!['jpeg','png','webp','avif','heif','gif'].includes(metadata.format||''))throw new HttpError('Use a JPEG, PNG, WebP, or AVIF photo.');
  const mediaId=randomUUID(),filename=`${mediaId}.webp`,thumbnail=`${mediaId}-thumb.webp`;
  const dir=path.join(dataDir(),'uploads');await fs.mkdir(dir,{recursive:true,mode:0o700});
  const [image,thumb]=await Promise.all([
    sharp(bytes,{limitInputPixels:40_000_000}).rotate().resize(2200,2200,{fit:'inside',withoutEnlargement:true}).webp({quality:85}).toBuffer(),
    sharp(bytes,{limitInputPixels:40_000_000}).rotate().resize(800,650,{fit:'inside',withoutEnlargement:true}).webp({quality:80}).toBuffer()
  ]);
  await Promise.all([fs.writeFile(path.join(dir,filename),image,{mode:0o600}),fs.writeFile(path.join(dir,thumbnail),thumb,{mode:0o600})]);
  if(maintenance()){await Promise.all([fs.unlink(path.join(dir,filename)),fs.unlink(path.join(dir,thumbnail))]);throw new HttpError('A backup started. Please upload the photo again shortly.',503);}
  try{getTrip(tripId);}catch(error){await Promise.all([fs.unlink(path.join(dir,filename)),fs.unlink(path.join(dir,thumbnail))]);throw error;}
  db().transaction(()=>{
    db().prepare('INSERT INTO media VALUES (?,?,?,?,?,?,?,?,?)').run(mediaId,tripId,ideaId,filename,thumbnail,'image/webp',alt.slice(0,300),source,now());
    if(!ideaId)db().prepare('UPDATE trips SET cover_id=?,revision=revision+1,updated_at=? WHERE id=?').run(mediaId,now(),tripId);
    else {
      if(makeCover)db().prepare("UPDATE ideas SET details=json_set(details,'$._photoId',?),revision=revision+1,updated_at=? WHERE id=?").run(mediaId,now(),ideaId);
      db().prepare('UPDATE trips SET revision=revision+1,updated_at=? WHERE id=?').run(now(),tripId);
    }
    if(actorId)recordActivity({tripId,actorId,kind:ideaId?'photo':'trip',entityId:ideaId||tripId,title:ideaId?getIdea(ideaId).title:getTrip(tripId).title});
  })();return mediaId;
}
export async function previewIdea(ideaId:string) {
  const idea=getIdea(ideaId);if(!idea.url)return {message:'Your idea is saved. Add a photo whenever you like.'};
  if(db().prepare('SELECT id FROM media WHERE idea_id=?').get(ideaId))return {message:'Your idea already has a photo.'};
  try{
    const page=await publicGet(idea.url,4_000_000);if(!page.type.includes('text/html'))return {message:'Saved. This source does not have a usable preview.'};
    for(const url of previewImageUrls(page.bytes.toString('utf8'),page.url)){
      try{
        const photo=await publicGet(url,12_000_000);if(!photo.type.startsWith('image/'))continue;
        const meta=await sharp(photo.bytes,{limitInputPixels:40_000_000}).metadata();if(!usablePreviewSize(meta.width,meta.height))continue;
        // A manual upload may have finished while the source was loading.
        if(db().prepare('SELECT id FROM media WHERE idea_id=?').get(ideaId))return {message:'Your idea already has a photo.'};
        await saveImage(photo.bytes,idea.trip_id,idea.id,idea.title,page.url);return {message:'Saved with a source photo. Preview credit stays attached.'};
      }catch{/* Try the next publisher-supplied image; keep the idea either way. */}
    }
    return {message:'Saved. You can add your own photo to this idea.'};
  }catch{return {message:'Your idea is saved. The source could not provide a preview; you can add a photo yourself.'};}
}
