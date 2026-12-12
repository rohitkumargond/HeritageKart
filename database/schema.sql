-- ============================================================================
-- HeritageKart Enterprise MySQL Database Schema & Seed Data
-- Covers all 7 Access Roles, Dual-Approval KYC & Field Audits, Escrow & 1% TDS,
-- 30-Day Cooling Withdrawals, Coupons, Gift Cards, Reverse Logistics, Support,
-- Fraud Shield, AML Checks, Announcements, Notifications & Audit Logs.
-- ============================================================================

CREATE DATABASE IF NOT EXISTS heritagekart_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE heritagekart_db;

-- Drop tables in reverse foreign-key dependency order
DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS notifications;
DROP TABLE IF EXISTS announcements;
DROP TABLE IF EXISTS fraud_alerts;
DROP TABLE IF EXISTS withdrawals;
DROP TABLE IF EXISTS return_requests;
DROP TABLE IF EXISTS ticket_messages;
DROP TABLE IF EXISTS support_tickets;
DROP TABLE IF EXISTS reviews;
DROP TABLE IF EXISTS order_items;
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS gift_cards;
DROP TABLE IF EXISTS coupons;
DROP TABLE IF EXISTS wishlists;
DROP TABLE IF EXISTS cart;
DROP TABLE IF EXISTS products;
DROP TABLE IF EXISTS field_audits;
DROP TABLE IF EXISTS sellers;
DROP TABLE IF EXISTS users;

-- ============================================================================
-- 1. USERS (All 6 authenticated roles; Guests are unauthenticated)
-- ============================================================================
CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(120) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  phone VARCHAR(20) NOT NULL,
  address TEXT NOT NULL,
  role ENUM('buyer', 'seller', 'field_officer', 'admin', 'support', 'finops') NOT NULL DEFAULT 'buyer',
  state_of_origin VARCHAR(80) DEFAULT NULL,
  age INT DEFAULT NULL,
  avatar_key VARCHAR(40) NOT NULL DEFAULT 'lotus',
  is_profile_locked TINYINT(1) NOT NULL DEFAULT 0,
  is_phone_verified TINYINT(1) NOT NULL DEFAULT 1,
  is_blocked TINYINT(1) NOT NULL DEFAULT 0,
  theme_pref VARCHAR(20) NOT NULL DEFAULT 'warm',
  language_pref VARCHAR(20) NOT NULL DEFAULT 'en',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================================
-- 2. SELLERS / ARTISAN GUILDS & KYC PROFILES
-- ============================================================================
CREATE TABLE sellers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL UNIQUE,
  store_name VARCHAR(140) NOT NULL,
  artisan_name VARCHAR(120) NOT NULL,
  craft_discipline VARCHAR(120) NOT NULL,
  registered_state VARCHAR(80) NOT NULL,
  pehchan_id VARCHAR(60) DEFAULT NULL,
  gstin VARCHAR(30) DEFAULT NULL,
  gi_auth_code VARCHAR(60) DEFAULT NULL,
  workshop_address TEXT NOT NULL,
  workshop_lat DECIMAL(10, 6) DEFAULT NULL,
  workshop_lng DECIMAL(10, 6) DEFAULT NULL,
  doc_proofs_json TEXT DEFAULT NULL,
  kyc_status ENUM('unverified', 'pending_verification', 'verified', 'rejected', 'revoked') NOT NULL DEFAULT 'unverified',
  license_number VARCHAR(80) DEFAULT NULL,
  verified_at TIMESTAMP NULL DEFAULT NULL,
  gross_revenue DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  tds_deducted DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  withdrawable_balance DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  bank_account_last4 VARCHAR(10) NOT NULL DEFAULT '4821',
  bank_ifsc VARCHAR(20) NOT NULL DEFAULT 'SBIN0001920',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- ============================================================================
-- 3. FIELD VERIFICATION OFFICER AUDITS
-- ============================================================================
CREATE TABLE field_audits (
  id INT AUTO_INCREMENT PRIMARY KEY,
  seller_id INT NOT NULL,
  officer_id INT DEFAULT NULL,
  assigned_state VARCHAR(80) NOT NULL,
  gnss_lat DECIMAL(10, 6) DEFAULT NULL,
  gnss_lng DECIMAL(10, 6) DEFAULT NULL,
  geotag_match TINYINT(1) NOT NULL DEFAULT 0,
  address_match TINYINT(1) NOT NULL DEFAULT 0,
  material_purity_pass TINYINT(1) NOT NULL DEFAULT 0,
  active_loom_count INT NOT NULL DEFAULT 0,
  heritage_years INT NOT NULL DEFAULT 0,
  compliance_score INT NOT NULL DEFAULT 0,
  inspector_notes TEXT DEFAULT NULL,
  digital_signature_hash VARCHAR(128) DEFAULT NULL,
  status ENUM('pending_inspection', 'in_progress', 'audit_completed', 'rejected') NOT NULL DEFAULT 'pending_inspection',
  completed_at TIMESTAMP NULL DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (seller_id) REFERENCES sellers(id) ON DELETE CASCADE,
  FOREIGN KEY (officer_id) REFERENCES users(id) ON DELETE SET NULL
);

