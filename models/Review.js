const mongoose = require('mongoose');

const reviewSchema = new mongoose.Schema({
  orderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Order',
    required: true,
    unique: true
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
  rating: {
    type: Number,
    required: true,
    min: 1,
    max: 5
  },
  comment: {
    type: String,
    trim: true,
    maxlength: 1000
  },
  images: [{
    type: String
  }],
  // Review status workflow
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'hidden'],
    default: 'pending'
  },
  // Legacy fields (kept for backward compatibility)
  isApproved: {
    type: Boolean,
    default: true
  },
  isFlagged: {
    type: Boolean,
    default: false
  },
  isHidden: {
    type: Boolean,
    default: false
  },
  flagReason: String,
  // Review verification
  verifiedPurchase: {
    type: Boolean,
    default: false
  },
  // Review editing window (7 days from creation)
  editableUntil: {
    type: Date
  },
  // Tailor response to review
  tailorResponse: {
    response: {
      type: String,
      trim: true,
      maxlength: 1000
    },
    respondedAt: Date,
    respondedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    }
  },
  // Helpful votes tracking
  helpfulVotes: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  helpfulCount: {
    type: Number,
    default: 0
  },
  // Moderation tracking
  reportedCount: {
    type: Number,
    default: 0
  },
  moderationNotes: {
    type: String,
    trim: true
  },
  moderatedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  moderatedAt: Date
}, {
  timestamps: true
});

reviewSchema.index({ tailorId: 1, createdAt: -1 });
reviewSchema.index({ customerId: 1 });
reviewSchema.index({ rating: 1 });
reviewSchema.index({ isApproved: 1 });
reviewSchema.index({ status: 1, createdAt: -1 });
reviewSchema.index({ status: 1, isFlagged: 1 });
reviewSchema.index({ verifiedPurchase: 1 });
reviewSchema.index({ editableUntil: 1 });
reviewSchema.index({ 'tailorResponse.respondedBy': 1 });
reviewSchema.index({ helpfulVotes: 1 });

// Set editableUntil before saving (7 days from creation)
reviewSchema.pre('save', function(next) {
  if (this.isNew && !this.editableUntil) {
    this.editableUntil = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
  }
  
  // Sync legacy fields with status for backward compatibility
  if (this.status === 'approved') {
    this.isApproved = true;
    this.isHidden = false;
  } else if (this.status === 'hidden') {
    this.isHidden = true;
    this.isApproved = false;
  } else if (this.status === 'rejected') {
    this.isApproved = false;
    this.isHidden = false;
  } else if (this.status === 'pending') {
    this.isApproved = false;
    this.isHidden = false;
  }
  
  // Update helpfulCount from helpfulVotes array
  if (this.helpfulVotes) {
    this.helpfulCount = this.helpfulVotes.length;
  }
  
  next();
});

module.exports = mongoose.model('Review', reviewSchema);


