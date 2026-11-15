import {requireTrip,currentUser,tripPeople,homePeople} from './access';
import {db,maintenance} from './db';
import {HttpError} from './auth';
import {updateGuide} from './companion';
import {emptyTravelStyle,type TravelStyle} from './travel-style';
import {commitSync} from './sql';
import {parseTravelStyleInput,travelStyleKey,travelStylePlan} from './travel-style-plan';
import type {Person} from './types';
const legacyKey='shared-travel-style';
function styleKey(userId?:string,tripId?:string){
 if(tripId){requireTrip(tripId);return `travel-style:trip:${tripId}`;}
 if(!userId)return legacyKey;
 const user=db().prepare('SELECT profile_group FROM user WHERE id=?').get(userId) as {profile_group:string|null}|undefined;
 return user?.profile_group==='original-household'?legacyKey:`travel-style:user:${userId}`;
}
export function sharedTravelStyle(userId=currentUser()?.id,tripId?:string):TravelStyle{
 const key=styleKey(userId,tripId);
 const row=db().prepare('SELECT value FROM app_settings WHERE key=?').get(key) as {value:string}|undefined;
 return row?JSON.parse(row.value) as TravelStyle:emptyTravelStyle();
}
// Operator-only reset: keep the revision increasing so an old open survey cannot
// overwrite a reset or a newly completed survey. Personal settings stay intact.
export function resetTravelStyle(expectedVersion:number,scope?:{userId:string;tripId?:string}){
 if(maintenance())throw new HttpError('A backup is in progress. Try again shortly.',503);
 return db().transaction(()=>{
  const current=sharedTravelStyle(scope?.userId,scope?.tripId);
  const key=styleKey(scope?.userId,scope?.tripId);
  if(current.version!==expectedVersion)throw new HttpError('Travel preferences changed. Review them before resetting.',409);
  const empty={...emptyTravelStyle(),version:current.version+1};
  db().prepare('INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,JSON.stringify(empty));
  for(const user of scope?.tripId?tripPeople(scope.tripId):scope?homePeople(scope.userId):db().prepare("SELECT id FROM user WHERE profile_group='original-household'").all() as {id:string}[])updateGuide(user.id,{travelStyleAsked:false});
  return empty;
 })();
}
export function saveTravelStyle(user:Person,input:unknown){
 const p=parseTravelStyleInput(input);
 return db().transaction(()=>{
  if(p.trip_id)requireTrip(p.trip_id,user);
  const person=db().prepare('SELECT profile_group FROM user WHERE id=?').get(user.id) as {profile_group:string|null}|undefined;
  const group=person?.profile_group??null,key=travelStyleKey(user.id,group,p.trip_id);
  const prior=db().prepare('SELECT value FROM app_settings WHERE key=?').get(key) as {value:string}|undefined;
  const plan=travelStylePlan(user,p,group,prior);commitSync(plan.statements,plan.guards);return {travelStyle:plan.travelStyle};
 })();
}

export function seedTripStyle(tripId:string,userId:string){
 const style=sharedTravelStyle(userId);
 db().prepare('INSERT INTO app_settings(key,value) VALUES(?,?)').run(`travel-style:trip:${tripId}`,JSON.stringify(style));
}
