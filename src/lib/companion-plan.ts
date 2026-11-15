import {z} from 'zod';
import {HttpError} from './errors';
import {query,type WriteGuard} from './sql-types';
import {memberQuery,writableGuard} from './sql-access';
import {readPreferences} from './companion-view';
import {notificationCategories,type Guide} from './companion-types';
import type {Person} from './types';

const ensure=(userId:string)=>query('INSERT OR IGNORE INTO companion_preferences(user_id) VALUES (?)',userId);
export function guideStatements(userId:string,patch:Partial<Guide>){
  return [ensure(userId),query('UPDATE companion_preferences SET guide=json_patch(json_patch(?,guide),?) WHERE user_id=?',JSON.stringify(readPreferences().guide),JSON.stringify(patch),userId)];
}
const time=z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
function parsed<T>(schema:z.ZodType<T>,data:unknown):T{const p=schema.safeParse(data);if(!p.success)throw new HttpError('Check these settings and try again.');return p.data;}
export const companionActions=new Set(['preferences','guide','readActivity','dismissActivity']);
export function companionPlan(user:Person,action:string,data:unknown){
  const statements=[ensure(user.id)],guards:WriteGuard[]=[writableGuard()];
  const membership=(tripId:string)=>guards.push({query:memberQuery(user.id,tripId),error:new HttpError('This trip was not found.',404)});
  if(action==='preferences'){
    const p=parsed(z.object({timezone:z.string().max(100),quietStart:time,quietEnd:time,categories:z.array(z.enum(notificationCategories)).max(7),mutedTrips:z.array(z.string().max(80)).max(100)}),data);
    try{new Intl.DateTimeFormat('en',{timeZone:p.timezone});}catch{throw new HttpError('Choose a valid time zone.');}
    for(const id of new Set(p.mutedTrips))membership(id);
    statements.push(query('UPDATE companion_preferences SET timezone=?,quiet_start=?,quiet_end=?,categories=?,muted_trips=? WHERE user_id=?',p.timezone,p.quietStart,p.quietEnd,JSON.stringify([...new Set(p.categories)]),JSON.stringify(p.mutedTrips),user.id));
  }else if(action==='guide'){
    // Only contribution mutations may set added/reacted; opening forms cannot.
    const p=parsed(z.object({mode:z.enum(['active','paused','done']).optional(),step:z.number().int().min(0).max(2).optional(),reactionsSeen:z.literal(true).optional(),starSeen:z.literal(true).optional(),planSeen:z.literal(true).optional(),scoutSeen:z.literal(true).optional(),notificationsAsked:z.literal(true).optional(),travelStyleAsked:z.literal(true).optional()}),data);
    statements.push(...guideStatements(user.id,p).slice(1));
  }else if(action==='readActivity'){
    const p=parsed(z.object({items:z.array(z.object({id:z.number().int().positive(),version:z.number().int().nonnegative()})).max(200).optional(),through:z.number().int().nonnegative().optional()}),data);
    if(p.through!==undefined)statements.push(query('UPDATE activity SET read_at=? WHERE recipient_id=? AND updated_at<=? AND read_at IS NULL',Date.now(),user.id,p.through));
    for(const item of p.items||[])statements.push(query('UPDATE activity SET read_at=? WHERE id=? AND recipient_id=? AND updated_at<=?',Date.now(),item.id,user.id,item.version));
  }else if(action==='dismissActivity'){
    const p=parsed(z.object({tripId:z.string().min(1).max(80),through:z.number().int().nonnegative()}),data);membership(p.tripId);
    // Merge only this key, using the current value and activity cutoff inside
    // the transaction. Bound JSON keys also handle quotes in imported IDs.
    statements.push(query(`UPDATE companion_preferences SET dismissed_cards=json_patch(dismissed_cards,json_object(?,
      MAX(COALESCE((SELECT value FROM json_each(dismissed_cards) WHERE key=?),0),
        MIN(?,(SELECT COALESCE(MAX(updated_at),0) FROM activity WHERE trip_id=? AND recipient_id=?))))) WHERE user_id=?`,p.tripId,p.tripId,p.through,p.tripId,user.id,user.id));
  }else throw new HttpError('Unknown action.');
  return {statements,guards};
}
