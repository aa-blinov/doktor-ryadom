import {useState} from 'react';
import {Alert,Button,Group,Modal,Textarea,TextInput} from '@mantine/core';
import {api,errorText} from './api';
import {ErrorBox,formatDate} from './ui';
import type {Goal,GoalLog,PatientData} from './shared';

export const goalStatus={step:'Шаг сделан',difficult:'Было трудно',reached:'Цель достигнута'};
const goalStatusFull={step:'Шаг сделан',difficult:'Возникла трудность',reached:'Цель достигнута'};

export function GoalRecords({goals,logs}:{goals:Goal[];logs:GoalLog[]}){
 return <>{logs.map(log=><article className="care-record" key={log.id}><strong>{goals.find(g=>g.id===log.goal_id)?.title??'Личная цель'}</strong><p>{goalStatusFull[log.status]}, {formatDate(new Date(log.created_at).toISOString().slice(0,10))}</p>{log.note?<p className="care-prose">{log.note}</p>:null}</article>)}</>;
}

export function Goals({data,doctor=false,id,onSaved}:{data:PatientData;doctor?:boolean;id?:string;onSaved:()=>Promise<void>}){
 const [title,setTitle]=useState(''),[reason,setReason]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[closing,setClosing]=useState<Goal|null>(null),[restoring,setRestoring]=useState<string|null>(null),[bulk,setBulk]=useState(false);
 const goals=data.goals??[],logs=data.goalLogs??[],active=goals.filter(g=>!g.closed_at),closed=goals.filter(g=>g.closed_at);
 const pending=logs.filter(l=>!l.reviewed_at||l.reviewer_id!==data.doctor?.id);
 // The patient page already says «Мои цели» as its heading, so the section used to
 // repeat it right above the goal. The clinician has no such heading, so theirs stays.
 const Heading=doctor?'h3':'h2',ArchivedHeading=doctor?'h4':'h3';
 async function addGoal(e:React.FormEvent){
  e.preventDefault();setError('');setMessage('');setBusy(true);
  try{await api('/patient/goals',{title,reason});setTitle('');setReason('');await onSaved();setMessage('Цель добавлена');}
  catch(err){setError(errorText(err));}finally{setBusy(false);}
 }
 async function closeGoal(goalId:string){setError('');setBusy(true);try{await api(`/patient/goals/${goalId}/close`,{},'PUT');await onSaved();setMessage('Цель завершена');setClosing(null);}catch(e){setError(errorText(e));}finally{setBusy(false);}}
 async function reviewAll(){
  const pending=logs.filter(l=>!l.reviewed_at||l.reviewer_id!==data.doctor?.id);
  if(!pending.length)return;
  setError('');setMessage('');setBulk(true);
  try{for(const log of pending){await api(`/doctor/patients/${id}/goal-logs/${log.id}/review`,{});}
   await onSaved();setMessage(`Просмотр подтверждён: ${pending.length}`);}
  catch(e){setError(errorText(e));}
  finally{setBulk(false);}
 }
 async function restoreGoal(goalId:string){setError('');setRestoring(goalId);try{await api(`/patient/goals/${goalId}/restore`,{},'PUT');await onSaved();setMessage('Цель снова активна');}catch(e){setError(errorText(e));}finally{setRestoring(null);}}
 return <section className="care-section goals-section">
  {doctor?<div className="section-title"><h2>Личные цели пациента</h2>{pending.length?<Button variant="subtle" size="sm" loading={bulk} disabled={bulk} onClick={()=>void reviewAll()}>Подтвердить все непрочитанные</Button>:null}</div>:null}
  <p className="muted">{doctor?'Пациент сам формулирует цели и отмечает шаги. Подтвердите просмотр, когда прочитали, и обсудите следующий шаг на приёме.':'Цель — то, что вы хотите изменить в ближайшее время. Можно вести до трёх. Отмечайте, что получилось: это не оценка и не соревнование.'}</p>
  {!doctor?<form className="goal-add-form" onSubmit={addGoal}>
   <TextInput label="Новая цель" description="Одна понятная формулировка, например «Раз в неделю встречаться с друзьями»" placeholder="Например: гулять утром" value={title} onChange={e=>setTitle(e.currentTarget.value)} required minLength={3} maxLength={180}/>
   <TextInput label="Зачем мне это" description="Необязательно: что изменится, если получится" value={reason} onChange={e=>setReason(e.currentTarget.value)} maxLength={500}/>
   <Button type="submit" loading={busy} disabled={active.length>=3||title.trim().length<3}>Добавить цель</Button>
   {active.length>=3?<p className="muted small">Сразу можно вести три цели. Чтобы добавить новую, завершите одну из текущих.</p>:null}
  </form>:null}
  {active.length?active.map(goal=><article className="goal-card" key={goal.id}>
   <div className="goal-card-head">
    <Heading>{goal.title}</Heading>
    {!doctor?<Button variant="subtle" size="sm" disabled={busy} onClick={()=>setClosing(goal)}>Завершить</Button>:null}
   </div>
   {goal.reason?<p className="muted goal-reason">{goal.reason}</p>:null}
   {!doctor?<GoalProgress goal={goal} busy={busy} save={async(status,note)=>{
    setError('');setMessage('');
    try{await api(`/patient/goals/${goal.id}/logs`,{status,note});await onSaved();setMessage('Отметка сохранена');return true;}
    catch(e){setError(errorText(e));return false;}
   }}/>:null}
   {logs.filter(l=>l.goal_id===goal.id).slice(0,5).map(log=><div className="goal-log" key={log.id}>
    <p><strong>{goalStatusFull[log.status]}</strong><span className="muted small"> · {formatDate(new Date(log.created_at).toISOString().slice(0,10),true)}</span></p>
    {log.note?<p className="care-prose">{log.note}</p>:null}
    {log.reviewed_at?<p className="muted small">{log.reviewer_id===data.doctor?.id?(doctor?'Вы подтвердили просмотр':'Врач подтвердил просмотр'):'Просмотрено предыдущим врачом'}</p>:doctor?<p className="muted small">Новая отметка: вы её ещё не просмотрели</p>:null}
     {doctor&&(!log.reviewed_at||log.reviewer_id!==data.doctor?.id)?<Button variant="outline" size="sm" mt="var(--sp-3)" onClick={async()=>{setError('');setMessage('');try{await api(`/doctor/patients/${id}/goal-logs/${log.id}/review`,{});await onSaved();setMessage('Просмотр отметки подтверждён');}catch(e){setError(errorText(e));}}}>Подтвердить просмотр отметки</Button>:null}
   </div>)}
  </article>):<p className="muted">{doctor?'Пациент пока не добавил цели.':'Активных целей нет. Добавьте одну, когда будет готовность заняться ею.'}</p>}
  {!doctor&&closed.length?<section className="goal-archive">
   <Heading>Архив</Heading>
   <p className="muted small">Здесь цели, которые вы завершили. Их отметки сохранены, а цель можно вернуть в список.</p>
   {closed.map(goal=><article className="goal-card closed" key={goal.id}>
    <div className="goal-card-head">
     <ArchivedHeading>{goal.title}</ArchivedHeading>
     <Button variant="subtle" size="sm" loading={restoring===goal.id} disabled={busy||restoring!==null||active.length>=3} title={active.length>=3?'Сначала завершите одну из активных целей':undefined} onClick={()=>void restoreGoal(goal.id)}>Вернуть в список</Button>
    </div>
    {goal.closed_at?<p className="muted small">Завершена {formatDate(new Date(goal.closed_at).toISOString().slice(0,10),true)}</p>:null}
   </article>)}
  </section>:null}
  <Modal opened={!!closing} onClose={()=>setClosing(null)} title="Завершить цель" centered>
   <p>Цель «{closing?.title}» уйдёт из списка активных. Отметки останутся в истории, а саму цель можно вернуть из архива.</p>
   <Group justify="flex-end">
    <Button variant="default" onClick={()=>setClosing(null)}>Отмена</Button>
    <Button color="red" loading={busy} onClick={()=>closing&&void closeGoal(closing.id)}>Завершить</Button>
   </Group>
  </Modal>
  {error?<ErrorBox message={error}/>:null}
  {message?<Alert color="forest" role="status">{message}</Alert>:null}
 </section>;
}

