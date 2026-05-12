const express = require('express');
const cors = require('cors');
const path = require('path');

const { router: authRouter } = require('./auth');
const apiRouter = require('./routes');

const app = express();
const PORT = 3000;

// Middleware
app.use(cors());
app.use(express.json());

// Serve frontend static files
app.use(express.static(path.join(__dirname, '../public')));

// API routes
app.use('/api/auth', authRouter);
app.use('/api', apiRouter);

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// Catch-all: serve frontend for any non-API route
app.get('/{*path}', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

app.listen(PORT, () => {
  console.log(`\n✅ PLC Studio server running at http://localhost:${PORT}`);
  console.log(`   Database: server/db/plc_studio.db`);
  console.log(`   Press Ctrl+C to stop\n`);
});