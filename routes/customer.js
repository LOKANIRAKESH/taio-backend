const express = require('express');
const router = express.Router();
const { authenticate, authorize } = require('../middleware/auth');
const Tailor = require('../models/Tailor');
const Order = require('../models/Order');
const Service = require('../models/Service');
const Favorite = require('../models/Favorite');
const Measurement = require('../models/Measurement');
const Review = require('../models/Review');
const Payment = require('../models/Payment');
const Notification = require('../models/Notification');
const User = require('../models/User');
const Loyalty = require('../models/Loyalty');
const Referral = require('../models/Referral');
const DiscountCode = require('../models/DiscountCode');

// @route   GET /api/customers/tailors
// @desc    Get all tailors with filtering and search
// @access  Public
router.get('/tailors', async (req, res) => {
  try {
    const {
      search,
      specialty,
      specialties, // Support multiple specialties
      minRating,
      minPrice,
      maxPrice,
      maxDeliveryDays,
      location,
      radius,
      isAvailable,
      sortBy = 'rating',
      page = 1,
      limit = 10
    } = req.query;

    const query = { isVerified: true };

    // Search filter
    if (search) {
      query.$or = [
        { businessName: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } }
      ];
    }

    // Specialty filter - support both single and multiple
    if (specialties) {
      // Parse if it's a JSON array string, otherwise treat as comma-separated
      let specialtyArray = [];
      try {
        specialtyArray = JSON.parse(specialties);
      } catch (e) {
        specialtyArray = specialties.split(',').map(s => s.trim());
      }
      if (specialtyArray.length > 0) {
        query.specialties = { $in: specialtyArray };
      }
    } else if (specialty) {
      query.specialties = { $in: [specialty] };
    }

    // Rating filter
    if (minRating) {
      query['rating.average'] = { $gte: parseFloat(minRating) };
    }

    // Availability filter
    if (isAvailable !== undefined) {
      query.isAvailable = isAvailable === 'true' || isAvailable === true;
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);
    
    // Base query for tailors
    let tailors = await Tailor.find(query)
      .populate('userId', 'name email avatar phone address')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    // Get services for price and delivery filtering
    const Service = require('../models/Service');
    const tailorsWithServices = await Promise.all(
      tailors.map(async (tailor) => {
        const services = await Service.find({ tailorId: tailor._id, isActive: true });
        return {
          tailor,
          services
        };
      })
    );

    // Apply price range filter if specified
    let filteredTailors = tailorsWithServices;
    if (minPrice || maxPrice) {
      filteredTailors = tailorsWithServices.filter(({ services }) => {
        if (!services || services.length === 0) return false;
        const prices = services.map(s => s.price || 0).filter(p => p > 0);
        if (prices.length === 0) return false;
        const minServicePrice = Math.min(...prices);
        const maxServicePrice = Math.max(...prices);
        
        if (minPrice && maxServicePrice < parseFloat(minPrice)) return false;
        if (maxPrice && minServicePrice > parseFloat(maxPrice)) return false;
        return true;
      });
    }

    // Apply delivery time filter if specified
    if (maxDeliveryDays) {
      filteredTailors = filteredTailors.filter(({ services }) => {
        if (!services || services.length === 0) return false;
        const deliveryTimes = services.map(s => {
          if (s.estimatedDelivery) return s.estimatedDelivery;
          if (s.estimatedTime?.value && s.estimatedTime?.unit === 'days') return s.estimatedTime.value;
          if (s.estimatedTime?.value && s.estimatedTime?.unit === 'weeks') return s.estimatedTime.value * 7;
          return null;
        }).filter(d => d !== null);
        
        if (deliveryTimes.length === 0) return false;
        const minDelivery = Math.min(...deliveryTimes);
        return minDelivery <= parseFloat(maxDeliveryDays);
      });
    }

    // Apply location/radius filter if specified (basic implementation)
    if (location) {
      // Simple city/ZIP matching - can be enhanced with geolocation
      filteredTailors = filteredTailors.filter(({ tailor }) => {
        const tailorLocation = tailor.location?.city || tailor.location?.zipCode || '';
        return tailorLocation.toLowerCase().includes(location.toLowerCase());
      });
    }

    // Extract tailors with their full services (always return fresh data)
    const resultTailors = filteredTailors.map(({ tailor, services }) => ({
      ...tailor.toObject(),
      services: services.map(s => ({
        _id: s._id,
        name: s.name,
        description: s.description,
        price: s.price,
        category: s.category,
        estimatedDelivery: s.estimatedDelivery || (s.estimatedTime?.unit === 'weeks' ? s.estimatedTime.value * 7 : s.estimatedTime?.value || 7),
        estimatedTime: s.estimatedTime,
        isActive: s.isActive,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt
      }))
    }));

    // Apply sorting
    let sortOptions = {};
    switch (sortBy) {
      case 'rating':
        sortOptions = (a, b) => (b.rating?.average || 0) - (a.rating?.average || 0);
        break;
      case 'price':
        sortOptions = (a, b) => {
          const aPrice = a.services?.length > 0 ? Math.min(...a.services.map(s => s.price || 0)) : Infinity;
          const bPrice = b.services?.length > 0 ? Math.min(...b.services.map(s => s.price || 0)) : Infinity;
          return aPrice - bPrice;
        };
        break;
      case 'price-desc':
        sortOptions = (a, b) => {
          const aPrice = a.services?.length > 0 ? Math.max(...a.services.map(s => s.price || 0)) : 0;
          const bPrice = b.services?.length > 0 ? Math.max(...b.services.map(s => s.price || 0)) : 0;
          return bPrice - aPrice;
        };
        break;
      case 'delivery':
        sortOptions = (a, b) => {
          const aDelivery = a.services?.length > 0 
            ? Math.min(...a.services.map(s => s.estimatedDelivery || 7)) 
            : Infinity;
          const bDelivery = b.services?.length > 0 
            ? Math.min(...b.services.map(s => s.estimatedDelivery || 7)) 
            : Infinity;
          return aDelivery - bDelivery;
        };
        break;
      case 'orders':
        sortOptions = (a, b) => (b.totalOrders || 0) - (a.totalOrders || 0);
        break;
      case 'name':
        sortOptions = (a, b) => (a.businessName || '').localeCompare(b.businessName || '');
        break;
      default:
        sortOptions = (a, b) => new Date(b.createdAt) - new Date(a.createdAt);
    }

    if (typeof sortOptions === 'function') {
      resultTailors.sort(sortOptions);
    }

    const total = resultTailors.length;

    res.json({
      success: true,
      tailors: resultTailors,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get tailors error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/customers/tailors/:id
// @desc    Get tailor details
// @access  Public
router.get('/tailors/:id', async (req, res) => {
  try {
    const tailor = await Tailor.findById(req.params.id)
      .populate('userId', 'name email avatar phone address');

    if (!tailor) {
      return res.status(404).json({ message: 'Tailor not found' });
    }

    // Always fetch fresh services data (no caching)
    const services = await Service.find({ tailorId: tailor._id, isActive: true })
      .sort({ createdAt: -1 });
      
    const reviews = await Review.find({ tailorId: tailor._id, isApproved: true })
      .populate('customerId', 'name avatar')
      .sort({ createdAt: -1 })
      .limit(10);

    // Format tailor with full service details (include all fields for synchronicity)
    const tailorWithServices = {
      ...tailor.toObject(),
      services: services.map(s => ({
        _id: s._id,
        name: s.name,
        description: s.description,
        price: s.price,
        category: s.category,
        estimatedDelivery: s.estimatedDelivery || (s.estimatedTime?.unit === 'weeks' ? s.estimatedTime.value * 7 : s.estimatedTime?.value || 7),
        estimatedTime: s.estimatedTime,
        isActive: s.isActive,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt
      }))
    };

    res.json({
      success: true,
      tailor: tailorWithServices,
      services: services.map(s => s.toObject()), // Return full service objects
      reviews
    });
  } catch (error) {
    console.error('Get tailor details error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/customers/dashboard
// @desc    Get customer dashboard data
// @access  Private (Customer)
router.get('/dashboard', authenticate, authorize('customer', 'admin'), async (req, res) => {
  try {
    const customerId = req.user.id;

    const Payment = require('../models/Payment');
    const [totalOrders, activeOrders, favorites, recentOrders, allOrders, pendingPayments] = await Promise.all([
      Order.countDocuments({ customerId }),
      Order.countDocuments({ 
        customerId, 
        status: { 
          $in: [
            'pending', 'accepted', 'confirmed', 'in-progress', // Legacy
            'inquiry_created', 'quote_sent', 'quote_accepted', 'design_confirmed', 
            'advance_paid', 'materials_ready', 'in_production', 'fitting_scheduled', 
            'alteration_in_progress', 'fit_approved', 'ready_for_delivery', 'balance_paid',
            'on_hold' // Active states
          ] 
        } 
      }),
      Favorite.countDocuments({ customerId }),
      Order.find({ customerId })
        .populate({
          path: 'tailorId',
          select: 'businessName userId',
          populate: {
            path: 'userId',
            select: 'name email'
          }
        })
        .populate('serviceId', 'name')
        .sort({ createdAt: -1 })
        .limit(5),
      Order.find({ customerId })
        .populate({
          path: 'tailorId',
          select: 'businessName userId',
          populate: {
            path: 'userId',
            select: 'name email'
          }
        })
        .populate('serviceId', 'name price')
        .sort({ createdAt: -1 })
        .limit(100), // Get more orders for analytics
      Payment.find({ customerId, status: 'pending' })
        .populate('orderId', 'orderNumber pricing status')
        .populate('tailorId', 'businessName')
        .sort({ createdAt: -1 })
        .limit(10)
    ]);

    // Calculate analytics data
    const analytics = {
      ordersOverTime: [],
      spendOverTime: [],
      ordersByStatus: {},
      totalSpent: 0,
      averageOrderValue: 0
    };

    // Group orders by date for time-based analytics
    const ordersByDate = new Map();
    const ordersByStatus = {};
    
    allOrders.forEach(order => {
      const date = new Date(order.createdAt).toISOString().slice(0, 10);
      
      // Orders over time
      if (!ordersByDate.has(date)) {
        ordersByDate.set(date, { date, orders: 0, amount: 0 });
      }
      const dateData = ordersByDate.get(date);
      dateData.orders += 1;
      const orderAmount = order.pricing?.totalAmount || order.pricing?.servicePrice || 0;
      dateData.amount += orderAmount;
      analytics.totalSpent += orderAmount;

      // Orders by status
      const status = order.status || 'pending';
      ordersByStatus[status] = (ordersByStatus[status] || 0) + 1;
    });

    // Convert map to sorted array
    analytics.ordersOverTime = Array.from(ordersByDate.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map(item => ({
        date: item.date,
        orders: item.orders,
        label: new Date(item.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      }));

    analytics.spendOverTime = Array.from(ordersByDate.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map(item => ({
        date: item.date,
        amount: parseFloat(item.amount.toFixed(2)),
        label: new Date(item.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      }));

    analytics.ordersByStatus = ordersByStatus;
    analytics.totalSpent = parseFloat(analytics.totalSpent.toFixed(2));
    analytics.averageOrderValue = allOrders.length > 0 
      ? parseFloat((analytics.totalSpent / allOrders.length).toFixed(2))
      : 0;

    res.json({
      success: true,
      stats: {
        totalOrders,
        activeOrders,
        favoriteTailors: favorites,
        totalSpent: analytics.totalSpent,
        averageOrderValue: analytics.averageOrderValue
      },
      recentOrders,
      analytics,
      pendingPayments
    });
  } catch (error) {
    console.error('Dashboard error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/customers/orders
// @desc    Get customer orders
// @access  Private (Customer)
router.get('/orders', authenticate, authorize('customer', 'admin'), async (req, res) => {
  try {
    const { status, page = 1, limit = 10 } = req.query;
    const query = { customerId: req.user.id };

    if (status) {
      query.status = status;
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const orders = await Order.find(query)
      .populate({
        path: 'tailorId',
        select: 'businessName rating userId',
        populate: {
          path: 'userId',
          select: 'name email'
        }
      })
      .populate('serviceId', 'name price')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Order.countDocuments(query);

    res.json({
      success: true,
      orders,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get orders error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/customers/orders
// @desc    Place a new order
// @access  Private (Customer)
router.post('/orders', authenticate, authorize('customer', 'admin'), async (req, res) => {
  try {
    const io = req.app.get('io');
    
    const {
      tailorId,
      serviceId,
      measurements,
      fabric,
      specialInstructions,
      deliveryDate,
      deliveryAddress,
      discountCode
    } = req.body;

    const service = await Service.findById(serviceId);
    if (!service) {
      return res.status(404).json({ message: 'Service not found' });
    }

    const tailor = await Tailor.findById(tailorId);
    if (!tailor || !tailor.isAvailable) {
      return res.status(400).json({ message: 'Tailor is not available' });
    }

    // Calculate pricing with discount
    let servicePrice = service.price;
    let discountAmount = 0;
    let appliedDiscountCode = null;

    if (discountCode) {
      const discount = await DiscountCode.findOne({ 
        code: discountCode.toUpperCase().trim() 
      });
      
      if (discount && discount.isValid(servicePrice, req.user.id, tailorId, serviceId)) {
        discountAmount = discount.calculateDiscount(servicePrice);
        servicePrice = servicePrice - discountAmount;
        appliedDiscountCode = discount.code;
        
        // Update discount code usage
        discount.usedCount += 1;
        await discount.save();
      }
    }

    // Convert measurements object to Map format for MongoDB
    let measurementsMap = null;
    if (measurements && typeof measurements === 'object') {
      measurementsMap = new Map();
      Object.entries(measurements).forEach(([key, value]) => {
        if (value !== null && value !== undefined && value !== '') {
          measurementsMap.set(key, String(value));
        }
      });
    }

    // Generate unique order number before creating order
    // Use timestamp + random to ensure uniqueness and avoid race conditions
    let orderNumber;
    let orderExists = true;
    let attempts = 0;
    
    // Retry if order number already exists (very unlikely)
    while (orderExists && attempts < 5) {
      const timestamp = Date.now();
      const random = Math.floor(Math.random() * 10000);
      orderNumber = `TAIO-${timestamp}-${String(random).padStart(4, '0')}`;
      
      const existingOrder = await Order.findOne({ orderNumber });
      orderExists = !!existingOrder;
      attempts++;
    }
    
    if (!orderNumber) {
      // Fallback if retries failed (extremely unlikely)
      orderNumber = `TAIO-${Date.now()}-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;
    }

    const order = await Order.create({
      orderNumber,
      customerId: req.user.id,
      tailorId,
      serviceId,
      measurements: measurementsMap,
      fabric,
      specialInstructions,
      deliveryDate,
      deliveryAddress,
      discountCode: appliedDiscountCode,
      pricing: {
        servicePrice: service.price,
        discountAmount,
        totalAmount: servicePrice,
        currency: 'USD'
      }
    });

    // Update tailor order count
    await Tailor.findByIdAndUpdate(tailorId, { $inc: { totalOrders: 1 } });

    // Create notification for tailor using enhanced notification system
    try {
      const { sendNotification } = require('../utils/notifications');
      await sendNotification({
        userId: tailor.userId,
        type: 'order',
        title: 'New Order Received',
        message: `You have received a new order #${order.orderNumber} from ${req.user.name}`,
        link: `/tailor/orders/${order._id}`,
        relatedId: order._id,
        emailData: {
          template: 'orderPlaced',
          data: {
            customerName: tailor.businessName,
            orderNumber: order.orderNumber,
            serviceName: service.name,
            amount: servicePrice,
            deliveryDate: deliveryDate,
            tailorName: tailor.businessName
          }
        },
        smsMessage: `New order #${order.orderNumber} received from ${req.user.name}. Amount: $${servicePrice}`,
        urgent: true
      });
    } catch (notifError) {
      console.error('Failed to create notification:', notifError.message);
      // Fallback to simple notification
      try {
        await Notification.create({
          userId: tailor.userId,
          type: 'order',
          title: 'New Order Received',
          message: `You have received a new order #${order.orderNumber} from ${req.user.name}`,
          link: `/tailor/orders/${order._id}`,
          relatedId: order._id
        });
      } catch (fallbackError) {
        console.error('Fallback notification failed:', fallbackError.message);
      }
    }

    // Emit socket event for real-time sync
    if (io) {
      // Convert measurements Map to object for Socket.io (Maps don't serialize well)
      const measurementsObj = order.measurements instanceof Map 
        ? Object.fromEntries(order.measurements) 
        : order.measurements || {};

      const orderNotification = {
        orderId: order._id,
        orderNumber: order.orderNumber,
        customerId: req.user.id,
        customerName: req.user.name,
        serviceName: service.name,
        serviceId: service._id,
        amount: servicePrice,
        measurements: measurementsObj,
        fabric: order.fabric,
        specialInstructions: order.specialInstructions,
        deliveryDate: deliveryDate,
        deliveryAddress: order.deliveryAddress,
        message: `New order #${order.orderNumber} received from ${req.user.name}`
      };

      // Notify tailor via WebSocket (send to tailor's user room)
      console.log(`Sending new-order notification to tailor userId: ${tailor.userId}, business: ${tailor.businessName}`);
      io.to(`user-${tailor.userId}`).emit('new-order', orderNotification);
      
      // Also emit notification event for notification dropdown
      io.to(`user-${tailor.userId}`).emit('new-notification', {
        type: 'order',
        title: 'New Order Received',
        message: `You have received a new order #${order.orderNumber} from ${req.user.name}`,
        link: `/tailor/orders/${order._id}`,
        orderId: order._id,
        orderNumber: order.orderNumber,
        timestamp: new Date().toISOString()
      });
      
      // Notify customer
      io.to(`user-${req.user.id}`).emit('order-placed', {
        orderId: order._id,
        orderNumber: order.orderNumber,
        tailorName: tailor.businessName
      });
      
      // Notify admin
      io.to('admin-room').emit('new-order', {
        orderId: order._id,
        orderNumber: order.orderNumber,
        customerId: req.user.id,
        tailorId: tailor._id
      });
    }

    const populatedOrder = await Order.findById(order._id)
      .populate('tailorId', 'businessName userId')
      .populate('serviceId', 'name price')
      .populate('customerId', 'name email');

    res.status(201).json({
      success: true,
      order: populatedOrder,
      message: 'Order placed successfully. The tailor has been notified.'
    });

    // Send notification to customer using enhanced notification system
    try {
      const { sendNotification } = require('../utils/notifications');
      await sendNotification({
        userId: req.user.id,
        type: 'order',
        title: 'Order Placed Successfully',
        message: `Your order #${order.orderNumber} has been placed successfully`,
        link: `/customer/orders/${order._id}`,
        relatedId: order._id,
        emailData: {
          template: 'orderPlaced',
          data: {
            customerName: req.user.name,
            orderNumber: order.orderNumber,
            serviceName: service.name,
            amount: servicePrice,
            deliveryDate: deliveryDate,
            tailorName: tailor.businessName
          }
        },
        smsMessage: `Order #${order.orderNumber} placed successfully. Expected delivery: ${new Date(deliveryDate).toLocaleDateString()}`,
        urgent: false
      });
    } catch (e) {
      console.error('Customer notification error:', e.message);
    }
  } catch (error) {
    console.error('Place order error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/customers/favorites
// @desc    Get favorite tailors
// @access  Private (Customer)
router.get('/favorites', authenticate, authorize('customer', 'admin'), async (req, res) => {
  try {
    const favorites = await Favorite.find({ customerId: req.user.id })
      .populate({
        path: 'tailorId',
        populate: { path: 'userId', select: 'name avatar' }
      });

    res.json({
      success: true,
      favorites
    });
  } catch (error) {
    console.error('Get favorites error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/customers/favorites
// @desc    Add tailor to favorites
// @access  Private (Customer)
router.post('/favorites', authenticate, authorize('customer', 'admin'), async (req, res) => {
  try {
    const { tailorId } = req.body;

    const favorite = await Favorite.findOne({
      customerId: req.user.id,
      tailorId
    });

    if (favorite) {
      return res.status(400).json({ message: 'Tailor already in favorites' });
    }

    const newFavorite = await Favorite.create({
      customerId: req.user.id,
      tailorId
    });

    res.status(201).json({
      success: true,
      favorite: newFavorite
    });
  } catch (error) {
    console.error('Add favorite error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   DELETE /api/customers/favorites/:id
// @desc    Remove tailor from favorites
// @access  Private (Customer)
router.delete('/favorites/:id', authenticate, authorize('customer', 'admin'), async (req, res) => {
  try {
    await Favorite.findOneAndDelete({
      customerId: req.user.id,
      tailorId: req.params.id
    });

    res.json({ success: true, message: 'Removed from favorites' });
  } catch (error) {
    console.error('Remove favorite error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/customers/measurements
// @desc    Get saved measurements
// @access  Private (Customer)
router.get('/measurements', authenticate, authorize('customer', 'admin'), async (req, res) => {
  try {
    const measurements = await Measurement.find({ customerId: req.user.id })
      .sort({ isDefault: -1, createdAt: -1 });

    res.json({
      success: true,
      measurements
    });
  } catch (error) {
    console.error('Get measurements error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/customers/measurements
// @desc    Save measurement profile
// @access  Private (Customer)
router.post('/measurements', authenticate, authorize('customer', 'admin'), async (req, res) => {
  try {
    const { profileName, measurements, notes, isDefault } = req.body;

    if (isDefault) {
      await Measurement.updateMany(
        { customerId: req.user.id },
        { isDefault: false }
      );
    }

    const measurement = await Measurement.create({
      customerId: req.user.id,
      profileName,
      measurements,
      notes,
      isDefault: isDefault || false
    });

    res.status(201).json({
      success: true,
      measurement
    });
  } catch (error) {
    console.error('Save measurement error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/customers/payments
// @desc    Get customer payment history
// @access  Private (Customer)
router.get('/payments', authenticate, authorize('customer', 'admin'), async (req, res) => {
  try {
    const { status, page = 1, limit = 20 } = req.query;
    const query = { customerId: req.user.id };

    if (status) {
      query.status = status;
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const payments = await Payment.find(query)
      .populate('orderId', 'orderNumber')
      .populate('tailorId', 'businessName')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Payment.countDocuments(query);

    // Calculate summary
    const totalPaid = await Payment.aggregate([
      { $match: { customerId: req.user.id, status: 'completed' } },
      { $group: { _id: null, total: { $sum: '$amount' } } }
    ]);

    res.json({
      success: true,
      payments,
      summary: {
        totalPaid: totalPaid[0]?.total || 0,
        totalPayments: total
      },
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get payments error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/customers/reviews
// @desc    Get customer reviews
// @access  Private (Customer)
router.get('/reviews', authenticate, authorize('customer', 'admin'), async (req, res) => {
  try {
    const reviews = await Review.find({ customerId: req.user.id })
      .populate('tailorId', 'businessName')
      .populate('orderId', 'orderNumber')
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      reviews
    });
  } catch (error) {
    console.error('Get reviews error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/customers/orders/:id/timeline
// @desc    Get order timeline/status history
// @access  Private (Customer)
router.get('/orders/:id/timeline', authenticate, authorize('customer', 'admin'), async (req, res) => {
  try {
    const order = await Order.findById(req.params.id)
      .populate('customerId', 'name email')
      .populate({
        path: 'tailorId',
        select: 'businessName rating userId',
        populate: {
          path: 'userId',
          select: 'name email'
        }
      })
      .populate('serviceId', 'name price');

    if (!order) {
      return res.status(404).json({ message: 'Order not found' });
    }

    if (order.customerId._id.toString() !== req.user.id.toString()) {
      return res.status(403).json({ message: 'Access denied' });
    }

    // Build timeline
    const timeline = [
      {
        status: 'pending',
        label: 'Order Placed',
        date: order.createdAt,
        completed: true
      }
    ];

    // New lifecycle status order
    const statusOrder = [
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
      'order_closed'
    ];
    
    // Legacy statuses for backward compatibility
    const legacyStatusOrder = ['pending', 'accepted', 'confirmed', 'in-progress', 'ready', 'delivered'];
    
    // Determine which status order to use
    const isNewLifecycle = statusOrder.includes(order.status);
    const statusList = isNewLifecycle ? statusOrder : legacyStatusOrder;
    const currentIndex = statusList.indexOf(order.status);

    statusList.forEach((status, index) => {
      if (index > 0 && index <= currentIndex) {
        const label = status
          .split('_')
          .map(word => word.charAt(0).toUpperCase() + word.slice(1))
          .join(' ')
          .replace(/-/g, ' ');
        
        timeline.push({
          status,
          label,
          date: order.updatedAt,
          completed: index <= currentIndex
        });
      }
    });

    res.json({
      success: true,
      order,
      timeline
    });
  } catch (error) {
    console.error('Get order timeline error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/customers/loyalty
// @desc    Get customer loyalty points and tier
// @access  Private (Customer)
router.get('/loyalty', authenticate, authorize('customer', 'admin'), async (req, res) => {
  try {
    let loyalty = await Loyalty.findOne({ userId: req.user.id });
    
    if (!loyalty) {
      // Create loyalty account if doesn't exist
      loyalty = await Loyalty.create({
        userId: req.user.id,
        points: 0,
        tier: 'bronze'
      });
    }

    res.json({
      success: true,
      loyalty
    });
  } catch (error) {
    console.error('Get loyalty error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/customers/loyalty/history
// @desc    Get loyalty points history
// @access  Private (Customer)
router.get('/loyalty/history', authenticate, authorize('customer', 'admin'), async (req, res) => {
  try {
    const loyalty = await Loyalty.findOne({ userId: req.user.id });
    
    if (!loyalty) {
      return res.json({
        success: true,
        history: []
      });
    }

    res.json({
      success: true,
      history: loyalty.pointsHistory.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    });
  } catch (error) {
    console.error('Get loyalty history error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/customers/loyalty/redeem
// @desc    Redeem loyalty points for discount
// @access  Private (Customer)
router.post('/loyalty/redeem', authenticate, authorize('customer', 'admin'), async (req, res) => {
  try {
    const { points, description } = req.body;

    if (!points || points <= 0) {
      return res.status(400).json({ message: 'Invalid points amount' });
    }

    const loyalty = await Loyalty.findOne({ userId: req.user.id });
    
    if (!loyalty) {
      return res.status(404).json({ message: 'Loyalty account not found' });
    }

    if (loyalty.points < points) {
      return res.status(400).json({ message: 'Insufficient points' });
    }

    loyalty.redeemPoints(points, description || 'Points redeemed');
    await loyalty.save();

    res.json({
      success: true,
      message: `Successfully redeemed ${points} points`,
      loyalty
    });
  } catch (error) {
    console.error('Redeem points error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/customers/referral
// @desc    Get customer referral code
// @access  Private (Customer)
router.get('/referral', authenticate, authorize('customer', 'admin'), async (req, res) => {
  try {
    // Check if user already has a referral code as referrer
    let referral = await Referral.findOne({ referrerId: req.user.id });

    if (!referral) {
      // Create referral code
      const referralCode = Referral.generateCode(req.user.id);
      referral = await Referral.create({
        referrerId: req.user.id,
        referralCode,
        status: 'active',
        expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000) // 1 year
      });
    }

    // Get referral stats
    const totalReferrals = await Referral.countDocuments({ 
      referrerId: req.user.id,
      status: { $in: ['active', 'completed'] }
    });
    const completedReferrals = await Referral.countDocuments({ 
      referrerId: req.user.id,
      status: 'completed'
    });

    res.json({
      success: true,
      referral: {
        code: referral.referralCode,
        totalReferrals,
        completedReferrals,
        totalRewardEarned: referral.rewardEarned
      }
    });
  } catch (error) {
    console.error('Get referral error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/customers/referral/apply
// @desc    Apply referral code during registration
// @access  Public
router.post('/referral/apply', async (req, res) => {
  try {
    const { referralCode, userId } = req.body;

    if (!referralCode || !userId) {
      return res.status(400).json({ message: 'Referral code and user ID are required' });
    }

    const referral = await Referral.findOne({ 
      referralCode: referralCode.toUpperCase(),
      status: 'active'
    });

    if (!referral) {
      return res.status(404).json({ message: 'Invalid or expired referral code' });
    }

    if (referral.referrerId.toString() === userId.toString()) {
      return res.status(400).json({ message: 'Cannot use your own referral code' });
    }

    if (referral.referredId) {
      return res.status(400).json({ message: 'Referral code already used' });
    }

    // Check if user was already referred
    const existingReferral = await Referral.findOne({ referredId: userId });
    if (existingReferral) {
      return res.status(400).json({ message: 'You have already used a referral code' });
    }

    // Activate referral
    referral.referredId = userId;
    referral.status = 'active';
    referral.activatedAt = new Date();
    await referral.save();

    // Award points to both referrer and referred
    // Referrer reward (when referred user places first order)
    const referrerLoyalty = await Loyalty.findOne({ userId: referral.referrerId }) ||
      await Loyalty.create({ userId: referral.referrerId, points: 0, tier: 'bronze' });
    referrerLoyalty.addPoints(50, 'earned', null, `Referral bonus - ${referralCode}`);
    await referrerLoyalty.save();

    // Referred user reward (immediate)
    const referredLoyalty = await Loyalty.findOne({ userId: userId }) ||
      await Loyalty.create({ userId: userId, points: 0, tier: 'bronze' });
    referredLoyalty.addPoints(25, 'earned', null, `Welcome bonus from referral code - ${referralCode}`);
    await referredLoyalty.save();

    res.json({
      success: true,
      message: 'Referral code applied successfully',
      referrerReward: 50,
      referredReward: 25
    });
  } catch (error) {
    console.error('Apply referral error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/customers/discount/validate
// @desc    Validate discount code
// @access  Private (Customer)
router.post('/discount/validate', authenticate, authorize('customer', 'admin'), async (req, res) => {
  try {
    const { code, orderAmount, tailorId, serviceId } = req.body;

    if (!code) {
      return res.status(400).json({ message: 'Discount code is required' });
    }

    const discountCode = await DiscountCode.findOne({ 
      code: code.toUpperCase().trim() 
    });

    if (!discountCode) {
      return res.status(404).json({ message: 'Invalid discount code' });
    }

    const isValid = discountCode.isValid(orderAmount || 0, req.user.id, tailorId, serviceId);
    
    if (!isValid) {
      return res.status(400).json({ message: 'Discount code is not valid for this order' });
    }

    const discountAmount = discountCode.calculateDiscount(orderAmount || 0);

    res.json({
      success: true,
      discount: {
        code: discountCode.code,
        type: discountCode.type,
        value: discountCode.value,
        discountAmount,
        validUntil: discountCode.validUntil
      }
    });
  } catch (error) {
    console.error('Validate discount error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/customers/referral/stats
// @desc    Get referral statistics
// @access  Private (Customer)
router.get('/referral/stats', authenticate, authorize('customer', 'admin'), async (req, res) => {
  try {
    const referrals = await Referral.find({ referrerId: req.user.id })
      .populate('referredId', 'name email')
      .sort({ createdAt: -1 });

    const stats = {
      total: referrals.length,
      pending: referrals.filter(r => r.status === 'pending').length,
      active: referrals.filter(r => r.status === 'active').length,
      completed: referrals.filter(r => r.status === 'completed').length,
      totalReward: referrals.reduce((sum, r) => sum + (r.rewardEarned || 0), 0),
      referrals: referrals.map(r => ({
        code: r.referralCode,
        referredUser: r.referredId ? {
          name: r.referredId.name,
          email: r.referredId.email
        } : null,
        status: r.status,
        rewardEarned: r.rewardEarned,
        createdAt: r.createdAt
      }))
    };

    res.json({
      success: true,
      stats
    });
  } catch (error) {
    console.error('Get referral stats error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

module.exports = router;


