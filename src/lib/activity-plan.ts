import {query,type Statement} from './sql-types';

export type ActivityEvent={tripId:string;actorId:string|null;kind:string;entityId:string;title:string;detail?:string;recipientId?:string;baseline?:string;latest?:string};
const undoKind='__wanderlust_coalesced_reaction_undo';
// Execute both statements in the same transaction as the contribution. All
// recipient/previous-event decisions happen in SQL at commit, including a
// collaborator joining or leaving while the caller is doing other work.
export function activityStatements(e:ActivityEvent,now=Date.now(),when:Statement=query('SELECT 1')){
  const reactions="('reaction','must','both')",edits="('idea','edit','photo')";
  return [query(`WITH
    stamp(value) AS MATERIALIZED (SELECT MAX(?,COALESCE(MAX(updated_at),0)+1) FROM activity),
    recipients AS MATERIALIZED (
      SELECT u.id,ROW_NUMBER() OVER(ORDER BY u.name,u.id)-1 offset FROM user u JOIN trip_members m ON m.user_id=u.id
      WHERE m.trip_id=? AND ((? IS NULL AND u.id IS NOT ?) OR u.id=?) AND EXISTS(${when.sql})
    )
    INSERT INTO activity(id,trip_id,actor_id,recipient_id,kind,entity_id,title,detail,baseline,latest,created_at,updated_at)
    SELECT (SELECT a.id FROM activity a WHERE a.id=(
      SELECT p.id FROM activity p WHERE p.recipient_id=r.id AND p.actor_id IS ? AND p.trip_id=? AND p.entity_id=?
      AND p.created_at>stamp.value+r.offset-60000 AND p.push_done=0 ORDER BY p.id DESC LIMIT 1
    ) AND ((a.kind IN ${reactions} AND ? IN ${reactions}) OR (a.kind IN ${edits} AND ? IN ('edit','photo')))),
    ?,?,r.id,?,?,?,?,?,?,stamp.value+r.offset,stamp.value+r.offset FROM recipients r CROSS JOIN stamp WHERE true
    ON CONFLICT(id) DO UPDATE SET
      kind=CASE WHEN excluded.kind IN ${reactions} AND activity.baseline=excluded.latest THEN '${undoKind}'
        WHEN activity.kind='idea' THEN 'idea' ELSE excluded.kind END,
      title=excluded.title,detail=excluded.detail,latest=excluded.latest,updated_at=excluded.updated_at,read_at=NULL`,
    now,e.tripId,e.recipientId||null,e.actorId,e.recipientId||null,...when.values,
    e.actorId,e.tripId,e.entityId,e.kind,e.kind,
    e.tripId,e.actorId,e.kind,e.entityId,e.title,e.detail||'',e.baseline||'',e.latest||''),
    // The temporary kind exists only inside this transaction. Reverting a
    // coalesced reaction removes its pending event, as on the Node runtime.
    query('DELETE FROM activity WHERE trip_id=? AND actor_id IS ? AND entity_id=? AND kind=?',e.tripId,e.actorId,e.entityId,undoKind)
  ];
}
