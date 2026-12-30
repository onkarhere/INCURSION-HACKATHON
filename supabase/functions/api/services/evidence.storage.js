// Evidence file validation moved unchanged from the Express server.
// Files are now stored in the private Supabase Storage bucket "evidence".
import { Buffer } from 'node:buffer'
import { randomUUID } from 'node:crypto'

const EXTENSIONS = new Map([['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.png', 'image/png'], ['.pdf', 'application/pdf']])
const KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(?:jpg|jpeg|png|pdf)$/i
const SIGNATURES = {
  'image/jpeg': (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'application/pdf': (b) => b.length >= 5 && b.subarray(0, 5).toString('ascii') === '%PDF-',
}
const BUCKET = 'evidence'

function storageConfig() {
  const url = (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
  if (!url || !key) throw new Error('Supabase Storage credentials are not configured.')
  return { url, key }
}

function objectUrl(key) {
  if (typeof key !== 'string' || !KEY_PATTERN.test(key)) throw new EvidenceFileError('EVIDENCE_NOT_FOUND', 'The evidence file was not found.', 404)
  const { url } = storageConfig()
  return `${url}/storage/v1/object/${BUCKET}/${key}`
}

export class EvidenceFileError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status }
}

export function validateEvidenceFiles(files) {
  if (!Array.isArray(files) || files.length < 1) throw new EvidenceFileError('FILES_REQUIRED', 'Attach at least one file.')
  if (files.length > 4) throw new EvidenceFileError('TOO_MANY_FILES', 'A request may contain at most four files.')
  return files.map((file) => {
    if (!Buffer.isBuffer(file.buffer) || file.buffer.length < 1) throw new EvidenceFileError('EMPTY_FILE', 'Evidence files cannot be empty.')
    if (file.buffer.length > 10 * 1024 * 1024) throw new EvidenceFileError('FILE_TOO_LARGE', 'Each evidence file must be 10 MB or smaller.', 413)
    const name = String(file.originalname ?? '').replaceAll('\\', '/').split('/').at(-1)
    const dot = name.lastIndexOf('.')
    const extension = dot >= 0 ? name.slice(dot).toLowerCase() : ''
    const expected = EXTENSIONS.get(extension)
    if (!expected) throw new EvidenceFileError('UNSUPPORTED_FILE_TYPE', 'Only JPG, JPEG, PNG and PDF files are accepted.')
    if (file.mimetype !== expected || !SIGNATURES[expected](file.buffer))
      throw new EvidenceFileError('FILE_TYPE_MISMATCH', 'File extension, declared MIME type and file contents must match.')
    const safeName = Array.from(name.replace(/[\u0000-\u001f\u007f]/g, '').trim()).slice(0, 255).join('')
    if (!safeName) throw new EvidenceFileError('INVALID_FILENAME', 'The evidence filename is invalid.')
    return { originalFilename: safeName, extension: extension.slice(1), mediaType: expected, sizeBytes: file.buffer.length, buffer: file.buffer }
  })
}

export async function writeEvidenceFile(_storageDirectory, validatedFile) {
  const { key: serviceKey } = storageConfig()
  for (let tries = 0; tries < 3; tries++) {
    const storageKey = `${randomUUID()}.${validatedFile.extension}`
    const upload = await fetch(objectUrl(storageKey), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        'Content-Type': validatedFile.mediaType,
        'x-upsert': 'false',
      },
      body: validatedFile.buffer,
    })
    if (upload.ok) return { storageKey, filePath: storageKey }
    const text = await upload.text().catch(() => '')
    if (upload.status === 409 || /already exists/i.test(text)) continue
    throw new Error(`Evidence storage upload failed with status ${upload.status}.`)
  }
  throw new Error('Could not allocate a private evidence filename.')
}

export async function readEvidenceFile(_storageDirectory, storageKey) {
  const { key: serviceKey } = storageConfig()
  const download = await fetch(objectUrl(storageKey), {
    headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey },
  })
  if (download.status === 404) {
    const missing = new Error('The evidence file was not found.')
    missing.code = 'ENOENT'
    throw missing
  }
  if (!download.ok) throw new Error(`Evidence storage download failed with status ${download.status}.`)
  return Buffer.from(await download.arrayBuffer())
}

export async function removeEvidenceFiles(storageKeys) {
  const { key: serviceKey } = storageConfig()
  await Promise.all(storageKeys.map(async (storageKey) => {
    try {
      if (typeof storageKey !== 'string' || !KEY_PATTERN.test(storageKey)) return
      await fetch(objectUrl(storageKey), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey },
      })
    } catch {}
  }))
}
