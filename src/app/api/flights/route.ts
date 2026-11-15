import {checkOrigin,withUser,HttpError} from '@/lib/auth';
import {jsonBody,failure} from '@/lib/http';
import {parse} from '@/lib/validation';
import {flightRequest,findFlights} from '@/lib/flight-search';
import {safeAiError} from '@/lib/ai';
export const runtime='nodejs';
export async function POST(request:Request){try{checkOrigin(request);return await withUser(request.headers,async _user=>{const input=parse(flightRequest,await jsonBody(request));
 return Response.json(await findFlights(input,AbortSignal.any([request.signal,AbortSignal.timeout(90000)])),{headers:{'Cache-Control':'private, no-store'}});
});}catch(e){return failure(e instanceof HttpError?e:new HttpError(safeAiError(e),502));}}
