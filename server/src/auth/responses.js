export function sendAuthError(res, status, code, message, requestId) {
  return res.status(status).json({
    error: { code, message, details: [], requestId },
  })
}

export function sendAuthSuccess(res, data, status = 200) {
  return res.status(status).json({ data })
}
