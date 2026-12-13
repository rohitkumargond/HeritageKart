// Admin's sitewide discount. The percent is cached so queries stay plain SQL.
const { pool } = require('../config/db');
let percent = 0;

async function loadSale() {
  try {
    const [[row]] = await pool.query('SELECT percent FROM site_sale WHERE id = 1');
    percent = row ? Number(row.percent) : 0;
  } catch (error) {
    console.error('Load Sale Error:', error.message);
  }
}

// SQL expression for the price a buyer pays
const salePrice = () => (percent ? `ROUND(p.price * ${100 - percent} / 100)` : 'p.price');

module.exports = { salePrice, loadSale };
