const mongoose = require('mongoose');

const clientNoteSchema = new mongoose.Schema({
  note: {
    type: String,
    required: true
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }
});

const clientSchema = new mongoose.Schema({
  tailorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tailor',
    required: true
  },
  customerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true // One client record per customer-tailor relationship
  },
  tags: [String],
  notes: [clientNoteSchema],
  preferences: {
    preferredContact: {
      type: String,
      enum: ['email', 'phone', 'message'],
      default: 'email'
    },
    communicationStyle: String,
    specialInstructions: String
  },
  lastOrderDate: Date,
  totalOrders: {
    type: Number,
    default: 0
  },
  totalSpent: {
    type: Number,
    default: 0
  },
  averageOrderValue: {
    type: Number,
    default: 0
  },
  lastContactDate: Date,
  status: {
    type: String,
    enum: ['active', 'inactive', 'vip'],
    default: 'active'
  }
}, {
  timestamps: true
});

clientSchema.index({ tailorId: 1, customerId: 1 }, { unique: true });
clientSchema.index({ tailorId: 1, status: 1 });
clientSchema.index({ tags: 1 });

module.exports = mongoose.model('Client', clientSchema);

