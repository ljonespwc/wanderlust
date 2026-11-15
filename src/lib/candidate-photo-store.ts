import {db} from './db';
import type {Media} from './types';

export function candidatePhoto(candidateId:string):Media|null {
 return db().prepare('SELECT m.id,m.idea_id,m.alt,m.source_url FROM candidate_photos p JOIN media m ON m.id=p.media_id WHERE p.candidate_id=?').get(candidateId) as Media|undefined || null;
}

// Called inside the acceptance/photo-save transaction. A manual cover always wins.
export function attachCandidatePhoto(candidateId:string,ideaId:string) {
 db().prepare(`UPDATE media SET idea_id=? WHERE id=(SELECT media_id FROM candidate_photos WHERE candidate_id=?)
  AND idea_id IS NULL AND trip_id=(SELECT trip_id FROM ideas WHERE id=?)
  AND trip_id=(SELECT trip_id FROM ai_candidates WHERE id=?)
  AND COALESCE((SELECT json_extract(details,'$._candidateSubjectChanged') FROM ideas WHERE id=?),'')!='1'
  AND NOT EXISTS(SELECT 1 FROM media WHERE idea_id=?)`).run(ideaId,candidateId,ideaId,candidateId,ideaId,ideaId);
}
