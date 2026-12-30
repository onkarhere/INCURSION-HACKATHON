import { Router } from 'express'
import multer from 'multer'
import { env } from '../config/env.js'
import { sendAuthError,sendAuthSuccess } from '../auth/responses.js'
import { pool } from '../config/database.js'
import { authenticate } from '../middleware/authenticate.js'
import { requireRoles } from '../middleware/authorize.js'
import { ServiceError } from '../services/grievance.service.js'
import { uploadEvidence,getEvidence } from '../services/evidence.service.js'
import { EvidenceFileError } from '../services/evidence.storage.js'

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const asyncRoute=(fn)=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next)
const fail=(res,req,status,code,message)=>sendAuthError(res,status,code,message,req.requestId)
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:10*1024*1024,files:4,fields:2,fieldSize:256,parts:6}})

function multipart(arrayField) {
  return (req,res,next)=>upload.array(arrayField,4)(req,res,(error)=>{
    if(!error) return next()
    if(error instanceof multer.MulterError) {
      const tooLarge=error.code==='LIMIT_FILE_SIZE'
      const tooMany=error.code==='LIMIT_FILE_COUNT'||error.code==='LIMIT_UNEXPECTED_FILE'
      return fail(res,req,tooLarge?413:400,tooLarge?'FILE_TOO_LARGE':tooMany?'TOO_MANY_FILES':'INVALID_MULTIPART',
        tooLarge?'Each evidence file must be 10 MB or smaller.':tooMany?'A request may contain at most four files.':'The multipart request is invalid.')
    }
    return next(error)
  })
}

function validAssociationFields(body) {
  if(!body||typeof body!=='object'||Object.keys(body).some((key)=>!['officerActionId','resolutionAttemptId'].includes(key))) return false
  return ['officerActionId','resolutionAttemptId'].every((key)=>body[key]===undefined||(typeof body[key]==='string'&&UUID.test(body[key])))
}

function safeDisposition(filename) {
  const fallback=filename.replace(/[^\x20-\x7e]/g,'_').replace(/["\\]/g,'_')
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`
}

export function createEvidenceRouter(db=pool,storageDirectory=env.evidenceStorageDirectory) {
  const router=Router()
  router.post('/grievances/:id/evidence',authenticate(db),requireRoles('CITIZEN'),multipart('files'),asyncRoute(async(req,res)=>{
    if(!UUID.test(req.params.id)||Object.keys(req.body??{}).length) return fail(res,req,400,'VALIDATION_ERROR','This upload accepts files only.')
    try {
      const data=await uploadEvidence({grievanceId:req.params.id,actorId:req.auth.user.id,role:'CITIZEN',files:req.files},db,storageDirectory,req.requestId)
      return sendAuthSuccess(res,{items:data},201)
    } catch(error) {
      if(error instanceof ServiceError||error instanceof EvidenceFileError) return fail(res,req,error.status,error.code,error.message)
      throw error
    }
  }))
  router.post('/officer/grievances/:id/evidence',authenticate(db),requireRoles('OFFICER'),multipart('files'),asyncRoute(async(req,res)=>{
    if(!UUID.test(req.params.id)||!validAssociationFields(req.body)||req.body.officerActionId&&req.body.resolutionAttemptId)
      return fail(res,req,400,'VALIDATION_ERROR','Provide valid evidence association fields.')
    try {
      const data=await uploadEvidence({grievanceId:req.params.id,actorId:req.auth.user.id,role:'OFFICER',files:req.files,
        officerActionId:req.body.officerActionId??null,resolutionAttemptId:req.body.resolutionAttemptId??null},db,storageDirectory,req.requestId)
      return sendAuthSuccess(res,{items:data},201)
    } catch(error) {
      if(error instanceof ServiceError||error instanceof EvidenceFileError) return fail(res,req,error.status,error.code,error.message)
      throw error
    }
  }))
  return router
}

export function createEvidenceRetrievalRouter(db=pool,storageDirectory=env.evidenceStorageDirectory) {
  const router=Router()
  router.use(authenticate(db))
  router.get('/:id',asyncRoute(async(req,res)=>{
    if(!UUID.test(req.params.id)) return fail(res,req,404,'NOT_FOUND','The evidence was not found.')
    try {
      const result=await getEvidence(req.params.id,req.auth.user,db,storageDirectory)
      if(!result) return fail(res,req,404,'NOT_FOUND','The evidence was not found.')
      res.setHeader('Content-Type',result.metadata.mediaType)
      res.setHeader('Content-Length',result.metadata.sizeBytes)
      res.setHeader('Content-Disposition',safeDisposition(result.metadata.filename))
      res.setHeader('X-Content-Type-Options','nosniff')
      res.setHeader('Cache-Control','private, no-store')
      return res.status(200).send(result.buffer)
    } catch(error) {
      if(error instanceof EvidenceFileError) return fail(res,req,error.status,error.code,error.message)
      if(error.code==='ENOENT') return fail(res,req,404,'NOT_FOUND','The evidence file was not found.')
      throw error
    }
  }))
  return router
}
