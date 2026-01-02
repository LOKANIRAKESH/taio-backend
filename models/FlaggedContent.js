const mongoose = require('mongoose');

const flaggedContentSchema = new mongoose.Schema({
  contentType: {
    type: String,
    enum: ['review', 'profile', 'service', 'message', 'order'],
    required: true
  },
  contentId: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    refPath: 'contentTypeModel'
  },
  contentTypeModel: {
    type: String,
    enum: ['Review', 'Tailor', 'Service', 'Message', 'Order'],
    required: true
  },
  reportedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  reason: {
    type: String,
    enum: ['spam', 'inappropriate', 'fake', 'harassment', 'other'],
    required: true
  },
  description: {
    type: String,
    required: true
  },
  status: {
    type: String,
    enum: ['pending', 'reviewing', 'resolved', 'dismissed'],
    default: 'pending'
  },
  reviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  reviewedAt: Date,
  action: {
    type: String,
    enum: ['none', 'warn', 'hide', 'delete', 'ban']
  },
  notes: String
}, {
  timestamps: true
});

flaggedContentSchema.index({ contentType: 1, contentId: 1 });
flaggedContentSchema.index({ status: 1, createdAt: -1 });
flaggedContentSchema.index({ reportedBy: 1 });

module.exports = mongoose.model('FlaggedContent', flaggedContentSchema);

