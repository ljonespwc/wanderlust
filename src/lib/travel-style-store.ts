import {z} from 'zod';
import {db,now,maintenance} from './db';
import {HttpError} from './auth';
import {recordActivity,updateGuide} from './companion';
import {emptyTravelStyle,styleQuestions,styleValues,type TravelStyle,type TravelStyleValues} from './travel-style';
import {priorities,interests,stayTypes,stayQualities,stayFeatures,walkDurations,walkTerrains,tasteValues} from './travel-taste';
import type {Person} from './types';
const key='shared-travel-style';
const choices=z.object(Object.fromEntries(styleQuestions.map(q=>[q.id,z.enum(['left','right','either']).optional()]))).strict();
function picks(options:readonly {id:string}[],max:number){return z.array(z.enum(options.map(o=>o.id) as [string,...string[]])).max(max).refine(values=>new Set(values).size===values.length,'Choose each option once.');}
const tasteSchema=z.object({priorities:picks(priorities,3),interests:picks(interests,3),stayTypes:picks(stayTypes,3),stayQualities:picks(stayQualities,2),stayFeatures:z.object(Object.fromEntries(stayFeatures.map(f=>[f.id,z.enum(['prefer','require']).optional()]))).strict(),walkDuration:z.enum(walkDurations.map(o=>o.id) as [string,...string[]]).nullable(),walkTerrain:z.enum(walkTerrains.map(o=>o.id) as [string,...string[]]).nullable()}).strict();
const schema=z.object({version:z.number().int().nonnegative(),choices,taste:tasteSchema.optional(),currency:z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),hotelBudget:z.number().finite().positive().max(100000).nullable(),mealBudget:z.number().finite().positive().max(10000).nullable(),dietary:z.string().trim().max(600),access:z.string().trim().max(600),essentials:z.string().trim().max(600),trip_id:z.string().min(1).max(80).optional()}).strict();
export function sharedTravelStyle():TravelStyle{
 const row=db().prepare('SELECT value FROM app_settings WHERE key=?').get(key) as {value:string}|undefined;
 return row?JSON.parse(row.value) as TravelStyle:emptyTravelStyle();
}
// Operator-only reset: keep the revision increasing so an old open survey cannot
// overwrite a reset or a newly completed survey. Personal settings stay intact.
export function resetTravelStyle(expectedVersion:number){
 if(maintenance())throw new HttpError('A backup is in progress. Try again shortly.',503);
 return db().transaction(()=>{
  const current=sharedTravelStyle();
  if(current.version!==expectedVersion)throw new HttpError('Travel preferences changed. Review them before resetting.',409);
  const empty={...emptyTravelStyle(),version:current.version+1};
  db().prepare('INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,JSON.stringify(empty));
  for(const user of db().prepare('SELECT id FROM user').all() as {id:string}[])updateGuide(user.id,{travelStyleAsked:false});
  return empty;
 })();
}
export function saveTravelStyle(user:Person,input:unknown){
 if(maintenance())throw new HttpError('A backup is in progress. Your choices are still here. Try saving again shortly.',503);
 const result=schema.safeParse(input);if(!result.success)throw new HttpError('Check the budgets and preferences, then try again.');const p=result.data;
 if(!Intl.supportedValuesOf('currency').includes(p.currency))throw new HttpError('Choose a recognised three-letter currency, such as CAD or EUR.');
 return db().transaction(()=>{
  const current=sharedTravelStyle();
  if(current.version!==p.version)throw new HttpError('Your shared preferences changed while you were editing. Your choices are still here; review the latest saved version before trying again.',409);
  if(p.trip_id&&!db().prepare('SELECT id FROM trips WHERE id=?').get(p.trip_id))throw new HttpError('This trip was not found.');
  const values={taste:p.taste??tasteValues(current),choices:p.choices,currency:p.currency,hotelBudget:p.hotelBudget,mealBudget:p.mealBudget,dietary:p.dietary,access:p.access,essentials:p.essentials} as TravelStyleValues;
  if(current.updatedAt&&JSON.stringify(styleValues(current))===JSON.stringify(styleValues(values)))return {travelStyle:current};
  const saved:TravelStyle={...values,version:current.version+1,updatedAt:now(),updatedBy:user.id};
  db().prepare('INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,JSON.stringify(saved));
  updateGuide(user.id,{travelStyleAsked:true});
  // Activity is trip-scoped today. Attach one shared-setting update to the current
  // trip (or most recent active trip), while its label and destination stay global.
  const trip=p.trip_id?{id:p.trip_id}:db().prepare('SELECT id FROM trips WHERE archived=0 ORDER BY created_at DESC LIMIT 1').get() as {id:string}|undefined;
  if(trip)recordActivity({tripId:trip.id,actorId:user.id,kind:'travel_style',entityId:key,title:'our travel style'});
  return {travelStyle:saved};
 })();
}