-- ============================================================================
-- 4. PRODUCTS CATALOG
-- ============================================================================
CREATE TABLE products (
  id INT AUTO_INCREMENT PRIMARY KEY,
  seller_id INT NOT NULL,
  name VARCHAR(150) NOT NULL,
  description TEXT NOT NULL,
  mrp DECIMAL(10, 2) NOT NULL,
  price DECIMAL(10, 2) NOT NULL,
  stock INT NOT NULL DEFAULT 0,
  image VARCHAR(255) NOT NULL,
  state VARCHAR(80) NOT NULL,
  category VARCHAR(80) NOT NULL,
  artisan_name VARCHAR(120) NOT NULL,
  heritage_story TEXT NOT NULL,
  dispatch_hours INT NOT NULL DEFAULT 24,
  dispatch_minutes INT NOT NULL DEFAULT 0,
  gi_certificate_code VARCHAR(80) NOT NULL,
  is_new_for_seller TINYINT(1) NOT NULL DEFAULT 0,
  is_locked TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (seller_id) REFERENCES sellers(id) ON DELETE CASCADE
);

-- ============================================================================
-- 5. CART & WISHLISTS
-- ============================================================================
CREATE TABLE cart (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  product_id INT NOT NULL,
  quantity INT NOT NULL DEFAULT 1,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  UNIQUE KEY unique_user_product (user_id, product_id)
);

CREATE TABLE wishlists (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  product_id INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  UNIQUE KEY unique_wishlist (user_id, product_id)
);

-- ============================================================================
-- 6. COUPONS & GIFT CARDS
-- ============================================================================
CREATE TABLE coupons (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  description VARCHAR(180) NOT NULL,
  discount_percent INT NOT NULL,
  max_discount DECIMAL(10, 2) NOT NULL,
  min_order_value DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  start_date DATE NOT NULL,
  expiry_date DATE NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE gift_cards (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  owner_user_id INT DEFAULT NULL,
  balance DECIMAL(10, 2) NOT NULL,
  initial_amount DECIMAL(10, 2) NOT NULL,
  message VARCHAR(200) DEFAULT NULL,
  expiry_date DATE NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- ============================================================================
-- 7. ORDERS & ORDER ITEMS
-- ============================================================================
CREATE TABLE orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_code VARCHAR(40) NOT NULL UNIQUE,
  tracking_number VARCHAR(50) NOT NULL,
  user_id INT NOT NULL,
  subtotal DECIMAL(10, 2) NOT NULL,
  discount_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  gift_card_used DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  delivery_fee DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  total_amount DECIMAL(10, 2) NOT NULL,
  coupon_code VARCHAR(40) DEFAULT NULL,
  payment_id VARCHAR(60) NOT NULL,
  payment_method ENUM('Cash on Delivery', 'UPI', 'Card') NOT NULL,
  shipping_address TEXT NOT NULL,
  billing_address TEXT NOT NULL,
  order_status ENUM('Ordered', 'Processed', 'Dispatched', 'Out for Delivery', 'Delivered', 'Cancelled') NOT NULL DEFAULT 'Ordered',
  seller_fulfillment_status ENUM('new', 'processed', 'cancelled') NOT NULL DEFAULT 'new',
  cancellation_reason TEXT DEFAULT NULL,
  escrow_status ENUM('held', 'cleared', 'quarantined', 'refunded', 'blocked') NOT NULL DEFAULT 'held',
  aml_flagged TINYINT(1) NOT NULL DEFAULT 0,
  pan_verified TINYINT(1) NOT NULL DEFAULT 0,
  delivered_at TIMESTAMP NULL DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE order_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  product_id INT NOT NULL,
  seller_id INT NOT NULL,
  product_name VARCHAR(150) NOT NULL,
  quantity INT NOT NULL,
  price DECIMAL(10, 2) NOT NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (seller_id) REFERENCES sellers(id) ON DELETE CASCADE
);

-- ============================================================================
-- 8. CUSTOMER REVIEWS
-- ============================================================================
CREATE TABLE reviews (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  product_id INT NOT NULL,
  rating TINYINT NOT NULL,
  comment TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);

-- ============================================================================
-- 9. SUPPORT TICKETS & REAL-TIME MESSAGES
-- ============================================================================
CREATE TABLE support_tickets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ticket_number VARCHAR(40) NOT NULL UNIQUE,
  user_id INT NOT NULL,
  source_role ENUM('buyer', 'seller') NOT NULL,
  category VARCHAR(60) NOT NULL,
  priority ENUM('low', 'medium', 'high', 'critical') NOT NULL DEFAULT 'medium',
  order_id INT DEFAULT NULL,
  subject VARCHAR(180) NOT NULL,
  status ENUM('open', 'in_review', 'resolved', 'refunded') NOT NULL DEFAULT 'open',
  refund_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL
);

