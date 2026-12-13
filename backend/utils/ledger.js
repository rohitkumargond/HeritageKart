// Takes a cancelled order's money back out of each seller's balance
async function reverseSellerEarnings(db, orderId) {
  const [items] = await db.query('SELECT seller_id, quantity, price FROM order_items WHERE order_id = ?', [orderId]);
  for (const item of items) {
    const total = Number(item.price) * Number(item.quantity);
    const tds = Number((total * 0.01).toFixed(2));
    await db.query(
      `UPDATE sellers SET gross_revenue = gross_revenue - ?, tds_deducted = tds_deducted - ?,
       withdrawable_balance = withdrawable_balance - ? WHERE id = ?`,
      [total, tds, Number((total - tds).toFixed(2)), item.seller_id]
    );
  }
}
module.exports = { reverseSellerEarnings };
