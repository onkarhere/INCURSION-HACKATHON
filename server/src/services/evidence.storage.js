import { chmod, mkdir, open, readFile, rm } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'

const EXTENSIONS=new Map([['.jpg','image/jpeg'],['.jpeg','image/jpeg'],['.png','image/png'],['.pdf','application/pdf']])
const KEY_PATTERN=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(?:jpg|jpeg|png|pdf)$/i
const SIGNATURES={
  'image/jpeg':(b)=>b.length>=3&&b[0]===0xff&&b[1]===0xd8&&b[2]===0xff,
  'image/png':(b)=>b.length>=8&&b.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])),
  'application/pdf':(b)=>b.length>=5&&b.subarray(0,5).toString('ascii')==='%PDF-',
}

export class EvidenceFileError extends Error {
  constructor(code,message,status=400) { super(message); this.code=code; this.status=status }
}

export function validateEvidenceFiles(files) {
  if(!Array.isArray(files)||files.length<1) throw new EvidenceFileError('FILES_REQUIRED','Attach at least one file.')
  if(files.length>4) throw new EvidenceFileError('TOO_MANY_FILES','A request may contain at most four files.')
  return files.map((file)=>{
    if(!Buffer.isBuffer(file.buffer)||file.buffer.length<1) throw new EvidenceFileError('EMPTY_FILE','Evidence files cannot be empty.')
    if(file.buffer.length>10*1024*1024) throw new EvidenceFileError('FILE_TOO_LARGE','Each evidence file must be 10 MB or smaller.',413)
    const name=String(file.originalname??'').replaceAll('\\','/').split('/').at(-1)
    const dot=name.lastIndexOf('.')
    const extension=dot>=0?name.slice(dot).toLowerCase():''
    const expected=EXTENSIONS.get(extension)
    if(!expected) throw new EvidenceFileError('UNSUPPORTED_FILE_TYPE','Only JPG, JPEG, PNG and PDF files are accepted.')
    if(file.mimetype!==expected||!SIGNATURES[expected](file.buffer))
      throw new EvidenceFileError('FILE_TYPE_MISMATCH','File extension, declared MIME type and file contents must match.')
    const safeName=Array.from(name.replace(/[\u0000-\u001f\u007f]/g,'').trim()).slice(0,255).join('')
    if(!safeName) throw new EvidenceFileError('INVALID_FILENAME','The evidence filename is invalid.')
    return {originalFilename:safeName,extension:extension.slice(1),mediaType:expected,sizeBytes:file.buffer.length,buffer:file.buffer}
  })
}

export function evidencePath(storageDirectory,storageKey) {
  if(typeof storageKey!=='string'||!KEY_PATTERN.test(storageKey)) throw new EvidenceFileError('EVIDENCE_NOT_FOUND','The evidence file was not found.',404)
  const root=resolve(storageDirectory)
  const candidate=resolve(root,storageKey)
  const relativePath=relative(root,candidate)
  if(!relativePath||relativePath==='..'||relativePath.startsWith(`..${sep}`)||isAbsolute(relativePath))
    throw new EvidenceFileError('EVIDENCE_NOT_FOUND','The evidence file was not found.',404)
  return candidate
}

export async function writeEvidenceFile(storageDirectory,validatedFile) {
  await mkdir(storageDirectory,{recursive:true,mode:0o700})
  if(process.platform!=='win32') await chmod(storageDirectory,0o700)
  for(let tries=0;tries<3;tries++) {
    const key=`${randomUUID()}.${validatedFile.extension}`
    const filePath=evidencePath(storageDirectory,key)
    try {
      const handle=await open(filePath,'wx',0o600)
      try { await handle.writeFile(validatedFile.buffer); await handle.sync() }
      finally { await handle.close() }
      return {storageKey:key,filePath}
    } catch(error) {
      if(error.code==='EEXIST') continue
      await rm(filePath,{force:true}).catch(()=>{})
      throw error
    }
  }
  throw new Error('Could not allocate a private evidence filename.')
}

export async function readEvidenceFile(storageDirectory,storageKey) {
  return readFile(evidencePath(storageDirectory,storageKey))
}

export async function removeEvidenceFiles(filePaths) {
  await Promise.all(filePaths.map((filePath)=>rm(filePath,{force:true}).catch(()=>{})))
}
