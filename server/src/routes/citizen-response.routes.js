import { Router } from 'express'
import { pool } from '../config/database.js'
import { sendAuthError,sendAuthSuccess } from '../auth/responses.js'
import { authenticate } from '../middleware/authenticate.js'
import { requireRoles } from '../middleware/authorize.js'
import { ServiceError } from '../services/grievance.service.js'
import { acceptResolution,disputeResolution } from '../services/citizen-response.service.js'

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const REASONS=new Set(['WORK_NOT_DONE','PARTIALLY_FIXED','PROBLEM_RETURNED'])
const asyncRoute=(fn)=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next)
const fail=(res,req,status,code,message)=>sendAuthError(res,status,code,message,req.requestId)
function objectBody(body,keys) { return Boolean(body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).every((key)=>keys.includes(key))) }

export function createCitizenResponseRouter(db=pool) {
  const router=Router()
  router.use(authenticate(db),requireRoles('CITIZEN'))
  router.post('/:id/verification',asyncRoute(async(req,res)=>{
    const body=req.body
    if(!UUID.test(req.params.id)||!objectBody(body,['expectedVersion','rating','comment'])
      ||!Number.isInteger(body.expectedVersion)||body.expectedVersion<1
      ||(body.rating!==undefined&&(!Number.isInteger(body.rating)||body.rating<1||body.rating>5))
      ||(body.comment!==undefined&&(typeof body.comment!=='string'||body.comment.trim().length<1||body.comment.trim().length>1000)))
      return fail(res,req,400,'VALIDATION_ERROR','Provide a valid expectedVersion and optional rating or comment.')
    try { return sendAuthSuccess(res,await acceptResolution(req.params.id,req.auth.user.id,
      {...body,comment:body.comment?.trim()},db,req.requestId)) }
    catch(error) { if(error instanceof ServiceError)return fail(res,req,error.status,error.code,error.message); throw error }
  }))
  router.post('/:id/disputes',asyncRoute(async(req,res)=>{
    const body=req.body
    if(!UUID.test(req.params.id)||!objectBody(body,['expectedVersion','reasonCode','explanation'])
      ||!Number.isInteger(body.expectedVersion)||body.expectedVersion<1||!REASONS.has(body.reasonCode)
      ||(body.explanation!==undefined&&(typeof body.explanation!=='string'||body.explanation.trim().length<1||body.explanation.trim().length>1000)))
      return fail(res,req,400,'VALIDATION_ERROR','Provide a supported dispute reason and valid expectedVersion.')
    try { return sendAuthSuccess(res,await disputeResolution(req.params.id,req.auth.user.id,
      {...body,explanation:body.explanation?.trim()},db,req.requestId)) }
    catch(error) { if(error instanceof ServiceError)return fail(res,req,error.status,error.code,error.message); throw error }
  }))
  return router
}
