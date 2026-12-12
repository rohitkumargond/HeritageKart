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

// Moves old inline "data:" images into uploaded_files so product lists load quickly
async function migrateInlineImages() {
  for (const table of ['products', 'banners']) {
    try {
      const [rows] = await pool.query(`SELECT id FROM ${table} WHERE image LIKE 'data:%' AND LENGTH(image) > 255`);
      for (const { id } of rows) {
        const [[row]] = await pool.query(`SELECT image FROM ${table} WHERE id = ?`, [id]);
        const match = /^data:(image\/[\w.+-]+);base64,(.+)$/.exec(row.image);
        if (!match) continue;
        const url = await saveFile({ mimetype: match[1], buffer: Buffer.from(match[2], 'base64') });
        await pool.query(`UPDATE ${table} SET image = ? WHERE id = ?`, [url, id]);
      }
    } catch (error) {
      console.error(`Image migration (${table}):`, error.message);
    }
  }
}

module.exports = { saveFile, serveFile, migrateInlineImages };
