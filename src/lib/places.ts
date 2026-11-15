import {requireTrip} from './access';
import {z} from 'zod';
import {HttpError} from './auth';
import {db,maintenance} from './db';
import {placeIdPattern,savedPlaceId,isMapIdea,type Place,type Coordinates,type TripRoute} from './place-types';
export const placesReady=()=>Boolean(process.env.GOOGLE_MAPS_SERVER_KEY);
export const mapsReady=()=>placesReady()&&Boolean(process.env.GOOGLE_MAPS_BROWSER_KEY);
function getTrip(id:string){requireTrip(id);if(!db().prepare('SELECT id FROM trips WHERE id=?').get(id))throw new HttpError('Trip not found.',404);}
const idSchema=z.string().regex(placeIdPattern);
export function validPlaceId(value:unknown){const parsed=idSchema.safeParse(value);if(!parsed.success)throw new HttpError('Choose a place from the results.');return parsed.data;}
// Diagnostic request counts, not charges or an allowance. Google Cloud enforces
// the configured daily quotas; historical pre-free-tier estimates never block use.
function recordMapsRequest(kind:'search'|'details'|'photo'|'route'){
 if(maintenance())throw new HttpError('A backup is in progress. Try again shortly.',503);
 const key=`maps-usage:${new Date().toISOString().slice(0,7)}:${kind}`;
 db().prepare("INSERT INTO app_settings(key,value) VALUES(?,'1') ON CONFLICT(key) DO UPDATE SET value=CAST(value AS INTEGER)+1").run(key);
}
const googleLimitMessage='Google’s request limit has been reached. Try again later. Your saved photos and plans still work.';
async function google(path:string,fields:string,body?:unknown,kind:'search'|'details'|'route'='details'){
 if(!placesReady())throw new HttpError('Restaurant details and maps aren’t connected yet.',503);
 recordMapsRequest(kind);
 const r=await fetch(path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-Goog-Api-Key':process.env.GOOGLE_MAPS_SERVER_KEY!,'X-Goog-FieldMask':fields},body:body?JSON.stringify(body):undefined,cache:'no-store',signal:AbortSignal.timeout(18000)});
 if(!r.ok)throw new HttpError(r.status===429?googleLimitMessage:'Google Maps couldn’t load this place. Try again shortly.',r.status===429?429:502);
 return r.json();
}
function https(value:unknown){try{const u=new URL(String(value));return u.protocol==='https:'?u.href:undefined;}catch{return undefined;}}
export function normalizePlace(p:Record<string,any>):Place{
 const location=p.location&&Number.isFinite(p.location.latitude)&&Number.isFinite(p.location.longitude)?{lat:p.location.latitude,lng:p.location.longitude}:undefined;
 const price:Record<string,string>={PRICE_LEVEL_FREE:'Free',PRICE_LEVEL_INEXPENSIVE:'Inexpensive',PRICE_LEVEL_MODERATE:'Moderate',PRICE_LEVEL_EXPENSIVE:'Expensive',PRICE_LEVEL_VERY_EXPENSIVE:'Very expensive'};
 const photo=p.photos?.[0];
 return {id:validPlaceId(p.id),name:String(p.displayName?.text||''),address:String(p.formattedAddress||''),location,mapsUrl:https(p.googleMapsUri)||`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.displayName?.text||'Place')}&query_place_id=${encodeURIComponent(p.id)}`,
 isArea:Array.isArray(p.types)&&p.types.some((t:string)=>['locality','sublocality','neighborhood','administrative_area_level_1','administrative_area_level_2','country','postal_code'].includes(t)),website:https(p.websiteUri),rating:typeof p.rating==='number'?p.rating:undefined,reviewCount:typeof p.userRatingCount==='number'?p.userRatingCount:undefined,
 price:price[p.priceLevel],openNow:typeof p.currentOpeningHours?.openNow==='boolean'?p.currentOpeningHours.openNow:undefined,hours:p.regularOpeningHours?.weekdayDescriptions,
 photo:photo?{name:photo.name,url:https(photo.googleMapsUri),authors:(photo.authorAttributions||[]).map((a:Record<string,string>)=>({name:a.displayName,url:https(a.uri)}))}:undefined,
 reviews:(p.reviews||[]).slice(0,5).map((r:Record<string,any>)=>({text:String(r.text?.text||''),author:String(r.authorAttribution?.displayName||''),url:https(r.googleMapsUri)||https(r.authorAttribution?.uri)||'',rating:r.rating,date:r.publishTime}))};
}
// Matching needs identity and location, not the Enterprise-rated restaurant
// fields. Fetch those once in the details view that actually displays them.
const matchFields='id,types,displayName,formattedAddress,location,googleMapsUri';
const detailFields=matchFields+',websiteUri,rating,userRatingCount,priceLevel,currentOpeningHours,regularOpeningHours,photos';
export async function searchPlaces(query:string,near?:Coordinates,food=false):Promise<Place[]>{
 const value=query.trim();if(!value||value.length>400)throw new HttpError('Enter a town or place to look for.');
 const r=await google('https://places.googleapis.com/v1/places:searchText','places.'+matchFields.split(',').join(',places.'),{textQuery:value,pageSize:3,...(food?{includedType:'restaurant'}:{}),...(near?{locationBias:{circle:{center:{latitude:near.lat,longitude:near.lng},radius:3000}}}:{})},'search');
 return (r.places||[]).map(normalizePlace);
}
// Coalesce overlapping reads only. Once settled, discard the provider response;
// ratings, hours, photos and reviews are not a persistent or cross-visit cache.
const pendingDetails=new Map<string,Promise<Place>>();
export async function placeDetails(id:string,reviews=false):Promise<Place>{
 const placeId=validPlaceId(id),key=`${placeId}:${reviews?'reviews':'details'}`;
 let pending=pendingDetails.get(key);
 if(!pending){
  pending=google(`https://places.googleapis.com/v1/places/${placeId}`,detailFields+(reviews?',reviews':''))
   .then(normalizePlace).finally(()=>pendingDetails.delete(key));
  pendingDetails.set(key,pending);
 }
 return structuredClone(await pending);
}
export async function placePhoto(id:string):Promise<Place>{return normalizePlace(await google(`https://places.googleapis.com/v1/places/${validPlaceId(id)}`,'id,photos'));}
// Cache only coordinates, for one day (Google permits up to 30 days). Keep
// provider descriptions, reviews, hours, and photos out of this bounded cache.
const pinTtl=24*60*60*1000,pinLimit=256;
const pins=new Map<string,{location:Coordinates;expires:number;timer:ReturnType<typeof setTimeout>}>();
const pendingPins=new Map<string,Promise<Coordinates|undefined>>();
function forgetPin(id:string){const pin=pins.get(id);if(pin)clearTimeout(pin.timer);pins.delete(id);}
export function rememberPlaceLocation(id:string,location:Coordinates){
 const key=validPlaceId(id),{lat,lng}=location;
 if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)return;
 forgetPin(key);if(pins.size>=pinLimit)forgetPin(pins.keys().next().value!);
 const timer=setTimeout(()=>forgetPin(key),pinTtl);timer.unref();
 pins.set(key,{location:{lat,lng},expires:Date.now()+pinTtl,timer});
}
export async function placeLocation(id:string):Promise<Coordinates|undefined>{
 const key=validPlaceId(id),saved=pins.get(key);
 if(saved&&saved.expires>Date.now())return {...saved.location};
 if(saved)forgetPin(key);
 let pending=pendingPins.get(key);
 if(!pending){
  pending=(async()=>{
   const result=await google(`https://places.googleapis.com/v1/places/${key}`,'id,location');
   const lat=result.location?.latitude,lng=result.location?.longitude;
   if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)return undefined;
   const location={lat,lng};
   rememberPlaceLocation(key,location);return location;
  })().finally(()=>pendingPins.delete(key));
  pendingPins.set(key,pending);
 }
 const location=await pending;return location?{...location}:undefined;
}
export function linkedPlace(tripId:string,entityId:string){
 getTrip(tripId);
 const row=db().prepare('SELECT details FROM ideas WHERE id=? AND trip_id=? UNION ALL SELECT details FROM ai_candidates WHERE id=? AND trip_id=? LIMIT 1').get(entityId,tripId,entityId,tripId) as {details:string}|undefined;
 if(!row)throw new HttpError('Choose an idea from this trip.',404);
 return savedPlaceId(JSON.parse(row.details));
}
export function checkedPhotoName(id:string,name:string){
 const prefix=`places/${validPlaceId(id)}/photos/`;
 if(!name.startsWith(prefix)||name.length>4000||!/^[A-Za-z0-9_=-]+$/.test(name.slice(prefix.length)))throw new HttpError('Choose a photo from this place.');
 return name;
}
export async function photoBytes(id:string,photoName?:string){
 // Use the exact photo whose author credit was displayed, not a second lookup
 // which could pick a different photo. Old callers can still request the first.
 const name=photoName?checkedPhotoName(id,photoName):(await placePhoto(id)).photo?.name;
 if(!name)throw new HttpError('No photo available.',404);
 recordMapsRequest('photo');
 const r=await fetch(`https://places.googleapis.com/v1/${checkedPhotoName(id,name)}/media?maxWidthPx=900`,{headers:{'X-Goog-Api-Key':process.env.GOOGLE_MAPS_SERVER_KEY!},cache:'no-store',signal:AbortSignal.timeout(18000)});
 if(r.status===429)throw new HttpError(googleLimitMessage,429);
 if(!r.ok||!r.headers.get('content-type')?.startsWith('image/'))throw new HttpError('The photo couldn’t load.',502);
 const bytes=await r.arrayBuffer();if(bytes.byteLength>12_000_000)throw new HttpError('The photo is too large.',502);
 return {bytes,type:r.headers.get('content-type')!};
}
export function decodePolyline(value:string):Coordinates[]{
 const points:Coordinates[]=[];let i=0,lat=0,lng=0;
 function next(){let n=0,shift=0,b;do{if(i>=value.length||shift>30)throw new Error('Invalid route');b=value.charCodeAt(i++)-63;n|=(b&31)<<shift;shift+=5;}while(b>=32);return n&1?~(n>>1):n>>1;}
 while(i<value.length){lat+=next();lng+=next();points.push({lat:lat/1e5,lng:lng/1e5});}return points;
}
export async function dayRoute(tripId:string,dayId:string,mode:'WALK'|'DRIVE'):Promise<TripRoute>{
 getTrip(tripId);const day=db().prepare('SELECT id FROM trip_days WHERE id=? AND trip_id=?').get(dayId,tripId);if(!day)throw new HttpError('Choose a day from this trip.');
 const items=(db().prepare("SELECT i.id,i.details,i.category FROM day_items di JOIN ideas i ON i.id=di.idea_id WHERE di.day_id=? AND NOT EXISTS(SELECT 1 FROM reactions r WHERE r.idea_id=i.id AND r.response='pass') ORDER BY di.position,di.id").all(dayId) as {id:string;details:string;category:string}[]).filter(isMapIdea);
 if(items.length<2)return {path:[],legs:[]};if(items.length>12)throw new HttpError('Show a day with twelve stops or fewer.');
 if(items.some(i=>JSON.parse(i.details)._pinKind==='area'))throw new HttpError('Choose an exact starting point for each area pin before showing a route.');
 const places=items.map(i=>savedPlaceId(JSON.parse(i.details)));if(places.some(p=>!p))throw new HttpError('Locate each stop to see this day’s route.');
 const wp=(i:number)=>({placeId:places[i]});
 const r=await google('https://routes.googleapis.com/directions/v2:computeRoutes','routes.polyline.encodedPolyline,routes.legs.duration,routes.legs.distanceMeters',{origin:wp(0),destination:wp(items.length-1),intermediates:items.slice(1,-1).map((_,i)=>wp(i+1)),travelMode:mode,computeAlternativeRoutes:false},'route');
 const route=r.routes?.[0];if(!route)throw new HttpError('No route found for this travel mode.');
 return {path:decodePolyline(route.polyline?.encodedPolyline||''),legs:(route.legs||[]).map((l:Record<string,any>,i:number)=>({from:items[i].id,to:items[i+1].id,minutes:Math.ceil(parseFloat(l.duration)/60),metres:l.distanceMeters}))};
}
