// ============================================================================
// Enterprise Auth & Hardened Profile Controller (authController.js)
// Supports unified multi-role login (Buyer, Seller, Field Officer, Admin,
// Support, FinOps), registration (Buyer or Seller), Identity Lock, Preset
// Avatar Guard, and 4-digit OTP-gated phone number updates.
// ============================================================================

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool } = require('../config/db');
const { logAudit } = require('../utils/auditHelper');

const JWT_SECRET = process.env.JWT_SECRET || 'heritagekart_super_secret_key_2026';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';

// Curated preset avatars (arbitrary external URLs are rejected for security)
const ALLOWED_AVATARS = ['lotus', 'peacock', 'artisan', 'potter', 'crown', 'shield', 'diya'];

// In-memory 4-digit OTP store for phone change verification (keyed by userId)
const pendingPhoneOtps = new Map();

// Maps each role to its dedicated portal page loaded after login
const ROLE_PORTALS = {
  buyer: 'dashboard.html',
  seller: 'seller.html',
  field_officer: 'field-officer.html',
  admin: 'admin.html',
  support: 'support.html',
  finops: 'finops.html'
};

function generateToken(user) {
  return jwt.sign(
    { id: user.id, name: user.name, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
}

/**
 * POST /api/users/register
 * Allows registering as either a 'buyer' (default) or a 'seller' artisan.
 */
async function registerUser(req, res) {
  const connection = await pool.getConnection();
  try {
    const {
      name,
      email,
      password,
      phone,
      address,
      accountType = 'buyer',
      storeName,
      craftDiscipline,
      registeredState
    } = req.body;

    if (!name || !email || !password || !phone || !address) {
      connection.release();
      return res.status(400).json({
        success: false,
        message: 'All fields (name, email, password, phone, address) are required.'
      });
    }

    if (password.length < 6) {
      connection.release();
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters long.'
      });
    }

    // Only buyer or seller self-registration is permitted publicly
    const role = accountType === 'seller' ? 'seller' : 'buyer';
    if (role === 'seller' && (!storeName || !craftDiscipline || !registeredState)) {
      connection.release();
      return res.status(400).json({
        success: false,
        message: 'Sellers must provide Store Name, Craft Discipline, and Registered State of Origin.'
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const [existing] = await connection.query('SELECT id FROM users WHERE email = ?', [normalizedEmail]);
    if (existing.length > 0) {
      connection.release();
      return res.status(409).json({
        success: false,
        message: 'An account with this email already exists. Please sign in.'
      });
    }

    await connection.beginTransaction();

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);
    const avatarKey = role === 'seller' ? 'artisan' : 'lotus';

    const [userRes] = await connection.query(
      `INSERT INTO users (name, email, password, phone, address, role, state_of_origin, avatar_key)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        name.trim(),
        normalizedEmail,
        hashedPassword,
        phone.trim(),
        address.trim(),
        role,
        registeredState ? registeredState.trim() : null,
        avatarKey
      ]
    );

    const newUserId = userRes.insertId;

    // If registering as a Seller/Artisan, initialize their unverified seller profile
    if (role === 'seller') {
      await connection.query(
        `INSERT INTO sellers (user_id, store_name, artisan_name, craft_discipline, registered_state, workshop_address, kyc_status)
         VALUES (?, ?, ?, ?, ?, ?, 'unverified')`,
        [
          newUserId,
          storeName.trim(),
          name.trim(),
          craftDiscipline.trim(),
          registeredState.trim(),
          address.trim()
        ]
      );
    }

    await logAudit(connection, {
      actorId: newUserId,
      actorRole: role,
      action: 'USER_REGISTERED',
      entityType: 'users',
      entityId: newUserId,
      details: `New ${role} account registered (${normalizedEmail})`
    });

    await connection.commit();
    connection.release();

    const userObj = {
      id: newUserId,
      name: name.trim(),
      email: normalizedEmail,
      phone: phone.trim(),
      address: address.trim(),
      role,
      state_of_origin: registeredState ? registeredState.trim() : null,
      avatar_key: avatarKey,
      is_profile_locked: 0
    };

    const token = generateToken(userObj);
    return res.status(201).json({
      success: true,
      message: role === 'seller'
        ? 'Artisan account created! Complete KYC inside your Seller Portal.'
        : 'Registration successful! Welcome to HeritageKart.',
      token,
      user: userObj,
      redirectPortal: ROLE_PORTALS[role]
    });
  } catch (error) {
    await connection.rollback();
    connection.release();
    console.error('Register Error:', error);
    return res.status(500).json({ success: false, message: 'Server error during registration.' });
  }
}

/**
 * POST /api/users/login
 * Unified login for all 6 authenticated roles; returns user + target role portal.
 */
async function loginUser(req, res) {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required.' });
    }

    const [rows] = await pool.query(
      `SELECT id, name, email, password, phone, address, role, state_of_origin, age,
              avatar_key, is_profile_locked, is_phone_verified, is_blocked, theme_pref, language_pref
       FROM users WHERE email = ?`,
      [email.trim().toLowerCase()]
    );

    if (rows.length === 0) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    const record = rows[0];
    if (record.is_blocked) {
      return res.status(403).json({
        success: false,
        message: 'Account frozen by FinOps Security. Please contact Customer Support.'
      });
    }

    const valid = await bcrypt.compare(password, record.password);
    if (!valid) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    const user = {
      id: record.id,
      name: record.name,
      email: record.email,
      phone: record.phone,
      address: record.address,
      role: record.role,
      state_of_origin: record.state_of_origin,
      age: record.age,
      avatar_key: record.avatar_key,
      is_profile_locked: record.is_profile_locked,
      is_phone_verified: record.is_phone_verified,
      theme_pref: record.theme_pref,
      language_pref: record.language_pref
    };

    const token = generateToken(user);

    await logAudit(pool, {
      actorId: user.id,
      actorRole: user.role,
      action: 'USER_LOGIN',
      entityType: 'users',
      entityId: user.id,
      details: `${user.role} signed in via unified portal`
    });

    return res.status(200).json({
      success: true,
      message: `Signed in as ${user.role.replace('_', ' ')}!`,
      token,
      user,
      redirectPortal: ROLE_PORTALS[user.role] || 'index.html'
    });
  } catch (error) {
    console.error('Login Error:', error);
    return res.status(500).json({ success: false, message: 'Server error during login.' });
  }
}

/**
 * GET /api/users/profile
 */
async function getUserProfile(req, res) {
  try {
    const [rows] = await pool.query(
      `SELECT id, name, email, phone, address, role, state_of_origin, age,
              avatar_key, is_profile_locked, is_phone_verified, theme_pref, language_pref
       FROM users WHERE id = ?`,
      [req.user.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Profile not found.' });
    }
    return res.status(200).json({
      success: true,
      user: rows[0],
      allowedAvatars: ALLOWED_AVATARS
    });
  } catch (error) {
    console.error('Get Profile Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load profile.' });
  }
}

/**
 * PUT /api/users/profile
 * Enforces Hardened Profile Rules:
 * - Name & Age can be set once (when is_profile_locked === 0) and then permanently locked.
 * - Avatar must belong to curated ALLOWED_AVATARS presets.
 * - Phone cannot be overwritten directly here (requires OTP challenge).
 */
async function updateUserProfile(req, res) {
  try {
    const { name, age, address, avatar_key, theme_pref, language_pref } = req.body;

    const [rows] = await pool.query(
      'SELECT name, age, address, avatar_key, is_profile_locked, theme_pref, language_pref FROM users WHERE id = ?',
      [req.user.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }
    const current = rows[0];

    // Avatar Guard: only curated preset keys allowed
    const nextAvatar = avatar_key || current.avatar_key;
    if (!ALLOWED_AVATARS.includes(nextAvatar)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid avatar selection. External avatar URLs are blocked for security.'
      });
    }

    let nextName = current.name;
    let nextAge = current.age;
    let nextLocked = current.is_profile_locked;

    // Identity Lock Enforcement
    if (!current.is_profile_locked) {
      if (name && name.trim().length >= 2) nextName = name.trim();
      if (age !== undefined && age !== '' && Number(age) >= 13 && Number(age) <= 120) {
        nextAge = Number(age);
      }
      // Lock identity permanently once both name and age are confirmed
      if (nextName && nextAge) {
        nextLocked = 1;
      }
    } else {
      // Reject attempted tampering with locked identity fields
      if ((name && name.trim() !== current.name) || (age !== undefined && age !== '' && Number(age) !== Number(current.age))) {
        return res.status(403).json({
          success: false,
          message: 'Identity Lock Active: Full Name and Age are permanently read-only once verified.'
        });
      }
    }

    const nextAddress = address && address.trim().length >= 5 ? address.trim() : current.address;
    const nextTheme = ['warm', 'contrast'].includes(theme_pref) ? theme_pref : current.theme_pref;
    const nextLang = ['en', 'hi'].includes(language_pref) ? language_pref : current.language_pref;

    await pool.query(
      `UPDATE users SET name = ?, age = ?, address = ?, avatar_key = ?, is_profile_locked = ?, theme_pref = ?, language_pref = ?
       WHERE id = ?`,
      [nextName, nextAge, nextAddress, nextAvatar, nextLocked, nextTheme, nextLang, req.user.id]
    );

    const [updated] = await pool.query(
      `SELECT id, name, email, phone, address, role, state_of_origin, age,
              avatar_key, is_profile_locked, is_phone_verified, theme_pref, language_pref
       FROM users WHERE id = ?`,
      [req.user.id]
    );

    return res.status(200).json({
      success: true,
      message: nextLocked && !current.is_profile_locked
        ? 'Profile updated and Identity Lock activated!'
        : 'Profile settings saved.',
      user: updated[0]
    });
  } catch (error) {
    console.error('Update Profile Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update profile.' });
  }
}

/**
 * POST /api/users/phone/request-otp
 * Generates a 4-digit OTP challenge before changing a registered phone number.
 */
async function requestPhoneOtp(req, res) {
  const { newPhone } = req.body;
  if (!newPhone || !/^\d{10}$/.test(newPhone.trim())) {
    return res.status(400).json({
      success: false,
      message: 'Please enter a valid 10-digit Indian mobile number.'
    });
  }

  const otp = String(Math.floor(1000 + Math.random() * 9000));
  pendingPhoneOtps.set(req.user.id, {
    phone: newPhone.trim(),
    otp,
    expiresAt: Date.now() + 5 * 60 * 1000
  });

  // In this academic demo, return the OTP cleanly so the user can enter & test the flow
  return res.status(200).json({
    success: true,
    message: `4-digit verification OTP sent to ${newPhone.trim()}. (Demo OTP: ${otp})`,
    demoOtp: otp
  });
}

/**
 * POST /api/users/phone/verify-otp
 * Commits the new phone number only if the 4-digit OTP matches.
 */
async function verifyPhoneOtp(req, res) {
  try {
    const { otp } = req.body;
    const record = pendingPhoneOtps.get(req.user.id);

    if (!record || Date.now() > record.expiresAt) {
      return res.status(400).json({
        success: false,
        message: 'OTP expired or not requested. Please request a new 4-digit OTP.'
      });
    }

    if (String(otp).trim() !== record.otp) {
      return res.status(400).json({
        success: false,
        message: 'Incorrect 4-digit OTP. Phone number was NOT changed.'
      });
    }

    await pool.query(
      'UPDATE users SET phone = ?, is_phone_verified = 1 WHERE id = ?',
      [record.phone, req.user.id]
    );
    pendingPhoneOtps.delete(req.user.id);

    return res.status(200).json({
      success: true,
      message: `Phone number verified and updated to ${record.phone}.`,
      phone: record.phone
    });
  } catch (error) {
    console.error('Verify Phone OTP Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to verify OTP.' });
  }
}

/**
 * GET /api/users/notifications
 * Returns personal + role-targeted notifications for the logged-in user.
 */
async function getNotifications(req, res) {
  try {
    const [rows] = await pool.query(
      `SELECT id, type, title, message, is_read, created_at
       FROM notifications
       WHERE user_id = ? OR target_role = ?
       ORDER BY created_at DESC
       LIMIT 20`,
      [req.user.id, req.user.role]
    );
    return res.status(200).json({ success: true, notifications: rows });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Failed to load notifications.' });
  }
}

/**
 * PUT /api/users/notifications/read-all
 */
async function markNotificationsRead(req, res) {
  try {
    await pool.query(
      'UPDATE notifications SET is_read = 1 WHERE user_id = ? OR target_role = ?',
      [req.user.id, req.user.role]
    );
    return res.status(200).json({ success: true });
  } catch {
    return res.status(500).json({ success: false });
  }
}

/** PUT /api/users/display-name — let any role set a friendly display name. */
async function updateDisplayName(req, res) {
  try {
    const name = String(req.body.name || '').trim();
    if (name.length < 2 || name.length > 60) {
      return res.status(400).json({ success: false, message: 'Enter a name between 2 and 60 characters.' });
    }
    await pool.query('UPDATE users SET name = ? WHERE id = ?', [name, req.user.id]);
    const [rows] = await pool.query('SELECT id, name, email, role, phone, avatar_key FROM users WHERE id = ?', [req.user.id]);
    return res.status(200).json({ success: true, message: 'Display name updated.', user: rows[0] });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to update display name.' });
  }
}

module.exports = {
  registerUser,
  loginUser,
  updateDisplayName,
  getUserProfile,
  updateUserProfile,
  requestPhoneOtp,
  verifyPhoneOtp,
  getNotifications,
  markNotificationsRead,
  generateToken
};

// PUT /api/users/password : a logged-in user changes their own password
module.exports.changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || String(newPassword || '').length < 8) {
      return res.status(400).json({ success: false, message: 'New password must be at least 8 characters.' });
    }
    const [[row]] = await pool.query('SELECT password FROM users WHERE id = ?', [req.user.id]);
    if (!row || !(await bcrypt.compare(currentPassword, row.password))) {
      return res.status(400).json({ success: false, message: 'Current password is wrong.' });
    }
    await pool.query('UPDATE users SET password = ? WHERE id = ?', [await bcrypt.hash(newPassword, 10), req.user.id]);
    return res.json({ success: true, message: 'Password changed.' });
  } catch (error) {
    console.error('Change Password Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to change password.' });
  }
};
