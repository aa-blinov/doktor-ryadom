import {DatabaseSync} from 'node:sqlite';
const args=process.argv.slice(2),email=args[args.indexOf('--email')+1];
if(!args.includes('--email')||!email||(!args.includes('--qualification-checked')&&!args.includes('--revoke'))){console.error('Usage: node scripts/verify-specialist.mjs --email doctor@example.org --qualification-checked --kind psychologist|psychotherapist|psychiatrist | --revoke');process.exit(1);}
const db=new DatabaseSync(process.env.DATABASE_PATH||'data/ryadom.sqlite');
try{const user=db.prepare("SELECT id FROM users WHERE email=? AND role='doctor'").get(email.trim().toLowerCase());if(!user)throw new Error('Doctor account not found');const revoke=args.includes('--revoke'),kind=args[args.indexOf('--kind')+1];
 // A verified doctor without a specialty kind is a state the admin UI cannot produce and the catalogue cannot filter: the grant requires the kind, and a revoke clears both halves together.
 if(!revoke&&!['psychologist','psychotherapist','psychiatrist'].includes(kind))throw new Error('Granting verification requires --kind psychologist|psychotherapist|psychiatrist');
 if(revoke)db.prepare('UPDATE users SET specialist_verified_at=NULL,specialty_kind=NULL WHERE id=?').run(user.id);else db.prepare('UPDATE users SET specialist_verified_at=?,specialty_kind=? WHERE id=?').run(Date.now(),kind,user.id);
// An operator decision is still a decision about a doctor: it lands in the same audit the administrator UI reads, under the operator actor.
db.prepare('INSERT INTO audit (id,actor_id,action,subject_id,created_at) VALUES (?,?,?,?,?)').run(crypto.randomUUID(),'operator',revoke?'operator_revoke_specialist':'operator_verify_specialist',user.id,Date.now());console.log(revoke?'Specialist verification revoked':'Specialist verification recorded');}finally{db.close();}
