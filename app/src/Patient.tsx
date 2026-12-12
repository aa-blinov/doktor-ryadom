import {useSectionScroll} from './useSectionScroll';
import {Goals} from './Goals';
import {PracticeExperienceList} from './PracticeLibrary';
import { DoctorDirectory, DoctorPage } from './DoctorDirectory';
import { PatientCard } from './PatientCard';
import { PracticeVisual } from './PracticeVisual';
import {ProfileSettings,DoctorProfileDetails} from './ProfileSettings';
import { useRefreshOnReturn } from './useRefreshOnReturn';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Group, Loader, Modal, SegmentedControl, Switch, Textarea, TextInput } from '@mantine/core';
import { IconArrowLeft, IconArrowRight, IconCalendar, IconCheck, IconFileText, IconLeaf, IconLink, IconMoon, IconShieldCheck } from '@tabler/icons-react';
import { api, errorText } from './api';
import { Empty, ErrorBox, Face, formatDate, HistoryChart, PageHead, ScaleRow, SleepInput, PageLoader} from './ui';
import { navigate } from './App';
import { plural, moods, today, todayInTimezone, firstNameOf, type Entry, type EntryInput, type PatientData, type Settings, type DoctorProfile, type User } from './shared';
import { allPractices, findPractice, type PracticeView } from './practices';
import { PracticeLibrary } from './PracticeLibrary';
import {AccountSettings} from './AccountSettings';
import {ReminderSettings} from './ReminderSettings';
import {Treatment,AssessmentFlow,AssessmentReview} from './Care';
import {assessmentTitle} from './assessments';
import {EditEntry} from './EditEntry';
import {History} from './History';
import {useDraft} from './useDraft';

