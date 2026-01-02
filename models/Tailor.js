const mongoose = require('mongoose');

const tailorSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
    sparse: true // Allow multiple null values (shouldn't happen since required, but prevents index conflicts)
  },
  businessName: {
    type: String,
    required: [true, 'Business name is required'],
    trim: true
  },
  description: {
    type: String,
    trim: true
  },
  specialties: [{
    type: String,
    trim: true
  }],
  experience: {
    type: Number,
    default: 0
  },
  portfolio: [{
    image: String,
    description: String,
    uploadedAt: {
      type: Date,
      default: Date.now
    }
  }],
  location: {
    address: String,
    city: String,
    state: String,
    zipCode: String,
    coordinates: {
      latitude: Number,
      longitude: Number
    }
  },
  workingHours: {
    monday: { isOpen: Boolean, start: String, end: String },
    tuesday: { isOpen: Boolean, start: String, end: String },
    wednesday: { isOpen: Boolean, start: String, end: String },
    thursday: { isOpen: Boolean, start: String, end: String },
    friday: { isOpen: Boolean, start: String, end: String },
    saturday: { isOpen: Boolean, start: String, end: String },
    sunday: { isOpen: Boolean, start: String, end: String }
  },
  isAvailable: {
    type: Boolean,
    default: true
  },
  isVerified: {
    type: Boolean,
    default: false
  },
  rating: {
    average: {
      type: Number,
      default: 0,
      min: 0,
      max: 5
    },
    count: {
      type: Number,
      default: 0
    }
  },
  totalOrders: {
    type: Number,
    default: 0
  },
  completedOrders: {
    type: Number,
    default: 0
  },
  totalEarnings: {
    type: Number,
    default: 0
  }
}, {
  timestamps: true
});

// Explicit sparse unique index for userId to handle edge cases and prevent null duplicates
tailorSchema.index({ userId: 1 }, { unique: true, sparse: true });

tailorSchema.index({ 'location.coordinates.latitude': 1, 'location.coordinates.longitude': 1 });
tailorSchema.index({ specialties: 1 });
tailorSchema.index({ isAvailable: 1, isVerified: 1 });

module.exports = mongoose.model('Tailor', tailorSchema);


