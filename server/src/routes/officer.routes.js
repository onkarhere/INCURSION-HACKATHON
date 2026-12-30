import { Router } from 'express'
import { pool } from '../config/database.js'
import { sendAuthError, sendAuthSuccess } from '../auth/responses.js'
import { authenticate } from '../middleware/authenticate.js'
import { requireRoles } from '../middleware/authorize.js'
import { ServiceError } from '../services/grievance.service.js'
import { officerDetails, officerQueue, recordOfficerAction, submitResolutionAttempt } from '../services/officer.service.js'

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const STATUSES=new Set(['ASSIGNED','IN_PROGRESS','AWAITING_CITIZEN_VERIFICATION','DISPUTED','VERIFIED_RESOLVED'])
const asyncRoute=(fn)=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next)
const fail=(res,req,status,code,message)=>sendAuthError(res,status,code,message,req.requestId)

function validEvidenceIds(value) {
  return value===undefined || (Array.isArray(value) && value.length<=10 && value.every((id)=>typeof id==='string' && UUID.test(id)) && new Set(value).size===value.length)
}

export function createOfficerRouter(db=pool) {
  const router=Router()
  router.use(authenticate(db),requireRoles('OFFICER'))
  router.get('/grievances',asyncRoute(async(req,res)=>{
    const limit=req.query.limit===undefined?25:Number(req.query.limit)
    const offset=req.query.offset===undefined?0:Number(req.query.offset)
    const status=req.query.status
    if(!Number.isInteger(limit)||limit<1||limit>100||!Number.isInteger(offset)||offset<0||offset>10000||(status&&!STATUSES.has(status)))
      return fail(res,req,400,'VALIDATION_ERROR','Pagination or status filter is invalid.')
    return sendAuthSuccess(res,await officerQueue(req.auth.user.id,{limit,offset,status},db))
  }))
  router.get('/grievances/:id',asyncRoute(async(req,res)=>{
    if(!UUID.test(req.params.id)) return fail(res,req,404,'NOT_FOUND','The grievance was not found.')
    const data=await officerDetails(req.params.id,req.auth.user.id,db)
    return data?sendAuthSuccess(res,data):fail(res,req,404,'NOT_FOUND','The grievance was not found.')
  }))
  router.post('/grievances/:id/actions',asyncRoute(async(req,res)=>{
    const body=req.body
    if(!UUID.test(req.params.id)||!body||typeof body!=='object'||Array.isArray(body)
      ||Object.keys(body).some((key)=>!['actionType','note','evidenceIds','expectedVersion'].includes(key))
      ||typeof body.actionType!=='string'||body.actionType.trim().length<1||body.actionType.trim().length>80
      ||typeof body.note!=='string'||body.note.trim().length<1||body.note.trim().length>5000
      ||!Number.isInteger(body.expectedVersion)||body.expectedVersion<1||!validEvidenceIds(body.evidenceIds))
      return fail(res,req,400,'VALIDATION_ERROR','Provide a valid action type, note and expectedVersion.')
    try {
      const data=await recordOfficerAction(req.params.id,req.auth.user.id,{...body,actionType:body.actionType.trim(),note:body.note.trim()},db,req.requestId)
      return sendAuthSuccess(res,data,201)
    } catch(error) { if(error instanceof ServiceError)return fail(res,req,error.status,error.code,error.message); throw error }
  }))
  router.post('/grievances/:id/resolution-attempts',asyncRoute(async(req,res)=>{
    const body=req.body
    if(!UUID.test(req.params.id)||!body||typeof body!=='object'||Array.isArray(body)
      ||Object.keys(body).some((key)=>!['claimText','evidenceIds','expectedVersion'].includes(key))
      ||typeof body.claimText!=='string'||body.claimText.trim().length<8||body.claimText.trim().length>5000
      ||!Number.isInteger(body.expectedVersion)||body.expectedVersion<1||!validEvidenceIds(body.evidenceIds))
      return fail(res,req,400,'VALIDATION_ERROR','Provide valid resolution remarks and expectedVersion.')
    try {
      const data=await submitResolutionAttempt(req.params.id,req.auth.user.id,{...body,claimText:body.claimText.trim()},db,req.requestId)
      return sendAuthSuccess(res,data,201)
    } catch(error) { if(error instanceof ServiceError)return fail(res,req,error.status,error.code,error.message); throw error }
  }))
  return router
}
