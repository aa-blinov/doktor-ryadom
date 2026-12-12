import {afterAll,expect,it} from 'vitest';
import app from '../server/index';
import {createDatabase} from './db-adapter';
const db=createDatabase(),origin='https://sos.test',env={DB:db.binding,ASSETS:{} as Fetcher};
async function request(path:string,body?:unknown,cookie?:string){
 const r=await app.request(origin+'/api'+path,{method:body===undefined?'GET':'POST',headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:body===undefined?undefined:JSON.stringify(body)},env);
 return {status:r.status,data:await r.json() as any,cookie:r.headers.get('set-cookie')?.split(';')[0]};
}
afterAll(()=>db.close());
it('a second SOS tap within a minute is the same signal',async()=>{
 const p=await request('/auth/register',{name:'Тест SOS',email:'sos-patient@example.com',password:'test-sos-password-long',role:'patient',consent:true,adult:true});
 const count=async()=>(await db.binding.prepare('SELECT count(*) AS n FROM sos_events WHERE patient_id=?').bind(p.data.user.id).first<{n:number}>())!.n;
 expect((await request('/patient/sos',{},p.cookie)).status).toBe(200);
 expect((await request('/patient/sos',{},p.cookie)).status).toBe(200);
 expect(await count()).toBe(1);
 await db.binding.prepare('UPDATE sos_events SET created_at=? WHERE patient_id=?').bind(Date.now()-120000,p.data.user.id).run();
 expect((await request('/patient/sos',{},p.cookie)).status).toBe(200);
 expect(await count()).toBe(2);
});

it('a distress signal is confirmed only by an explicit doctor action, not by opening the card',async()=>{
 const d=await request('/auth/register',{name:'Врач SOS',email:'sos-doctor@example.com',password:'test-sos-password-long',role:'doctor',consent:true,adult:true});
 const p=await request('/auth/register',{name:'Пациент SOS Двое',email:'sos-patient2@example.com',password:'test-sos-password-long',role:'patient',consent:true,adult:true});
 await db.binding.prepare('UPDATE users SET totp_enabled_at=1,specialist_verified_at=? WHERE id=?').bind(Date.now(),d.data.user.id).run();
 await db.binding.prepare('INSERT INTO links (patient_id,doctor_id,accepted_at) VALUES (?,?,?)').bind(p.data.user.id,d.data.user.id,Date.now()).run();
 expect((await request('/patient/sos',{},p.cookie)).status).toBe(200);
 const open=async()=>(await request('/doctor/patients',undefined,d.cookie)).data.patients.find((x:any)=>x.id===p.data.user.id)?.open_sos;
 expect(await open()).toBe(1);
 const view=await request(`/doctor/patients/${p.data.user.id}/data`,undefined,d.cookie);
 expect(view.status).toBe(200);expect(view.data.openSosCount).toBe(1);
 expect(await open()).toBe(1);
 expect((await request(`/doctor/patients/${p.data.user.id}/sos/acknowledge`,{},d.cookie)).status).toBe(200);
 expect(await open()).toBe(0);
});
