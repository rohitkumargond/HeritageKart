// ============================================================================
// Unified Real-Time Customer Support & Escrow Refund Controller (supportController.js)
// Connects Buyer & Seller disputes/helpdesk tickets to Customer Support Desk.
// Auto-transitions open -> in_review on first agent reply and executes Escrow
// Refunds with system settlement logs.
// ============================================================================

const { pool } = require('../config/db');
const { logAudit, pushNotification } = require('../utils/auditHelper');

/**
 * POST /api/support/tickets (Buyer or Seller)
 */
async function createTicket(req, res) {
  const connection = await pool.getConnection();
  try {
    const { category, priority, orderId, subject, message } = req.body;
    if (!subject || !message) {
      connection.release();
      return res.status(400).json({ success: false, message: 'Subject and initial message are required.' });
    }

    await connection.beginTransaction();

    const tktNum = `TKT-HK-${Math.floor(1000 + Math.random() * 9000)}`;
    const sourceRole = req.user.role === 'seller' ? 'seller' : 'buyer';

    const [tktRes] = await connection.query(
      `INSERT INTO support_tickets (ticket_number, user_id, source_role, category, priority, order_id, subject, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'open')`,
      [
        tktNum,
        req.user.id,
        sourceRole,
        category || 'general_helpdesk',
        priority || 'medium',
        orderId ? Number(orderId) : null,
        subject.trim()
      ]
    );

    await connection.query(
      `INSERT INTO ticket_messages (ticket_id, sender_id, sender_role, sender_name, message)
       VALUES (?, ?, 'user', ?, ?)`,
      [tktRes.insertId, req.user.id, req.user.name, message.trim()]
    );

    await pushNotification(connection, {
      targetRole: 'support',
      type: 'ticket',
      title: `New ${sourceRole.toUpperCase()} Ticket (${tktNum})`,
      message: subject.trim()
    });

    await connection.commit();
    connection.release();

    return res.status(201).json({
      success: true,
      message: `Support ticket ${tktNum} created!`,
      ticketId: tktRes.insertId,
      ticketNumber: tktNum
    });
  } catch (error) {
    await connection.rollback();
    connection.release();
    return res.status(500).json({ success: false, message: 'Failed to create ticket.' });
  }
}

/**
 * GET /api/support/my-tickets (Buyer or Seller)
 */
