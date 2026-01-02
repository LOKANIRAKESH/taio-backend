const mongoose = require('mongoose');

const notificationPreferencesSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },
  email: {
    enabled: {
      type: Boolean,
      default: true
    },
    orderUpdates: {
      type: Boolean,
      default: true
    },
    paymentUpdates: {
      type: Boolean,
      default: true
    },
    promotions: {
      type: Boolean,
      default: true
    },
    messages: {
      type: Boolean,
      default: true
    },
    reviews: {
      type: Boolean,
      default: true
    },
    weeklyDigest: {
      type: Boolean,
      default: false
    }
  },
  sms: {
    enabled: {
      type: Boolean,
      default: false
    },
    orderUpdates: {
      type: Boolean,
      default: true
    },
    paymentUpdates: {
      type: Boolean,
      default: true
    },
    urgentOnly: {
      type: Boolean,
      default: true
    }
  },
  push: {
    enabled: {
      type: Boolean,
      default: true
    },
    orderUpdates: {
      type: Boolean,
      default: true
    },
    paymentUpdates: {
      type: Boolean,
      default: true
    },
    messages: {
      type: Boolean,
      default: true
    },
    promotions: {
      type: Boolean,
      default: true
    }
  },
  quietHours: {
    enabled: {
      type: Boolean,
      default: false
    },
    start: {
      type: String,
      default: '22:00' // 10 PM
    },
    end: {
      type: String,
      default: '08:00' // 8 AM
    },
    timezone: {
      type: String,
      default: 'America/New_York'
    }
  }
}, {
  timestamps: true
});

notificationPreferencesSchema.index({ userId: 1 });

// Default preferences for new users
notificationPreferencesSchema.statics.getDefaults = function() {
  return {
    email: {
      enabled: true,
      orderUpdates: true,
      paymentUpdates: true,
      promotions: true,
      messages: true,
      reviews: true,
      weeklyDigest: false
    },
    sms: {
      enabled: false,
      orderUpdates: true,
      paymentUpdates: true,
      urgentOnly: true
    },
    push: {
      enabled: true,
      orderUpdates: true,
      paymentUpdates: true,
      messages: true,
      promotions: true
    },
    quietHours: {
      enabled: false,
      start: '22:00',
      end: '08:00',
      timezone: 'America/New_York'
    }
  };
};

module.exports = mongoose.model('NotificationPreferences', notificationPreferencesSchema);

