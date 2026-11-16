import {imageMetadata} from '@/lib/image-tools';
import {first,commit} from '@/lib/sql';
import {query,hasUncertainWrite} from './sql-types';
import {readTrip,readIdea,tripAccessQuery,tripAccessGuard,writableGuard} from './sql-access';
import {currentUser} from './identity';
import {HttpError} from './errors';
import {publicGet} from '@/lib/public-fetch';
import {previewImageUrls,usablePreviewSize} from './image-preview';
import {saveImage,type PhotoLease} from './media-write';
export {saveImage} from './media-write';
import {loadSourcePhoto} from './source-photo';
import {photoAttemptFresh,type PhotoAttempt} from './photo-attempt';
import {restaurantSourceMatches} from './research-evidence';
import type {Candidate,Media,Source} from './types';

async function candidatePhoto(candidateId:string,tripId:string):Promise<Media|null>{
 const access=tripAccessQuery(tripId);
 return await first<Media>(query(`SELECT m.id,m.idea_id,m.alt,m.source_url FROM candidate_photos p JOIN media m ON m.id=p.media_id WHERE p.candidate_id=? AND m.trip_id=? AND EXISTS(${access.sql})`,candidateId,tripId,...access.values))||null;
}
export async function previewIdea(ideaId:string){
 const idea=await readIdea(ideaId),access=tripAccessQuery(idea.trip_id);
 const candidate=await first<{id:string}>(query(`SELECT id FROM ai_candidates WHERE idea_id=? AND target_idea_id IS NULL AND EXISTS(${access.sql}) LIMIT 1`,ideaId,...access.values));
 if(candidate&&JSON.parse(idea.details)._candidateSubjectChanged!=='1'){await previewCandidate(candidate.id);return {message:'Saved. Your Scout photo stays with this idea.'};}
 if(!idea.url)return {message:'Your idea is saved. Add a photo whenever you like.'};
 const hasPhoto=()=>first(query(`SELECT id FROM media WHERE idea_id=? AND EXISTS(${access.sql})`,ideaId,...access.values));
 if(await hasPhoto())return {message:'Your idea already has a photo.'};
 try{
  const page=await publicGet(idea.url,4_000_000);if(!page.type.includes('text/html'))return {message:'Saved. This source does not have a usable preview.'};
  for(const url of previewImageUrls(page.bytes.toString('utf8'),page.url)){
   try{
    const photo=await publicGet(url,12_000_000);if(!photo.type.startsWith('image/'))continue;
    const meta=await imageMetadata(photo.bytes);if(!usablePreviewSize(meta.width,meta.height))continue;
    if(await hasPhoto())return {message:'Your idea already has a photo.'};
    await saveImage(photo.bytes,idea.trip_id,idea.id,idea.title,page.url);return {message:'Saved with a source photo. Preview credit stays attached.'};
   }catch(error){if(hasUncertainWrite(error))throw error;/* Keep the idea and try the next publisher image. */}
  }
  return {message:'Saved. You can add your own photo to this idea.'};
 }catch(error){if(hasUncertainWrite(error))throw error;return {message:'Your idea is saved. The source could not provide a preview; you can add a photo yourself.'};}
}

