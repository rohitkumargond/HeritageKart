// backend/resetPasswords.js
// Run once: node resetPasswords.js
const bcrypt = require('bcryptjs');
const { pool } = require('./config/db');

const ACCOUNTS = [
  { email: 'admin@heritagekart.in',   password: 'Hk@Admin#2026!' },
  { email: 'support@heritagekart.in', password: 'Hk@Support#2026!' },
  { email: 'finops@heritagekart.in',  password: 'Hk@FinOps#2026!' },
  { email: 'aarav@example.com',       password: 'Hk@Aarav#2026!' },
  { email: 'meera@example.com',       password: 'Hk@Meera#2026!' },
  { email: 'kutchcraft@artisan.in',   password: 'Hk@Kutch#2026!' }
];

(async () => {
  try {
    for (const acc of ACCOUNTS) {
      const salt = await bcrypt.genSalt(10);
      const hash = await bcrypt.hash(acc.password, salt);
      const [res] = await pool.query('UPDATE users SET password = ? WHERE email = ?', [hash, acc.email]);
      console.log(`Updated ${acc.email}: ${res.affectedRows} row(s)`);
    }
    console.log('✅ All passwords updated in MySQL successfully.');
    process.exit(0);
  } catch (err) {
    console.error('❌ Password update error:', err.message);
    process.exit(1);
  }
})();