export function PatientWorkspace({user,route,onLogout,themeLabel,onToggleTheme,sosRequest=0}:{user:User;route:string;onLogout:()=>void;themeLabel:string;onToggleTheme:()=>void;sosRequest?:number}){
 useSectionScroll(`${user.id}:${route}`);
 const [data,setData]=useState<PatientData|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const [sosOpen,setSosOpen]=useState(false);
 const reload=useCallback(async()=>{setError('');try{setData(await api<PatientData>('/patient/data'));}catch(e){setError(errorText(e));}finally{setLoading(false);}},[]);
 useEffect(()=>{reload();},[reload,route]);
 useRefreshOnReturn(reload);
 // The top bar opens the distress dialog straight away. The separate screen made the patient
 // press the same action twice to get anywhere. An old #/sos link still lands in the dialog.
 useEffect(()=>{if(sosRequest>0)setSosOpen(true);},[sosRequest]);
 // Walking away from the dialog means the person changed their mind: close it instead of
 // leaving it on top of the next screen.
 useEffect(()=>{setSosOpen(route==='/sos');},[route]);
 if(loading)return <PageLoader label="Загружаем ваши записи…"/>;
 if(!data)return <ErrorBox message={error} retry={reload}/>;
 return <>
  <SosDialog opened={sosOpen} onClose={()=>setSosOpen(false)} hasDoctor={!!data.doctor} lastSosAt={data.lastSosAt??null} onSent={reload}/>
  {patientScreen({route,data,user,reload,onLogout,themeLabel,onToggleTheme,error,
   available:allPractices(data.customPractices??[]).filter(p=>data.plan.practices.includes(p.id)&&!data.settings.blockedPractices.includes(p.id)),
   marked:data.entries.find(e=>e.date===today()),firstName:firstNameOf(user.name),
   invitation:new URLSearchParams(window.location.search).get('invite')})}
 </>;
}
type ScreenProps={route:string;data:PatientData;user:User;reload:()=>Promise<void>;onLogout:()=>void;themeLabel:string;onToggleTheme:()=>void;error:string;available:PracticeView[];marked:Entry|undefined;firstName:string;invitation:string|null};
function patientScreen({route,data,user,reload,onLogout,themeLabel,onToggleTheme,error,available,marked,firstName,invitation}:ScreenProps){
 if(route==='/checkin'&&data.entries.some(e=>e.date===today()))return <Empty title="Сегодняшняя отметка уже сохранена" description="Она доступна в истории" icon={<IconCheck size={28}/>} action="Посмотреть историю" onAction={()=>navigate('/history')}/>;
 if(route.startsWith('/edit/')){const entry=data.entries.find(e=>e.id===route.split('/')[2]);return entry?<EditEntry key={entry.id} entry={entry} plan={data.plan} onSaved={reload} timezone={data.settings.timezone}/>:<ErrorBox message="Запись не найдена. Откройте историю заново."/>;}
 if(route.startsWith('/assessment/')){const a=data.assessments.find(a=>a.id===route.split('/')[2]);return a?<AssessmentFlow key={a.id} assessment={a} onSaved={reload}/>:<ErrorBox message="Опросник недоступен. Откройте план врача."/>;}
 if(route==='/goals')return <><button className="back-link" onClick={()=>navigate('/today')}>На сегодня</button><PageHead title="Мои цели" description="Небольшие шаги к тому, что для вас важно"/><Goals data={data} onSaved={reload}/></>;
 if(route==='/plan')return <Treatment data={data} onSaved={reload}/>;
 if(route==='/checkin')return <Checkin data={data} onSaved={async()=>{await reload();navigate('/saved');}}/>;
 if(route.startsWith('/practice/')){const practice=findPractice(route.split('/')[2],data.customPractices??[]);return practice?<PracticeFlow key={practice.id} practice={practice} allowed={available.some(p=>p.id===practice.id)} onSaved={reload}/>:<Empty title="Практика сейчас недоступна" description="Она отключена в плане или после неприятного опыта" icon={<IconLeaf/>} action="К списку практик" onAction={()=>navigate('/practices')}/>;}

 if(route.startsWith('/history')||route.startsWith('/practices/history')){const section=route==='/history/practices'?'practices':'checkins';const sectionSwitch=<SegmentedControl fullWidth mb="var(--sp-5)" value={section} onChange={v=>navigate(v==='practices'?'/history/practices':'/history')} data={[{label:'Отметки',value:'checkins'},{label:'Практики',value:'practices'}]}/>;return <><p className="page-links"><button className="text-link" onClick={()=>navigate('/goals')}>Цели и план →</button></p>{section==='checkins'&&data.entriesTruncated?<p className="muted small history-truncated">Здесь показаны записи за последний год. Более ранние остаются в выгрузке у врача.</p>:null}{section==='practices'?<PageHead title="Ваша история" description="Практики, которые вы прошли, и ваши оценки"/>:null}{section==='practices'?sectionSwitch:null}{section==='practices'?<PracticeExperienceList data={data}/>:<><History entries={data.entries} switcher={sectionSwitch} timezone={data.settings.timezone}/><AssessmentReview assessments={data.assessments} currentDoctorId={data.doctor?.id??null} onSaved={reload}/></>}</>;}
 if(route==='/practices')return <PracticeLibrary data={data}/>;
 if(route==='/doctors')return <DoctorDirectory/>;
  if(route==='/card')return <PatientCard/>;
 if(route.startsWith('/doctors/'))return <DoctorPage key={route.split('/')[2]} id={route.split('/')[2]} onChanged={reload}/>;
 if(route==='/doctor')return <section className="care-section doctor-page"><h1>Ваш врач</h1>{data.doctor?<><p><strong>{data.doctor.name}</strong></p><DoctorProfileDetails name={data.doctor.name} profile={data.doctor.profile}/><div className="doctor-page-actions"><Button variant="outline" onClick={()=>navigate('/plan')}>План врача</Button><Button variant="subtle" onClick={()=>navigate('/doctors')}>Каталог врачей</Button></div></>:<><p className="muted">Врач не подключён. Выберите специалиста в каталоге или подключитесь по приглашению.</p><div className="doctor-page-actions"><Button size="lg" onClick={()=>navigate('/doctors')}>Найти врача</Button><Button variant="outline" onClick={()=>navigate('/settings/connect')}>У меня есть приглашение</Button></div><Button variant="subtle" mt="var(--sp-4)" onClick={()=>navigate('/plan')}>План врача</Button></>}</section>;
 if(route==='/settings'||route==='/settings/connect')return <PatientSettings data={data} user={user} focusConnect={route==='/settings/connect'} onSaved={reload} onLogout={onLogout} themeLabel={themeLabel} onToggleTheme={onToggleTheme}/>;
 if(route==='/saved')return <div className="success-panel"><div className="success-icon"><IconCheck size={34}/></div><h1>Отметка сохранена</h1><p>Она появилась в вашей истории. Врач увидит её у себя в кабинете.</p><div className="success-actions"><Button onClick={()=>navigate('/history')}>Посмотреть историю</Button><Button variant="outline" onClick={()=>{const e=data.entries.find(x=>x.date===today());navigate(e?`/edit/${e.id}`:'/history');}}>Исправить отметку</Button><Button variant="subtle" onClick={()=>navigate('/today')}>На сегодня</Button></div>{data.doctor?<p className="muted small">Ваш лечащий врач: {data.doctor.name}</p>:<p className="muted small">Врач пока не подключён. История останется в вашем аккаунте.</p>}</div>;
 return <>{error?<ErrorBox message={error} retry={reload}/>:null}
  <div className="today-simple">
   <header className="today-simple-head">
    <h1>Здравствуйте, {firstName}</h1>
    <p className="muted">{formatDate(today(),true)}</p>
   </header>
   {invitation?<div className="inline-notice"><IconLink size={20}/><span>У вас есть приглашение от врача</span><Button size="sm" variant="subtle" onClick={()=>navigate('/settings/connect')}>Посмотреть</Button></div>:null}
   {data.doctor?<p className="today-book-row"><Button size="sm" variant="subtle" leftSection={<IconCalendar size={16}/>} onClick={()=>navigate(`/doctors/${data.doctor!.id}`)}>Записаться к врачу</Button></p>:null}
  {(()=>{const day=todayInTimezone(data.settings.timezone);const due=data.assessments.filter(a=>!a.completed_at&&a.due_date<=day);const meds=data.medications.filter(m=>m.start_date<=day&&(!m.end_date||m.end_date>=day));if(!due.length&&!meds.length)return null;return <section className="today-tasks" aria-labelledby="today-tasks-title"><h2 id="today-tasks-title">Сегодня к выполнению</h2>{due.map(a=><div key={a.id} className="today-task-row"><span>{assessmentTitle(a)}</span><Button size="sm" variant="outline" onClick={()=>navigate(`/assessment/${a.id}`)}>Заполнить</Button></div>)}{meds.map(m=>{const log=data.medicationLogs.find(l=>l.medication_id===m.id&&l.date===day);return <div key={m.id} className="today-task-row"><span>{m.name}{log?` — сегодня: ${log.status==='taken'?'принято':log.status==='missed'?'пропуск':'не понадобился'}`:' — сегодня ещё не отмечено'}</span><Button size="sm" variant="subtle" onClick={()=>navigate('/plan')}>В плане врача</Button></div>;})}</section>;})()}
   {marked?<section className="today-simple-card today-done">
    <div className="today-done-main"><Face value={marked.mood} size={40}/><div><strong>{moods[marked.mood-1]}</strong><span className="muted small">Отметка за сегодня есть</span></div></div>
    <Button size="md" rightSection={<IconCheck size={18}/>} onClick={()=>navigate('/history')}>Открыть историю</Button>
   </section>:<Checkin data={data} onSaved={async()=>{await reload();navigate('/saved');}}/>}
 </div>
 </>;
}
function SosDialog({opened,onClose,hasDoctor,lastSosAt,onSent}:{opened:boolean;onClose:()=>void;hasDoctor:boolean;lastSosAt:number|null;onSent:()=>void}){
 // The server is the source of truth: sessionStorage lost the state on every new tab,
 // so the dialog offered to send the same signal twice.
 const [sentAt,setSentAt]=useState<number|null>(lastSosAt),[offline,setOffline]=useState(false);
 const [state,setState]=useState<'confirm'|'busy'|'sent'|'error'>('confirm');
 const freshest=Math.max(sentAt??0,lastSosAt??0);
 const recent=()=>!!freshest&&Date.now()-freshest<30*60000;
 // Opening the dialog lands straight on the question. Someone in a bad state should not
 // have to press the same action twice before anything happens.
 useEffect(()=>{if(opened){setOffline(false);setState(recent()?'sent':'confirm');}},[opened]);
 async function send(){
  if(typeof navigator!=='undefined'&&navigator.onLine===false){setOffline(true);setState('error');return;}
  setOffline(false);setState('busy');
  try{await api('/patient/sos',{});setSentAt(Date.now());setState('sent');onSent();}catch{setState('error');}
 }
 const busy=state==='busy';
 const content=!hasDoctor
  ?<section className="sos-block"><p className="sos-confirm">Врач не подключён, поэтому сигнал некому отправить.</p><div className="sos-confirm-actions"><a className="sos-call" href="tel:112">Позвонить 112</a><a className="sos-call" href="tel:103">Скорая 103</a><Button variant="subtle" onClick={()=>{onClose();navigate('/settings/connect');}}>Подключить врача</Button></div></section>
  :state==='sent'?<section className="sos-block sos-sent" role="status"><p className="sos-sent-title">Сигнал отправлен{sentAt?` в ${new Date(sentAt).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}`:''}</p><p className="small">Сигнал дойдёт до врача, если у него подтверждён email или включены уведомления на устройстве. Если вы в опасности, не ждите ответа врача — звоните <a href="tel:112">112</a>.</p><div className="sos-confirm-actions"><a className="sos-call" href="tel:112">Позвонить 112</a><a className="sos-call" href="tel:103">Скорая 103</a><Button variant="subtle" onClick={()=>setState('confirm')}>Отправить ещё раз</Button></div></section>
  :state==='error'?<section className="sos-block" role="alert"><p className="sos-confirm">{offline?'Нет подключения к интернету. Сигнал не отправлен.':'Не получилось отправить сигнал.'}</p><div className="sos-confirm-actions"><Button className="sos-button" size="lg" onClick={send}>Попробовать ещё раз</Button><a className="sos-call" href="tel:112">Позвонить 112</a><a className="sos-call" href="tel:103">Скорая 103</a></div></section>
  :<section className="sos-block"><p className="sos-confirm">Отправить врачу сигнал «Мне сейчас плохо»?</p><p className="small">Сервис не работает круглосуточно: врач может увидеть сигнал не сразу. Не ждите ответа в приложении.</p><div className="sos-confirm-actions"><Button className="sos-button" size="lg" onClick={send} loading={busy}>Да, отправить</Button><Button variant="default" size="lg" onClick={onClose} disabled={busy}>Отмена</Button></div><p className="small">Если вы в опасности — звоните <a href="tel:112">112</a>.</p></section>;
 return <Modal opened={opened} onClose={onClose} title="Мне сейчас плохо" closeButtonProps={{'aria-label':'Закрыть'}} centered closeOnClickOutside={!busy} closeOnEscape={!busy} withCloseButton={!busy}>{content}</Modal>;
}
type Step={key:keyof EntryInput;title:string;description:string;type:'mood'|'choices'|'sleep'|'note';choices?:{value:number|string|boolean;label:string}[]};
function Checkin({data,onSaved}:{data:PatientData;onSaved:()=>Promise<void>}){
 // The day comes from the patient's own timezone setting, the same clock the doctor's summary uses.
 const day=todayInTimezone(data.settings.timezone);
 const plan=data.draft?.entry.date===day?data.draft.plan:data.plan;
 const [entry,setEntry]=useState<EntryInput>(data.draft?.entry.date===day?data.draft.entry:{date:day,mood:0,sleep:null,anxiety:null,energy:null,functioning:null,sleepContext:null,note:'',habit:null});
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const lastIndex=2+(plan.anxiety?1:0)+(plan.energy?1:0)+(plan.functioning?1:0);
 const [step,setStep]=useState(()=>data.draft?.entry.date===day?Math.min(data.draft.step,lastIndex):0); const [saveReady,setSaveReady]=useState(false);
 useEffect(()=>{// настроение, [тревога], [энергия], [обычные дела], сон и действие, заметка
  const lastStep=2+(plan.anxiety?1:0)+(plan.energy?1:0)+(plan.functioning?1:0);
  if(step!==lastStep){setSaveReady(false);return;}
  const timer=setTimeout(()=>setSaveReady(true),450);return()=>clearTimeout(timer);},[step,plan.anxiety,plan.energy,plan.functioning]);
 const draft=useDraft({entry,plan,step},busy);
 const set=(patch:Partial<EntryInput>)=>setEntry(e=>{
  const next={...e,...patch};
  if(patch.sleep!==undefined&&(patch.sleep===null||Number(patch.sleep)>=6))next.sleepContext=null;
  return next;
 });
 async function save(skip=false){setBusy(true);setError('');try{await draft.drain();await api('/patient/checkins',skip?{...entry,sleep:null,sleepContext:null}:entry);await onSaved();}catch(e){setError(errorText(e));}finally{setBusy(false);}}
 const compact=typeof window!=='undefined'&&window.matchMedia('(max-width:700px)').matches;
 const sleepChips=[4,5,6,7,8,9];
 const [sleepOther,setSleepOther]=useState(entry.sleep!==null&&!sleepChips.includes(entry.sleep));
 const detailsFilled=[plan.sleep&&entry.sleep!==null,entry.habit!==null,entry.note.trim().length>0].filter(Boolean).length;
 // Counters describe the screen the patient is on: sleep and the action on one, the note on its own.
 const habitFilled=[plan.sleep&&entry.sleep!==null,entry.habit!==null].filter(Boolean).length,habitTotal=plan.sleep?2:1;
 const noteFilled=entry.note.trim().length>0?1:0;
 const [detailsOpen,setDetailsOpen]=useState(!compact||detailsFilled>0);
 // One question per screen. Someone filling this in is often not in a good state, and a wall of
 // five scales with three save-shaped buttons is a lot to hold in the head at once.
 const steps:Step[]=[
  {key:'mood',title:'Самочувствие',description:'Как вы себя чувствуете?',type:'mood'},
  ...(plan.anxiety?[{key:'anxiety',title:'Тревога',description:'Насколько вы тревожитесь сегодня?',type:'choices'} as Step]:[]),
  ...(plan.energy?[{key:'energy',title:'Энергия',description:'Как ваша энергия сегодня?',type:'choices'} as Step]:[]),
  ...(plan.functioning?[{key:'functioning',title:'Обычные дела',description:'Как справляетесь с обычными делами?',type:'choices'} as Step]:[]),
  {key:'habit',title:'Сон и действие',description:'Можно пропустить целиком.',type:'sleep'},
  {key:'note',title:'Заметка врачу',description:'Что хочется рассказать. Можно пропустить.',type:'note'}
 ];
 const total=steps.length;
 const cur=steps[Math.min(step,total-1)];
 const last=step===total-1;
 const detailsStep=cur.key==='habit'||cur.key==='note';
 return <form className="checkin-form" onSubmit={e=>{e.preventDefault();if(entry.mood>0)void save();}}>
  <h2>Отметка за сегодня</h2>
  <div className="checkin-progress" role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={step+1} aria-label={`Вопрос ${step+1} из ${total}`}>{steps.map((_,i)=><span key={i} className={i<=step?'done':''}/>)}</div>
  <p className="checkin-count">Вопрос {step+1} из {total}{last?' · последний':''}</p>
  <fieldset key={cur.key}>
   <legend>{cur.title}</legend>
   <p className="checkin-question">{cur.description}</p>
   {cur.key==='mood'?<>
    <div className="checkin-moods" role="group" aria-label="Самочувствие">
     {moods.map((label,i)=><button type="button" key={label} className={entry.mood===i+1?'checkin-mood selected':'checkin-mood'} aria-label={label} aria-pressed={entry.mood===i+1} onClick={()=>set({mood:i+1})}>
      <Face value={i+1} size={36}/><span>{label.replace('Нейтрально','Нейтраль\u00ADно')}</span>
     </button>)}
    </div>
    <div className="scale-ends"><span>хуже</span><span>лучше</span></div>
   </>:null}
   {cur.key==='anxiety'?<ScaleRow label="Тревога" options={['Очень сильная','Сильная','Умеренная','Небольшая','Без тревоги'].map((l,i)=>({value:i,label:l}))} value={entry.anxiety} onChange={v=>set({anxiety:v})} ends={['хуже','лучше']}/>:null}
   {cur.key==='energy'?<ScaleRow label="Энергия" options={['Очень мало','Мало','Как обычно','Много','Необычно много'].map((l,i)=>({value:i+1,label:l}))} value={entry.energy} onChange={v=>set({energy:v})} ends={['хуже','лучше']}/>:null}
   {cur.key==='functioning'?<ScaleRow label="Обычные дела" options={[{value:1,label:'Очень трудно'},{value:2,label:'С трудностями'},{value:3,label:'Без трудностей'}]} value={entry.functioning} onChange={v=>set({functioning:v})} ends={['хуже','лучше']}/>:null}
   {detailsStep?<>
    {cur.key==='habit'&&plan.sleep?<fieldset>
     <legend>Сон</legend>
     <div className="checkin-chips" role="group" aria-label="Сон, часов">
      {sleepChips.map(h=><button type="button" key={h} className={entry.sleep===h&&!sleepOther?'checkin-chip selected':'checkin-chip'} aria-pressed={entry.sleep===h&&!sleepOther} onClick={()=>{setSleepOther(false);set({sleep:entry.sleep===h?null:h});}}>{h} ч</button>)}
      <button type="button" className={sleepOther?'checkin-chip selected':'checkin-chip'} aria-pressed={sleepOther} onClick={()=>setSleepOther(v=>!v)}>Другое</button>
     </div>
     {sleepOther?<SleepInput value={entry.sleep} onChange={v=>set({sleep:v})} showTitle={false}/>:null}
     {entry.sleep!==null&&entry.sleep<6?<div className="checkin-chips" role="group" aria-label="После короткого сна">
      {([['tired','Усталость'],['usual','Как обычно'],['active','Много энергии']] as const).map(([v,l])=>
       <button type="button" key={v} className={entry.sleepContext===v?'checkin-chip selected':'checkin-chip'} aria-pressed={entry.sleepContext===v} onClick={()=>set({sleepContext:entry.sleepContext===v?null:v})}>{l}</button>)}
     </div>:null}
    </fieldset>:null}
    {cur.key==='habit'?<fieldset>
     <legend>Небольшое действие</legend>
     {plan.habit?<p className="checkin-question">{plan.habit}</p>:null}
     <div className="checkin-chips" role="group" aria-label="Небольшое действие">
      <button type="button" className={entry.habit===true?'checkin-chip selected':'checkin-chip'} aria-pressed={entry.habit===true} onClick={()=>set({habit:entry.habit===true?null:true})}>Получилось</button>
      <button type="button" className={entry.habit===false?'checkin-chip selected':'checkin-chip'} aria-pressed={entry.habit===false} onClick={()=>set({habit:entry.habit===false?null:false})}>Не получилось</button>
     </div>
    </fieldset>:null}
    {cur.key==='note'?<fieldset>
     <legend>Заметка врачу</legend>
     <Textarea aria-label="Что хотите рассказать" placeholder="Что хотите рассказать" minRows={3} maxLength={2000} value={entry.note} onChange={e=>set({note:e.currentTarget.value})}/>
    </fieldset>:null}
    <p className="checkin-count">{cur.key==='habit'?`Заполнено ${habitFilled} из ${habitTotal}`:`Заполнено ${noteFilled} из 1`}</p>
   </>:null}
  </fieldset>
  {error?<ErrorBox message={error}/>:null}
  {draft.error?<ErrorBox message={`Черновик не сохранён: ${draft.error}`}/>:null}{draft.status?<p className="muted small">{draft.status}</p>:null}
  <div className="checkin-nav">
   {step>0?<Button type="button" size="lg" variant="default" onClick={()=>setStep(step-1)} leftSection={<IconArrowLeft size={18}/>}>Назад</Button>:null}
   {last?<Button type="button" size="lg" loading={busy} onClick={()=>void save()} disabled={!saveReady||entry.mood<1} title={saveReady?undefined:'Подождите, пока появится кнопка сохранения'} rightSection={<IconCheck size={18}/>}>Сохранить отметку</Button>
    :<Button type="button" size="lg" onClick={()=>setStep(step+1)} rightSection={<IconArrowRight size={18}/>}>Дальше</Button>}
  </div>
  {step===0&&entry.mood<1?<p className="checkin-hint">Выберите самочувствие, чтобы сохранить отметку</p>:null}
  {!last&&entry.mood>0?<p className="checkin-skip"><button type="button" onClick={()=>void save(true)}>Сохранить и пропустить остальное</button></p>:null}
 </form>;
}
function PracticeFlow({practice,allowed,onSaved}:{practice:PracticeView;allowed:boolean;onSaved:()=>Promise<void>}){
 const [index,setIndex]=useState(-1),[feedback,setFeedback]=useState<string|null>(null),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[saved,setSaved]=useState(false),[error,setError]=useState('');const evaluating=index>=practice.steps.length;
 async function save(){setBusy(true);try{await api('/patient/practices',{practiceId:practice.id,feedback,note});setSaved(true);await onSaved();}catch(e){setError(errorText(e));}finally{setBusy(false);}}
 if(!allowed&&!saved)return <Empty title="Практика сейчас недоступна" description="Она отключена в плане или после неприятного опыта" icon={<IconLeaf/>} action="К списку практик" onAction={()=>navigate('/practices')}/>;
 if(saved)return <div className="success-panel"><div className="success-icon"><IconLeaf size={32}/></div><h1>{feedback==='unpleasant'?'Практика отключена':'Спасибо за отметку'}</h1><p>{feedback==='unpleasant'?'Она больше не будет предлагаться. Если захотите, её можно вернуть в настройках. Обсудите неприятный опыт с врачом.':'Ваш опыт сохранён в истории практик'}</p><Button onClick={()=>navigate('/practices')}>К практикам</Button></div>;
 const steps=practice.steps;const n=steps.length;const stepWord=plural(n,'шаг','шага','шагов');
 if(index<0)return <div className="flow-wrap practice-flow"><button className="back-link" onClick={()=>navigate('/practices')}><IconArrowLeft size={18}/>Все практики</button><section className="practice-intro"><PracticeVisual id={practice.id} step="hero" category={practice.category} photoUrl={practice.photoUrl} label={practice.title}/><p className="practice-meta">{practice.time} · {n} {stepWord}{practice.archived?' · в архиве':''}</p><h1>{practice.title}</h1><p className="practice-sub">{practice.subtitle}</p><p className="muted small">Если во время практики станет плохо или страшно, остановитесь. Звоните 112 или 103, при острой ситуации обратитесь к врачу.</p><p className="practice-lead">{practice.description}</p><p className="practice-safety">Можно остановиться на любом шаге. Если станет неприятно, выберите «Остановить практику».</p><details className="practice-method"><summary>Методика и источник</summary><p>{practice.methodology??practice.description}</p><p>Источник: {practice.source?<a href={practice.source} target="_blank" rel="noreferrer">{practice.basis}</a>:practice.basis}</p></details><Button size="lg" fullWidth onClick={()=>setIndex(0)} rightSection={<IconArrowRight size={18}/>}>Начать</Button></section></div>;
 if(!evaluating)return <div className="practice-step-screen" role="region" aria-label={`${practice.title}, шаг ${index+1} из ${n}`}><div className="practice-step-top"><div className="practice-progress" role="progressbar" aria-valuemin={1} aria-valuemax={n} aria-valuenow={index+1} aria-label={`Шаг ${index+1} из ${n}`}>{steps.map((_,i)=><span key={i} className={i<=index?'done':''}/>)}</div><button className="practice-stop" onClick={()=>setIndex(n)}>Остановить практику</button></div><div className="practice-step-body" key={index}><PracticeVisual id={practice.id} step={index} category={practice.category} photoUrl={practice.photoUrl} label={practice.title}/><p className="practice-meta">Шаг {index+1} из {n}</p><h1>{steps[index].title}</h1><p className="practice-step-text">{steps[index].text}</p></div><div className="practice-step-actions">{index>0?<Button size="lg" variant="default" onClick={()=>setIndex(index-1)} leftSection={<IconArrowLeft size={18}/>}>Назад</Button>:<Button size="lg" variant="default" onClick={()=>setIndex(-1)}>К описанию</Button>}<Button size="lg" onClick={()=>setIndex(index+1)} rightSection={<IconArrowRight size={18}/>}>{index===n-1?'Завершить':'Дальше'}</Button></div></div>;
 return <div className="flow-wrap practice-flow"><button className="back-link" onClick={()=>setIndex(n-1)}><IconArrowLeft size={18}/>Назад к шагам</button><section className="practice-focus"><PracticeVisual id={practice.id} step="hero" compact category={practice.category} photoUrl={practice.photoUrl} label={practice.title}/><h1>Как вам было?</h1><p>Выберите, как вы чувствовали себя во время упражнения. Улучшение необязательно.</p><div className="answer-list">{[{value:'comfortable',label:'Комфортно'},{value:'same',label:'Без изменений'},{value:'unpleasant',label:'Неприятно'}].map(f=><button className={feedback===f.value?'answer selected':'answer'} key={f.value} onClick={()=>setFeedback(f.value)} aria-pressed={feedback===f.value}>{f.label}{feedback===f.value?<IconCheck size={18}/>:null}</button>)}</div><Textarea label="Что хочется рассказать врачу" description="Необязательно: что помогло или вызвало трудность" value={note} onChange={e=>setNote(e.currentTarget.value)} maxLength={1000} minRows={3} mb="var(--sp-4)"/>{error?<ErrorBox message={error}/>:null}<Button loading={busy} disabled={!feedback} onClick={save}>Сохранить оценку</Button></section></div>;
}
function PatientSettings({data,user,onSaved,focusConnect=false,onLogout,themeLabel,onToggleTheme}:{data:PatientData;user:User;focusConnect?:boolean;onSaved:()=>Promise<void>;onLogout:()=>void;themeLabel:string;onToggleTheme:()=>void}){
 const [tab,setTab]=useState<'profile'|'doctor'|'remind'|'security'>(focusConnect?'doctor':'profile');const connectionRef=useRef<HTMLElement>(null);useEffect(()=>{if(focusConnect)setTab('doctor');},[focusConnect]);useEffect(()=>{if(focusConnect){connectionRef.current?.focus({preventScroll:true});connectionRef.current?.scrollIntoView({block:'start'});}},[focusConnect]);
 const [settings,setSettings]=useState<Settings>(data.settings),[busy,setBusy]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState(''),[revoke,setRevoke]=useState(false);
 const [invite,setInvite]=useState(new URLSearchParams(window.location.search).get('invite')||''),[doctorName,setDoctorName]=useState(''),[invitedProfile,setInvitedProfile]=useState<DoctorProfile|undefined>(),[consent,setConsent]=useState(false),[checking,setChecking]=useState(false);
 async function save(){setBusy(true);setSuccess('');setError('');try{await api('/settings',settings,'PUT');await onSaved();setSuccess('Настройки сохранены');}catch(e){setError(errorText(e));}finally{setBusy(false);}}
 function extractToken(){try{return new URL(invite).searchParams.get('invite')||invite;}catch{return invite.trim();}}
 async function preview(){setChecking(true);setError('');try{const result=await api<{doctorName:string;doctorProfile?:DoctorProfile}>(`/invites/${encodeURIComponent(extractToken())}`);setDoctorName(result.doctorName);setInvitedProfile(result.doctorProfile);}catch(e){setError(errorText(e));}finally{setChecking(false);}}
 async function accept(){setBusy(true);setError('');try{await api('/patient/accept',{token:extractToken(),consent});await onSaved();window.history.replaceState({},'',window.location.pathname+'#/settings');setDoctorName('');setSuccess('Врач подключён');}catch(e){setError(errorText(e));}finally{setBusy(false);}}
 async function disconnect(){setBusy(true);try{await api('/patient/revoke',{});await onSaved();setRevoke(false);setSuccess('Доступ врача отозван');}catch(e){setError(errorText(e));}finally{setBusy(false);}}
 return <><PageHead title="Аккаунт" description="Напоминания, доступ к вашим записям и настройки профиля"/><SegmentedControl fullWidth mb="var(--sp-5)" value={tab} onChange={v=>setTab(v as typeof tab)} data={[{label:'Профиль',value:'profile'},{label:'Врач',value:'doctor'},{label:'Напоминания',value:'remind'},{label:'Защита',value:'security'}]}/><section className="settings-panel settings-account"><h2>Аккаунт</h2><p className="muted">{user.name}, {user.email}</p><div className="account-actions"><Button variant="default" onClick={()=>window.dispatchEvent(new Event('show-onboarding'))}>Как пользоваться Рядом</Button><Button variant="default" onClick={onToggleTheme}>{themeLabel}</Button><Button variant="default" color="red" onClick={onLogout}>Выйти из аккаунта</Button></div></section>{tab==='profile'?<ProfileSettings user={user}/>:null}{tab==='doctor'?<><div className="settings-layout"><section className="settings-panel doctor-connection" ref={connectionRef} tabIndex={-1}><div className="section-title"><h2>Доступ к записям</h2><IconShieldCheck size={22}/></div><p>Подключённый врач видит сведения профиля, дневник и заметки, результаты опросников, отметки о лекарствах, наблюдения, отзывы о практиках, личные цели и продвижение по ним, предыдущие рекомендации.</p>{data.doctor?<><div className="connected-doctor"><span className="connected-mark"><IconCheck size={20}/></span><div><strong>{data.doctor.name}</strong><p>Имеет доступ к вашей истории</p></div></div><p><a href="#/doctor">Подробнее о враче</a></p><p className="muted small">После отзыва доступа врач не сможет открывать ваши записи в приложении.</p><Button variant="outline" color="gray" onClick={()=>setRevoke(true)}>Отозвать доступ</Button></>:<><p className="muted">Пока врач не подключён, записи остаются только у вас.</p><p className="muted">Вставьте ссылку, которую передал ваш врач. Доступ появится только после вашего подтверждения.</p><TextInput label="Ссылка или код приглашения" placeholder="Вставьте приглашение" value={invite} onChange={e=>{setInvite(e.currentTarget.value);setDoctorName('');setConsent(false);}}/><Button variant="light" onClick={preview} loading={checking} disabled={!invite.trim()}>Проверить приглашение</Button>{doctorName?<div className="consent-box"><strong>Врач: {doctorName}</strong><DoctorProfileDetails name={doctorName} profile={invitedProfile}/><p>Врач получит доступ к сведениям вашего профиля, прошлым и новым отметкам, заметкам, ответам на опросники, назначениям и отметкам о лекарствах, наблюдениям, оценкам практик, личным целям и отметкам продвижения, предыдущим рекомендациям. В кабинете отображаются до 365 последних отметок и 100 оценок практик. Врач сможет менять план наблюдения.</p><Checkbox label="Разрешаю этому врачу доступ к моей истории" checked={consent} onChange={e=>setConsent(e.currentTarget.checked)}/><Button onClick={accept} disabled={!consent} loading={busy}>Подключить врача</Button></div>:null}</>}</section></div></>:null}{tab==='remind'?<><div className="settings-layout"><section className="settings-panel"><h2>Время для отметки</h2><p className="muted">Выберите время для отметки. Расписание отображается внутри приложения.</p><TextInput type="time" lang="ru-RU" label="Удобное время" value={settings.reminderTime} onChange={e=>setSettings({...settings,reminderTime:e.currentTarget.value})}/><ReminderSettings settings={settings} onChange={setSettings} emailVerified={!!user.email_verified_at}/><Switch label="Поставить расписание на паузу" checked={settings.paused} onChange={e=>setSettings({...settings,paused:e.currentTarget.checked})}/>{data.settings.blockedPractices.length?<><h3>Отключённые практики</h3><p className="muted small">После неприятного опыта практики не предлагаются. Верните их только если готовы.</p>{data.settings.blockedPractices.map(id=><Checkbox key={id} label={`Вернуть «${findPractice(id,data.customPractices??[])?.title??'практику'}»`} checked={!settings.blockedPractices.includes(id)} onChange={e=>setSettings({...settings,blockedPractices:e.currentTarget.checked?settings.blockedPractices.filter(x=>x!==id):[...settings.blockedPractices,id]})}/>)}</>:null}<Button onClick={save} loading={busy}>Сохранить настройки</Button></section></div></>:null}{error?<ErrorBox message={error}/>:null}{success?<Alert color="forest" role="status" mt="var(--sp-4)" icon={<IconCheck size={18}/>}>{success}</Alert>:null}{tab==='security'?<AccountSettings user={user}/>:null}<Modal opened={revoke} onClose={()=>setRevoke(false)} title="Отозвать доступ врача?" centered><p>Ваша история останется в аккаунте. Врач перестанет видеть её и менять план наблюдения.</p><Group mt="var(--sp-5)" justify="flex-end"><Button variant="subtle" onClick={()=>setRevoke(false)}>Оставить доступ</Button><Button onClick={disconnect} loading={busy}>Отозвать доступ</Button></Group></Modal></>;
}
