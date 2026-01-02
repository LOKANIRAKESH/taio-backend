const mongoose = require('mongoose');

const platformFeeSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    unique: true
  },
  type: {
    type: String,
    enum: ['order', 'transaction', 'subscription', 'withdrawal'],
    required: true
  },
  feeType: {
    type: String,
    enum: ['percentage', 'fixed'],
    required: true
  },
  value: {
    type: Number,
    required: true,
    min: 0
  },
  minAmount: {
    type: Number,
    default: 0
  },
  maxAmount: {
    type: Number,
    default: null
  },
  isActive: {
    type: Boolean,
    default: true
  },
  appliesTo: {
    type: String,
    enum: ['all', 'tailors', 'customers', 'specific'],
    default: 'all'
  },
  description: String,
  effectiveFrom: {
    type: Date,
    default: Date.now
  },
  effectiveTo: {
    type: Date,
    default: null
  }
}, {
  timestamps: true
});

platformFeeSchema.index({ type: 1, isActive: 1 });
platformFeeSchema.index({ name: 1 });

module.exports = mongoose.model('PlatformFee', platformFeeSchema);

