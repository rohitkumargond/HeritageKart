// ============================================================================
// User & Profile Routes (backend/routes/userRoutes.js)
// ============================================================================

const express = require('express');
const router = express.Router();
const {
  registerUser,
  loginUser,
  updateDisplayName,
  getUserProfile,
  updateUserProfile,
  requestPhoneOtp,
  verifyPhoneOtp,
  getNotifications,
  markNotificationsRead
} = require('../controllers/authController');
const { verifyToken } = require('../middleware/authMiddleware');

router.post('/register', registerUser);
router.post('/login', loginUser);

router.get('/profile', verifyToken, getUserProfile);
router.put('/profile', verifyToken, updateUserProfile);
router.put('/display-name', verifyToken, updateDisplayName);
router.post('/phone/request-otp', verifyToken, requestPhoneOtp);
router.post('/phone/verify-otp', verifyToken, verifyPhoneOtp);
router.get('/notifications', verifyToken, getNotifications);
router.put('/notifications/read-all', verifyToken, markNotificationsRead);

router.put('/password', verifyToken, require('../controllers/authController').changePassword);

module.exports = router;
