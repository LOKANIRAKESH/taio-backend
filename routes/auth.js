const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const Tailor = require('../models/Tailor');
const { authenticate } = require('../middleware/auth');
const { sendMail } = require('../utils/mailer');
const emailTemplates = require('../utils/emailTemplates');

// Generate JWT Token
const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRE || '7d'
  });
};

// @route   POST /api/auth/register
// @desc    Register a new user
// @access  Public
router.post('/register', [
  body('name').trim().notEmpty().withMessage('Name is required'),
  body('email').isEmail().withMessage('Please provide a valid email'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
  body('role').isIn(['customer', 'tailor']).withMessage('Role must be customer or tailor')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      const errorMessages = errors.array().map(err => err.msg || err.message);
      return res.status(400).json({ 
        message: errorMessages.join(', '),
        errors: errors.array() 
      });
    }

    const { name, email, password, role, phone } = req.body;

    // Normalize email to lowercase for consistent checking
    const normalizedEmail = email.toLowerCase().trim();

    // Check if user already exists (active users only)
    const existingUser = await User.findOne({ 
      email: normalizedEmail,
      deletedAt: null 
    });
    
    if (existingUser) {
      console.log('Registration attempt with existing email:', normalizedEmail, 'User ID:', existingUser._id);
      return res.status(400).json({ 
        message: 'User already exists with this email',
        code: 'EMAIL_EXISTS'
      });
    }
    
    // Optional: Check if email exists even in soft-deleted users (to prevent reuse)
    // Uncomment if you want to prevent email reuse after soft deletion
    // const anyUserWithEmail = await User.findOne({ email: normalizedEmail });
    // if (anyUserWithEmail) {
    //   return res.status(400).json({ 
    //     message: 'This email was previously registered. Please use a different email or contact support.',
    //     code: 'EMAIL_EXISTS'
    //   });
    // }

    // Create user (email will be auto-lowercased by schema)
    const user = await User.create({
      name,
      email: normalizedEmail, // Use normalized email
      password,
      role,
      phone
    });

    // If tailor, create tailor profile
    if (role === 'tailor') {
      // Check if tailor profile already exists for this user
      const existingTailor = await Tailor.findOne({ userId: user._id });
      if (existingTailor) {
        // If tailor exists, don't create duplicate
        console.log('Tailor profile already exists for user:', user._id);
      } else {
        // Ensure userId is not null before creating
        if (!user._id) {
          throw new Error('User ID is required to create tailor profile');
        }
        
        await Tailor.create({
          userId: user._id,
          businessName: req.body.businessName || `${name}'s Tailoring`,
          description: req.body.description || '',
          specialties: req.body.specialties || [],
          location: req.body.location || {},
          isVerified: true
        });

        // Emit socket event for new tailor registration
        const io = req.app.get('io');
        if (io) {
          io.emit('new-tailor-registered', {
            tailorId: user._id,
            businessName: req.body.businessName || `${name}'s Tailoring`
          });
        }
      }
    }

    const token = generateToken(user._id);

    res.status(201).json({
      success: true,
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        avatar: user.avatar
      }
    });
  } catch (error) {
    console.error('Registration error:', error);
    
    // More detailed error logging
    if (error.name === 'MongoServerError' && error.code === 11000) {
      // Check if it's a duplicate key error
      if (error.keyPattern && error.keyPattern.userId) {
        return res.status(400).json({ message: 'Tailor profile already exists for this user' });
      }
      if (error.keyPattern && error.keyPattern.email) {
        return res.status(400).json({ message: 'Email already exists' });
      }
      // Generic duplicate key error
      return res.status(400).json({ 
        message: 'Duplicate entry error', 
        details: error.keyPattern ? `Duplicate key: ${Object.keys(error.keyPattern).join(', ')}` : 'Unknown duplicate key'
      });
    }
    
    if (error.name === 'ValidationError') {
      return res.status(400).json({ message: 'Validation error', error: error.message });
    }
    
    // Check if JWT_SECRET is missing
    if (error.message && error.message.includes('secretOrPrivateKey')) {
      console.error('⚠️ JWT_SECRET is missing in .env file!');
      return res.status(500).json({ 
        message: 'Server configuration error: JWT_SECRET is missing',
        error: 'Please set JWT_SECRET in backend/.env file'
      });
    }
    
    res.status(500).json({ 
      message: 'Server error during registration', 
      error: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});

// @route   POST /api/auth/login
// @desc    Login user
// @access  Public
router.post('/login', [
  body('email').isEmail().withMessage('Please provide a valid email'),
  body('password').notEmpty().withMessage('Password is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { email, password } = req.body;

    // Normalize email to lowercase for consistent checking
    const normalizedEmail = email.toLowerCase().trim();

    // Find user and include password for comparison
    const user = await User.findOne({ email: normalizedEmail, deletedAt: null }).select('+password');

    if (!user) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    if (!user.isActive) {
      return res.status(401).json({ message: 'Account is deactivated' });
    }

    // Check password
    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const token = generateToken(user._id);

    res.json({
      success: true,
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        avatar: user.avatar
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ message: 'Server error during login', error: error.message });
  }
});

// @route   GET /api/auth/me
// @desc    Get current user
// @access  Private
router.get('/me', authenticate, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    let additionalData = {};
    
    if (user.role === 'tailor') {
      const tailor = await Tailor.findOne({ userId: user._id });
      additionalData.tailorProfile = tailor;
    }

    res.json({
      success: true,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        avatar: user.avatar,
        phone: user.phone,
        address: user.address,
        ...additionalData
      }
    });
  } catch (error) {
    console.error('Get me error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/auth/forgot-password
// @desc    Request password reset
// @access  Public
router.post('/forgot-password', [
  body('email').isEmail().withMessage('Please provide a valid email')
], async (req, res) => {
  try {
    const { email } = req.body;
    // Normalize email to lowercase for consistent checking
    const normalizedEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail, deletedAt: null });

    if (!user) {
      // Don't reveal if user exists
      return res.json({ message: 'If that email exists, a reset link has been sent' });
    }

    // Generate reset token (simplified - in production, use crypto)
    const resetToken = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
    user.resetPasswordToken = resetToken;
    user.resetPasswordExpire = Date.now() + 3600000; // 1 hour
    await user.save();

    // Send password reset email
    try {
      const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
      const resetLink = `${frontendUrl}/reset-password?token=${resetToken}`;
      
      const emailContent = emailTemplates.passwordReset({
        userName: user.name,
        resetToken: resetToken,
        resetLink: resetLink
      });

      await sendMail({
        to: user.email,
        subject: emailContent.subject,
        text: emailContent.text,
        html: emailContent.html
      });
    } catch (emailError) {
      // Log error but don't fail the request (don't reveal if email exists)
      console.error('Failed to send password reset email:', emailError.message);
    }

    res.json({ message: 'Password reset link has been sent to your email' });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/auth/reset-password
// @desc    Reset password
// @access  Public
router.post('/reset-password', [
  body('token').notEmpty().withMessage('Reset token is required'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters')
], async (req, res) => {
  try {
    const { token, password } = req.body;

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findOne({
      _id: decoded.id,
      resetPasswordToken: token,
      resetPasswordExpire: { $gt: Date.now() }
    });

    if (!user) {
      return res.status(400).json({ message: 'Invalid or expired reset token' });
    }

    user.password = password;
    user.resetPasswordToken = undefined;
    user.resetPasswordExpire = undefined;
    await user.save();

    res.json({ message: 'Password has been reset successfully' });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/auth/refresh-token
// @desc    Refresh JWT token
// @access  Private
router.post('/refresh-token', authenticate, async (req, res) => {
  try {
    const token = generateToken(req.user.id);
    res.json({ success: true, token });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

module.exports = router;

