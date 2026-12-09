'use strict';
const { json, collectDashboard } = require('../lib/server');
module.exports = async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') return json(res, 405, { error: 'Method not allowed.' });
  try {
    const result = await collectDashboard();
    return json(res, 200, { ok: true, ...result });
  } catch (error) { return json(res, error.status || 500, { error: error.message || 'Dashboard sync failed.' }); }
};