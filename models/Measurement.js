const mongoose = require('mongoose');

// Define measurement templates based on service category and gender
const measurementTemplates = {
  // Menswear templates
  Menswear: {
    Shirt: ['chest', 'waist', 'hips', 'shoulders', 'sleeveLength', 'shirtLength', 'neck'],
    Pants: ['waist', 'hips', 'inseam', 'outseam', 'thigh', 'ankle'],
    Suit: ['chest', 'waist', 'hips', 'shoulders', 'sleeveLength', 'shirtLength', 'neck', 'inseam', 'outseam', 'thigh', 'ankle'],
    Jacket: ['chest', 'waist', 'hips', 'shoulders', 'sleeveLength', 'neck'],
    Coat: ['chest', 'waist', 'hips', 'shoulders', 'sleeveLength', 'neck', 'height']
  },
  // Womenswear templates
  Womenswear: {
    Dress: ['chest', 'waist', 'hips', 'shoulders', 'height'],
    Blouse: ['chest', 'waist', 'shoulders', 'sleeveLength', 'shirtLength', 'neck'],
    Skirt: ['waist', 'hips', 'height'],
    Pants: ['waist', 'hips', 'inseam', 'outseam', 'thigh', 'ankle'],
    Suit: ['chest', 'waist', 'hips', 'shoulders', 'sleeveLength', 'shirtLength', 'neck', 'inseam', 'outseam', 'thigh', 'ankle']
  },
  // Kids templates
  Kids: {
    Shirt: ['chest', 'waist', 'height'],
    Pants: ['waist', 'inseam', 'outseam', 'height'],
    Dress: ['chest', 'waist', 'hips', 'height']
  },
  // General templates for other categories
  Formal: {
    Shirt: ['chest', 'waist', 'hips', 'shoulders', 'sleeveLength', 'shirtLength', 'neck'],
    Pants: ['waist', 'hips', 'inseam', 'outseam', 'thigh', 'ankle']
  },
  Casual: {
    Shirt: ['chest', 'waist', 'shoulders', 'sleeveLength', 'shirtLength'],
    Pants: ['waist', 'hips', 'inseam', 'outseam']
  }
};

const measurementSchema = new mongoose.Schema({
  customerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  profileName: {
    type: String,
    required: true,
    trim: true
  },
  // Service category (Menswear, Womenswear, Kids, etc.)
  category: {
    type: String,
    required: true,
    enum: ['Menswear', 'Womenswear', 'Kids', 'Formal', 'Casual', 'Traditional', 'Accessories', 'Alterations', 'Custom', 'Other']
  },
  // Item type (Shirt, Pants, Suit, etc.)
  itemType: {
    type: String,
    required: true
  },
  // Gender-specific measurements
  measurements: {
    // Universal measurements
    height: {
      type: Number,
      min: 30,
      max: 90
    },
    // Upper body measurements
    chest: {
      type: Number,
      min: 20,
      max: 60
    },
    waist: {
      type: Number,
      min: 20,
      max: 60
    },
    hips: {
      type: Number,
      min: 20,
      max: 70
    },
    shoulders: {
      type: Number,
      min: 10,
      max: 30
    },
    sleeveLength: {
      type: Number,
      min: 15,
      max: 40
    },
    shirtLength: {
      type: Number,
      min: 20,
      max: 45
    },
    neck: {
      type: Number,
      min: 10,
      max: 25
    },
    // Lower body measurements
    inseam: {
      type: Number,
      min: 20,
      max: 40
    },
    outseam: {
      type: Number,
      min: 25,
      max: 50
    },
    thigh: {
      type: Number,
      min: 15,
      max: 40
    },
    ankle: {
      type: Number,
      min: 7,
      max: 16
    },
    wrist: {
      type: Number,
      min: 5,
      max: 12
    }
  },
  notes: {
    type: String,
    trim: true,
    maxlength: 500
  },
  isDefault: {
    type: Boolean,
    default: false
  },
  // Add a field to track when measurements were taken
  measurementDate: {
    type: Date,
    default: Date.now
  },
  // Add a field for measurement units (inches or centimeters)
  unit: {
    type: String,
    enum: ['inches', 'centimeters'],
    default: 'inches'
  }
}, {
  timestamps: true
});

// Add validation middleware
measurementSchema.pre('save', function(next) {
  // Get the required measurements based on category and item type
  const template = measurementTemplates[this.category]?.[this.itemType] || 
                  measurementTemplates[this.category]?.Shirt || 
                  ['chest', 'waist'];
  
  // Check if at least one required measurement is provided
  const hasRequiredMeasurement = template.some(field => 
    this.measurements[field] && this.measurements[field] > 0
  );
  
  if (!hasRequiredMeasurement) {
    const err = new Error(`At least one of the required measurements for ${this.category} ${this.itemType} is required: ${template.join(', ')}`);
    next(err);
  } else {
    next();
  }
});

measurementSchema.index({ customerId: 1 });

// Add a method to get required measurements for this profile
measurementSchema.methods.getRequiredMeasurements = function() {
  return measurementTemplates[this.category]?.[this.itemType] || 
         measurementTemplates[this.category]?.Shirt || 
         ['chest', 'waist'];
};

// Add a method to validate measurements for a specific service
measurementSchema.methods.validateForService = function(serviceCategory, serviceItemType) {
  const template = measurementTemplates[serviceCategory]?.[serviceItemType] || 
                  measurementTemplates[serviceCategory]?.Shirt || 
                  ['chest', 'waist'];
  
  return template.every(field => 
    this.measurements[field] && this.measurements[field] > 0
  );
};

module.exports = mongoose.model('Measurement', measurementSchema);