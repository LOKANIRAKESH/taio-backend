const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema({
  orderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Order',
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
  paymentType: {
    type: String,
    enum: ['advance', 'final', 'full', 'refund'],
    required: true
  },
  amount: {
    type: Number,
    required: true,
    min: 0
  },
  currency: {
    type: String,
    default: 'USD'
  },
  paymentMethod: {
    type: String,
    enum: ['stripe', 'paypal', 'bank-transfer', 'cash', 'fake'],
    default: 'stripe'
  },
  transactionId: {
    type: String,
    unique: true
  },
  stripePaymentIntentId: String,
  status: {
    type: String,
    enum: ['pending', 'processing', 'completed', 'failed', 'refunded'],
    default: 'pending'
  },
  invoiceUrl: String,
  receiptUrl: String,
  refundReason: String,
  processedAt: Date
}, {
  timestamps: true
});

paymentSchema.index({ customerId: 1, createdAt: -1 });
paymentSchema.index({ tailorId: 1, createdAt: -1 });
paymentSchema.index({ orderId: 1 });
paymentSchema.index({ transactionId: 1 });
paymentSchema.index({ status: 1 });

module.exports = mongoose.model('Payment', paymentSchema);

