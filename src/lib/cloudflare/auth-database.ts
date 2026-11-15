import {databaseBinding} from './bindings';
import {signInEligibilitySql} from '../auth-queries';

export const authDatabase=()=>databaseBinding();
export async function canRequestSignIn(email:string){
  return Boolean(await authDatabase().prepare(signInEligibilitySql).bind(email,email,new Date().toISOString()).first());
}
