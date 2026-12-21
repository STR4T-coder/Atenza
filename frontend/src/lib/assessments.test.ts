import { PGlite } from '@electric-sql/pglite'
import { expect, test } from 'vitest'
import foundation from '../../supabase/migrations/026_finance_foundations.sql?raw'
import assessments from '../../supabase/migrations/027_finance_assessments.sql?raw'

test('finance approval, late scans, voluntary and semester assessments', async () => {
  const db = new PGlite()
  try {
    await db.exec(`create role anon; create role authenticated; create schema auth;
      create function auth.uid() returns text language sql as $$select current_setting('test.actor')$$;
      create function can_create_events() returns boolean language sql as $$select auth.uid()='admin'$$;
      create table organizations(id int primary key,is_active boolean,slug text);
      create table users(id int primary key,org_id int,auth_user_id text,is_active int,student_id text);
      create table memberships(user_id int,org_id int,is_admin boolean,status text);
      create table officer_roles(user_id int,org_id int,role text,is_active int);
      create table events(event_id text primary key,org_id int,event_date text,status text,event_name text);
      create table attendance(event_id text,org_id int,student_id text,attendance_date date,status text);
      insert into organizations values(1,true,'digits'),(2,true,'other');
      insert into users values(1,1,'admin',1,'ADMIN001'),(2,1,'finance',1,'9999002'),(3,1,'student',1,'9999001');
      insert into memberships select id,org_id,id=1,'active' from users;
      insert into officer_roles values(2,1,'Deputy Auditor',1);
      insert into events select k,1,'2020-08-20','completed',k from unnest(array['required','voluntary','participants']) k;
      insert into events values('other',2,'2020-08-20','completed','Private');`)
    await db.exec(foundation)
    await db.exec(assessments)
    await db.exec(assessments)
    await db.exec(`insert into atenza_finance.periods(org_id,year_start,term,starts,ends,created_by) values
      (1,2020,'first','2020-08-01','2020-12-22',1),(1,2020,'summer','2021-05-01','2021-06-01',1);
      insert into atenza_finance.enrollments select 1,id,2,'2020-09-01',ends from atenza_finance.periods where term='first';
      insert into atenza_finance.enrollments select 1,id,3,starts,ends from atenza_finance.periods where term='first';
      set role authenticated; set test.actor='admin';`)
    const rpc = async (action: string, data = {}, org=1) => (await db.query<{result: {periods: {id:string}[]; campaigns:{id:string;title:string}[]}}>(
      'select finance_assessments($1,$2,$3) as result', [org,action,JSON.stringify(data)],
    )).rows[0].result
    const [summer,regular] = (await rpc('summary')).periods
    const period = regular.id
    await expect(rpc('open',{period})).rejects.toThrow(/Finance officer/)
    await expect(rpc('summary',{},2)).rejects.toThrow(/membership/)
    const proposal = {period,kind:'required',audience:'everyone',cents:1025,deadline:'2099-01-01'}
    await expect(rpc('propose',{...proposal,event:'other'})).rejects.toThrow(/Choose an event/)
    await rpc('propose',{...proposal,event:'required'})
    await expect(rpc('propose',{...proposal,event:'required'})).rejects.toThrow(/duplicate/)
    await rpc('propose',{...proposal,event:'voluntary',kind:'voluntary'})
    await rpc('propose',{...proposal,event:'participants',audience:'participants'})
    await db.exec(`set test.actor='student'`)
    expect(await rpc('summary')).toMatchObject({mine:[],campaigns:[],events:[]})
    await expect(rpc('approve',{period})).rejects.toThrow(/Finance officer/)
    await db.exec(`set test.actor='finance'`)
    await expect(rpc('open',{period:summer.id})).rejects.toThrow(/regular/)
    expect(await rpc('open',{period})).toEqual({issued:2})
    await expect(rpc('open',{period})).rejects.toThrow(/duplicate/)
    for (const c of (await rpc('summary')).campaigns) {
      if (c.title==='Membership fee') { continue }
      const key = {campaign:c.id,period}
      expect(await rpc('approve',key)).toEqual({issued:c.title==='required'?1:0})
      await expect(rpc('approve',key)).rejects.toThrow(/changed/)
      if (c.title==='participants') {
        await db.exec(`reset role; insert into attendance values('participants',1,'9999001','2020-08-20','Late'); set role authenticated`)
        expect(await rpc('sync',key)).toEqual({issued:1})
      }
      expect(await rpc('sync',key)).toEqual({issued:0})
    }
    expect(await rpc('summary')).toMatchObject({mine:[{kind:'membership',cents:5000}]})
    await db.exec(`set test.actor='student'`)
    expect(await rpc('summary')).toHaveProperty('mine',expect.arrayContaining([expect.objectContaining({kind:'voluntary'}),expect.objectContaining({kind:'required',cents:1025})]))
    await db.exec(`reset role; update events set status='cancelled' where event_id='required'; set role authenticated`)
    expect(await rpc('summary')).not.toHaveProperty('mine',expect.arrayContaining([expect.objectContaining({title:'required'})]))
    await db.exec(`reset role; update memberships set status='suspended' where user_id=2; set role authenticated; set test.actor='finance'`)
    await expect(rpc('summary')).rejects.toThrow(/membership/)
  } finally { await db.close() }
}, 30_000)
