// ============================================================================
// HeritageKart Enterprise Express Server (backend/server.js)
// Mounts all role-isolated REST API routers and serves static frontend/public.
// ============================================================================

const express = require('express');
const cors = require('cors');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '.env') });

const { testDatabaseConnection } = require('./config/db');
const userRoutes = require('./routes/userRoutes');
const productRoutes = require('./routes/productRoutes');
const cartRoutes = require('./routes/cartRoutes');
const orderRoutes = require('./routes/orderRoutes');
const sellerRoutes = require('./routes/sellerRoutes');
const adminRoutes = require('./routes/adminRoutes');
const supportRoutes = require('./routes/supportRoutes');
const finopsRoutes = require('./routes/finopsRoutes');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(require('compression')()); // smaller, faster responses
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Uploaded images are served from the database
app.get('/api/sold/:id', async (req, res) => {
  try {
    const [[row]] = await require('./config/db').pool.query(
      `SELECT COALESCE(SUM(oi.quantity), 0) AS sold FROM order_items oi INNER JOIN orders o ON o.id = oi.order_id
       WHERE oi.product_id = ? AND o.order_status <> 'Cancelled' AND o.created_at >= NOW() - INTERVAL 14 DAY`,
      [Number(req.params.id) || 0]);
    res.json({ success: true, sold: Number(row.sold) });
  } catch {
    res.json({ success: true, sold: 0 });
  }
});

app.get('/api/banner-auto', async (req, res) => {
  try {
    const [[row]] = await require('./config/db').pool.query('SELECT percent FROM site_sale WHERE id = 2');
    res.json({ success: true, on: Boolean(row && row.percent) });
  } catch {
    res.json({ success: true, on: false });
  }
});

app.get('/api/sale', async (req, res) => {
  try {
    const [[row]] = await require('./config/db').pool.query('SELECT percent FROM site_sale WHERE id = 1');
    res.json({ success: true, percent: row ? row.percent : 0 });
  } catch {
    res.json({ success: true, percent: 0 });
  }
});

app.get('/media/:id', require('./utils/mediaStore').serveFile);

// Static Public Assets & Frontend HTML/CSS/JS
app.use(express.static(path.join(__dirname, '..', 'public')));

// Serve original root images folder
app.use('/images', express.static(path.join(__dirname, '..', 'images'), { maxAge: '1d' }));

app.use(express.static(path.join(__dirname, '..', 'frontend')));

// Role-Isolated REST APIs
app.use('/api/users', userRoutes);
app.use('/api/products', productRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/seller', sellerRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/finops', finopsRoutes);

app.get('/api/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'HeritageKart Enterprise REST API is active!'
  });
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'frontend', 'index.html'));
});

app.use('/api/*', (req, res) => {
  res.status(404).json({ success: false, message: 'API endpoint not found.' });
});

app.listen(PORT, async () => {
  console.log(`\n🪔 HeritageKart Enterprise Server running at http://localhost:${PORT}`);
  await testDatabaseConnection();
  await require('./utils/mediaStore').migrateInlineImages();
  await require('./utils/sale').loadSale();
});
