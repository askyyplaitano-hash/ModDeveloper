const express = require('express');
const cors = require('cors');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs-extra');
const modBuilder = require('./modBuilder');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, '../public')));

// Store active build jobs in memory
const jobs = {};

// ─── POST /api/build ──────────────────────────────────────────────────────────
// Start a mod build job, returns a job ID
app.post('/api/build', async (req, res) => {
  const config = req.body;

  // Basic validation
  if (!config.modName || !config.modId) {
    return res.status(400).json({ error: 'modName and modId are required' });
  }
  if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(config.modId)) {
    return res.status(400).json({ error: 'modId must be alphanumeric (no spaces)' });
  }

  const jobId = uuidv4();
  jobs[jobId] = { status: 'queued', progress: 0, message: 'Starting...', startedAt: Date.now() };

  // Run build asynchronously
  modBuilder.build(config, jobId, jobs).catch(err => {
    jobs[jobId] = { status: 'error', message: err.message };
  });

  res.json({ jobId });
});

// ─── GET /api/status/:jobId ───────────────────────────────────────────────────
app.get('/api/status/:jobId', (req, res) => {
  const job = jobs[req.params.jobId];
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json(job);
});

// ─── GET /api/download/:jobId ─────────────────────────────────────────────────
app.get('/api/download/:jobId', (req, res) => {
  const job = jobs[req.params.jobId];
  if (!job || job.status !== 'done') {
    return res.status(404).json({ error: 'ZIP not ready' });
  }

  const zipPath = job.zipPath;
  if (!fs.existsSync(zipPath)) {
    return res.status(404).json({ error: 'ZIP file missing' });
  }

  const modName = (job.modName || 'my-mod').replace(/[^a-zA-Z0-9_-]/g, '-');
  res.download(zipPath, `${modName}-mod.zip`, (err) => {
    if (!err) {
      // Cleanup after download
      setTimeout(() => {
        fs.remove(path.dirname(zipPath)).catch(() => {});
        delete jobs[req.params.jobId];
      }, 5000);
    }
  });
});

// ─── Cleanup stale jobs every 10 min ─────────────────────────────────────────
setInterval(() => {
  const now = Date.now();
  Object.entries(jobs).forEach(([id, job]) => {
    if (now - job.startedAt > 15 * 60 * 1000) {
      if (job.zipPath) fs.remove(path.dirname(job.zipPath)).catch(() => {});
      delete jobs[id];
    }
  });
}, 10 * 60 * 1000);

app.listen(PORT, () => {
  console.log(`\n🧱 PenguinMod Creator running on http://localhost:${PORT}\n`);
});
