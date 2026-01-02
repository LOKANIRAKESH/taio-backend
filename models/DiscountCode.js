const mongoose = require('mongoose');

const discountCodeSchema = new mongoose.Schema({
  code: {
    type: String,
    required: true,
    unique: true,
    uppercase: true,
    trim: true
  },
  type: {
    type: String,
    enum: ['percentage', 'fixed'],
    required: true
  },
  value: {
    type: Number,
    required: true,
    min: 0
  },
  minOrderAmount: {
    type: Number,
    default: 0
  },
  maxDiscount: {
    type: Number,
    default: null // For percentage discounts
  },
  usageLimit: {
    type: Number,
    default: null // null means unlimited
  },
  usedCount: {
    type: Number,
    default: 0
  },
  validFrom: {
    type: Date,
    default: Date.now
  },
  validUntil: {
    type: Date,
    required: true
  },
  applicableTo: {
    type: String,
    enum: ['all', 'first-order', 'specific-tailor', 'specific-service'],
    default: 'all'
  },
  tailorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tailor',
    default: null
  },
  serviceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Service',
    default: null
  },
  isActive: {
    type: Boolean,
    default: true
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null // null means system/admin created
  }
}, {
  timestamps: true
});

// Check if code is valid
discountCodeSchema.methods.isValid = function(orderAmount, userId, tailorId, serviceId) {
  if (!this.isActive) return false;
  if (new Date() < this.validFrom || new Date() > this.validUntil) return false;
  if (this.usageLimit && this.usedCount >= this.usageLimit) return false;
  if (orderAmount < this.minOrderAmount) return false;
  if (this.applicableTo === 'specific-tailor' && tailorId?.toString() !== this.tailorId?.toString()) return false;
  if (this.applicableTo === 'specific-service' && serviceId?.toString() !== this.serviceId?.toString()) return false;
  return true;
};

// Calculate discount amount
discountCodeSchema.methods.calculateDiscount = function(orderAmount) {
  if (!this.isValid(orderAmount)) return 0;
  
  let discount = 0;
  if (this.type === 'percentage') {
    discount = (orderAmount * this.value) / 100;
    if (this.maxDiscount) {
      discount = Math.min(discount, this.maxDiscount);
    }
  } else {
    discount = Math.min(this.value, orderAmount);
  }
  
  return Math.round(discount * 100) / 100; // Round to 2 decimal places
};

discountCodeSchema.index({ code: 1 });
discountCodeSchema.index({ isActive: 1, validUntil: 1 });

module.exports = mongoose.model('DiscountCode', discountCodeSchema);

