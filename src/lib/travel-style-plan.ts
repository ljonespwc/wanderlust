import {z} from 'zod';
import {HttpError} from './errors';
import {query,type WriteGuard} from './sql-types';
import {memberQuery,writableGuard} from './sql-access';
import {guideStatements} from './companion-plan';
import {activityStatements} from './activity-plan';
import {emptyTravelStyle,styleQuestions,styleValues,type TravelStyle,type TravelStyleValues} from './travel-style';
import {priorities,interests,stayTypes,stayQualities,stayFeatures,walkDurations,walkTerrains,tasteValues} from './travel-taste';
import type {Person} from './types';

export const travelStyleKey=(userId:string,profileGroup:string|null,tripId?:string)=>tripId?`travel-style:trip:${tripId}`:profileGroup==='original-household'?'shared-travel-style':`travel-style:user:${userId}`;
const choices=z.object(Object.fromEntries(styleQuestions.map(q=>[q.id,z.enum(['left','right','either']).optional()]))).strict();
function picks(options:readonly {id:string}[],max:number){return z.array(z.enum(options.map(o=>o.id) as [string,...string[]])).max(max).refine(values=>new Set(values).size===values.length,'Choose each option once.');}
const tasteSchema=z.object({priorities:picks(priorities,3),interests:picks(interests,3),stayTypes:picks(stayTypes,3),stayQualities:picks(stayQualities,2),stayFeatures:z.object(Object.fromEntries(stayFeatures.map(f=>[f.id,z.enum(['prefer','require']).optional()]))).strict(),walkDuration:z.enum(walkDurations.map(o=>o.id) as [string,...string[]]).nullable(),walkTerrain:z.enum(walkTerrains.map(o=>o.id) as [string,...string[]]).nullable()}).strict();
const schema=z.object({version:z.number().int().nonnegative(),choices,taste:tasteSchema.optional(),currency:z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),hotelBudget:z.number().finite().positive().max(100000).nullable(),mealBudget:z.number().finite().positive().max(10000).nullable(),dietary:z.string().trim().max(600),access:z.string().trim().max(600),essentials:z.string().trim().max(600),trip_id:z.string().min(1).max(80).optional()}).strict();
export function parseTravelStyleInput(input:unknown){
  const result=schema.safeParse(input);if(!result.success)throw new HttpError('Check the budgets and preferences, then try again.');
  if(!Intl.supportedValuesOf('currency').includes(result.data.currency))throw new HttpError('Choose a recognised three-letter currency, such as CAD or EUR.');
  return result.data;
}
export function travelStylePlan(user:Person,p:ReturnType<typeof parseTravelStyleInput>,profileGroup:string|null,prior?:{value:string}){
  const key=travelStyleKey(user.id,profileGroup,p.trip_id),current:TravelStyle=prior?JSON.parse(prior.value):emptyTravelStyle();
  const conflict=new HttpError('These preferences changed while you were editing. Your choices are still here; review the latest saved version before trying again.',409);
  if(current.version!==p.version)throw conflict;
  const guards:WriteGuard[]=[writableGuard(),{
    query:prior?query('SELECT 1 FROM app_settings WHERE key=? AND value=?',key,prior.value):query('SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM app_settings WHERE key=?)',key),error:conflict
  }];
  if(p.trip_id)guards.push({query:memberQuery(user.id,p.trip_id),error:new HttpError('This trip was not found.',404)});
  else guards.push({query:query('SELECT 1 FROM user WHERE id=? AND profile_group IS ?',user.id,profileGroup),error:conflict});
  const values={taste:p.taste??tasteValues(current),choices:p.choices,currency:p.currency,hotelBudget:p.hotelBudget,mealBudget:p.mealBudget,dietary:p.dietary,access:p.access,essentials:p.essentials} as TravelStyleValues;
  if(current.updatedAt&&JSON.stringify(styleValues(current))===JSON.stringify(styleValues(values)))return {travelStyle:current,statements:[],guards};
  const saved:TravelStyle={...values,version:current.version+1,updatedAt:new Date().toISOString(),updatedBy:user.id};
  const statements=[query('INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',key,JSON.stringify(saved)),...guideStatements(user.id,{travelStyleAsked:true})];
  if(p.trip_id)statements.push(...activityStatements({tripId:p.trip_id,actorId:user.id,kind:'travel_style',entityId:key,title:'this trip’s travel style'}));
  return {travelStyle:saved,statements,guards};
}
