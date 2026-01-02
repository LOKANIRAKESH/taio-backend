const Notification = require('../models/Notification');
const NotificationPreferences = require('../models/NotificationPreferences');
const { sendMail } = require('./mailer');
const { sendSMS } = require('./sms');
const emailTemplates = require('./emailTemplates');
const User = require('../models/User');

// Check if notification should be sent based on preferences and quiet hours
async function shouldSendNotification(userId, channel, type) {
  const preferences = await NotificationPreferences.findOne({ userId }) ||
    await NotificationPreferences.create({
      userId,
      ...NotificationPreferences.getDefaults()
    });

  // Check channel enabled
  if (channel === 'email' && !preferences.email?.enabled) return false;
  if (channel === 'sms' && !preferences.sms?.enabled) return false;
  if (channel === 'push' && !preferences.push?.enabled) return false;

  // Check type-specific preferences
  if (channel === 'email') {
    if (type === 'order' && !preferences.email?.orderUpdates) return false;
    if (type === 'payment' && !preferences.email?.paymentUpdates) return false;
    if (type === 'message' && !preferences.email?.messages) return false;
    if (type === 'review' && !preferences.email?.reviews) return false;
    if (type === 'promotion' && !preferences.email?.promotions) return false;
  }

  if (channel === 'sms') {
    if (type === 'order' && !preferences.sms?.orderUpdates) return false;
    if (type === 'payment' && !preferences.sms?.paymentUpdates) return false;
    if (!preferences.sms?.urgentOnly && (type === 'promotion' || type === 'review')) return false;
  }

  if (channel === 'push') {
    if (type === 'order' && !preferences.push?.orderUpdates) return false;
    if (type === 'payment' && !preferences.push?.paymentUpdates) return false;
    if (type === 'message' && !preferences.push?.messages) return false;
    if (type === 'promotion' && !preferences.push?.promotions) return false;
  }

  // Check quiet hours for SMS and Push
  if ((channel === 'sms' || channel === 'push') && preferences.quietHours?.enabled) {
    const now = new Date();
    const currentHour = now.getHours();
    const currentMinute = now.getMinutes();
    const currentTime = `${String(currentHour).padStart(2, '0')}:${String(currentMinute).padStart(2, '0')}`;

    const [startHour, startMinute] = preferences.quietHours.start.split(':').map(Number);
    const [endHour, endMinute] = preferences.quietHours.end.split(':').map(Number);

    const startTime = startHour * 60 + startMinute;
    const endTime = endHour * 60 + endMinute;
    const currentTimeMinutes = currentHour * 60 + currentMinute;

    // Handle overnight quiet hours (e.g., 22:00 to 08:00)
    if (startTime > endTime) {
      if (currentTimeMinutes >= startTime || currentTimeMinutes < endTime) {
        return false; // In quiet hours (except urgent notifications)
      }
    } else {
      if (currentTimeMinutes >= startTime && currentTimeMinutes < endTime) {
        return false; // In quiet hours
      }
    }
  }

  return true;
}

// Send notification through multiple channels
async function sendNotification({
  userId,
  type,
  title,
  message,
  link,
  relatedId,
  emailData,
  smsMessage,
  urgent = false
}) {
  const user = await User.findById(userId);
  if (!user) {
    console.error('User not found for notification:', userId);
    return;
  }

  // Create database notification
  const notification = await Notification.create({
    userId,
    type,
    title,
    message,
    link,
    relatedId,
    isRead: false
  });

  // Get or create preferences
  let preferences = await NotificationPreferences.findOne({ userId });
  if (!preferences) {
    preferences = await NotificationPreferences.create({
      userId,
      ...NotificationPreferences.getDefaults()
    });
  }

  // Send email notification
  if (emailData && await shouldSendNotification(userId, 'email', type)) {
    try {
      const template = emailTemplates[emailData.template];
      if (template) {
        const emailContent = template(emailData.data);
        await sendMail({
          to: user.email,
          subject: emailContent.subject,
          html: emailContent.html,
          text: emailContent.text
        });
      } else {
        // Fallback to simple email
        await sendMail({
          to: user.email,
          subject: title,
          text: message
        });
      }
    } catch (error) {
      console.error('Failed to send email notification:', error);
    }
  }

  // Send SMS notification (only for urgent or if enabled)
  if (smsMessage && (urgent || await shouldSendNotification(userId, 'sms', type))) {
    try {
      if (user.phone) {
        await sendSMS({
          to: user.phone,
          message: smsMessage
        });
      }
    } catch (error) {
      console.error('Failed to send SMS notification:', error);
    }
  }

  // Push notifications are handled via WebSocket in the routes
  // This is just for database and email/SMS

  return notification;
}

module.exports = {
  sendNotification,
  shouldSendNotification
};

