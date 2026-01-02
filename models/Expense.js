const mongoose = require('mongoose');

const expenseSchema = new mongoose.Schema({
  tailorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tailor',
    required: true
  },
  category: {
    type: String,
    enum: ['supplies', 'equipment', 'rent', 'utilities', 'marketing', 'transportation', 'professional', 'other'],
    required: true
  },
  description: {
    type: String,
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
  expenseDate: {
    type: Date,
    default: Date.now
  },
  receipt: {
    url: String,
    filename: String
  },
  vendor: String,
  paymentMethod: {
    type: String,
    enum: ['cash', 'card', 'bank-transfer', 'check', 'other'],
    default: 'card'
  },
  tags: [String],
  notes: String,
  isRecurring: {
    type: Boolean,
    default: false
  },
  recurringFrequency: {
    type: String,
    enum: ['weekly', 'monthly', 'quarterly', 'yearly']
  }
}, {
  timestamps: true
});

expenseSchema.index({ tailorId: 1, expenseDate: -1 });
expenseSchema.index({ category: 1 });
expenseSchema.index({ tailorId: 1, category: 1 });

module.exports = mongoose.model('Expense', expenseSchema);

