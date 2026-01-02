const mongoose = require('mongoose');

const loyaltySchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },
  points: {
    type: Number,
    default: 0,
    min: 0
  },
  tier: {
    type: String,
    enum: ['bronze', 'silver', 'gold', 'platinum'],
    default: 'bronze'
  },
  totalSpent: {
    type: Number,
    default: 0
  },
  totalOrders: {
    type: Number,
    default: 0
  },
  pointsHistory: [{
    points: {
      type: Number,
      required: true
    },
    type: {
      type: String,
      enum: ['earned', 'redeemed', 'expired', 'adjustment'],
      required: true
    },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order'
    },
    description: String,
    expiresAt: Date,
    createdAt: {
      type: Date,
      default: Date.now
    }
  }],
  nextTierPoints: {
    type: Number,
    default: 100 // Points needed for next tier
  }
}, {
  timestamps: true
});

// Calculate tier based on points
loyaltySchema.methods.updateTier = function() {
  if (this.points >= 500) {
    this.tier = 'platinum';
    this.nextTierPoints = null; // Max tier
  } else if (this.points >= 250) {
    this.tier = 'gold';
    this.nextTierPoints = 500;
  } else if (this.points >= 100) {
    this.tier = 'silver';
    this.nextTierPoints = 250;
  } else {
    this.tier = 'bronze';
    this.nextTierPoints = 100;
  }
};

// Add points
loyaltySchema.methods.addPoints = function(points, type, orderId, description, expiresInDays = 365) {
  this.points += points;
  this.pointsHistory.push({
    points,
    type,
    orderId,
    description,
    expiresAt: expiresInDays ? new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000) : null,
    createdAt: new Date()
  });
  this.updateTier();
};

// Redeem points
loyaltySchema.methods.redeemPoints = function(points, description) {
  if (this.points < points) {
    throw new Error('Insufficient points');
  }
  this.points -= points;
  this.pointsHistory.push({
    points: -points,
    type: 'redeemed',
    description,
    createdAt: new Date()
  });
};

loyaltySchema.index({ userId: 1 });
loyaltySchema.index({ tier: 1 });

module.exports = mongoose.model('Loyalty', loyaltySchema);

