'use strict';
const { json, parseBody, db, fail } = require('../lib/server');
module.exports = async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const rows = await db('control_center_tasks?select=*&order=completed.asc,due_at.asc.nullslast,created_at.desc');
      return json(res, 200, { tasks: rows || [] });
    }
    if (req.method === 'POST') {
      const body = parseBody(req);
      const title = String(body.title || '').trim();
      if (!title || title.length > 120) throw fail('Task title must be 1–120 characters.', 400);
      const row = {
        title, assignee: String(body.assignee || '').trim().slice(0, 80) || null,
        due_at: body.dueAt ? new Date(body.dueAt).toISOString() : null,
        priority: Math.min(3, Math.max(1, Number(body.priority) || 2)), completed: false
      };
      const created = await db('control_center_tasks', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(row) });
      return json(res, 201, { task: created && created[0] });
    }
    const id = String((req.query && req.query.id) || '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw fail('Valid task ID required.', 400);
    if (req.method === 'PATCH') {
      const body = parseBody(req), update = {};
      if (typeof body.completed === 'boolean') update.completed = body.completed;
      if (body.title !== undefined) {
        const title = String(body.title).trim();
        if (!title || title.length > 120) throw fail('Task title must be 1–120 characters.', 400);
        update.title = title;
      }
      if (body.dueAt !== undefined) update.due_at = body.dueAt ? new Date(body.dueAt).toISOString() : null;
      if (body.assignee !== undefined) update.assignee = String(body.assignee).trim().slice(0, 80) || null;
      if (body.priority !== undefined) update.priority = Math.min(3, Math.max(1, Number(body.priority) || 2));
      update.updated_at = new Date().toISOString();
      const rows = await db('control_center_tasks?id=eq.' + encodeURIComponent(id), { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(update) });
      return json(res, 200, { task: rows && rows[0] });
    }
    if (req.method === 'DELETE') {
      await db('control_center_tasks?id=eq.' + encodeURIComponent(id), { method: 'DELETE' });
      return json(res, 200, { ok: true });
    }
    return json(res, 405, { error: 'Method not allowed.' });
  } catch (error) { return json(res, error.status || 500, { error: error.message || 'Task operation failed.' }); }
};