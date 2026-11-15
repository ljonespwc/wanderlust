export type PhotoAttempt={media_id:string|null;attempted_at:string;status:string;source_url:string;attempts:number};
// At most three rapid recovery attempts, then a day of quiet. Empty sources
// are also rechecked after a day; interrupted downloads use the same lease.
export function photoAttemptFresh(attempt:PhotoAttempt|undefined,url:string,time=Date.now()) {
 if(!attempt||attempt.source_url!==url)return false;
 if(attempt.media_id)return true;
 const delay=attempt.status==='empty'||attempt.attempts>=3?86_400_000:300_000;
 return time-Date.parse(attempt.attempted_at)<delay;
}
