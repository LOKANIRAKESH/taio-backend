const mongoose = require('mongoose');

const favoriteSchema = new mongoose.Schema({
  customerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  tailorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tailor',
    required: true
  }
}, {
  timestamps: true
});

favoriteSchema.index({ customerId: 1, tailorId: 1 }, { unique: true });

module.exports = mongoose.model('Favorite', favoriteSchema);


