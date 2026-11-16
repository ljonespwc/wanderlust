import {HttpError} from './errors';
import {validDate,validLocalTime} from './bookings';
import type {PageIdea,PagePhoto,TripPageSource} from './trip-page-view';
import {isTransportCategory,type Category} from './types';
import {withDayNames,type CachedDayName} from './day-naming';
export type TripPageRows={
 trip?:{title:string;destination:string;start_date:string|null;end_date:string|null;cover_id:string|null;archived:number;revision:number};
 photos:{id:string;idea_id:string|null;source_url:string;filename:string;thumbnail:string}[];
 days:{id:string;title:string;date:string|null}[];
 dayNames?:CachedDayName[];
 items:{day_id:string;idea_id:string}[];
 ideas:{id:string;title:string;category:Category;location:string;details:string;booked:number}[];
};
function range(start:unknown,end:unknown){
 if(typeof start!=='string'||!validDate(start))return '';
 const format=new Intl.DateTimeFormat('en',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}),from=new Date(start+'T12:00:00Z');
 return typeof end==='string'&&validDate(end)&&end>=start?format.formatRange(from,new Date(end+'T12:00:00Z')):format.format(from);
}
function sourceOrigin(value:string){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.origin:'';}catch{return '';}}
// Project an explicit allowlist. No raw details, notes, confirmations, prices,
// accounts or Scout context leave this function.
export function assembleTripPageSource(rows:TripPageRows):TripPageSource{
 const {trip,photos,days,items,ideas:raw}=rows;
 if(!trip||trip.archived)throw new HttpError('This trip page is unavailable.',404);
 const photo=(row:typeof photos[number]|undefined,d:Record<string,unknown>={}):PagePhoto|null=>row?{id:row.id,credit:typeof d.photoCredit==='string'?d.photoCredit.slice(0,300):'',source:sourceOrigin(row.source_url),license:row.id===d._photoLicenseMediaId&&typeof d._photoLicenseUrl==='string'&&/^https:\/\/creativecommons\.org\/licenses\/[a-z0-9./-]+$/i.test(d._photoLicenseUrl)?d._photoLicenseUrl:''}:null;
 const ideas:PageIdea[]=raw.filter(i=>items.some(item=>item.idea_id===i.id)||(i.category==='stay'&&i.booked)).map(i=>{
  const d=JSON.parse(i.details) as Record<string,unknown>;
  const numericFact=(key:string,unit:string)=>typeof d[key]==='number'||typeof d[key]==='string'&&/^\d+(?:\.\d+)?(?:\s*(?:km|m|mi|ft|hours?|hrs?|minutes?|mins?))?$/.test(d[key] as string)?`${d[key]}${typeof d[key]==='number'?` ${unit}`:''}`:'';
  const facts=i.category==='hike'?[numericFact('distance','km'),numericFact('duration','hours')].filter(Boolean):[];
  return {id:i.id,title:i.title,category:i.category,location:i.category==='stay'||isTransportCategory(i.category)?'':i.location,photo:photo(photos.find(p=>p.idea_id===i.id&&p.id===d._photoId)||photos.find(p=>p.idea_id===i.id),d),facts,dates:i.category==='stay'?range(d.checkInDate,d.checkOutDate):'',...(i.category==='flight'?{flight:{origin:/^[A-Z]{3}$/.test(String(d.origin))?String(d.origin):'',destination:/^[A-Z]{3}$/.test(String(d.destination))?String(d.destination):'',number:/^[A-Z0-9 ]{2,12}$/i.test(String(d.flightNumber))?String(d.flightNumber):'',departure:validLocalTime(String(d.departure))?String(d.departure):'',arrival:validLocalTime(String(d.arrival))?String(d.arrival):''}}:{}),...(i.category==='train'?{train:{origin:String(d.origin||'').slice(0,120),destination:String(d.destination||'').slice(0,120),number:String(d.trainNumber||'').slice(0,120),departure:validLocalTime(String(d.departure))?String(d.departure):'',arrival:validLocalTime(String(d.arrival))?String(d.arrival):''}}:{})};
 });
 return {title:trip.title,destination:trip.destination,dates:range(trip.start_date,trip.end_date),cover:photo(photos.find(p=>p.id===trip.cover_id&&!p.idea_id)),ideas,days:withDayNames(days,items,raw,rows.dayNames||[],trip.destination).map(d=>({...d,items:items.filter(i=>i.day_id===d.id&&ideas.some(idea=>idea.id===i.idea_id)).map(i=>i.idea_id)}))};
}
