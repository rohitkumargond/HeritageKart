// Keeps uploaded images in TiDB, because Render's local disk is wiped on restart/redeploy
const crypto = require('crypto');
const { pool } = require('../config/db');

async function saveFile(file) {
  const id = crypto.randomBytes(16).toString('hex'); // unguessable, KYC proofs use this too
  await pool.query('INSERT INTO uploaded_files (id, mime, data) VALUES (?, ?, ?)', [id, file.mimetype, file.buffer]);
  return `/media/${id}`;
}

async function serveFile(req, res) {
  try {
    const [[file]] = await pool.query('SELECT mime, data FROM uploaded_files WHERE id = ?', [req.params.id]);
    if (!file) return res.status(404).end();
    res.set({
      'Content-Type': file.mime,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': 'sandbox'
    });
    return res.send(file.data);
  } catch (error) {
    console.error('Serve Image Error:', error);
    return res.status(500).end();
  }
}

module.exports = { saveFile, serveFile };
