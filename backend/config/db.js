// ============================================================================
// Database Configuration File (backend/config/db.js)
// Purpose: Creates and exports a MySQL connection pool using mysql2/promise
// so all controllers can run clean async/await SQL queries.
// ============================================================================

// Load environment variables from the .env file into process.env
const dotenv = require('dotenv');
const path = require('path');

// Resolve the .env path relative to the backend folder
dotenv.config({ path: path.join(__dirname, '..', '.env') });

// Import the promise-based version of mysql2 for async/await support
const mysql = require('mysql2/promise');

// Create a reusable connection pool instead of a single connection.
// A pool automatically manages multiple simultaneous requests and reconnects.
const pool = mysql.createPool({
  // Database server address (usually 'localhost' for local development)
  host: process.env.DB_HOST || 'localhost',

  // MySQL username (commonly 'root' on local setups)
  user: process.env.DB_USER || 'root',

  // MySQL password from .env (empty string if no password is set locally)
  password: process.env.DB_PASSWORD || '',

  // Target database name created by schema.sql
  database: process.env.DB_NAME || 'heritagekart_db',

  // Default MySQL port is 3306
  port: Number(process.env.DB_PORT) || 3306,

  // Queue incoming requests when all connections are temporarily busy
  waitForConnections: true,

  // Maximum number of open connections kept in the pool at once
  connectionLimit: 10,

  // Maximum queued requests (0 = unlimited queue)
  queueLimit: 0,

  // MySQL 8+ uses caching_sha2_password by default. Allow the driver to
  // retrieve the server's RSA public key so local password auth works without TLS.
  allowPublicKeyRetrieval: true

  // Load environment variables from the .env file into process.env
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
// A pool automatically manages multiple simultaneous requests and reconnects.
const pool = mysql.createPool({
  // Database server address (usually 'localhost' for local development)
  host: process.env.DB_HOST || 'localhost',

  // MySQL username (commonly 'root' on local setups)
  user: process.env.DB_USER || 'root',

  // MySQL password from .env (empty string if no password is set locally)
  password: process.env.DB_PASSWORD || '',

  // Target database name created by schema.sql
  database: process.env.DB_NAME || 'heritagekart_db',

  // Default MySQL port is 3306
  port: Number(process.env.DB_PORT) || 3306,

  // Queue incoming requests when all connections are temporarily busy
  waitForConnections: true,

  // Maximum number of open connections kept in the pool at once
  connectionLimit: 10,

  // Maximum queued requests (0 = unlimited queue)
  queueLimit: 0,

  // MySQL 8+ uses caching_sha2_password by default. Allow the driver to
  // retrieve the server's RSA public key so local password auth works without TLS.
  allowPublicKeyRetrieval: true,

  // Cloud MySQL / TiDB Serverless requires TLS encryption
  ...(useSsl
    ? {
        ssl: {
          minVersion: 'TLSv1.2',
          rejectUnauthorized: true,
        },
      }
    : {}),
});

});

// Helper function to verify the MySQL connection when the server starts
async function testDatabaseConnection() {
  try {
    // Ask the pool for one temporary connection
    const connection = await pool.getConnection();
    console.log('✅ Connected to MySQL database:', process.env.DB_NAME || 'heritagekart_db');

    // Auto-create the banners table and add any newer columns so the
    // home-page promo banner editor works without a manual DB migration.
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
    // Older installs may already have this table with fewer columns.
    // Check each column first (works on MySQL 5.7 and 8.x).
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
    // Seed a few starter banners only when the table is empty.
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
    // Admin-managed states: used by registration, Browse by State & filters.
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

    // Always release the connection back to the pool when done
    connection.release();
  } catch (error) {
    // Log a clear message so beginners know how to fix connection issues
    console.error('❌ MySQL connection failed:', error.message);
    console.error('👉 Check backend/.env settings and ensure MySQL is running with heritagekart_db imported.');
  }
}

// Export both the pool (for SQL queries) and the connection tester
module.exports = {
  pool,
  testDatabaseConnection
};
