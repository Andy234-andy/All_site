'use strict';
const { json, parseBody, readConnections, saveConnection, deleteConnection, testConnection, fail } = require('../lib/server');
module.exports = async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const current = await readConnections();
      return json(res, 200, { connections: Object.fromEntries(['openai', 'github', 'vercel'].map(provider => [provider, {
        status: current[provider] && current[provider].config ? 'saved' : 'not_connected',
        updatedAt: current[provider] ? current[provider].updatedAt : null
      }])) });
    }
    if (req.method === 'DELETE') {
      const provider = String((req.query && req.query.provider) || '');
      if (!['openai', 'github', 'vercel'].includes(provider)) throw fail('Unknown provider.', 400);
      await deleteConnection(provider);
      return json(res, 200, { ok: true, provider, status: 'disconnected' });
    }
    if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed.' });
    const body = parseBody(req);
    const provider = String(body.provider || '');
    let config;
    if (provider === 'openai') {
      const adminKey = String(body.adminKey || '').trim();
      if (!adminKey || adminKey.length > 500) throw fail('Enter a valid OpenAI Admin API key.', 400);
      config = { adminKey };
    } else if (provider === 'github') {
      const token = String(body.token || '').trim();
      const repositories = Array.isArray(body.repositories) ? body.repositories : [];
      if (!token || token.length > 500) throw fail('Enter a valid GitHub token.', 400);
      if (!repositories.length || repositories.length > 10) throw fail('Add between 1 and 10 repositories.', 400);
      for (const repo of repositories) if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(String(repo))) throw fail('Repositories must use owner/name format.', 400);
      config = { token, repositories: repositories.map(String) };
    } else if (provider === 'vercel') {
      const token = String(body.token || '').trim();
      const teamId = String(body.teamId || '').trim();
      const projectIds = Array.isArray(body.projectIds) ? body.projectIds.map(String) : [];
      if (!token || token.length > 500) throw fail('Enter a valid Vercel access token.', 400);
      if (!projectIds.length || projectIds.length > 10) throw fail('Add between 1 and 10 Vercel project IDs.', 400);
      config = { token, teamId, projectIds };
    } else throw fail('Unknown provider.', 400);
    const verification = await testConnection(provider, config);
    await saveConnection(provider, config);
    return json(res, 200, { ok: true, provider, verification, status: 'connected', savedAt: new Date().toISOString() });
  } catch (error) { return json(res, error.status || 500, { error: error.message || 'Could not save connection.' }); }
};