async function getMyTickets(req, res) {
  try {
    const [tickets] = await pool.query(
      `SELECT t.*, o.order_code, o.total_amount AS order_total, o.order_status
       FROM support_tickets t
       LEFT JOIN orders o ON t.order_id = o.id
       WHERE t.user_id = ?
       ORDER BY t.updated_at DESC`,
      [req.user.id]
    );

    if (tickets.length === 0) return res.status(200).json({ success: true, tickets: [] });

    const ids = tickets.map((t) => t.id);
    const [messages] = await pool.query(
      'SELECT * FROM ticket_messages WHERE ticket_id IN (?) ORDER BY created_at ASC',
      [ids]
    );

    return res.status(200).json({
      success: true,
      tickets: tickets.map((t) => ({ ...t, messages: messages.filter((m) => m.ticket_id === t.id) }))
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to load tickets.' });
  }
}

/**
 * GET /api/support/queue (Customer Support Specialist or Admin)
 */
async function getSupportQueue(req, res) {
  try {
    const { source_role, status, priority, search } = req.query;
    let sql = `
      SELECT t.*, u.name AS user_name, u.email AS user_email, u.phone AS user_phone,
             o.order_code, o.total_amount AS order_total, o.payment_method, o.payment_id,
             o.order_status, o.escrow_status
      FROM support_tickets t
      INNER JOIN users u ON t.user_id = u.id
      LEFT JOIN orders o ON t.order_id = o.id
      WHERE 1 = 1
    `;
    const params = [];

    if (source_role && source_role !== 'All') {
      sql += ' AND t.source_role = ?';
      params.push(source_role);
    }
    if (status && status !== 'All') {
      sql += ' AND t.status = ?';
      params.push(status);
    }
    if (priority && priority !== 'All') {
      sql += ' AND t.priority = ?';
      params.push(priority);
    }
    if (search && search.trim() !== '') {
      sql += ' AND (t.ticket_number LIKE ? OR t.subject LIKE ? OR u.name LIKE ? OR t.category LIKE ?)';
      const kw = `%${search.trim()}%`;
      params.push(kw, kw, kw, kw);
    }

    sql += " ORDER BY FIELD(t.priority, 'critical', 'high', 'medium', 'low'), t.updated_at DESC";
    const [tickets] = await pool.query(sql, params);

    if (tickets.length === 0) return res.status(200).json({ success: true, tickets: [] });

    const ids = tickets.map((t) => t.id);
    const [messages] = await pool.query(
      'SELECT * FROM ticket_messages WHERE ticket_id IN (?) ORDER BY created_at ASC',
      [ids]
    );

    return res.status(200).json({
      success: true,
      tickets: tickets.map((t) => ({ ...t, messages: messages.filter((m) => m.ticket_id === t.id) }))
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load support queue.' });
  }
}

/**
 * POST /api/support/tickets/:id/reply
 * Bidirectional live messaging; first support reply auto-moves open -> in_review.
 */
async function replyToTicket(req, res) {
  const connection = await pool.getConnection();
  try {
    const ticketId = Number(req.params.id);
    const message = (req.body.message || '').trim();
    if (!message) {
      connection.release();
      return res.status(400).json({ success: false, message: 'Message cannot be empty.' });
    }

    const [tickets] = await connection.query('SELECT * FROM support_tickets WHERE id = ?', [ticketId]);
    if (tickets.length === 0) {
      connection.release();
      return res.status(404).json({ success: false, message: 'Ticket not found.' });
    }

    const ticket = tickets[0];
    // Only ticket owner, support agent, or admin can post
    if (!['support', 'admin'].includes(req.user.role) && ticket.user_id !== req.user.id) {
      connection.release();
      return res.status(403).json({ success: false, message: 'Forbidden.' });
    }

    await connection.beginTransaction();

    const senderRole = req.user.role === 'support' || req.user.role === 'admin' ? 'support_agent' : 'user';
    await connection.query(
      `INSERT INTO ticket_messages (ticket_id, sender_id, sender_role, sender_name, message)
       VALUES (?, ?, ?, ?, ?)`,
      [ticketId, req.user.id, senderRole, req.user.name, message]
    );

    // Auto-transition open -> in_review on first agent response
    if (senderRole === 'support_agent' && ticket.status === 'open') {
      await connection.query("UPDATE support_tickets SET status = 'in_review' WHERE id = ?", [ticketId]);
    } else {
      await connection.query('UPDATE support_tickets SET updated_at = NOW() WHERE id = ?', [ticketId]);
    }

    if (senderRole === 'support_agent') {
      await pushNotification(connection, {
        userId: ticket.user_id,
        type: 'ticket',
        title: `New Reply on ${ticket.ticket_number}`,
        message: message.slice(0, 100)
      });
    }

    await connection.commit();
    connection.release();

    return res.status(201).json({ success: true, message: 'Reply sent.' });
  } catch (error) {
    await connection.rollback();
    connection.release();
    return res.status(500).json({ success: false, message: 'Failed to send reply.' });
  }
}

/**
 * PUT /api/support/tickets/:id/status
 */
async function updateTicketStatus(req, res) {
  try {
    const ticketId = Number(req.params.id);
    const { status } = req.body;
    if (!['open', 'in_review', 'resolved', 'refunded'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid ticket status.' });
    }
    await pool.query('UPDATE support_tickets SET status = ? WHERE id = ?', [status, ticketId]);
    return res.status(200).json({ success: true, message: `Ticket updated to ${status}.` });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to update ticket status.' });
  }
}

/**
 * POST /api/support/tickets/:id/refund
 * Authorizes & disburses full or partial Escrow Refund back to source payment method.
 */
async function issueEscrowRefund(req, res) {
  const connection = await pool.getConnection();
  try {
    const ticketId = Number(req.params.id);
    const amount = Number(req.body.refundAmount);

    if (Number.isNaN(amount) || amount <= 0) {
      connection.release();
      return res.status(400).json({ success: false, message: 'Valid positive refund amount required.' });
    }

    const [tickets] = await connection.query('SELECT * FROM support_tickets WHERE id = ?', [ticketId]);
    if (tickets.length === 0) {
      connection.release();
      return res.status(404).json({ success: false, message: 'Ticket not found.' });
    }
    const ticket = tickets[0];

    await connection.beginTransaction();

    await connection.query(
      "UPDATE support_tickets SET status = 'refunded', refund_amount = ? WHERE id = ?",
      [amount, ticketId]
    );

    if (ticket.order_id) {
      await connection.query("UPDATE orders SET escrow_status = 'refunded' WHERE id = ?", [ticket.order_id]);
    }

    const settlementNote = `ESCROW SETTLEMENT: ₹${amount.toLocaleString('en-IN')} refunded to customer's original payment source by ${req.user.name}.`;
    await connection.query(
      "INSERT INTO ticket_messages (ticket_id, sender_role, sender_name, message) VALUES (?, 'system', 'Escrow Treasury', ?)",
      [ticketId, settlementNote]
    );

    await pushNotification(connection, {
      userId: ticket.user_id,
      type: 'refund',
      title: `Escrow Refund Issued (${ticket.ticket_number})`,
      message: settlementNote
    });

    await logAudit(connection, {
      actorId: req.user.id,
      actorRole: req.user.role,
      action: 'ESCROW_REFUND_DISBURSED',
      entityType: 'support_tickets',
      entityId: ticketId,
      details: settlementNote
    });

    await connection.commit();
    connection.release();

    return res.status(200).json({ success: true, message: settlementNote });
  } catch (error) {
    await connection.rollback();
    connection.release();
    return res.status(500).json({ success: false, message: 'Failed to issue escrow refund.' });
  }
}

module.exports = {
  createTicket,
  getMyTickets,
  getSupportQueue,
  replyToTicket,
  updateTicketStatus,
  issueEscrowRefund
};
