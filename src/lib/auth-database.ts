import {db} from './db';
import {signInEligibilitySql} from './auth-queries';

export const authDatabase=()=>db();
// Preserve the existing Node reverse-proxy configuration.
export const authIpAddressHeaders=['x-forwarded-for'];
export async function canRequestSignIn(email:string){
  return Boolean(db().prepare(signInEligibilitySql).get(email,email,new Date().toISOString()));
}
