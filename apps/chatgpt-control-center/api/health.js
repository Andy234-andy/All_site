'use strict';
const { json } = require('../lib/server');
module.exports = async function handler(req, res) {
  if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed.' });
  const missing = [];
  for (const key of ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'CONTROL_CENTER_API_SECRET', 'CCC_ENCRYPTION_KEY', 'CRON_SECRET']) {
    if (!process.env[key]) missing.push(key);
  }
  return json(res, missing.length ? 503 : 200, {
    status: missing.length ? 'needs_setup' : 'ready',
    missing,
    integrations: { openai: 'optional_admin_key', github: 'optional_token', vercel: 'optional_token' }
  });
};