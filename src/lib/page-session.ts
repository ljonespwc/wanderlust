import {headers} from 'next/headers';
import {auth} from './auth';
export async function pageSession(){
 const requestHeaders=await headers();
 if(!/(?:^|;\s*)(?:__Secure-)?wanderlust\.session_token=/.test(requestHeaders.get('cookie')||''))return null;
 return auth().api.getSession({headers:requestHeaders,query:{disableRefresh:true}});
}
