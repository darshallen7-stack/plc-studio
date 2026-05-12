const express = require('express');
const { v4: uuidv4 } = require('uuid');
const db = require('./db/database');
const { requireAuth } = require('./auth');
const modbus = require('./modbus');

const router = express.Router();

// ── PROJECTS ──────────────────────────────────────────

router.get('/projects', requireAuth, (req, res) => {
  const owned = db.prepare('SELECT * FROM projects WHERE owner_id = ? ORDER BY updated_at DESC').all(req.user.id);
  const shared = db.prepare(`
    SELECT p.* FROM projects p
    JOIN team_members tm ON tm.project_id = p.id
    WHERE tm.user_id = ? ORDER BY p.updated_at DESC
  `).all(req.user.id);
  res.json({ owned, shared });
});

router.post('/projects', requireAuth, (req, res) => {
  const { name, description } = req.body;
  if (!name) return res.status(400).json({ error: 'Project name is required' });
  const id = uuidv4();
  db.prepare('INSERT INTO projects (id, name, description, owner_id) VALUES (?, ?, ?, ?)')
    .run(id, name, description || '', req.user.id);
  const programId = uuidv4();
  db.prepare('INSERT INTO programs (id, project_id, name, language, content) VALUES (?, ?, ?, ?, ?)')
    .run(programId, id, 'MainProgram', 'LD', JSON.stringify([]));
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
  res.json(project);
});

router.get('/projects/:id', requireAuth, (req, res) => {
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });
  const programs = db.prepare('SELECT * FROM programs WHERE project_id = ?').all(req.params.id);
  const tags = db.prepare('SELECT * FROM tags WHERE project_id = ?').all(req.params.id);
  const members = db.prepare(`
    SELECT tm.*, u.name, u.email FROM team_members tm
    JOIN users u ON u.id = tm.user_id WHERE tm.project_id = ?
  `).all(req.params.id);
  const devices = db.prepare('SELECT * FROM modbus_devices WHERE project_id = ?').all(req.params.id);
  res.json({ ...project, programs, tags, members, devices });
});

router.put('/projects/:id', requireAuth, (req, res) => {
  const { name, description } = req.body;
  db.prepare('UPDATE projects SET name = ?, description = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND owner_id = ?')
    .run(name, description, req.params.id, req.user.id);
  res.json({ ok: true });
});

