'use strict';
const crypto = require('node:crypto');

const TABLES = { tasks: 'control_center_tasks', connections: 'control_center_connections', snapshots: 'control_center_snapshots', reports: 'control_center_reports' };

function json(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.end(JSON.stringify(data));
}
function fail(message, status) { const error = new Error(message); error.status = status || 500; return error; }
function parseBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { throw fail('Invalid JSON body.', 400); } }
  return {};
}
function requireDb() {
  for (const key of ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'CONTROL_CENTER_API_SECRET']) {
    if (!process.env[key]) throw fail('Database backend is not configured: ' + key, 503);
  }
}
async function db(path, options = {}) {
  requireDb();
  const method = String(options.method || 'GET').toUpperCase();
  let body;
  if (typeof options.body === 'string' && options.body.length) {
    try { body = JSON.parse(options.body); } catch { throw fail('Invalid internal database payload.', 500); }
  } else if (options.body && typeof options.body === 'object') {
    body = options.body;
  }
  const prefer = options.headers && options.headers.Prefer ? options.headers.Prefer : '';
  const base = process.env.SUPABASE_URL.replace(/\/$/, '');
  const response = await fetch(base + '/functions/v1/cc-db-proxy', {
    method: 'POST',
    headers: {
      apikey: process.env.SUPABASE_PUBLISHABLE_KEY,
      Authorization: 'Bearer ' + process.env.CONTROL_CENTER_API_SECRET,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store'
    },
    body: JSON.stringify({ path, method, body, prefer })
  });
  const text = await response.text();
  let payload = null;
  if (text) {
    try { payload = JSON.parse(text); } catch { payload = { message: 'Invalid database response.' }; }
  }
  if (!response.ok) {
    const message = payload && (payload.message || payload.error) ? (payload.message || payload.error) : 'Database request failed.';
    throw fail(message, response.status >= 500 ? 503 : response.status);
  }
  return payload;
}
function encryptionKey() {
  const key = Buffer.from(process.env.CCC_ENCRYPTION_KEY || '', 'base64');
  if (key.length !== 32) throw fail('Server encryption key is not configured.', 503);
  return key;
}
function encrypt(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return { ciphertext: ciphertext.toString('base64'), iv: iv.toString('base64'), auth_tag: cipher.getAuthTag().toString('base64') };
}
function decrypt(row) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(row.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(row.auth_tag, 'base64'));
  const clear = Buffer.concat([decipher.update(Buffer.from(row.ciphertext, 'base64')), decipher.final()]);
  return JSON.parse(clear.toString('utf8'));
}
async function readConnections() {
  const rows = await db(TABLES.connections + '?select=provider,ciphertext,iv,auth_tag,updated_at');
  const result = {};
  for (const row of rows || []) {
    try { result[row.provider] = { config: decrypt(row), updatedAt: row.updated_at }; }
    catch { result[row.provider] = { config: null, updatedAt: row.updated_at, decryptError: true }; }
  }
  return result;
}
async function saveConnection(provider, config) {
  const secret = encrypt(config);
  await db(TABLES.connections + '?on_conflict=provider', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ provider, ...secret, updated_at: new Date().toISOString() })
  });
}
async function deleteConnection(provider) {
  await db(TABLES.connections + '?provider=eq.' + encodeURIComponent(provider), { method: 'DELETE' });
}
async function externalJson(url, headers) {
  const response = await fetch(url, { headers: { Accept: 'application/json', ...headers } });
  let body = {};
  try { body = await response.json(); } catch {}
  if (!response.ok) {
    const message = body && body.error && body.error.message ? body.error.message : 'External API returned HTTP ' + response.status;
    throw fail(message, 502);
  }
  return body;
}
async function testConnection(provider, config) {
  if (provider === 'openai') {
    const start = Math.floor(Date.now() / 1000) - 86400;
    await externalJson('https://api.openai.com/v1/organization/usage/completions?start_time=' + start + '&limit=1', { Authorization: 'Bearer ' + config.adminKey });
    return { status: 'connected', detail: 'Organization Usage API responded.' };
  }
  if (provider === 'github') {
    const user = await externalJson('https://api.github.com/user', { Authorization: 'Bearer ' + config.token, 'X-GitHub-Api-Version': '2022-11-28' });
    const repo = (config.repositories || [])[0];
    if (repo) {
      const parts = repo.split('/');
      if (parts.length !== 2) throw fail('Repository must use owner/name format.', 400);
      await externalJson('https://api.github.com/repos/' + parts[0] + '/' + parts[1] + '/commits?per_page=1', { Authorization: 'Bearer ' + config.token, 'X-GitHub-Api-Version': '2022-11-28' });
    }
    return { status: 'connected', account: user.login || 'GitHub account' };
  }
  if (provider === 'vercel') {
    const query = new URLSearchParams({ limit: '1' });
    if (config.teamId) query.set('teamId', config.teamId);
    await externalJson('https://api.vercel.com/v6/deployments?' + query.toString(), { Authorization: 'Bearer ' + config.token });
    return { status: 'connected', detail: 'Vercel Deployments API responded.' };
  }
  throw fail('Unknown connection provider.', 400);
}
async function fetchOpenAI(config) {
  const start = Math.floor(Date.now() / 1000) - 30 * 86400;
  const headers = { Authorization: 'Bearer ' + config.adminKey };
  const base = 'https://api.openai.com/v1/organization/';
  const query = '?start_time=' + start + '&bucket_width=1d&limit=31';
  const [costs, usage] = await Promise.all([
    externalJson(base + 'costs' + query, headers),
    externalJson(base + 'usage/completions' + query + '&group_by=model', headers)
  ]);
  let totalCost = 0, currency = 'USD';
  for (const bucket of costs.data || []) for (const item of bucket.results || []) {
    const amount = item.amount || {};
    totalCost += Number(amount.value || 0);
    if (amount.currency) currency = amount.currency;
  }
  let inputTokens = 0, outputTokens = 0, requests = 0;
  const models = {};
  for (const bucket of usage.data || []) for (const item of bucket.results || []) {
    inputTokens += Number(item.input_tokens || 0);
    outputTokens += Number(item.output_tokens || 0);
    requests += Number(item.num_model_requests || 0);
    const name = item.model || 'unknown';
    models[name] = (models[name] || 0) + Number(item.num_model_requests || 0);
  }
  return {
    status: 'connected', periodDays: 30, totalCost: Number(totalCost.toFixed(6)), currency,
    inputTokens, outputTokens, totalTokens: inputTokens + outputTokens, requests, models,
    costBuckets: costs.data || [], usageBuckets: usage.data || []
  };
}
async function fetchGitHub(config) {
  const repos = Array.isArray(config.repositories) ? config.repositories.slice(0, 10) : [];
  const results = [];
  for (const repo of repos) {
    const parts = String(repo).split('/');
    if (parts.length !== 2) { results.push({ repository: repo, error: 'Invalid owner/name format.', commits: [] }); continue; }
    try {
      const rows = await externalJson('https://api.github.com/repos/' + parts[0] + '/' + parts[1] + '/commits?per_page=15', {
        Authorization: 'Bearer ' + config.token, 'X-GitHub-Api-Version': '2022-11-28'
      });
      results.push({ repository: repo, commits: (rows || []).map(row => ({
        sha: row.sha, message: row.commit && row.commit.message ? row.commit.message.split('\n')[0].slice(0, 180) : '',
        author: row.commit && row.commit.author ? row.commit.author.name : 'Unknown',
        date: row.commit && row.commit.author ? row.commit.author.date : null, url: row.html_url
      })) });
    } catch (error) { results.push({ repository: repo, error: error.message, commits: [] }); }
  }
  return { status: results.some(x => x.commits.length) ? 'connected' : 'error', repositories: results };
}
async function fetchVercel(config) {
  const projectIds = Array.isArray(config.projectIds) ? config.projectIds.slice(0, 10) : [];
  const results = [];
  for (const projectId of projectIds) {
    try {
      const query = new URLSearchParams({ limit: '20', projectId });
      if (config.teamId) query.set('teamId', config.teamId);
      const body = await externalJson('https://api.vercel.com/v6/deployments?' + query.toString(), { Authorization: 'Bearer ' + config.token });
      results.push(...(body.deployments || []).map(item => ({
        id: item.uid || item.id, name: item.name, url: item.url ? 'https://' + item.url : null,
        state: item.readyState || item.state || 'UNKNOWN', target: item.target || 'preview',
        createdAt: item.createdAt || item.created, projectId, meta: item.meta || {}
      })));
    } catch (error) { results.push({ projectId, state: 'ERROR', error: error.message }); }
  }
  return { status: results.some(x => x.id) ? 'connected' : 'error', deployments: results };
}
async function collectDashboard() {
  const connections = await readConnections();
  const providers = ['openai', 'github', 'vercel'];
  const outcomes = await Promise.all(providers.map(async provider => {
    const entry = connections[provider];
    if (!entry || !entry.config) return [provider, { status: 'not_connected' }];
    try {
      if (provider === 'openai') return [provider, await fetchOpenAI(entry.config)];
      if (provider === 'github') return [provider, await fetchGitHub(entry.config)];
      return [provider, await fetchVercel(entry.config)];
    } catch (error) { return [provider, { status: 'error', message: error.message }]; }
  }));
  const data = Object.fromEntries(outcomes);
  const snapshot = {
    captured_at: new Date().toISOString(),
    source_statuses: Object.fromEntries(providers.map(p => [p, data[p].status])),
    openai_data: data.openai, github_data: data.github, vercel_data: data.vercel
  };
  await db(TABLES.snapshots, { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(snapshot) });
  return { ...snapshot, connections: Object.fromEntries(providers.map(p => [p, {
    status: data[p].status, updatedAt: connections[p] && connections[p].updatedAt ? connections[p].updatedAt : null
  }])) };
}
async function makeReport(type, snapshot) {
  const days = type === 'weekly' ? 7 : 1;
  const start = new Date(Date.now() - days * 86400000).toISOString();
  const history = await db(TABLES.snapshots + '?select=captured_at,source_statuses,openai_data,github_data,vercel_data&captured_at=gte.' + encodeURIComponent(start) + '&order=captured_at.asc');
  const snapshots = history || [];
  const latest = snapshot || snapshots[snapshots.length - 1] || {};
  const githubCount = snapshots.reduce((n, item) => {
    const repos = item.github_data && item.github_data.repositories ? item.github_data.repositories : [];
    return n + repos.reduce((k, repo) => k + ((repo.commits || []).length), 0);
  }, 0);
  const deployCount = snapshots.reduce((n, item) => {
    const rows = item.vercel_data && item.vercel_data.deployments ? item.vercel_data.deployments : [];
    return n + rows.filter(d => d.id).length;
  }, 0);
  const report = {
    type, periodDays: days, generatedAt: new Date().toISOString(), snapshotCount: snapshots.length,
    sources: latest.source_statuses || {},
    openai: latest.openai_data ? {
      cost: latest.openai_data.totalCost, currency: latest.openai_data.currency,
      tokens: latest.openai_data.totalTokens, requests: latest.openai_data.requests
    } : null,
    githubCommitObservations: githubCount, vercelDeploymentObservations: deployCount,
    note: 'Counts are based on captured snapshots. They are observations, not unique counts across the whole period.'
  };
  await db(TABLES.reports, { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
    report_type: type, period_start: start, period_end: new Date().toISOString(), report_data: report
  }) });
  return report;
}
async function runCron(req, res, type) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== 'Bearer ' + secret) return json(res, 401, { error: 'Unauthorized.' });
  try {
    const snapshot = await collectDashboard();
    const report = await makeReport(type, snapshot);
    let weeklyReport = null;
    const tokyoWeekday = new Date().toLocaleDateString('en-US', { timeZone: 'Asia/Tokyo', weekday: 'short' });
    if (type === 'daily' && tokyoWeekday === 'Mon') weeklyReport = await makeReport('weekly', snapshot);
    return json(res, 200, { ok: true, report, weeklyReport });
  } catch (error) { return json(res, error.status || 500, { error: error.message || 'Scheduled report failed.' }); }
}
module.exports = { json, fail, parseBody, db, encrypt, decrypt, readConnections, saveConnection, deleteConnection, testConnection, collectDashboard, makeReport, runCron };