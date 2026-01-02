const mongoose = require('mongoose');

const referralSchema = new mongoose.Schema({
  referrerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  referredId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },
  referralCode: {
    type: String,
    required: true,
    unique: true,
    uppercase: true
  },
  status: {
    type: String,
    enum: ['pending', 'active', 'completed', 'expired'],
    default: 'pending'
  },
  rewardEarned: {
    type: Number,
    default: 0
  },
  referrerReward: {
    type: Number,
    default: 0
  },
  referredReward: {
    type: Number,
    default: 0
  },
  activatedAt: Date,
  completedAt: Date,
  expiresAt: Date
}, {
  timestamps: true
});

// Generate unique referral code
referralSchema.statics.generateCode = function(userId) {
  const prefix = 'TAIO';
  const timestamp = Date.now().toString(36).toUpperCase();
  const userIdShort = userId.toString().slice(-4).toUpperCase();
  return `${prefix}-${userIdShort}-${timestamp}`;
};

referralSchema.index({ referrerId: 1 });
referralSchema.index({ referralCode: 1 });
referralSchema.index({ status: 1 });

module.exports = mongoose.model('Referral', referralSchema);

