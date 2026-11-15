import {first} from '@/lib/sql';
import {query,type WriteGuard} from './sql-types';
import {HttpError} from './errors';
import type {Person} from './types';
import type {Trip} from './types';
import type {StoredIdea} from './day-plan';
import {currentUser} from './identity';

export const memberQuery=(userId:string,tripId:string)=>query('SELECT role FROM trip_members WHERE user_id=? AND trip_id=?',userId,tripId);
export const memberGuard=(userId:string,tripId:string):WriteGuard=>({query:memberQuery(userId,tripId),error:new HttpError('This trip was not found.',404)});
export const ownerQuery=(userId:string,tripId:string)=>query("SELECT 1 FROM trip_members WHERE user_id=? AND trip_id=? AND role='owner'",userId,tripId);
export const writableGuard=():WriteGuard=>({query:query("SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM app_settings WHERE key='maintenance' AND value='1')"),error:new HttpError('A backup is in progress. Please try again shortly.',503)});
export const ownerGuard=(userId:string,tripId:string):WriteGuard=>({query:ownerQuery(userId,tripId),error:new HttpError('Only the trip owner can manage sharing.',403)});
export async function requireOwner(user:Person,tripId:string){
  const member=await first<{role:string}>(memberQuery(user.id,tripId));
  if(!member)throw new HttpError('This trip was not found.',404);
  if(member.role!=='owner')throw new HttpError('Only the trip owner can manage sharing.',403);
}

// HTTP callers carry an identity; trusted operator/worker calls retain the
// existing internal access contract. Keep the scope in the SQL read itself.
export const tripAccessQuery=(tripId:string)=>query('SELECT t.* FROM trips t WHERE t.id=? AND (? IS NULL OR EXISTS(SELECT 1 FROM trip_members WHERE trip_id=t.id AND user_id=?))',tripId,currentUser()?.id??null,currentUser()?.id??null);
export const tripAccessGuard=(tripId:string):WriteGuard=>({query:tripAccessQuery(tripId),error:new HttpError('This trip was not found.',404)});
export async function readTrip(tripId:string){const trip=await first<Trip>(tripAccessQuery(tripId));if(!trip)throw new HttpError('This trip was not found.',404);return trip;}
export async function readIdea(ideaId:string){
  const userId=currentUser()?.id??null;
  const idea=await first<StoredIdea>(query('SELECT i.* FROM ideas i WHERE i.id=? AND (? IS NULL OR EXISTS(SELECT 1 FROM trip_members WHERE trip_id=i.trip_id AND user_id=?))',ideaId,userId,userId));
  if(!idea)throw new HttpError('This idea was not found.',404);return idea;
}
