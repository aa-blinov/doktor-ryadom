import {afterAll,expect,it} from 'vitest';
import app from '../server/index';
import {createDatabase} from './db-adapter';
import {defaultPlan,practiceIds} from '../src/shared';
const db=createDatabase(),origin='https://blocked.test',env={DB:db.binding,ASSETS:{} as Fetcher};
const password='test-blocked-password-long';
async function request(path:string,body?:unknown,cookie?:string,method?:string){
 const r=await app.request(origin+'/api'+path,{method:method??(body===undefined?'GET':'POST'),headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:body===undefined?undefined:JSON.stringify(body)},env);
 return {status:r.status,data:await r.json() as any,cookie:r.headers.get('set-cookie')?.split(';')[0]};
}
async function register(role:string,tag:string){return request('/auth/register',{name:'Тест '+tag,email:tag+'@example.com',password,role,consent:true,adult:true});}
afterAll(()=>db.close());

it('a long blocked list stays readable and the newest unpleasant practice is still blocked',async()=>{
 const p=await register('patient','blocked-patient'),d=await register('doctor','blocked-doctor'),id=p.data.user.id;
 await db.binding.prepare('UPDATE users SET totp_enabled_at=1,specialist_verified_at=? WHERE id=?').bind(Date.now(),d.data.user.id).run();
 const invite=await request('/doctor/invites',{},d.cookie);
 expect((await request('/patient/accept',{token:invite.data.token,consent:true,adult:true},p.cookie)).status).toBe(200);
 await request(`/doctor/patients/${id}/plan`,{...defaultPlan,practices:['ground','notice']},d.cookie,'PUT');
 // Two hundred earlier blocks: over the old cap of forty this settings row used to make every patient, doctor and job read fail.
 const settings=(await request('/patient/data',undefined,p.cookie)).data.settings;
 const earliest=`custom:${crypto.randomUUID()}`;
 const preset=[earliest,...practiceIds.filter(x=>x!=='ground'),...Array.from({length:188},()=>`custom:${crypto.randomUUID()}`)];
 expect(preset).toHaveLength(200);
 await db.binding.prepare('UPDATE settings SET data=? WHERE user_id=?').bind(JSON.stringify({...settings,blockedPractices:preset}),id).run();
 const before=await request('/patient/data',undefined,p.cookie);
 expect(before.status).toBe(200);expect(before.data.settings.blockedPractices).toHaveLength(200);
 expect((await request('/patient/practices',{practiceId:'ground',feedback:'unpleasant',note:'Неприятно'},p.cookie)).status).toBe(201);
 const after=await request('/patient/data',undefined,p.cookie);
 expect(after.status).toBe(200);
 expect(after.data.settings.blockedPractices).toHaveLength(200);
 expect(after.data.settings.blockedPractices).toContain('ground');
 // The oldest block gives way: the cap holds without losing the newest unpleasant practice.
 expect(after.data.settings.blockedPractices).not.toContain(earliest);
 expect((await request('/settings',undefined,p.cookie)).status).toBe(200);
},30000);
