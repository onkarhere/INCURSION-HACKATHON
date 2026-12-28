import { randomBytes, randomUUID } from 'node:crypto'
process.env.JWT_SECRET ||= randomBytes(48).toString('base64url')
process.env.REFRESH_TOKEN_PEPPER ||= randomBytes(48).toString('base64url')
const { env } = await import('../config/env.js')
const { default: pg } = await import('pg')
const { default: express } = await import('express')
const { runMigrations } = await import('./migrate.js')
const { signAccessToken } = await import('../auth/tokens.js')
const { createGrievanceRouter, createAssignmentRouter } = await import('../routes/grievance.routes.js')
const { createPublicGrievanceRouter } = await import('../routes/public-grievance.routes.js')
const { errorHandler } = await import('../middleware/errorHandler.js')
const { notFound } = await import('../middleware/notFound.js')
const { Pool } = pg
const schema = `loop_api_test_${randomUUID().replaceAll('-','')}`
const admin = new Pool(env.database)
const adminClient = await admin.connect()
let db, server, created = false, checks = 0
const assert = (ok, label) => { checks += 1; if (!ok) throw new Error(`Assertion failed: ${label}`) }
async function request(base,path,{method='GET',token,body}={}) {
  const headers = {}; if(token) headers.authorization=`Bearer ${token}`
  if(body!==undefined) headers['content-type']='application/json'
  const response=await fetch(`${base}${path}`,{method,headers,body:body===undefined?undefined:JSON.stringify(body)})
  return {response,payload:await response.json()}
}
try {
  console.warn(`[grievance:test] Isolated schema ${schema}; only this generated schema will be dropped.`)
  await adminClient.query(`CREATE SCHEMA "${schema}"`); created=true
  await adminClient.query(`SET search_path TO "${schema}", public`)
  await runMigrations(adminClient)
  db = new Pool({...env.database,options:`-c search_path=${schema},public`})
  const citizen=randomUUID(), otherCitizen=randomUUID(), assigner=randomUUID(), officer=randomUUID(), otherOfficer=randomUUID()
  const dept=randomUUID(), otherDept=randomUUID(), roads=randomUUID(), water=randomUUID()
  for (const [id,role,email] of [[citizen,'CITIZEN','citizen'],[otherCitizen,'CITIZEN','other'],[assigner,'ASSIGNER','assigner'],[officer,'OFFICER','officer'],[otherOfficer,'OFFICER','other-officer']])
    await db.query('INSERT INTO users(id,email,password_hash,role) VALUES($1,$2,$3,$4)',[id,`${email}-${id}@test.local`,'fixture-hash',role])
  await db.query('INSERT INTO citizens(user_id,full_name) VALUES($1,$2),($3,$4)',[citizen,'Synthetic Citizen',otherCitizen,'Other Citizen'])
  await db.query('INSERT INTO departments(id,code,name) VALUES($1,$2,$3),($4,$5,$6)',[dept,'API1','Roads Dept',otherDept,'API2','Water Dept'])
  await db.query('INSERT INTO officers(user_id,department_id,display_name) VALUES($1,$2,$3),($4,$5,$6)',[officer,dept,'Officer One',otherOfficer,otherDept,'Officer Two'])
  await db.query("INSERT INTO sla_rules(id,name,category,department_id,resolution_hours,followup_hours) VALUES($1,'API roads','roads',$2,48,48),($3,'API water','water',$4,72,48)",[roads,dept,water,otherDept])
  const sessions={}; for(const [id,role] of [[citizen,'CITIZEN'],[otherCitizen,'CITIZEN'],[assigner,'ASSIGNER'],[officer,'OFFICER'],[otherOfficer,'OFFICER']]) {
    const sid=randomUUID(); await db.query("INSERT INTO auth_sessions(id,user_id,refresh_token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 day')",[sid,id,randomBytes(32).toString('hex')]); sessions[role+(id===otherCitizen||id===otherOfficer?'2':'')]=signAccessToken({userId:id,role,sessionId:sid})
  }
  const app=express(); app.use(express.json()); app.use((req,_res,next)=>{req.requestId=randomUUID();next()})
  app.use('/api/grievances',createGrievanceRouter(db)); app.use('/api/assignments',createAssignmentRouter(db)); app.use('/api/public/grievances',createPublicGrievanceRouter(db)); app.use(notFound); app.use(errorHandler)
  server=app.listen(0,'127.0.0.1'); await new Promise((resolve)=>server.once('listening',resolve)); const base=`http://127.0.0.1:${server.address().port}`
  const payload={category:'roads',title:'Pothole outside my home',description:'Large pothole creates a hazard for road users.',location:{address:'Example Road, near park',city:'Pune'}}
  const filed=await request(base,'/api/grievances',{method:'POST',token:sessions.CITIZEN,body:payload})
  assert(filed.response.status===201 && filed.payload.data.status==='FILED','citizen filing persists a FILED grievance')
  const record=(await db.query('SELECT * FROM grievances WHERE tracking_id=$1',[filed.payload.data.trackingId])).rows[0]
  assert(record.sla_rule_id===roads && record.target_department_id===dept && record.sla_started_at===null,'filing records category route and leaves SLA clock stopped')
  const bad=await request(base,'/api/grievances',{method:'POST',token:sessions.CITIZEN,body:{...payload,location:{}}})
  assert(bad.response.status===400,'invalid filing location is rejected')
  assert((await request(base,'/api/grievances',{method:'POST',token:sessions.OFFICER,body:payload})).response.status===403,'officer cannot file as citizen')
  const list=await request(base,'/api/grievances/mine',{token:sessions.CITIZEN})
  assert(list.payload.data.total===1 && list.payload.data.items[0].trackingId===filed.payload.data.trackingId,'citizen list contains own grievances')
  assert((await request(base,`/api/grievances/${record.id}`,{token:sessions.CITIZEN2})).response.status===404,'other citizen cannot read private grievance')
  const pub=await request(base,`/api/public/grievances/${record.tracking_id}`)
  assert(pub.response.status===200 && !JSON.stringify(pub.payload).includes('Example Road') && !JSON.stringify(pub.payload).includes(citizen),'public tracking excludes exact location and citizen identity')
  assert((await request(base,`/api/public/grievances/${record.tracking_id}`)).payload.data.department==='Roads Dept','public tracking shows the routed department')
  assert((await request(base,'/api/public/grievances/GR-2099-999999')).response.status===404,'unknown tracking ID returns not found')
  const assignPath=`/api/assignments/${record.id}/assign`
  const initial=await request(base,assignPath,{method:'POST',token:sessions.ASSIGNER,body:{officerId:officer,departmentId:dept,expectedVersion:1}})
  assert(initial.response.status===200 && initial.payload.data.status==='ASSIGNED','assigner performs initial assignment')
  const after=(await db.query('SELECT * FROM grievances WHERE id=$1',[record.id])).rows[0]
  assert(after.sla_started_at && new Date(after.sla_deadline_at)-new Date(after.sla_started_at)===48*3600000,'first assignment starts configured original SLA exactly once')
  assert((await request(base,`/api/grievances/${record.id}`,{token:sessions.OFFICER2})).response.status===404,'unassigned officer cannot read grievance')
  assert((await request(base,`/api/grievances/${record.id}`,{token:sessions.OFFICER})).response.status===200,'assigned officer can read grievance')
  const ineligible=await request(base,assignPath,{method:'POST',token:sessions.ASSIGNER,body:{officerId:otherOfficer,departmentId:dept,expectedVersion:2,handoffReason:'Wrong department'}})
  assert(ineligible.response.status===400,'officer from another department is rejected')
  const wrong=await request(base,assignPath,{method:'POST',token:sessions.ASSIGNER,body:{officerId:otherOfficer,departmentId:otherDept,expectedVersion:2,handoffReason:'Reroute'}})
  assert(wrong.response.status===200,'assigner may transfer to another valid department officer')
  const transferred=(await db.query('SELECT * FROM grievances WHERE id=$1',[record.id])).rows[0]
  assert(transferred.sla_started_at.getTime()===after.sla_started_at.getTime() && transferred.sla_deadline_at.getTime()===after.sla_deadline_at.getTime(),'transfer leaves original SLA timestamps unchanged')
  const conflict=await request(base,assignPath,{method:'POST',token:sessions.ASSIGNER,body:{officerId:officer,departmentId:dept,expectedVersion:2,handoffReason:'stale'}})
  assert(conflict.response.status===409,'stale concurrent assignment version is rejected')
  const secondFiled=await request(base,'/api/grievances',{method:'POST',token:sessions.CITIZEN,body:payload})
  const secondRecord=(await db.query('SELECT id FROM grievances WHERE tracking_id=$1',[secondFiled.payload.data.trackingId])).rows[0]
  const concurrent=await Promise.all([officer,officer].map((selected)=>request(base,`/api/assignments/${secondRecord.id}/assign`,{method:'POST',token:sessions.ASSIGNER,
    body:{officerId:selected,departmentId:dept,expectedVersion:1}})))
  assert(concurrent.filter((r)=>r.response.status===200).length===1 && concurrent.filter((r)=>r.response.status===409).length===1,'simultaneous assignments serialize and only one wins')
  await db.query(`CREATE FUNCTION reject_test_assignment_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.event_type='ASSIGNED' THEN RAISE EXCEPTION 'test rollback'; END IF; RETURN NEW; END $$`)
  await db.query('CREATE TRIGGER reject_test_assignment_audit BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION reject_test_assignment_audit()')
  const thirdFiled=await request(base,'/api/grievances',{method:'POST',token:sessions.CITIZEN,body:payload})
  const thirdRecord=(await db.query('SELECT id FROM grievances WHERE tracking_id=$1',[thirdFiled.payload.data.trackingId])).rows[0]
  const rollback=await request(base,`/api/assignments/${thirdRecord.id}/assign`,{method:'POST',token:sessions.ASSIGNER,body:{officerId:officer,departmentId:dept,expectedVersion:1}})
  const rolledBack=(await db.query('SELECT status,current_assignment_id FROM grievances WHERE id=$1',[thirdRecord.id])).rows[0]
  assert(rollback.response.status===500 && rolledBack.status==='FILED' && rolledBack.current_assignment_id===null,'assignment transaction rolls back when audit persistence fails')
  await db.query('DROP TRIGGER reject_test_assignment_audit ON audit_events'); await db.query('DROP FUNCTION reject_test_assignment_audit()')
  const audit=await db.query('SELECT count(*)::int n FROM audit_events WHERE grievance_id=$1',[record.id])
  assert(audit.rows[0].n===3,'filing and assignment changes are audited')
  console.info(`[grievance:test] Passed ${checks} API assertions in an isolated schema.`)
} catch(error) { console.error(`[grievance:test] Failed: ${error.message}`); process.exitCode=1 }
finally { if(server) await new Promise(resolve=>server.close(resolve)); if(db) await db.end(); if(created){await adminClient.query(`DROP SCHEMA "${schema}" CASCADE`);console.info('[grievance:test] Isolated schema removed.')} adminClient.release(); await admin.end() }
