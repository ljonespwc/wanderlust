import {databaseBinding} from './bindings';
import {signInEligibilitySql} from '../auth-queries';

export const authDatabase=()=>databaseBinding();
// Cloudflare supplies this header. Do not use the client-controlled leftmost
// value of X-Forwarded-For for sign-in throttling on the public Worker.
export const authIpAddressHeaders=['cf-connecting-ip'];
export async function canRequestSignIn(email:string){
  return Boolean(await authDatabase().prepare(signInEligibilitySql).bind(email,email,new Date().toISOString()).first());
}
