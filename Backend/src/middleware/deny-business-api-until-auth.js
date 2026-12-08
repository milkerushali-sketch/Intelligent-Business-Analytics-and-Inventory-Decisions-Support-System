export function denyBusinessApiUntilAuthConfigured(_req, res) {
  return res.status(503).json({
    code: 'AUTHENTICATION_NOT_CONFIGURED',
    message: 'Business APIs are unavailable until authentication is configured.',
  });
}
