import {z} from 'zod';
import {checkOrigin,withUser,HttpError} from '@/lib/auth';
import {failure,jsonBody} from '@/lib/http';
import {readTrip} from '@/lib/sql-access';
import {locateIdea} from '@/lib/map-pins';
import {linkedPlace,placeDetails,placePhoto,searchPlaces,dayRoute,mapsReady,placeLocation} from '@/lib/places';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const schema=z.object({action:z.enum(['search','details','photo','route','config','pin','locate']),trip_id:z.string().max(80),entity_id:z.string().max(80).optional(),query:z.string().max(400).optional(),reviews:z.boolean().optional(),day_id:z.string().max(80).optional(),mode:z.enum(['WALK','DRIVE']).default('WALK')});
export async function POST(request:Request){try{checkOrigin(request);return await withUser(request.headers,async _user=>{
 const parsed=schema.safeParse(await jsonBody(request));if(!parsed.success)throw new HttpError('Check the map request.');
 const p=parsed.data;await readTrip(p.trip_id);let result:unknown;
 if(p.action==='config'){
  if(!mapsReady())throw new HttpError('The map isn’t connected yet.',503);
  result={key:process.env.GOOGLE_MAPS_BROWSER_KEY};
 }else if(p.action==='search'){result={places:await searchPlaces(p.query||'')};}
 else if(p.action==='locate'){result=await locateIdea(p.trip_id,p.entity_id||'');}
 else if(p.action==='route'){result=await dayRoute(p.trip_id,p.day_id||'',p.mode);}
 else {const id=await linkedPlace(p.trip_id,p.entity_id||'');if(!id)throw new HttpError('Locate this idea on the map first.',404);result=p.action==='pin'?{location:await placeLocation(id)}:{place:p.action==='photo'?await placePhoto(id):await placeDetails(id,p.reviews)};}
 await readTrip(p.trip_id);return Response.json(result,{headers:{'Cache-Control':'private, no-store'}});
});}catch(e){return failure(e);}}
