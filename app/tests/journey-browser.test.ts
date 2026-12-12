import {expect,it} from 'vitest';
import {chromium,type Page} from '@playwright/test';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,extname} from 'node:path';
import app from '../server/index';
import {createDatabase} from './db-adapter';

// One continuous journey in the browser: catalogue booking there and back, then the distress signal from the patient's dialog to the doctor's explicit confirmation on the card.
it('booking and the distress signal close the loop in the browser',async()=>{
 const db=createDatabase(),origin='https://journey.test',env={DB:db.binding,ASSETS:{} as Fetcher},password='test-journey-password-long';
 const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE||(existsSync('/opt/google/chrome/chrome')?'/opt/google/chrome/chrome':undefined),args:['--no-sandbox','--disable-dev-shm-usage']});
 const errors:string[]=[];
 async function request(path:string,body?:unknown,cookie?:string,method?:string){
  const r=await app.request(origin+'/api'+path,{method:method??(typeof body==='undefined'?'GET':'POST'),headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:typeof body==='undefined'?undefined:JSON.stringify(body)},env);
  return {status:r.status,data:await r.json() as any,cookie:r.headers.get('set-cookie')?.split(';')[0]};
 }
 async function session(reg:{data:any;cookie?:string}){
  const user=reg.data.user;
  const context=await browser.newContext({locale:'ru-RU',serviceWorkers:'block'});
  await context.addCookies([{name:'ryadom_session',value:reg.cookie!.split('=')[1],url:origin}]);
  await context.addInitScript(id=>localStorage.setItem('ryadom:onboarding:v1:'+id,'seen'),user.id);
  await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.pathname.startsWith('/api/')){
    const r=await app.request(req.url(),{method:req.method(),headers:req.headers(),body:req.method()==='GET'?undefined:req.postData()??undefined},env);
    await route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:Buffer.from(await r.arrayBuffer())});
   }else{
    const path=url.pathname==='/'?'index.html':url.pathname.slice(1),mime:Record<string,string>={'.html':'text/html','.js':'application/javascript','.css':'text/css','.woff2':'font/woff2','.png':'image/png','.webmanifest':'application/manifest+json','.webp':'image/webp'};
    try{await route.fulfill({contentType:mime[extname(path)]??'text/plain',body:readFileSync(resolve('dist/client',path))});}catch{await route.fulfill({status:404,body:'missing asset'});}
   }
  });
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  return page;
 }
 try{
  const doctor=await request('/auth/register',{name:'Врач Путевой',email:'journey-doctor@example.com',password,role:'doctor',consent:true,adult:true});
  expect(doctor.status).toBe(201);
  const now=Date.now();
  await db.binding.prepare("UPDATE users SET totp_enabled_at=1,specialist_verified_at=?,specialty_kind='psychiatrist' WHERE id=?").bind(now,doctor.data.user.id).run();
  await db.binding.prepare('INSERT INTO specialist_requests (id,doctor_id,kind,specialty,license,city,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),doctor.data.user.id,'psychiatrist','Психиатр','KZ-JOURNEY-1','Алматы','approved',now,now).run();
  for(const hours of [49,51])await db.binding.prepare('INSERT INTO doctor_slots (id,doctor_id,starts_at,minutes,tz) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(),doctor.data.user.id,now+hours*3600000,30,'Asia/Almaty').run();
  const patient=await request('/auth/register',{name:'Пациент Путевой',email:'journey-patient@example.com',password,role:'patient',consent:true,adult:true});
  expect(patient.status).toBe(201);
  const invite=await request('/doctor/invites',{},doctor.cookie);expect(invite.status).toBe(201);
  expect((await request('/patient/accept',{token:invite.data.token,consent:true,adult:true},patient.cookie)).status).toBe(200);
  // Due work for today: a questionnaire and a medication starting today, both assigned by the doctor.
  const journeyToday=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  expect((await request(`/doctor/patients/${patient.data.user.id}/assessments`,{kind:'gad7',dueDate:journeyToday},doctor.cookie)).status).toBe(201);
  expect((await request(`/doctor/patients/${patient.data.user.id}/medications`,{name:'Препарат Путевой',instructions:'1 раз в день утром',startDate:journeyToday,asNeeded:false},doctor.cookie)).status).toBe(201);

  const p:Page=await session(patient);
  // Patient: due work surfaces on Today instead of hiding behind the doctor page; the questionnaire opens from there.
  await p.goto(origin+'/#/today');
  await p.getByRole('heading',{name:'Сегодня к выполнению'}).waitFor({timeout:15000});
  await p.getByText(/Тревога, GAD-7/).waitFor();
  await p.getByText(/Препарат Путевой/).waitFor();
  await p.getByText(/сегодня ещё не отмечено/).waitFor();
  await p.getByRole('button',{name:'Заполнить'}).click();
  await p.waitForFunction(()=>window.location.hash.startsWith('#/assessment/'),undefined,{timeout:15000});

  // Patient: booking the connected doctor starts from Today, then pick a slot and send the request.
  await p.goto(origin+'/#/today');
  await p.getByRole('button',{name:'Записаться к врачу'}).click();
  await p.getByRole('heading',{name:'Записаться на приём'}).waitFor({timeout:15000});
  await p.waitForSelector('.booking-times button',{timeout:15000});
  await p.evaluate(()=>{document.querySelectorAll<HTMLButtonElement>('.booking-times button')[0]?.click();});
  await p.getByLabel('Коротко о причине визита').fill('Хочу обсудить сон');
  await p.getByRole('button',{name:'Отправить заявку'}).click();
  await p.getByText(/Заявка отправлена/).waitFor({timeout:15000});

  // Patient: distress dialog states the service is not round the clock, then sends.
  await p.goto(origin+'/#/sos');
  await p.getByText('Сервис не работает круглосуточно').waitFor({timeout:15000});
  await p.getByRole('button',{name:'Да, отправить'}).click();
  await p.getByText(/Сигнал отправлен/).waitFor({timeout:15000});

  // Doctor: the request waits in the schedule, confirming it there.
  const d:Page=await session(doctor);
  await d.goto(origin+'/#/schedule');
  await d.getByRole('heading',{name:'Заявки на приём: 1'}).waitFor({timeout:15000});
  await d.getByText('Хочу обсудить сон').waitFor();
  await d.getByRole('button',{name:'Подтвердить'}).first().click();
  await d.getByRole('heading',{name:'Заявки на приём: 0'}).waitFor({timeout:15000});
  await d.getByText('Подтверждённые приёмы').waitFor();

  // Doctor: the unconfirmed signal waits on the card until the explicit confirmation click.
  await d.goto(origin+'/#/patients');
  await d.waitForSelector('a.patient-table-row',{timeout:15000});
  await d.locator('a.patient-table-row').first().click();
  await d.getByRole('heading',{name:'Сигнал «Мне сейчас плохо»'}).waitFor({timeout:15000});
  await d.getByText(/ещё не подтверждён/).waitFor();
  await d.getByRole('button',{name:'Подтвердить, что посмотрели сигнал'}).click();
  await d.getByRole('heading',{name:'Сигнал «Мне сейчас плохо»'}).waitFor({state:'detached',timeout:15000});
  expect(errors).toEqual([]);
 }finally{await browser.close();db.close();}
},180000);
