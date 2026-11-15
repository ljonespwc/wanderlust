import {db} from './db';
import {candidatePhotoAttachment} from './candidate-photo-plan';

// Called inside the acceptance/photo-save transaction. A manual cover always wins.
export function attachCandidatePhoto(candidateId:string,ideaId:string) {
 const statement=candidatePhotoAttachment(candidateId,ideaId);db().prepare(statement.sql).run(...statement.values);
}
