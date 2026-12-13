// ============================================================================
// Database Configuration File (backend/config/db.js)
// Purpose: Creates and exports a MySQL connection pool using mysql2/promise
// so all controllers can run clean async/await SQL queries.
// ============================================================================

const dotenv = require('dotenv');
const path = require('path');

// Resolve the .env path relative to the backend folder
dotenv.config({ path: path.join(__dirname, '..', '.env') });

// Import the promise-based version of mysql2 for async/await support
const mysql = require('mysql2/promise');

// Enable TLS for TiDB Cloud / cloud MySQL when DB_SSL=true or host is tidbcloud.com
const useSsl =
  process.env.DB_SSL === 'true' ||
  (process.env.DB_HOST && process.env.DB_HOST.includes('tidbcloud.com'));

// Create a reusable connection pool instead of a single connection.
const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'heritagekart_db',
  port: Number(process.env.DB_PORT) || 3306,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  allowPublicKeyRetrieval: true,
  ...(useSsl
    ? {
        ssl: {
          minVersion: 'TLSv1.2',
          rejectUnauthorized: true,
        },
      }
    : {}),
});

// Helper function to verify the MySQL connection when the server starts
async function testDatabaseConnection() {
  try {
    const connection = await pool.getConnection();
    console.log('✅ Connected to MySQL database:', process.env.DB_NAME || 'heritagekart_db');

    await connection.query(`
      CREATE TABLE IF NOT EXISTS banners (
        id INT AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(180) NOT NULL,
        subtitle VARCHAR(255) DEFAULT '',
        image VARCHAR(255) DEFAULT '/images/home-decor.svg',
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const [bannerCols] = await connection.query('SHOW COLUMNS FROM banners');
    const colNames = bannerCols.map((c) => c.Field);
    const addCol = async (name, ddl) => {
      if (!colNames.includes(name)) {
        await connection.query(`ALTER TABLE banners ADD COLUMN ${ddl}`);
      }
    };
    await addCol('badge', "badge VARCHAR(80) DEFAULT ''");
    await addCol('price_text', "price_text VARCHAR(80) DEFAULT ''");
    await addCol('link', "link VARCHAR(255) DEFAULT 'products.html'");
    await addCol('theme', "theme VARCHAR(40) DEFAULT 'maroon'");
    await addCol('sort_order', 'sort_order INT DEFAULT 0');

    const [rows] = await connection.query('SELECT COUNT(*) AS c FROM banners');
    if (Number(rows[0].c) === 0) {
      await connection.query(
        `INSERT INTO banners (badge, title, subtitle, price_text, image, link, theme, is_active, sort_order) VALUES
         ('✦ CURATED FOR YOU', 'Jaipur Blue Pottery', 'Hand-glazed cobalt artistry from the pink city', 'From ₹1,599', '/images/blue-pottery.svg', 'products.html?category=Blue%20Pottery', 'maroon', 1, 1),
         ('✦ HERITAGE DROP', 'Madhubani Masterpieces', 'Hand-painted folk tales on archival paper', 'From ₹2,499', '/images/madhubani-painting.svg', 'products.html?category=Madhubani%20Paintings', 'green', 1, 2),
         ('✦ NEW ARRIVAL', 'Thanjavur Brass Urli', 'Temple-cast decor for your festive home', 'From ₹2,199', '/images/home-decor.svg', 'products.html?category=Home%20Decor', 'saffron', 1, 3),
         ('✦ ARTISAN PICK', 'Kashmiri Sozni Shawls', 'Month-long hand embroidery in pure Pashmina', 'From ₹6,499', '/images/kashmiri-shawl.svg', 'products.html?category=Kashmiri%20Shawls', 'plum', 1, 4)`
      );
    }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS states (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100) NOT NULL UNIQUE,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const [stateRows] = await connection.query('SELECT COUNT(*) AS c FROM states');
    if (Number(stateRows[0].c) === 0) {
      await connection.query(
        `INSERT INTO states (name) VALUES
         ('Andhra Pradesh'),('Arunachal Pradesh'),('Assam'),('Bihar'),('Chhattisgarh'),
         ('Goa'),('Gujarat'),('Haryana'),('Himachal Pradesh'),('Jharkhand'),
         ('Karnataka'),('Kerala'),('Madhya Pradesh'),('Maharashtra'),('Manipur'),
         ('Meghalaya'),('Mizoram'),('Nagaland'),('Odisha'),('Punjab'),
         ('Rajasthan'),('Sikkim'),('Tamil Nadu'),('Telangana'),('Tripura'),
         ('Uttar Pradesh'),('Uttarakhand'),('West Bengal'),
         ('Andaman & Nicobar Islands'),('Chandigarh'),('Dadra & Nagar Haveli and Daman & Diu'),
         ('Delhi'),('Jammu & Kashmir'),('Ladakh'),('Lakshadweep'),('Puducherry')`
      );
    }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS payment_transactions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        amount DECIMAL(10,2) NOT NULL,
        method VARCHAR(20) NOT NULL,
        status VARCHAR(10) NOT NULL,
        reference VARCHAR(60) DEFAULT '',
        reason VARCHAR(255) DEFAULT '',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS uploaded_files (
        id CHAR(32) PRIMARY KEY,
        mime VARCHAR(60) NOT NULL,
        data LONGBLOB NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await connection.query('CREATE TABLE IF NOT EXISTS site_sale (id INT PRIMARY KEY, percent INT NOT NULL DEFAULT 0)');

    connection.release();
  } catch (error) {
    console.error('❌ MySQL connection failed:', error.message);
    console.error('👉 Check backend/.env settings and ensure MySQL is running with heritagekart_db imported.');
  }
}

module.exports = {
  pool,
  testDatabaseConnection
};