const pendingPhotos=new Map<string,Promise<Media|null>>();
async function savedPhoto(ideaId:string|null|undefined,tripId:string):Promise<Media|null>{
 if(!ideaId)return null;
 const idea=await readIdea(ideaId);if(idea.trip_id!==tripId)throw new HttpError('Choose an idea from this trip.',404);
 const access=tripAccessQuery(tripId);
 return await first<Media>(query(`SELECT m.id,m.idea_id,m.alt,m.source_url FROM media m JOIN ideas i ON i.id=m.idea_id
  WHERE m.idea_id=? AND EXISTS(${access.sql}) ORDER BY (m.id=json_extract(i.details,'$._photoId')) DESC,m.rowid LIMIT 1`,ideaId,...access.values))||null;
}
async function readCandidate(candidateId:string){
 const userId=currentUser()?.id??null;
 const candidate=await first<Omit<Candidate,'sources'>&{sources:string}>(query('SELECT c.* FROM ai_candidates c WHERE c.id=? AND (? IS NULL OR EXISTS(SELECT 1 FROM trip_members WHERE trip_id=c.trip_id AND user_id=?))',candidateId,userId,userId));
 if(!candidate)throw new HttpError('Suggestion not found.',404);return candidate;
}
export async function previewCandidate(candidateId:string,load=loadSourcePhoto):Promise<Media|null>{
 const c=await readCandidate(candidateId);await readTrip(c.trip_id);
 if(c.target_idea_id||c.status==='dismissed')return null;
 const existing=await savedPhoto(c.idea_id||c.existing_idea_id,c.trip_id);if(existing)return existing;
 let pending=pendingPhotos.get(c.id);
 if(!pending){
  pending=(async()=>{
   const attempt=await first<PhotoAttempt>(query('SELECT * FROM candidate_photos WHERE candidate_id=?',c.id));
   if(photoAttemptFresh(attempt,c.url))return candidatePhoto(c.id,c.trip_id);
   const lease:PhotoLease={sourceUrl:c.url,started:new Date().toISOString(),attempts:attempt?.source_url===c.url&&Date.now()-Date.parse(attempt.attempted_at)<86_400_000?attempt.attempts+1:1};
   const previous=attempt?query('SELECT 1 FROM candidate_photos WHERE candidate_id=? AND attempted_at=? AND status=? AND source_url=? AND attempts=? AND media_id IS ?',c.id,attempt.attempted_at,attempt.status,attempt.source_url,attempt.attempts,attempt.media_id):query('SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM candidate_photos WHERE candidate_id=?)',c.id);
   try{
    await commit([query(`INSERT INTO candidate_photos(candidate_id,attempted_at,status,source_url,attempts) VALUES (?,?,'pending',?,?)
     ON CONFLICT(candidate_id) DO UPDATE SET attempted_at=excluded.attempted_at,status='pending',source_url=excluded.source_url,attempts=excluded.attempts,media_id=NULL`,c.id,lease.started,c.url,lease.attempts)],
     [writableGuard(),tripAccessGuard(c.trip_id),{query:query("SELECT 1 FROM ai_candidates WHERE id=? AND url=? AND status!='dismissed'",c.id,c.url),error:new HttpError('Suggestion is no longer available.',409)},
      {query:previous,error:new HttpError('A source photo is already being checked.',409,'PHOTO_ATTEMPT_CHANGED')}]);
   }catch(error){if(error instanceof HttpError&&error.code==='PHOTO_ATTEMPT_CHANGED')return candidatePhoto(c.id,c.trip_id);throw error;}
   const finish=(status:string)=>commit([query('UPDATE candidate_photos SET status=? WHERE candidate_id=? AND source_url=? AND attempted_at=? AND attempts=?',status,c.id,c.url,lease.started,lease.attempts)],[writableGuard(),tripAccessGuard(c.trip_id)]);
   try{
    const sources=JSON.parse(c.sources) as Source[];
    const matching=c.category==='food'?sources.filter(s=>restaurantSourceMatches(c.title,s)).map(s=>s.url):[];
    // Prefer a venue page even on older results; never crawl beyond the saved
    // sources. One extra matching page is enough to recover a missing preview.
    const urls=[...new Set(matching.length?matching:[c.url])].slice(0,2);
    let photo:Awaited<ReturnType<typeof load>>=null,failure:unknown;
    for(const url of urls){
     try{photo=await load(url);if(photo)break;}catch(error){failure=error;}
    }
    if(!photo&&failure)throw failure;
    const current=await readCandidate(c.id);
    if(current.url!==c.url||current.status==='dismissed')return null;
    if(photo)await saveImage(photo.bytes,c.trip_id,null,c.title,photo.source,undefined,false,c.id,lease);
    await finish(photo?'ready':'empty');
    const latest=await readCandidate(c.id);
    return await savedPhoto(latest.idea_id||latest.existing_idea_id,c.trip_id)||candidatePhoto(c.id,c.trip_id);
   }catch(error){if(hasUncertainWrite(error))throw error;await finish('error').catch(()=>{});return null;}
  })();
  pendingPhotos.set(c.id,pending);
 }
 try{const photo=await pending;await readTrip(c.trip_id);return photo;}
 finally{if(pendingPhotos.get(c.id)===pending)pendingPhotos.delete(c.id);}
}
