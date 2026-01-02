const mongoose = require('mongoose');

const serviceSchema = new mongoose.Schema({
  tailorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tailor',
    required: true
  },
  name: {
    type: String,
    required: [true, 'Service name is required'],
    trim: true
  },
  category: {
    type: String,
    required: true,
    enum: ['Menswear', 'Womenswear', 'Kids', 'Formal', 'Casual', 'Traditional', 'Accessories', 'Alterations', 'Custom', 'Other']
  },
  description: {
    type: String,
    trim: true
  },
  price: {
    type: Number,
    required: [true, 'Price is required'],
    min: 0
  },
  estimatedTime: {
    value: Number,
    unit: {
      type: String,
      enum: ['days', 'weeks'],
      default: 'days'
    }
  },
  estimatedDelivery: {
    type: Number,
    default: 7,
    min: 1
  },
  isActive: {
    type: Boolean,
    default: true
  },
  images: [{
    type: String
  }]
}, {
  timestamps: true
});

serviceSchema.index({ tailorId: 1, isActive: 1 });
serviceSchema.index({ category: 1 });

module.exports = mongoose.model('Service', serviceSchema);


