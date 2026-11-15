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
import {attachCandidatePhoto,candidatePhoto} from './candidate-photo-store';
import {loadSourcePhoto} from './source-photo';
import {photoAttemptFresh,type PhotoAttempt} from './photo-attempt';
import type {Candidate,Media} from './types';
export async function saveImage(bytes:Buffer,tripId:string,ideaId:string|null,alt:string,source='',actorId?:string,makeCover=false,candidateId?:string) {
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
  try{db().transaction(()=>{
    if(candidateId){
      const candidate=db().prepare('SELECT trip_id,status FROM ai_candidates WHERE id=?').get(candidateId) as {trip_id:string;status:string}|undefined;
      if(!candidate||candidate.trip_id!==tripId||candidate.status==='dismissed')throw new HttpError('Suggestion is no longer available.',409);
    }
    db().prepare('INSERT INTO media VALUES (?,?,?,?,?,?,?,?,?)').run(mediaId,tripId,ideaId,filename,thumbnail,'image/webp',alt.slice(0,300),source,now());
    if(candidateId){
      db().prepare('UPDATE candidate_photos SET media_id=? WHERE candidate_id=?').run(mediaId,candidateId);
      const candidate=db().prepare('SELECT idea_id,existing_idea_id FROM ai_candidates WHERE id=?').get(candidateId) as Pick<Candidate,'idea_id'|'existing_idea_id'>;
      const savedId=candidate.idea_id||candidate.existing_idea_id;
      if(savedId){attachCandidatePhoto(candidateId,savedId);db().prepare('UPDATE trips SET revision=revision+1,updated_at=? WHERE id=?').run(now(),tripId);}
    }else if(!ideaId)db().prepare('UPDATE trips SET cover_id=?,revision=revision+1,updated_at=? WHERE id=?').run(mediaId,now(),tripId);
    else {
      if(makeCover)db().prepare("UPDATE ideas SET details=json_set(details,'$._photoId',?),revision=revision+1,updated_at=? WHERE id=?").run(mediaId,now(),ideaId);
      db().prepare('UPDATE trips SET revision=revision+1,updated_at=? WHERE id=?').run(now(),tripId);
    }
    if(actorId)recordActivity({tripId,actorId,kind:ideaId?'photo':'trip',entityId:ideaId||tripId,title:ideaId?getIdea(ideaId).title:getTrip(tripId).title});
  })();}catch(error){await Promise.all([fs.unlink(path.join(dir,filename)),fs.unlink(path.join(dir,thumbnail))]);throw error;}return mediaId;
}
export async function previewIdea(ideaId:string) {
  const idea=getIdea(ideaId);
  const candidate=db().prepare('SELECT id FROM ai_candidates WHERE idea_id=? AND target_idea_id IS NULL LIMIT 1').get(ideaId) as {id:string}|undefined;
  if(candidate&&JSON.parse(idea.details as unknown as string)._candidateSubjectChanged!=='1'){await previewCandidate(candidate.id);return {message:'Saved. Your Scout photo stays with this idea.'};}
  if(!idea.url)return {message:'Your idea is saved. Add a photo whenever you like.'};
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


const pendingPhotos=new Map<string,Promise<Media|null>>();
function savedPhoto(ideaId:string|null|undefined):Media|null {
 if(!ideaId)return null;
 getIdea(ideaId);
 return db().prepare(`SELECT m.id,m.idea_id,m.alt,m.source_url FROM media m JOIN ideas i ON i.id=m.idea_id
  WHERE m.idea_id=? ORDER BY (m.id=json_extract(i.details,'$._photoId')) DESC,m.rowid LIMIT 1`).get(ideaId) as Media|undefined || null;
}
export async function previewCandidate(candidateId:string,load=loadSourcePhoto):Promise<Media|null> {
 const c=db().prepare('SELECT * FROM ai_candidates WHERE id=?').get(candidateId) as Candidate|undefined;
 if(!c)throw new HttpError('Suggestion not found.',404);
 getTrip(c.trip_id);
 if(c.target_idea_id||c.status==='dismissed')return null;
 const existing=savedPhoto(c.idea_id||c.existing_idea_id);
 if(existing)return existing;
 // Authorize each caller before sharing an in-flight lookup or a cached result.
 if(pendingPhotos.has(c.id))return pendingPhotos.get(c.id)!;
 const attempt=db().prepare('SELECT * FROM candidate_photos WHERE candidate_id=?').get(c.id) as PhotoAttempt|undefined;
 if(photoAttemptFresh(attempt,c.url))return candidatePhoto(c.id);
 if(maintenance())throw new HttpError('A backup is in progress. Try again shortly.',503);
 const attempts=attempt?.source_url===c.url&&Date.now()-Date.parse(attempt.attempted_at)<86_400_000?attempt.attempts+1:1;
 db().prepare(`INSERT INTO candidate_photos(candidate_id,attempted_at,status,source_url,attempts) VALUES (?,?,'pending',?,?)
  ON CONFLICT(candidate_id) DO UPDATE SET attempted_at=excluded.attempted_at,status='pending',source_url=excluded.source_url,attempts=excluded.attempts,media_id=NULL`).run(c.id,now(),c.url,attempts);
 const pending=(async()=>{
  try {
   const photo=await load(c.url);
   const current=db().prepare('SELECT url FROM ai_candidates WHERE id=?').get(c.id) as {url:string}|undefined;
   if(!current||current.url!==c.url)return null;
   if(photo)await saveImage(photo.bytes,c.trip_id,null,c.title,photo.source,undefined,false,c.id);
   db().prepare('UPDATE candidate_photos SET status=? WHERE candidate_id=? AND source_url=?').run(photo?'ready':'empty',c.id,c.url);
   // Saving or a manual photo upload may have happened during the download.
   const latest=db().prepare('SELECT idea_id,existing_idea_id FROM ai_candidates WHERE id=?').get(c.id) as Candidate|undefined;
   if(!latest)return null;
   getTrip(c.trip_id);
   return savedPhoto(latest.idea_id||latest.existing_idea_id)||candidatePhoto(c.id);
  }catch{db().prepare("UPDATE candidate_photos SET status='error' WHERE candidate_id=? AND source_url=?").run(c.id,c.url);return null;}
 })();
 pendingPhotos.set(c.id,pending);
 try{return await pending;}finally{pendingPhotos.delete(c.id);}
}
