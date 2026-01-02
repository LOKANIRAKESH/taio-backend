const express = require('express');
const router = express.Router();
const { authenticate, authorize } = require('../middleware/auth');
const Notification = require('../models/Notification');
const NotificationPreferences = require('../models/NotificationPreferences');

// @route   GET /api/notifications
// @desc    Get user notifications
// @access  Private
router.get('/', authenticate, async (req, res) => {
  try {
    const { isRead, page = 1, limit = 20 } = req.query;
    const query = { userId: req.user.id };

    if (isRead !== undefined) {
      query.isRead = isRead === 'true';
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const notifications = await Notification.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const unreadCount = await Notification.countDocuments({
      userId: req.user.id,
      isRead: false
    });

    res.json({
      success: true,
      notifications,
      unreadCount
    });
  } catch (error) {
    console.error('Get notifications error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/notifications/:id/read
// @desc    Mark notification as read
// @access  Private
router.put('/:id/read', authenticate, async (req, res) => {
  try {
    const notification = await Notification.findOne({
      _id: req.params.id,
      userId: req.user.id
    });

    if (!notification) {
      return res.status(404).json({ message: 'Notification not found' });
    }

    notification.isRead = true;
    notification.readAt = new Date();
    await notification.save();

    res.json({
      success: true,
      notification
    });
  } catch (error) {
    console.error('Mark notification read error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/notifications/read-all
// @desc    Mark all notifications as read
// @access  Private
router.put('/read-all', authenticate, async (req, res) => {
  try {
    await Notification.updateMany(
      { userId: req.user.id, isRead: false },
      { isRead: true, readAt: new Date() }
    );

    res.json({
      success: true,
      message: 'All notifications marked as read'
    });
  } catch (error) {
    console.error('Mark all read error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   DELETE /api/notifications/:id
// @desc    Delete notification
// @access  Private
router.delete('/:id', authenticate, async (req, res) => {
  try {
    await Notification.findOneAndDelete({
      _id: req.params.id,
      userId: req.user.id
    });

    res.json({
      success: true,
      message: 'Notification deleted'
    });
  } catch (error) {
    console.error('Delete notification error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/notifications/preferences
// @desc    Get notification preferences
// @access  Private
router.get('/preferences', authenticate, async (req, res) => {
  try {
    let preferences = await NotificationPreferences.findOne({ userId: req.user.id });

    if (!preferences) {
      preferences = await NotificationPreferences.create({
        userId: req.user.id,
        ...NotificationPreferences.getDefaults()
      });
    }

    res.json({
      success: true,
      preferences
    });
  } catch (error) {
    console.error('Get preferences error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/notifications/preferences
// @desc    Update notification preferences
// @access  Private
router.put('/preferences', authenticate, async (req, res) => {
  try {
    const updates = req.body;

    let preferences = await NotificationPreferences.findOne({ userId: req.user.id });

    if (!preferences) {
      preferences = await NotificationPreferences.create({
        userId: req.user.id,
        ...NotificationPreferences.getDefaults()
      });
    }

    // Update preferences
    if (updates.email !== undefined) {
      preferences.email = { ...preferences.email, ...updates.email };
    }
    if (updates.sms !== undefined) {
      preferences.sms = { ...preferences.sms, ...updates.sms };
    }
    if (updates.push !== undefined) {
      preferences.push = { ...preferences.push, ...updates.push };
    }
    if (updates.quietHours !== undefined) {
      preferences.quietHours = { ...preferences.quietHours, ...updates.quietHours };
    }

    await preferences.save();

    res.json({
      success: true,
      preferences
    });
  } catch (error) {
    console.error('Update preferences error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

module.exports = router;