CREATE TABLE ticket_messages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  ticket_id INT NOT NULL,
  sender_id INT DEFAULT NULL,
  sender_role ENUM('user', 'support_agent', 'system', 'officer') NOT NULL,
  sender_name VARCHAR(100) NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE
);

-- ============================================================================
-- 10. REVERSE LOGISTICS & RETURN REQUESTS
-- ============================================================================
CREATE TABLE return_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  product_id INT NOT NULL,
  buyer_id INT NOT NULL,
  seller_id INT NOT NULL,
  reason TEXT NOT NULL,
  refund_amount DECIMAL(10, 2) NOT NULL,
  status ENUM('pending', 'accepted', 'rejected_escalated', 'refunded') NOT NULL DEFAULT 'pending',
  rejection_reason TEXT DEFAULT NULL,
  escalation_ticket_id INT DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (buyer_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (seller_id) REFERENCES sellers(id) ON DELETE CASCADE,
  FOREIGN KEY (escalation_ticket_id) REFERENCES support_tickets(id) ON DELETE SET NULL
);

-- ============================================================================
-- 11. SELLER ESCROW WITHDRAWALS (1% TDS & 30-Day Cooling Compliance)
-- ============================================================================
CREATE TABLE withdrawals (
  id INT AUTO_INCREMENT PRIMARY KEY,
  seller_id INT NOT NULL,
  amount DECIMAL(12, 2) NOT NULL,
  tds_amount DECIMAL(12, 2) NOT NULL,
  net_payout DECIMAL(12, 2) NOT NULL,
  bank_account_label VARCHAR(100) NOT NULL,
  transaction_age_days INT NOT NULL DEFAULT 30,
  status ENUM('requested', 'compliance_cleared', 'bank_transfer_initiated', 'settled', 'blocked') NOT NULL DEFAULT 'requested',
  transit_stage TINYINT NOT NULL DEFAULT 1,
  utr_reference VARCHAR(60) DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (seller_id) REFERENCES sellers(id) ON DELETE CASCADE
);

-- ============================================================================
-- 12. FINOPS FRAUD RISK LEDGER
-- ============================================================================
CREATE TABLE fraud_alerts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  user_id INT NOT NULL,
  risk_score INT NOT NULL,
  severity ENUM('low', 'medium', 'high', 'critical') NOT NULL,
  trigger_reason VARCHAR(120) NOT NULL,
  card_bin VARCHAR(20) DEFAULT NULL,
  ip_address VARCHAR(45) NOT NULL,
  ip_location VARCHAR(120) NOT NULL,
  billing_address TEXT NOT NULL,
  shipping_address TEXT NOT NULL,
  enforcement_status ENUM('flagged', 'cleared', 'blocked', 'refunded') NOT NULL DEFAULT 'flagged',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- ============================================================================
