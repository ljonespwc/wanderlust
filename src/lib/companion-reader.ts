import {all,commit} from '@/lib/sql';
import {query} from './sql-types';
import {companionPlan} from './companion-plan';
import {activityPageSql} from './companion-view';
import type {Activity} from './companion-types';
import type {Person} from './types';
export async function readActivityPage(userId:string,before=Number.MAX_SAFE_INTEGER){
  const activity=await all<Activity>(query(activityPageSql,userId,before));
  return {items:activity.slice(0,200),hasMore:activity.length>200};
}
export async function mutateCompanion(user:Person,action:string,data:unknown){
  const plan=companionPlan(user,action,data);await commit(plan.statements,plan.guards);return {};
}
