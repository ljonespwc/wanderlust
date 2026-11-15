import {query} from './sql-types';

// Resolve the current accepted idea inside the transaction when no explicit
// target is supplied. A human-selected cover or a changed subject always wins.
export function candidatePhotoAttachment(candidateId:string,ideaId?:string){
  return query(`WITH target AS (
    SELECT i.id,i.trip_id FROM ideas i JOIN ai_candidates c ON c.trip_id=i.trip_id
    WHERE c.id=? AND i.id=COALESCE(?,c.idea_id,c.existing_idea_id)
    AND COALESCE(json_extract(i.details,'$._candidateSubjectChanged'),'')!='1'
  ) UPDATE media SET idea_id=(SELECT id FROM target)
    WHERE id=(SELECT media_id FROM candidate_photos WHERE candidate_id=?)
    AND idea_id IS NULL AND trip_id=(SELECT trip_id FROM target)
    AND NOT EXISTS(SELECT 1 FROM media m WHERE m.idea_id=(SELECT id FROM target))`,candidateId,ideaId??null,candidateId);
}