function GoalProgress({goal,busy,save}:{goal:Goal;busy:boolean;save:(status:GoalLog['status'],note:string)=>Promise<boolean>}){
 const [status,setStatus]=useState<GoalLog['status']|null>(null),[note,setNote]=useState(''),[saving,setSaving]=useState(false);
 async function submit(){
  if(!status)return;
  setSaving(true);
  const ok=await save(status,note);
  setSaving(false);
  if(ok){setStatus(null);setNote('');}
 }
 return <div className="goal-progress">
  <div className="goal-status-row" role="group" aria-label={`Отметка по цели ${goal.title}`}>
   {(Object.entries(goalStatus) as [GoalLog['status'],string][]).map(([value,label])=>
    <button type="button" key={value} className={status===value?'goal-chip selected':'goal-chip'} aria-pressed={status===value} onClick={()=>setStatus(value)}>{label}</button>
   )}
  </div>
  {status?<>
   <Textarea label="Что получилось или что помешало" description="Необязательно, одной фразой" value={note} onChange={e=>setNote(e.currentTarget.value)} minRows={2} maxLength={1000}/>
   <Group>
    <Button size="sm" loading={saving||busy} onClick={()=>void submit()}>Сохранить отметку</Button>
    <Button size="sm" variant="subtle" onClick={()=>{setStatus(null);setNote('');}}>Отмена</Button>
   </Group>
  </>:null}
 </div>;
}
