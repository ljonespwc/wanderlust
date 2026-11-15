import {createHash} from 'node:crypto';
import {db,now,maintenance} from './db';
import {requireTrip} from './access';
import {HttpError} from './errors';
import {mapAddress,matchMapPlace,savedPlaceId,isMapIdea,type Coordinates} from './place-types';
import {searchPlaces,placeLocation,rememberPlaceLocation} from './places';
import type {Details} from './types';

type MapRow={id:string;title:string;location:string;category:string;details:string;passed:number;revision:number};
export type MapPin={id?:string;location?:Coordinates;revision?:number;status:'located'|'choose'|'unavailable'};
const pending=new Map<string,Promise<MapPin>>();
const retryAfter=5*60*1000;
function readIdea(tripId:string,ideaId:string){
 requireTrip(tripId);
 const row=db().prepare(`SELECT i.id,i.title,i.location,i.category,i.details,i.revision,
  EXISTS(SELECT 1 FROM reactions r WHERE r.idea_id=i.id AND r.response='pass') AS passed
  FROM ideas i WHERE i.trip_id=? AND i.id=?`).get(tripId,ideaId) as MapRow|undefined;
 if(!row)throw new HttpError('Choose an idea from this trip.',404);
 return {...row,details:JSON.parse(row.details) as Details};
}
function identity(idea:ReturnType<typeof readIdea>){
 return createHash('sha256').update(JSON.stringify([idea.title,idea.category,idea.location,idea.details.address||''])).digest('hex');
}
// Persist the place ID and our own lookup status, never Google's display data.
// Re-read after the network call: manual pins and intervening edits always win.
function saveLookup(tripId:string,ideaId:string,key:string,status:'choose'|'unavailable',placeId?:string){
 if(maintenance())throw new HttpError('A backup is in progress. Try again shortly.',503);
 return db().transaction(()=>{
  const idea=readIdea(tripId,ideaId);
  if(idea.passed||identity(idea)!==key||savedPlaceId(idea.details))return false;
  const details:Details={...idea.details,_pinLookupKey:key,_pinLookupStatus:status,_pinLookupAt:Date.now()};
  if(placeId){details._placeId=placeId;delete details._pinKind;}
  db().prepare('UPDATE ideas SET details=?,revision=revision+1,updated_at=? WHERE id=?').run(JSON.stringify(details),now(),ideaId);
  db().prepare('UPDATE trips SET revision=revision+1,updated_at=? WHERE id=?').run(now(),tripId);
  return true;
 })();
}
export async function locateIdea(tripId:string,ideaId:string):Promise<MapPin>{
 const idea=readIdea(tripId,ideaId);
 if(idea.passed||!isMapIdea(idea))return {status:'choose'};
 const id=savedPlaceId(idea.details);
 if(id)return {id,location:await placeLocation(id),revision:idea.revision,status:'located'};
 const address=mapAddress(idea);if(!address)return {status:'choose'};
 const key=identity(idea);
 if(idea.details._pinLookupKey===key){
  if(idea.details._pinLookupStatus==='choose')return {status:'choose'};
  if(idea.details._pinLookupStatus==='unavailable'&&Date.now()-Number(idea.details._pinLookupAt)<retryAfter)return {status:'unavailable'};
 }
 const pendingKey=`${tripId}:${ideaId}:${key}`;
 let lookup=pending.get(pendingKey);
 if(!lookup){
  lookup=(async():Promise<MapPin>=>{
   let matches;
   try{matches=await searchPlaces(`${idea.title} ${address}`.slice(0,400));}
   catch{saveLookup(tripId,ideaId,key,'unavailable');return {status:'unavailable'};}
   const match=matchMapPlace(idea,matches);
   if(!saveLookup(tripId,ideaId,key,'choose',match?.id))return {status:'choose'};
   if(!match)return {status:'choose'};
   rememberPlaceLocation(match.id,match.location!);
   return {id:match.id,location:match.location,revision:readIdea(tripId,ideaId).revision,status:'located'};
  })().finally(()=>pending.delete(pendingKey));
  pending.set(pendingKey,lookup);
 }
 const result=await lookup;
 // A second caller must still be a member after waiting for a shared lookup.
 requireTrip(tripId);return structuredClone(result);
}
