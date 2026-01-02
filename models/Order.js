const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema({
  orderNumber: {
    type: String,
    unique: true,
    required: true
  },
  customerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  tailorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tailor',
    required: true
  },
  serviceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Service',
    required: true
  },
  status: {
    type: String,
    enum: [
      // Legacy statuses (kept for backward compatibility)
      'pending', 'accepted', 'confirmed', 'in-progress', 'ready', 'delivered', 'cancelled', 'refunded',
      // New lifecycle statuses
      'inquiry_created',
      'quote_sent',
      'quote_accepted',
      'design_confirmed',
      'advance_paid',
      'materials_ready',
      'in_production',
      'fitting_scheduled',
      'alteration_in_progress',
      'fit_approved',
      'ready_for_delivery',
      'balance_paid',
      'delivered',
      'post_delivery_alteration',
      'order_closed',
      // Exception states
      'cancelled_by_customer',
      'cancelled_by_tailor',
      'on_hold',
      'refund_initiated',
      'refund_completed'
    ],
    default: 'inquiry_created'
  },
  measurements: {
    type: Map,
    of: String
  },
  fabric: {
    name: String,
    color: String,
    supplier: String
  },
  specialInstructions: {
    type: String,
    trim: true
  },
  quote: {
    estimatedPrice: Number,
    estimatedDeliveryDate: Date,
    notes: String
  },
  deliveryDate: {
    type: Date,
    required: true
  },
  deliveryAddress: {
    street: String,
    city: String,
    state: String,
    zipCode: String,
    country: String
  },
  pricing: {
    servicePrice: Number,
    advancePaid: Number,
    finalAmount: Number,
    totalAmount: Number,
    discountAmount: Number,
    currency: {
      type: String,
      default: 'USD'
    }
  },
  discountCode: String,
  paymentStatus: {
    type: String,
    enum: ['pending', 'advance-paid', 'fully-paid', 'refunded'],
    default: 'pending'
  },
  cancellationReason: String,
  cancelledBy: {
    type: String,
    enum: ['customer', 'tailor', 'admin']
  },
  completedAt: Date
}, {
  timestamps: true
});

orderSchema.index({ customerId: 1, createdAt: -1 });
orderSchema.index({ tailorId: 1, status: 1 });
orderSchema.index({ status: 1 });
orderSchema.index({ orderNumber: 1 });

// Generate order number before saving (backup - orderNumber should be set before create)
orderSchema.pre('save', async function(next) {
  if (!this.orderNumber) {
    try {
      // Use a more unique identifier to avoid race conditions
      const timestamp = Date.now();
      const random = Math.floor(Math.random() * 10000);
      this.orderNumber = `TAIO-${timestamp}-${String(random).padStart(4, '0')}`;
      
      // Verify uniqueness (though it's very unlikely to conflict with timestamp + random)
      const exists = await mongoose.model('Order').findOne({ orderNumber: this.orderNumber });
      if (exists) {
        // If conflict, append another random number
        this.orderNumber = `TAIO-${timestamp}-${String(random + Math.floor(Math.random() * 10000)).padStart(4, '0')}`;
      }
    } catch (error) {
      // If something goes wrong, use a simple fallback
      this.orderNumber = `TAIO-${Date.now()}-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;
    }
  }
  next();
});

module.exports = mongoose.model('Order', orderSchema);


