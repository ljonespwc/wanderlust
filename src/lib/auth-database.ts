import {db} from './db';
import {signInEligibilitySql} from './auth-queries';

export const authDatabase=()=>db();
export async function canRequestSignIn(email:string){
  return Boolean(db().prepare(signInEligibilitySql).get(email,email,new Date().toISOString()));
}