router.delete('/projects/:id', requireAuth, (req, res) => {
  db.prepare('DELETE FROM tags WHERE project_id = ?').run(req.params.id);
  db.prepare('DELETE FROM programs WHERE project_id = ?').run(req.params.id);
  db.prepare('DELETE FROM team_members WHERE project_id = ?').run(req.params.id);
  db.prepare('DELETE FROM modbus_devices WHERE project_id = ?').run(req.params.id);
  db.prepare('DELETE FROM projects WHERE id = ? AND owner_id = ?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});

// ── PROGRAMS ──────────────────────────────────────────

router.get('/programs/:id', requireAuth, (req, res) => {
  const program = db.prepare('SELECT * FROM programs WHERE id = ?').get(req.params.id);
  if (!program) return res.status(404).json({ error: 'Program not found' });
  program.content = JSON.parse(program.content || '[]');
  res.json(program);
});

router.put('/programs/:id', requireAuth, (req, res) => {
  const { content, name, language } = req.body;
  db.prepare('UPDATE programs SET content = ?, name = ?, language = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run(JSON.stringify(content), name, language, req.params.id);
  const program = db.prepare('SELECT project_id FROM programs WHERE id = ?').get(req.params.id);
  if (program) db.prepare('UPDATE projects SET updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(program.project_id);
  res.json({ ok: true });
});

router.post('/projects/:id/programs', requireAuth, (req, res) => {
  const { name, language } = req.body;
  if (!name) return res.status(400).json({ error: 'Program name required' });
  const id = uuidv4();
  db.prepare('INSERT INTO programs (id, project_id, name, language, content) VALUES (?, ?, ?, ?, ?)')
    .run(id, req.params.id, name, language || 'LD', JSON.stringify([]));
  const program = db.prepare('SELECT * FROM programs WHERE id = ?').get(id);
  res.json(program);
});

router.delete('/programs/:id', requireAuth, (req, res) => {
  db.prepare('DELETE FROM programs WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ── TAGS ──────────────────────────────────────────────

router.get('/projects/:id/tags', requireAuth, (req, res) => {
  const tags = db.prepare('SELECT * FROM tags WHERE project_id = ?').all(req.params.id);
  res.json(tags);
});

router.post('/projects/:id/tags', requireAuth, (req, res) => {
  const { name, type, value, scope, description } = req.body;
  if (!name) return res.status(400).json({ error: 'Tag name required' });
  const existing = db.prepare('SELECT id FROM tags WHERE project_id = ? AND name = ?').get(req.params.id, name);
  if (existing) return res.status(400).json({ error: 'Tag name already exists' });
  const id = uuidv4();
  db.prepare('INSERT INTO tags (id, project_id, name, type, value, scope, description) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, req.params.id, name, type || 'BOOL', value || '0', scope || 'local', description || '');
  const tag = db.prepare('SELECT * FROM tags WHERE id = ?').get(id);
  res.json(tag);
});

router.put('/tags/:id', requireAuth, (req, res) => {
  const { value, name, type, scope, description } = req.body;
  db.prepare('UPDATE tags SET value = ?, name = ?, type = ?, scope = ?, description = ? WHERE id = ?')
    .run(value, name, type, scope, description, req.params.id);
  res.json({ ok: true });
});

router.delete('/tags/:id', requireAuth, (req, res) => {
  db.prepare('DELETE FROM tags WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ── TEAM ──────────────────────────────────────────────

router.post('/projects/:id/invite', requireAuth, (req, res) => {
  const { email, role } = req.body;
  const user = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (!user) return res.status(404).json({ error: 'No user found with that email' });
  const already = db.prepare('SELECT id FROM team_members WHERE project_id = ? AND user_id = ?').get(req.params.id, user.id);
  if (already) return res.status(400).json({ error: 'User already in project' });
  const id = uuidv4();
  db.prepare('INSERT INTO team_members (id, project_id, user_id, role) VALUES (?, ?, ?, ?)')
    .run(id, req.params.id, user.id, role || 'editor');
  res.json({ ok: true });
});

// ── MODBUS DEVICES ────────────────────────────────────

router.get('/projects/:id/devices', requireAuth, (req, res) => {
  const devices = db.prepare('SELECT * FROM modbus_devices WHERE project_id = ?').all(req.params.id);
  const result = devices.map(d => ({ ...d, ...modbus.getConnectionStatus(d.id) }));
  res.json(result);
});

router.post('/projects/:id/devices', requireAuth, (req, res) => {
  const { name, host, port, unit_id, protocol } = req.body;
  if (!name || !host) return res.status(400).json({ error: 'Name and host required' });
  const id = uuidv4();
  db.prepare('INSERT INTO modbus_devices (id, project_id, name, host, port, unit_id, protocol) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, req.params.id, name, host, port || 502, unit_id || 1, protocol || 'modbus-tcp');
  const device = db.prepare('SELECT * FROM modbus_devices WHERE id = ?').get(id);
  res.json(device);
});

router.put('/devices/:id', requireAuth, (req, res) => {
  const { name, host, port, unit_id } = req.body;
  db.prepare('UPDATE modbus_devices SET name = ?, host = ?, port = ?, unit_id = ? WHERE id = ?')
    .run(name, host, port, unit_id, req.params.id);
  res.json({ ok: true });
});

router.delete('/devices/:id', requireAuth, (req, res) => {
  modbus.disconnectDevice(req.params.id);
  db.prepare('DELETE FROM modbus_devices WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

router.post('/devices/:id/connect', requireAuth, async (req, res) => {
  const device = db.prepare('SELECT * FROM modbus_devices WHERE id = ?').get(req.params.id);
  if (!device) return res.status(404).json({ error: 'Device not found' });
  try {
    const result = await modbus.connectToDevice(device.id, device.host, device.port, device.unit_id);
    db.prepare('UPDATE modbus_devices SET last_connected = CURRENT_TIMESTAMP WHERE id = ?').run(device.id);
    res.json(result);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

router.post('/devices/:id/disconnect', requireAuth, (req, res) => {
  modbus.disconnectDevice(req.params.id);
  res.json({ ok: true });
});

router.post('/devices/:id/read/coils', requireAuth, async (req, res) => {
  const { address, count } = req.body;
  try {
    const values = await modbus.readCoils(req.params.id, address || 0, count || 8);
    res.json({ values, address, type: 'coils' });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

router.post('/devices/:id/read/inputs', requireAuth, async (req, res) => {
  const { address, count } = req.body;
  try {
    const values = await modbus.readDiscreteInputs(req.params.id, address || 0, count || 8);
    res.json({ values, address, type: 'discrete_inputs' });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

router.post('/devices/:id/read/registers', requireAuth, async (req, res) => {
  const { address, count } = req.body;
  try {
    const values = await modbus.readHoldingRegisters(req.params.id, address || 0, count || 8);
    res.json({ values, address, type: 'holding_registers' });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

router.post('/devices/:id/write/coil', requireAuth, async (req, res) => {
  const { address, value } = req.body;
  try {
    await modbus.writeSingleCoil(req.params.id, address, value);
    res.json({ ok: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

router.post('/devices/:id/write/register', requireAuth, async (req, res) => {
  const { address, value } = req.body;
  try {
    await modbus.writeSingleRegister(req.params.id, address, value);
    res.json({ ok: true });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

router.post('/devices/:id/scan', requireAuth, async (req, res) => {
  const { coilStart, coilCount, regStart, regCount } = req.body;
  try {
    const result = await modbus.scanDevice(req.params.id, coilStart || 0, coilCount || 16, regStart || 0, regCount || 16);
    res.json(result);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;