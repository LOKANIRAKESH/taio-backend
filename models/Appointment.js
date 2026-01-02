const mongoose = require('mongoose');

const appointmentSchema = new mongoose.Schema({
  tailorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tailor',
    required: true
  },
  customerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  serviceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Service'
  },
  title: {
    type: String,
    required: true
  },
  description: {
    type: String
  },
  startTime: {
    type: Date,
    required: true
  },
  endTime: {
    type: Date,
    required: true
  },
  status: {
    type: String,
    enum: ['scheduled', 'confirmed', 'in-progress', 'completed', 'cancelled', 'no-show'],
    default: 'scheduled'
  },
  location: {
    type: String,
    enum: ['shop', 'customer-home', 'online', 'other'],
    default: 'shop'
  },
  address: {
    street: String,
    city: String,
    state: String,
    zipCode: String
  },
  notes: String,
  reminderSent: {
    type: Boolean,
    default: false
  },
  reminderSentAt: Date,
  orderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Order'
  }
}, {
  timestamps: true
});

// Validate endTime is after startTime
appointmentSchema.pre('save', function(next) {
  if (this.endTime <= this.startTime) {
    return next(new Error('End time must be after start time'));
  }
  next();
});

appointmentSchema.index({ tailorId: 1, startTime: 1 });
appointmentSchema.index({ customerId: 1, startTime: 1 });
appointmentSchema.index({ status: 1 });

module.exports = mongoose.model('Appointment', appointmentSchema);

