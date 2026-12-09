'use strict';
const { json, db } = require('../lib/server');
module.exports = async function handler(req, res) {
  if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed.' });
  try {
    const rows = await db('control_center_reports?select=id,report_type,period_start,period_end,report_data,created_at&order=created_at.desc&limit=30');
    return json(res, 200, { reports: rows || [] });
  } catch (error) { return json(res, error.status || 500, { error: error.message || 'Could not load reports.' }); }
};