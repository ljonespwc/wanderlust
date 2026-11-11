import { createHash, randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword } from 'better-auth/crypto';
import { db,now } from '../src/lib/db';
fs.mkdirSync('access',{recursive:true,mode:0o700});
const links:string[]=[];
for(const name of ['Lance','Tina']){
  const email=`${name.toLowerCase()}@wanderlust.local`;
  const existing=db().prepare('SELECT id FROM user WHERE email=?').get(email) as {id:string}|undefined;
  if(existing){console.log(`${name}: account already exists; left unchanged.`);continue;}
  const userId=randomUUID(),token=randomBytes(32).toString('base64url'),password=await hashPassword(randomBytes(48).toString('base64url'));
  db().transaction(()=>{
    db().prepare('INSERT INTO user (id,name,email,emailVerified,createdAt,updatedAt) VALUES (?,?,?,0,?,?)').run(userId,name,email,Date.now(),Date.now());
    db().prepare('INSERT INTO account (id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES (?, ?,\'credential\',?,?,?,?)').run(randomUUID(),userId,userId,password,Date.now(),Date.now());
    db().prepare('INSERT INTO enrollments (token_hash,user_id,expires_at) VALUES (?,?,?)').run(createHash('sha256').update(token).digest('hex'),userId,new Date(Date.now()+7*86400_000).toISOString());
  })();
  links.push(`## ${name}\n\n[Choose your password](${process.env.BETTER_AUTH_URL||'http://localhost:3226'}/setup#token=${token})\n`);
  console.log(`${name}: account provisioned. Private setup link saved, not printed.`);
}
if(links.length){const output=path.resolve('access/SETUP.md');fs.writeFileSync(output,`# Private Wanderlust setup\n\nCreated ${now()}. These one-use links expire in seven days. Keep this file private.\n\nOpen the link on Lance's Mac while the Hooli SSH preview is connected. Each person chooses their own password. Tina can set hers later, or we can renew her link when her access is ready.\n\n${links.join('\n')}`,{mode:0o600,flag:'wx'});}
