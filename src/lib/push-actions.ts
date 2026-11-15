import {commit} from '@/lib/sql';
import {pushKey} from '@/lib/push-key';
import {query} from './sql-types';
import {writableGuard} from './sql-access';
import {subscriptionPlan,testPushPlan,pushSessionGuard} from './push-plan';
import {subscriptionId} from './push-values';
import {HttpError} from './errors';
import {notificationQueued} from '@/lib/background-dispatch';

export async function subscribePush(userId:string,sessionId:string,input:unknown){
  if(!pushKey())throw new HttpError('Notifications are not configured yet.');
  const plan=subscriptionPlan(userId,sessionId,input,true);await commit(plan.statements,plan.guards);
}
export async function removeSessionSubscriptions(sessionId:string){await commit([query('DELETE FROM push_subscriptions WHERE session_id=?',sessionId)]);}
export async function unsubscribePush(userId:string,sessionId:string,endpoint:string){await commit([query('DELETE FROM push_subscriptions WHERE id=? AND user_id=?',subscriptionId(endpoint),userId)],[writableGuard(),pushSessionGuard(userId,sessionId)]);}
export async function queueTestPush(userId:string,sessionId:string,endpoint:string){const plan=testPushPlan(userId,sessionId,endpoint);await commit(plan.statements,plan.guards);notificationQueued(plan.id);return plan.id;}
export async function pushStatus(userId:string,sessionId:string,endpoint:string){
  const [rows]=await commit([query("SELECT id,(SELECT outcome FROM push_deliveries WHERE subscription_id=p.id AND activity_ids='[]' ORDER BY rowid DESC LIMIT 1) outcome FROM push_subscriptions p WHERE id=? AND user_id=? AND session_id=?",subscriptionId(endpoint),userId,sessionId)],[writableGuard(),pushSessionGuard(userId,sessionId)]);
  const device=rows[0] as {id:string;outcome:string|null}|undefined;return {enabled:Boolean(device),lastTest:device?.outcome||null};
}