-- 13. GLOBAL ANNOUNCEMENTS, NOTIFICATIONS & AUDIT LOGS
-- ============================================================================
CREATE TABLE announcements (
  id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(140) NOT NULL,
  message TEXT NOT NULL,
  severity ENUM('info', 'promo', 'warning') NOT NULL DEFAULT 'promo',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by INT DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE notifications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT DEFAULT NULL,
  target_role VARCHAR(30) DEFAULT NULL,
  type VARCHAR(40) NOT NULL,
  title VARCHAR(140) NOT NULL,
  message TEXT NOT NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE audit_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  actor_id INT DEFAULT NULL,
  actor_role VARCHAR(30) NOT NULL,
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(50) NOT NULL,
  entity_id VARCHAR(50) DEFAULT NULL,
  details TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================================
-- SEED DATA: USERS (All 6 Authenticated Roles)
-- ============================================================================
-- Demo Credentials:
--   Buyer           : aarav@example.com        / customer123
--   Seller (Bihar)  : sitadevi@artisan.in      / seller123
--   Seller (Raj)    : kripal@artisan.in        / seller123
--   Seller (Pending): kutchcraft@artisan.in    / seller123
--   Field Officer   : officer@heritagekart.in  / officer123
--   Super Admin     : admin@heritagekart.in    / admin123
--   Support Agent   : support@heritagekart.in  / support123
--   FinOps Officer  : finops@heritagekart.in   / finops123
INSERT INTO users (id, name, email, password, phone, address, role, state_of_origin, age, avatar_key, is_profile_locked) VALUES
(1, 'Vikramaditya Rao', 'admin@heritagekart.in', '$2a$10$SY7zhB5v1QBWULaQFb0Q2unt9nPlt8oQgkd1n7MBWJwriF0qABUrO', '9800000001', 'HeritageKart Governance Tower, New Delhi - 110001', 'admin', 'Delhi', 38, 'crown', 1),
(2, 'Aarav Sharma', 'aarav@example.com', '$2a$10$1gLxt7W4hJ0EFjQcKNNmm.9v5nV1L5dSxWuyiUVZhxmW8v.5YxC36', '9811223344', '42 Lotus Enclave, Indiranagar, Bengaluru, Karnataka - 560038', 'buyer', 'Karnataka', 26, 'peacock', 0),
(3, 'Meera Nair', 'meera@example.com', '$2a$10$1gLxt7W4hJ0EFjQcKNNmm.9v5nV1L5dSxWuyiUVZhxmW8v.5YxC36', '9822334455', '18 Banyan Courtyard, Panampilly Nagar, Kochi, Kerala - 682036', 'buyer', 'Kerala', 29, 'lotus', 1),
(4, 'Sita Devi', 'sitadevi@artisan.in', '$2a$10$yTvOIl27WyLIoDMtJG4v7OIdTJxmqfv5gViZfkv.JLu8xYVTW1/JS', '9431001122', 'Jitwarpur Craft Village, Madhubani, Bihar - 847215', 'seller', 'Bihar', 45, 'artisan', 1),
(5, 'Kripal Singh Guild', 'kripal@artisan.in', '$2a$10$yTvOIl27WyLIoDMtJG4v7OIdTJxmqfv5gViZfkv.JLu8xYVTW1/JS', '9414002233', 'Sanganer Blue Pottery Cluster, Jaipur, Rajasthan - 302029', 'seller', 'Rajasthan', 42, 'potter', 1),
(6, 'Ismail Khatri Studio', 'kutchcraft@artisan.in', '$2a$10$yTvOIl27WyLIoDMtJG4v7OIdTJxmqfv5gViZfkv.JLu8xYVTW1/JS', '9825003344', 'Ajrakhpur Craft Cluster, Bhuj, Kutch, Gujarat - 370001', 'seller', 'Gujarat', 40, 'artisan', 1),
(7, 'Inspector Arjun Verma', 'officer@heritagekart.in', '$2a$10$sDFcTbepJz5Nzf5ipaXd/OUYCgsUkvAc466NWndrYk2zn2pnsb0Em', '9910004455', 'Ministry of Textiles Field Wing, Regional Office', 'field_officer', 'Gujarat', 35, 'shield', 1),
(8, 'Ananya Deshmukh', 'support@heritagekart.in', '$2a$10$QHPNcpX6CkmlT8NgLbU4OeqgOOOIq.lfLxXK2onQa5LD3RzUugkfa', '9920005566', 'HeritageKart Customer Resolution Desk, Pune', 'support', 'Maharashtra', 28, 'lotus', 1),
(9, 'Rohan Malhotra', 'finops@heritagekart.in', '$2a$10$X5RzNbmK3QZs6g0RL1lDgeobn0yHth6.MjV6TmDUNibCi0jQhigCi', '9930006677', 'HeritageKart Risk & Escrow Treasury, Mumbai', 'finops', 'Maharashtra', 34, 'shield', 1);

-- ============================================================================
-- SEED DATA: SELLERS & FIELD AUDITS
-- ============================================================================
INSERT INTO sellers (id, user_id, store_name, artisan_name, craft_discipline, registered_state, pehchan_id, gstin, gi_auth_code, workshop_address, workshop_lat, workshop_lng, doc_proofs_json, kyc_status, license_number, verified_at, gross_revenue, tds_deducted, withdrawable_balance, bank_account_last4, bank_ifsc) VALUES
(1, 4, 'Mithila Kala Collective', 'Sita Devi', 'Madhubani & Folk Painting', 'Bihar', 'PEH-BR-2021-8841', '10AABCM4412K1Z5', 'GI-IN-BR-014', 'Jitwarpur Craft Village, Madhubani, Bihar - 847215', 26.353700, 86.071500, '["pehchan_card.pdf","gi_certificate.pdf","workshop_geo.jpg"]', 'verified', 'HK-LIC-BR-2026-001', NOW(), 28450.00, 284.50, 14500.00, '7731', 'SBIN0004112'),
(2, 5, 'Kripal Royal Blue Pottery', 'Kripal Craft Studio', 'Jaipur Blue Pottery & Terracotta', 'Rajasthan', 'PEH-RJ-2020-3319', '08AABCK9120M1Z9', 'GI-IN-RJ-029', 'Sanganer Road, Jaipur, Rajasthan - 302029', 26.828900, 75.792600, '["pehchan_card.pdf","gst_cert.pdf"]', 'verified', 'HK-LIC-RJ-2026-002', NOW(), 34200.00, 342.00, 18900.00, '9044', 'HDFC0001209'),
(3, 6, 'Kutch Ajrakh Heritage Looms', 'Ismail Khatri', 'Ajrakh Block Print & Kutch Crafts', 'Gujarat', 'PEH-GJ-2025-7720', '24AABCI5511R1Z2', 'GI-IN-GJ-052', 'Ajrakhpur Village, Bhuj, Kutch, Gujarat - 370001', 23.218500, 69.784400, '["pehchan_card.pdf","natural_dye_lab.pdf"]', 'pending_verification', NULL, NULL, 0.00, 0.00, 0.00, '3118', 'ICIC0000488');

INSERT INTO field_audits (id, seller_id, officer_id, assigned_state, gnss_lat, gnss_lng, geotag_match, address_match, material_purity_pass, active_loom_count, heritage_years, compliance_score, inspector_notes, digital_signature_hash, status, completed_at) VALUES
(1, 1, 7, 'Bihar', 26.353710, 86.071490, 1, 1, 1, 12, 32, 96, 'Verified mineral pigments, bamboo nib workstations, and original GI registration.', 'SIG-MOI-78A91F2C90B1', 'audit_completed', NOW()),
(2, 2, 7, 'Rajasthan', 26.828890, 75.792620, 1, 1, 1, 8, 28, 94, 'Quartz paste kiln verified; zero clay adulteration; active artisans present.', 'SIG-MOI-44E20B1D88A3', 'audit_completed', NOW()),
(3, 3, 7, 'Gujarat', NULL, NULL, 0, 0, 0, 0, 0, 0, 'Scheduled for physical GNSS & natural indigo dye vat verification in Ajrakhpur.', NULL, 'pending_inspection', NULL);

-- ============================================================================
-- SEED DATA: PRODUCTS CATALOG (12 Products)
-- ============================================================================
INSERT INTO products (id, seller_id, name, description, mrp, price, stock, image, state, category, artisan_name, heritage_story, dispatch_hours, dispatch_minutes, gi_certificate_code, is_new_for_seller, is_locked) VALUES
(1, 1, 'Mithila Madhubani Tree of Life Painting', 'Hand-painted on archival handmade cotton paper using natural mineral pigments and bamboo nibs. Seasoned teak frame included.', 3200.00, 2499.00, 14, '/images/madhubani-painting.svg', 'Bihar', 'Madhubani Paintings', 'Sita Devi & Mithila Kala Collective', 'Originating in Mithila over 2,500 years ago, Madhubani art uses mineral pigments and bamboo twigs to depict nature, harmony, and sacred motifs.', 18, 30, 'GI-BR-MAD-2026-101', 0, 0),
(2, 2, 'Jaipur Royal Blue Pottery Decorative Vase', 'Hand-thrown quartz-stone pottery glazed in cobalt blue and turquoise floral arabesques with luminous glass-like finish.', 2199.00, 1599.00, 20, '/images/blue-pottery.svg', 'Rajasthan', 'Blue Pottery', 'Kripal Craft Studio, Sanganer', 'Unique among Indian potteries because it uses zero clay—artisans knead powdered quartz stone, raw glaze, and fuller earth.', 24, 0, 'GI-RJ-BLU-2026-102', 0, 0),
(3, 2, 'Handwoven Kashmiri Sozni Pashmina Showcase Shawl', 'Curated Rajasthan royal heritage collection heirloom wool shawl with hand-embroidered Sozni paisley borders.', 8500.00, 6499.00, 8, '/images/kashmiri-shawl.svg', 'Jammu & Kashmir', 'Kashmiri Shawls', 'Ghulam Nabi Bhat & Family', 'Crafted from fine Changthangi goat undercoat fleece and embroidered over months by master Sozni needlework families.', 36, 0, 'GI-JK-PAS-2026-103', 0, 0),
(4, 1, 'Katan Silk Banarasi Zari Brocade Saree', 'Pure mulberry Katan silk saree in royal maroon and saffron hues woven with intricate gold-toned Kadwa floral motifs.', 11500.00, 8999.00, 6, '/images/banarasi-saree.svg', 'Uttar Pradesh', 'Banarasi Sarees', 'Haji Abdul Karim Handloom Guild', 'Celebrated since the Mughal era in Varanasi, Banarasi brocades combine Indian floral motifs with Jali patterns across 5,000+ silk warp threads.', 24, 0, 'GI-UP-BAN-2026-104', 0, 0),
(5, 2, 'Channapatna Lacquered Wooden Toy Train Set', 'Set of 5 handcrafted ivory-wood toy pieces painted with non-toxic vegetable dyes and polished with natural lac.', 1250.00, 899.00, 30, '/images/wooden-toys.svg', 'Karnataka', 'Wooden Toys', 'Ramesh Gowda Toy Artisans', 'Known as the Toy Town of India, Channapatna lacquerware uses turmeric, indigo, and natural lac safe for children.', 12, 45, 'GI-KA-CHA-2026-105', 0, 0),
(6, 1, 'Bastar Dhokra Brass Tribal Necklace', 'Lost-wax cast tribal brass choker necklace featuring geometric sun discs and artisan-spun brass bead tassels.', 1699.00, 1299.00, 18, '/images/tribal-jewellery.svg', 'Chhattisgarh', 'Tribal Jewellery', 'Sukma Dhokra Shilp Samiti', 'Dhokra is a 4,000-year-old non-ferrous lost-wax metal casting tradition tracing back to the Indus Valley Mohenjo-daro.', 20, 0, 'GI-CG-DHO-2026-106', 0, 0),
(7, 2, 'Pochampally Ikat Handloom Cotton Dupatta', 'Breathable mercerized cotton dupatta woven with geometric double-ikat resist-dyed yarns in earthy tones.', 1899.00, 1450.00, 22, '/images/handloom-fabric.svg', 'Telangana', 'Handloom Fabrics', 'Padma Reddy Weavers Co-op', 'Yarns are tied and dyed in mathematical patterns prior to weaving, producing signature feathered Ikat geometry.', 16, 0, 'GI-TG-IKA-2026-107', 0, 0),
(8, 2, 'Thanjavur Brass Urli & Lotus Diya Decor', 'Hand-beaten solid brass decorative Urli bowl paired with traditional temple lotus oil lamps in antique patina.', 2899.00, 2199.00, 15, '/images/home-decor.svg', 'Tamil Nadu', 'Home Decor', 'Swamimalai Sthapathi Workshop', 'Rooted in Chola dynasty bronze-working heritage, brass urlis welcome guests with water and floating marigold blossoms.', 24, 0, 'GI-TN-BRA-2026-108', 1, 0),
(9, 2, 'Mysore Sandalwood & Rosewater Festive Gift Box', 'Curated heritage hamper featuring carved sandalwood keepsake, Kannauj rosewater mist, brass diya, and Khadi cards.', 2299.00, 1799.00, 25, '/images/artisan-gift.svg', 'Karnataka', 'Artisan Gifts', 'Mysore Craft Alliance', 'Brings together four rural artisan clusters in one sustainable eco-packaged festive keepsake box.', 14, 0, 'GI-KA-GFT-2026-109', 0, 0),
(10, 3, 'Kutch Ajrakh Natural-Dyed Cushion Cover Set', 'Set of 2 hand-block printed cushion covers crafted with 16 stages of natural indigo and madder root printing.', 1599.00, 1199.00, 24, '/images/handloom-fabric.svg', 'Gujarat', 'Home Decor', 'Ismail Khatri Ajrakh Studio', 'Practiced by the Khatri community of Kutch using carved teakwood blocks and natural river mineral resists.', 24, 0, 'GI-GJ-AJR-2026-110', 1, 1),
(11, 1, 'Puri Pattachitra Palm-Leaf Scroll Art', 'Intricate mythological scroll painting on cloth-backed palm leaves using conch-shell white and Hingula red pigments.', 2599.00, 1950.00, 11, '/images/madhubani-painting.svg', 'Odisha', 'Madhubani Paintings', 'Raghurajpur Chitrakar Guild', 'Originating in Raghurajpur near Puri in the 12th century using tamarind-seed coated cotton canvases.', 22, 0, 'GI-OD-PAT-2026-111', 1, 0),
(12, 1, 'Assam Muga Golden Silk Stole', 'Naturally shimmering golden Muga silk stole handwoven with traditional Gamusa motifs by Sualkuchi weavers.', 4100.00, 3299.00, 10, '/images/kashmiri-shawl.svg', 'Assam', 'Handloom Fabrics', 'Sualkuchi Tantghar Artisans', 'Found exclusively in Assam, Muga silk is famed for a natural golden sheen that grows brighter with every wash.', 24, 0, 'GI-AS-MUG-2026-112', 0, 0),
(13, 1, 'Bengal Kantha Embroidered Throw', 'Hand-stitched Kantha quilt from rural Bengal using recycled cotton and colorful running-stitch motifs.', 2499.00, 1899.00, 12, '/images/handloom-fabric.svg', 'West Bengal', 'Handloom Fabrics', 'Shantiniketan Kantha Co-op', 'Kantha embroidery layers old sarees into warm throws, each telling a village story.', 20, 0, 'GI-WB-KAN-2026-113', 1, 0),
(14, 2, 'Punjabi Phulkari Dupatta', 'Vibrant Phulkari floral embroidery on hand-spun cotton, stitched with silk floss in geometric garden patterns.', 1799.00, 1399.00, 18, '/images/handloom-fabric.svg', 'Punjab', 'Handloom Fabrics', 'Amritsar Phulkari Kendra', 'Phulkari (flower work) is the pride of Punjab, worn at weddings and festivals.', 16, 0, 'GI-PB-PHU-2026-114', 1, 0),
(15, 1, 'Kerala Coir & Coconut Shell Decor', 'Eco-friendly coir mats and carved coconut shell crafts from the backwaters of Alleppey.', 1299.00, 949.00, 20, '/images/home-decor.svg', 'Kerala', 'Home Decor', 'Alleppey Coir Collective', 'Coir fibre from coconut husks is twisted into durable, biodegradable home décor.', 18, 0, 'GI-KL-COI-2026-115', 1, 0),
(16, 2, 'Maharashtra Warli Tribal Painting', 'Ancient Warli tribal art from Maharashtra using white rice paste on mud-brown backgrounds.', 1999.00, 1549.00, 14, '/images/madhubani-painting.svg', 'Maharashtra', 'Madhubani Paintings', 'Dahanu Warli Artisans', 'Warli paintings depict daily life, harvest, and nature in simple geometric forms.', 22, 0, 'GI-MH-WAR-2026-116', 1, 0),
(17, 1, 'Andhra Kalamkari Cotton Saree', 'Hand-painted Kalamkari saree using natural dyes and tamarind twig pens from Srikalahasti.', 5499.00, 4299.00, 8, '/images/banarasi-saree.svg', 'Andhra Pradesh', 'Banarasi Sarees', 'Srikalahasti Kalamkari Guild', 'Kalamkari uses freehand drawing with natural dyes, a 3000-year-old storytelling craft.', 28, 0, 'GI-AP-KAL-2026-117', 1, 0);

-- ============================================================================
-- SEED DATA: COUPONS & GIFT CARDS
-- ============================================================================
INSERT INTO coupons (code, description, discount_percent, max_discount, min_order_value, start_date, expiry_date, is_active) VALUES
('UTSAV15', '15% off up to ₹600 on orders ₹1,500+', 15, 600.00, 1500.00, '2026-01-01', '2027-12-31', 1),
('HERITAGE10', '10% off up to ₹400 on orders ₹999+', 10, 400.00, 999.00, '2026-01-01', '2027-12-31', 1);

INSERT INTO gift_cards (code, owner_user_id, balance, initial_amount, message, expiry_date, is_active) VALUES
('HKGIFT500', 2, 500.00, 500.00, 'Festive HeritageKart Gift Card for Aarav', '2027-12-31', 1),
('DIWALI1000', NULL, 1000.00, 1000.00, 'Shareable Celebration Voucher ₹1,000', '2027-12-31', 1);

-- ============================================================================
-- SEED DATA: ORDERS (Delivered, Dispatched, and High-Value AML/Fraud Demo)
-- ============================================================================
INSERT INTO orders (id, order_code, tracking_number, user_id, subtotal, discount_amount, gift_card_used, delivery_fee, total_amount, coupon_code, payment_id, payment_method, shipping_address, billing_address, order_status, seller_fulfillment_status, escrow_status, aml_flagged, pan_verified, delivered_at, created_at) VALUES
(1, 'HK-2026-1001', 'TRK-IND-882910', 2, 2499.00, 374.85, 0.00, 0.00, 2124.15, 'UTSAV15', 'PAY-UPI-994812', 'UPI', '42 Lotus Enclave, Indiranagar, Bengaluru, Karnataka - 560038', '42 Lotus Enclave, Indiranagar, Bengaluru, Karnataka - 560038', 'Delivered', 'processed', 'cleared', 0, 0, DATE_SUB(NOW(), INTERVAL 35 DAY), DATE_SUB(NOW(), INTERVAL 38 DAY)),
(2, 'HK-2026-1002', 'TRK-IND-882944', 2, 1599.00, 0.00, 0.00, 150.00, 1749.00, NULL, 'PAY-COD-102938', 'Cash on Delivery', '42 Lotus Enclave, Indiranagar, Bengaluru, Karnataka - 560038', '42 Lotus Enclave, Indiranagar, Bengaluru, Karnataka - 560038', 'Dispatched', 'processed', 'held', 0, 0, NULL, DATE_SUB(NOW(), INTERVAL 2 DAY)),
(3, 'HK-2026-1003', 'TRK-IND-882999', 3, 22497.00, 0.00, 0.00, 0.00, 22497.00, NULL, 'PAY-CRD-554120', 'Card', '88 Park Street, Kolkata, West Bengal - 700016', '18 Banyan Courtyard, Kochi, Kerala - 682036', 'Ordered', 'new', 'quarantined', 1, 0, NULL, NOW());

INSERT INTO order_items (order_id, product_id, seller_id, product_name, quantity, price) VALUES
(1, 1, 1, 'Mithila Madhubani Tree of Life Painting', 1, 2499.00),
(2, 2, 2, 'Jaipur Royal Blue Pottery Decorative Vase', 1, 1599.00),
(3, 4, 1, 'Katan Silk Banarasi Zari Brocade Saree', 2, 8999.00),
(3, 1, 1, 'Mithila Madhubani Tree of Life Painting', 1, 2499.00);

-- ============================================================================
-- SEED DATA: REVIEWS, SUPPORT, RETURNS, WITHDRAWALS, FRAUD, ANNOUNCEMENTS
-- ============================================================================
INSERT INTO reviews (user_id, product_id, rating, comment) VALUES
(2, 1, 5, 'The natural mineral pigment colors on this Madhubani Tree of Life are breathtaking!'),
(3, 1, 5, 'Authentic Mithila artwork with crisp Kachni line detailing and zero plastic packaging.'),
(2, 2, 5, 'Vibrant Jaipur cobalt blue glaze! Truly feels like royal Rajasthan in our living room.'),
(3, 4, 5, 'Wore this Banarasi saree for a wedding—everyone praised the pure zari brocade weave.'),
(2, 5, 4, 'Safe, smooth, and cheerful vegetable-dyed wooden toys.');

INSERT INTO support_tickets (id, ticket_number, user_id, source_role, category, priority, order_id, subject, status, refund_amount) VALUES
(1, 'TKT-HK-4001', 2, 'buyer', 'delivery_inquiry', 'medium', 2, 'Requesting courier call alert before Jaipur vase delivery', 'open', 0.00),
(2, 'TKT-HK-4002', 4, 'seller', 'payout_inquiry', 'low', 1, 'Confirming Form 16A TDS schedule for settled Mithila order', 'in_review', 0.00);

INSERT INTO ticket_messages (ticket_id, sender_id, sender_role, sender_name, message) VALUES
(1, 2, 'user', 'Aarav Sharma', 'Hello Support, please ask the courier to call 15 minutes before reaching Indiranagar.'),
(2, 4, 'user', 'Sita Devi', 'Namaste, checking when Form 16A for the 1% TDS deduction will be downloadable.'),
(2, 8, 'support_agent', 'Ananya Deshmukh', 'We have forwarded your TDS certificate request to FinOps; it will reflect under Ledger shortly.');

INSERT INTO return_requests (id, order_id, product_id, buyer_id, seller_id, reason, refund_amount, status) VALUES
(1, 1, 1, 2, 1, 'Minor corner scuff on wooden outer frame during transit; requesting partial frame credit or pickup.', 2499.00, 'pending');

INSERT INTO withdrawals (id, seller_id, amount, tds_amount, net_payout, bank_account_label, transaction_age_days, status, transit_stage, utr_reference) VALUES
(1, 1, 5000.00, 50.00, 4950.00, 'SBI ••••7731 (SBIN0004112)', 35, 'compliance_cleared', 2, NULL),
(2, 2, 8000.00, 80.00, 7920.00, 'HDFC ••••9044 (HDFC0001209)', 42, 'settled', 4, 'UTR2026040199821');

INSERT INTO fraud_alerts (id, order_id, user_id, risk_score, severity, trigger_reason, card_bin, ip_address, ip_location, billing_address, shipping_address, enforcement_status) VALUES
(1, 3, 3, 84, 'high', 'address_name_mismatch & high_value_aml_order', '453201 (Visa Gold)', '103.48.196.22', 'Kolkata, WB (Billing in Kochi, KL)', '18 Banyan Courtyard, Kochi, Kerala - 682036', '88 Park Street, Kolkata, West Bengal - 700016', 'flagged');

INSERT INTO announcements (title, message, severity, is_active, created_by) VALUES
('🪔 Utsav Craft Fair Live', 'Use coupon UTSAV15 for 15% OFF (up to ₹600) or redeem Gift Card DIWALI1000! Free insured shipping on orders ₹1,999+.', 'promo', 1, 1);

INSERT INTO notifications (user_id, target_role, type, title, message) VALUES
(2, 'buyer', 'order', 'Order #HK-2026-1002 Dispatched', 'Your Jaipur Royal Blue Pottery Vase has left Sanganer craft hub (Tracking: TRK-IND-882944).'),
(NULL, 'field_officer', 'audit', 'Pending Inspection: Gujarat', 'Kutch Ajrakh Heritage Looms awaits physical GNSS & dye vat inspection.'),
(NULL, 'finops', 'risk', 'High-Value AML Alert (#HK-2026-1003)', 'Order ₹22,497 flagged with Risk Score 84/100 and billing/shipping mismatch.');

INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, details) VALUES
(7, 'field_officer', 'AUDIT_COMPLETED', 'field_audits', '1', 'Mithila Kala Collective passed physical inspection (Score: 96/100)'),
(1, 'admin', 'KYC_APPROVED', 'sellers', '1', 'Issued Official License HK-LIC-BR-2026-001 after dual-approval check'),
(9, 'finops', 'AML_QUARANTINE', 'orders', '3', 'Quarantined order #HK-2026-1003 (> ₹20,000 threshold + shipping mismatch)');
