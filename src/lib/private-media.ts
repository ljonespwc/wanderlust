import {first} from '@/lib/sql';
import {query} from './sql-types';
import {HttpError} from './errors';
import {avatarFilename} from './avatar-values';

const missing=()=>new HttpError('Photo not found.',404);
export async function privateTripPhoto(userId:string,id:string){
  const media=await first<{filename:string;thumbnail:string;trip_id:string}>(query(`
    SELECT filename,thumbnail,trip_id FROM media
    WHERE id=? AND EXISTS(SELECT 1 FROM trip_members WHERE user_id=? AND trip_id=media.trip_id)`,id,userId));
  if(!media)throw missing();return media;
}
export async function privateAvatar(userId:string,id:string){
  const image=`/api/avatar/${id}`,filename=avatarFilename(image);
  if(!filename)throw missing();
  const visible=await first(query(`SELECT 1 FROM user owner WHERE owner.image=? AND (
    owner.id=? OR (owner.profile_group IS NOT NULL AND owner.profile_group=(SELECT profile_group FROM user WHERE id=?))
    OR EXISTS(SELECT 1 FROM trip_members a JOIN trip_members b ON a.trip_id=b.trip_id WHERE a.user_id=? AND b.user_id=owner.id)
  )`,image,userId,userId,userId));
  if(!visible)throw missing();return filename;
}
