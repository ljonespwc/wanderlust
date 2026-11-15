import { auth,checkOrigin } from '@/lib/auth';
import { removeSessionSubscriptions } from '@/lib/push-actions';
import { failure } from '@/lib/http';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request){return auth().handler(request);}
export async function POST(request:Request){
 if(new URL(request.url).pathname.endsWith('/sign-out')){try{checkOrigin(request);const session=await auth().api.getSession({headers:request.headers});const response=await auth().handler(request);if(response.ok&&session)await removeSessionSubscriptions(session.session.id);return response;}catch(e){return failure(e);}}
 return auth().handler(request);
}
