'use strict';
const { json, db } = require('../lib/server');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed.' });

  const missing = [];
  for (const key of ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'CONTROL_CENTER_API_SECRET', 'CCC_ENCRYPTION_KEY', 'CRON_SECRET']) {
    if (!process.env[key]) missing.push(key);
  }
  if (missing.length) {
    return json(res, 503, {
      status: 'needs_setup',
      database: 'not_checked',
      missing,
      integrations: { openai: 'optional_admin_key', github: 'optional_token', vercel: 'optional_token' }
    });
  }

  try {
    // Probe the full Vercel -> Supabase Edge Function -> PostgREST path.
    await db('control_center_tasks?select=id&limit=1');
    return json(res, 200, {
      status: 'ready',
      database: 'connected',
      integrations: { openai: 'optional_admin_key', github: 'optional_token', vercel: 'optional_token' }
    });
  } catch (error) {
    return json(res, 503, {
      status: 'database_unreachable',
      database: 'error',
      error: error.message || 'Database connectivity check failed.',
      integrations: { openai: 'optional_admin_key', github: 'optional_token', vercel: 'optional_token' }
    });
  }
};