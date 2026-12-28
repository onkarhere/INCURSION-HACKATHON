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
const { createOfficerRouter } = await import('../routes/officer.routes.js')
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
  app.use('/api/grievances',createGrievanceRouter(db)); app.use('/api/assignments',createAssignmentRouter(db)); app.use('/api/public/grievances',createPublicGrievanceRouter(db)); app.use('/api/officer',createOfficerRouter(db)); app.use(notFound); app.use(errorHandler)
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
  const oldQueue=await request(base,'/api/officer/grievances',{token:sessions.OFFICER})
  const currentQueue=await request(base,'/api/officer/grievances',{token:sessions.OFFICER2})
  assert(!oldQueue.payload.data.items.some((item)=>item.id===record.id) && currentQueue.payload.data.items.some((item)=>item.id===record.id),'officer queue includes current assignments only')
  assert((await request(base,`/api/officer/grievances/${record.id}`,{token:sessions.OFFICER})).response.status===404,'transferred-away officer loses grievance access')
  const detail=await request(base,`/api/officer/grievances/${record.id}`,{token:sessions.OFFICER2})
  assert(detail.response.status===200 && Array.isArray(detail.payload.data.actions) && Array.isArray(detail.payload.data.resolutionAttempts),'current officer receives authorised grievance history')
  assert((await request(base,`/api/officer/grievances/${record.id}/actions`,{method:'POST',token:sessions.ASSIGNER,body:{actionType:'INSPECTION',note:'Checked the site.',expectedVersion:3}})).response.status===403,'assigner cannot use officer workspace mutations')
  const action=await request(base,`/api/officer/grievances/${record.id}/actions`,{method:'POST',token:sessions.OFFICER2,body:{actionType:'INSPECTION',note:'Inspected the reported pothole.',expectedVersion:3}})
  assert(action.response.status===201 && action.payload.data.version===4,'officer action is recorded and advances the grievance version')
  const invalidAction=await request(base,`/api/officer/grievances/${record.id}/actions`,{method:'POST',token:sessions.OFFICER2,body:{actionType:'',note:'x',expectedVersion:4}})
  assert(invalidAction.response.status===400,'invalid action payload is rejected')
  const invalidEvidence=await request(base,`/api/officer/grievances/${record.id}/actions`,{method:'POST',token:sessions.OFFICER2,
    body:{actionType:'INSPECTION',note:'Should roll back.',evidenceIds:[randomUUID()],expectedVersion:4}})
  const actionCount=await db.query('SELECT count(*)::int n FROM officer_actions WHERE grievance_id=$1',[record.id])
  const stableVersion=await db.query('SELECT version FROM grievances WHERE id=$1',[record.id])
  assert(invalidEvidence.response.status===400 && actionCount.rows[0].n===1 && stableVersion.rows[0].version===4,'invalid evidence reference rolls back action and version changes')
  const attempt=await request(base,`/api/officer/grievances/${record.id}/resolution-attempts`,{method:'POST',token:sessions.OFFICER2,body:{claimText:'Pothole was filled and the surface inspected.',expectedVersion:4}})
  assert(attempt.response.status===201 && attempt.payload.data.attemptNumber===1 && attempt.payload.data.grievanceStatus==='AWAITING_CITIZEN_VERIFICATION','officer submits a resolution attempt for citizen verification')
  const afterAttempt=(await db.query('SELECT * FROM grievances WHERE id=$1',[record.id])).rows[0]
  assert(afterAttempt.sla_stopped_at && afterAttempt.sla_stopped_at.getTime()===new Date(attempt.payload.data.submittedAt).getTime(),'first attempt stops department SLA at authoritative submission time')
  assert((await request(base,`/api/officer/grievances/${record.id}/resolution-attempts`,{method:'POST',token:sessions.OFFICER2,body:{claimText:'Duplicate pending attempt.',expectedVersion:5}})).response.status===409,'pending citizen verification blocks duplicate attempts')
  const responseAt=new Date()
  const disputeClient=await db.connect()
  try {
    await disputeClient.query('BEGIN')
    await disputeClient.query(`INSERT INTO citizen_verifications(resolution_attempt_id,grievance_id,citizen_id,outcome,note,responded_at)
      VALUES($1,$2,$3,'DISPUTE','The repair did not last.', $4)`,[attempt.payload.data.id,record.id,citizen,responseAt])
    await disputeClient.query(`INSERT INTO disputes(resolution_attempt_id,grievance_id,citizen_id,reason_code,explanation,created_at)
      VALUES($1,$2,$3,'NOT_FIXED','The repair did not last.',$4)`,[attempt.payload.data.id,record.id,citizen,responseAt])
    await disputeClient.query("UPDATE resolution_attempts SET status='DISPUTED',responded_at=$2 WHERE id=$1",[attempt.payload.data.id,responseAt])
    await disputeClient.query("UPDATE grievances SET status='DISPUTED',version=version+1 WHERE id=$1",[record.id])
    await disputeClient.query('COMMIT')
  } catch(error) { await disputeClient.query('ROLLBACK'); throw error } finally { disputeClient.release() }
  const disputed=(await db.query('SELECT version FROM grievances WHERE id=$1',[record.id])).rows[0]
  const followupAction=await request(base,`/api/officer/grievances/${record.id}/actions`,{method:'POST',token:sessions.OFFICER2,
    body:{actionType:'REINSPECTION',note:'Rechecked the repair and scheduled a durable fix.',expectedVersion:disputed.version}})
  const followup=await db.query('SELECT followup_completed_at FROM disputes WHERE resolution_attempt_id=$1',[attempt.payload.data.id])
  assert(followupAction.response.status===201 && followupAction.payload.data.status==='IN_PROGRESS' && followup.rows[0].followup_completed_at,'disputed action returns grievance to IN_PROGRESS and completes follow-up clock')
  const subsequent=await request(base,`/api/officer/grievances/${record.id}/resolution-attempts`,{method:'POST',token:sessions.OFFICER2,
    body:{claimText:'Durable repairs completed and inspected.',expectedVersion:followupAction.payload.data.version}})
  const histories=await db.query('SELECT attempt_number,status FROM resolution_attempts WHERE grievance_id=$1 ORDER BY attempt_number',[record.id])
  const afterSubsequent=(await db.query('SELECT sla_stopped_at FROM grievances WHERE id=$1',[record.id])).rows[0]
  assert(subsequent.response.status===201 && subsequent.payload.data.attemptNumber===2 && histories.rows[0].status==='DISPUTED' && histories.rows[1].status==='SUBMITTED','subsequent attempt preserves disputed attempt history')
  assert(afterSubsequent.sla_stopped_at.getTime()===afterAttempt.sla_stopped_at.getTime(),'subsequent attempt does not restart original SLA')
  const race=await Promise.all([1,2].map(()=>request(base,`/api/officer/grievances/${secondRecord.id}/resolution-attempts`,{method:'POST',token:sessions.OFFICER,
    body:{claimText:'The water supply is restored and checked.',expectedVersion:2}})))
  assert(race.filter((r)=>r.response.status===201).length===1 && race.filter((r)=>r.response.status===409).length===1,'concurrent resolution submissions produce one attempt and one conflict')
  console.info(`[grievance:test] Passed ${checks} API assertions in an isolated schema.`)
} catch(error) { console.error(`[grievance:test] Failed: ${error.message}`); process.exitCode=1 }
finally { if(server) await new Promise(resolve=>server.close(resolve)); if(db) await db.end(); if(created){await adminClient.query(`DROP SCHEMA "${schema}" CASCADE`);console.info('[grievance:test] Isolated schema removed.')} adminClient.release(); await admin.end() }
