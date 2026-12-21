import { PGlite } from '@electric-sql/pglite'
import { expect, test } from 'vitest'
import migration from '../../supabase/migrations/026_finance_foundations.sql?raw'
import { centavos, sumCentavos } from './finance'

test('peso values keep exact centavos and reject rounding and overflow', () => {
  expect(sumCentavos(['50', '0.1', '0.29'].map(centavos))).toBe(5039)
  for (const value of ['1.001', '-5', '1e3', ' ', '9999999999999999']) {
    expect(() => centavos(value)).toThrow()
  }
  expect(() => sumCentavos([Number.MAX_SAFE_INTEGER, 1])).toThrow()
})

test('semester migration enforces live authority and organization boundaries', async () => {
  const db = new PGlite()
  try {
    await db.exec(`create role authenticated; create role anon; create schema auth;
      create function auth.uid() returns text language sql as $$select 'admin'::text$$;
      create table organizations(id int primary key,is_active boolean);
      create table users(id int primary key,org_id int,auth_user_id text,is_active int);
      create table memberships(user_id int,org_id int,is_admin boolean);
      create table officer_roles(user_id int,org_id int,role text,is_active int);
      insert into organizations values(1,true),(2,true);
      insert into users values(1,1,'admin',1),(2,1,null,1),(3,2,null,1);
      insert into memberships values(1,1,true),(1,2,true),(2,1,false),(3,2,false);
      insert into officer_roles values(1,1,'Auditor',1);`)
    await db.exec(migration)
    await db.exec(migration)
    const call = async (action: string, data = {}, org = 1) => (await db.query<{result: unknown}>(
      'select finance_semesters($1,$2,$3) as result', [org,action,JSON.stringify(data)],
    )).rows[0].result
    await db.exec('set role authenticated')
    const dates = { starts:'2026-08-01', ends:'2026-12-22' }
    const period = await call('create',{ ...dates,year_start:2026,term:'first' })
    await expect(call('create',{ ...dates,year_start:2026,term:'second' })).rejects.toThrow(/overlap/)
    await expect(call('list',{},2)).rejects.toThrow(/administrator/)
    await expect(call('enroll',{ ...dates,period,student:3 })).rejects.toThrow(/not a member/)
    const entry = { ...dates,period,student:2 }
    await expect(call('enroll',{ ...entry,starts:'2026-07-31' })).rejects.toThrow(/within/)
    await call('enroll',entry)
    await call('enroll',{ ...entry,ends:'2026-10-01' })
    expect(await call('roster',{period})).toEqual([{student:2,enrolled:dates.starts,last_day:'2026-10-01'}])
    expect(await call('list')).toMatchObject([{enrolled:1}])
    await expect(db.exec('delete from atenza_finance.history')).rejects.toThrow(/permission denied/)
    await db.exec('reset role')
    const guard = async () => (await db.query('select atenza_finance.can_confirm(1,1) as self, atenza_finance.can_confirm(1,2) as other')).rows[0]
    expect(await guard()).toEqual({self:false,other:true})
    await db.exec('update officer_roles set is_active=0; update memberships set is_admin=false')
    expect(await guard()).toEqual({self:false,other:false})
    await db.exec('set role authenticated')
    await expect(call('list')).rejects.toThrow(/administrator/)
  } finally {
    await db.close()
  }
}, 30_000)
