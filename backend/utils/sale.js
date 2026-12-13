// Admin's sitewide discount, applied whenever a price is read
const SALE_PRICE = 'ROUND(p.price * (100 - COALESCE((SELECT percent FROM site_sale WHERE id = 1), 0)) / 100)';
module.exports = { SALE_PRICE };
