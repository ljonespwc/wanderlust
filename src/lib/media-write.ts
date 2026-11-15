import {randomUUID} from 'node:crypto';
import {imageMetadata,imageWebp} from '@/lib/image-tools';
import {writeUpload,deleteUpload} from '@/lib/uploads';
import {first,commit} from '@/lib/sql';
import {query,hasUncertainWrite,type WriteGuard} from './sql-types';
import {readTrip,readIdea,tripAccessGuard,writableGuard} from './sql-access';
import {HttpError} from './errors';
import {activityStatements} from './activity-plan';
import {candidatePhotoAttachment} from './candidate-photo-plan';
export type PhotoLease={sourceUrl:string;started:string;attempts:number};
export async function saveImage(bytes:Buffer,tripId:string,ideaId:string|null,alt:string,source='',actorId?:string,makeCover=false,candidateId?:string,lease?:PhotoLease) {
  const writable=writableGuard();if(!await first(writable.query))throw writable.error;
  await readTrip(tripId);if(ideaId&&(await readIdea(ideaId)).trip_id!==tripId)throw new HttpError('Choose an idea from this trip.');
  if(bytes.length>12_000_000)throw new HttpError('Choose a photo smaller than 12 MB.');
  const metadata=await imageMetadata(bytes).catch(()=>{throw new HttpError('This photo could not be read. Try a JPEG, PNG, WebP, or AVIF image.');});
  if(!['jpeg','png','webp','avif','heif','gif'].includes(metadata.format||''))throw new HttpError('Use a JPEG, PNG, WebP, or AVIF photo.');
  const mediaId=randomUUID(),filename=`${mediaId}.webp`,thumbnail=`${mediaId}-thumb.webp`;
  const [image,thumb]=await Promise.all([
    imageWebp(bytes,{width:2200,height:2200,quality:85}),
    imageWebp(bytes,{width:800,height:650,quality:80})
  ]);
  // Wait for both writes before cleanup, so a late successful write cannot
  // leave an orphan after its sibling failed.
  const writes=await Promise.allSettled([writeUpload(filename,image),writeUpload(thumbnail,thumb)]);
  const failed=writes.find(result=>result.status==='rejected');
  if(failed){await Promise.allSettled(writes.flatMap((result,index)=>result.status==='fulfilled'?[deleteUpload(index?thumbnail:filename)]:[]));throw failed.reason;}
  const discard=()=>Promise.allSettled([deleteUpload(filename),deleteUpload(thumbnail)]);
  try{
    const trip=await readTrip(tripId),idea=ideaId?await readIdea(ideaId):null,stamp=new Date().toISOString();
    if(idea&&idea.trip_id!==tripId)throw new HttpError('Choose an idea from this trip.');
    const guards:WriteGuard[]=[writableGuard(),tripAccessGuard(tripId)];
    if(ideaId)guards.push({query:query('SELECT 1 FROM ideas WHERE id=? AND trip_id=?',ideaId,tripId),error:new HttpError('Choose an idea from this trip.',404)});
    if(candidateId)guards.push({query:query(`SELECT 1 FROM ai_candidates c JOIN candidate_photos p ON p.candidate_id=c.id WHERE c.id=? AND c.trip_id=? AND c.status!='dismissed'${lease?' AND c.url=? AND p.source_url=? AND p.attempted_at=? AND p.attempts=?':''}`,candidateId,tripId,...(lease?[lease.sourceUrl,lease.sourceUrl,lease.started,lease.attempts]:[])),error:new HttpError('Suggestion is no longer available.',409)});
    const statements=[query('INSERT INTO media VALUES (?,?,?,?,?,?,?,?,?)',mediaId,tripId,ideaId,filename,thumbnail,'image/webp',alt.slice(0,300),source,stamp)];
    if(candidateId){
      statements.push(query('UPDATE candidate_photos SET media_id=? WHERE candidate_id=?',mediaId,candidateId),candidatePhotoAttachment(candidateId),query('UPDATE trips SET revision=revision+1,updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM ai_candidates WHERE id=? AND COALESCE(idea_id,existing_idea_id) IS NOT NULL)',stamp,tripId,candidateId));
    }else if(!ideaId)statements.push(query('UPDATE trips SET cover_id=?,revision=revision+1,updated_at=? WHERE id=?',mediaId,stamp,tripId));
    else {
      if(makeCover)statements.push(query("UPDATE ideas SET details=json_set(details,'$._photoId',?),revision=revision+1,updated_at=? WHERE id=?",mediaId,stamp,ideaId));
      statements.push(query('UPDATE trips SET revision=revision+1,updated_at=? WHERE id=?',stamp,tripId));
    }
    if(actorId)statements.push(...activityStatements({tripId,actorId,kind:ideaId?'photo':'trip',entityId:ideaId||tripId,title:idea?idea.title:trip.title}));
    await commit(statements,guards);
  }catch(error){if(!hasUncertainWrite(error))await discard();throw error;}return mediaId;
}
