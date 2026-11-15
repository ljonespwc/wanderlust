// A closed signup gate still admits existing accounts and recipients of an
// unexpired invitation issued by a current trip owner.
export const signInEligibilitySql=`SELECT 1 FROM user WHERE lower(email)=?
 UNION ALL SELECT 1 FROM trip_invitations i JOIN trip_members m
 ON m.trip_id=i.trip_id AND m.user_id=i.invited_by AND m.role='owner'
 WHERE i.email=? AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>?
 LIMIT 1`;
