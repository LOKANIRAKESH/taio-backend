const express = require('express');
const router = express.Router();
const { authenticate, authorize } = require('../middleware/auth');
const Tailor = require('../models/Tailor');
const Service = require('../models/Service');
const Order = require('../models/Order');
const Payment = require('../models/Payment');
const Loyalty = require('../models/Loyalty');
const Referral = require('../models/Referral');
const User = require('../models/User');
const Appointment = require('../models/Appointment');
const Invoice = require('../models/Invoice');
const Expense = require('../models/Expense');
const Client = require('../models/Client');
const upload = require('../middleware/upload');

// @route   GET /api/tailors/dashboard
// @desc    Get tailor dashboard data
// @access  Private (Tailor)
router.get('/dashboard', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const tailor = await Tailor.findOne({ userId: req.user.id });
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const [newOrders, activeOrders, earnings, recentOrders, pendingPayments] = await Promise.all([
      Order.countDocuments({ tailorId: tailor._id, status: 'pending' }),
      Order.countDocuments({
        tailorId: tailor._id,
        status: { $in: ['accepted', 'confirmed', 'in-progress'] }
      }),
      Payment.aggregate([
        { $match: { tailorId: tailor._id, status: 'completed' } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]),
      Order.find({ tailorId: tailor._id })
        .populate('customerId', 'name avatar')
        .populate('serviceId', 'name')
        .sort({ createdAt: -1 })
        .limit(5),
      Payment.find({ tailorId: tailor._id, status: 'pending' })
        .populate('orderId', 'orderNumber pricing status')
        .populate('customerId', 'name email')
        .sort({ createdAt: -1 })
        .limit(10)
    ]);

    res.json({
      success: true,
      stats: {
        newOrders,
        activeOrders,
        totalEarnings: earnings[0]?.total || 0,
        averageRating: tailor.rating.average,
        totalOrders: tailor.totalOrders
      },
      recentOrders,
      pendingPayments
    });
  } catch (error) {
    console.error('Tailor dashboard error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/tailors/analytics
// @desc    Get advanced analytics for tailor
// @access  Private (Tailor)
router.get('/analytics', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const tailor = await Tailor.findOne({ userId: req.user.id });
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const { period = '30', startDate, endDate } = req.query;
    
    let dateFilter = {};
    if (startDate && endDate) {
      dateFilter.createdAt = {
        $gte: new Date(startDate),
        $lte: new Date(endDate)
      };
    } else {
      const days = parseInt(period);
      dateFilter.createdAt = {
        $gte: new Date(Date.now() - days * 24 * 60 * 60 * 1000)
      };
    }

    const orders = await Order.find({
      tailorId: tailor._id,
      ...dateFilter
    })
      .populate('customerId', 'name email')
      .populate('serviceId', 'name price category')
      .sort({ createdAt: -1 });

    const revenueByDate = {};
    const revenueByService = {};
    let totalRevenue = 0;
    let totalOrders = orders.length;
    let completedOrders = 0;
    const customerSet = new Set();

    orders.forEach(order => {
      const date = new Date(order.createdAt).toISOString().slice(0, 10);
      const amount = order.pricing?.totalAmount || order.pricing?.servicePrice || 0;
      revenueByDate[date] = (revenueByDate[date] || 0) + amount;
      totalRevenue += amount;

      const serviceName = order.serviceId?.name || 'Unknown';
      revenueByService[serviceName] = {
        name: serviceName,
        revenue: (revenueByService[serviceName]?.revenue || 0) + amount,
        orders: (revenueByService[serviceName]?.orders || 0) + 1,
        category: order.serviceId?.category || 'Other'
      };

      if (order.customerId) {
        customerSet.add(order.customerId._id.toString());
      }

      if (order.status === 'delivered') completedOrders++;
    });

    const allCustomerOrders = await Order.find({ tailorId: tailor._id })
      .populate('customerId', 'name email')
      .sort({ createdAt: -1 });

    const customerStats = {};
    allCustomerOrders.forEach(order => {
      if (order.customerId) {
        const customerId = order.customerId._id.toString();
        if (!customerStats[customerId]) {
          customerStats[customerId] = {
            customer: order.customerId,
            totalOrders: 0,
            totalSpent: 0,
            lastOrderDate: order.createdAt,
            firstOrderDate: order.createdAt
          };
        }
        customerStats[customerId].totalOrders++;
        customerStats[customerId].totalSpent += (order.pricing?.totalAmount || order.pricing?.servicePrice || 0);
        if (order.createdAt > customerStats[customerId].lastOrderDate) {
          customerStats[customerId].lastOrderDate = order.createdAt;
        }
        if (order.createdAt < customerStats[customerId].firstOrderDate) {
          customerStats[customerId].firstOrderDate = order.createdAt;
        }
      }
    });

    const customers = Object.values(customerStats);
    const newCustomers = customers.filter(c => {
      const daysSinceFirstOrder = (Date.now() - new Date(c.firstOrderDate)) / (1000 * 60 * 60 * 24);
      return daysSinceFirstOrder <= parseInt(period);
    }).length;

    const services = await Service.find({ tailorId: tailor._id, isActive: true });
    const serviceAnalytics = services.map(service => {
      const serviceOrders = orders.filter(o => 
        o.serviceId && o.serviceId._id.toString() === service._id.toString()
      );
      return {
        service: {
          _id: service._id,
          name: service.name,
          category: service.category,
          price: service.price
        },
        orders: serviceOrders.length,
        revenue: serviceOrders.reduce((sum, o) => 
          sum + (o.pricing?.totalAmount || o.pricing?.servicePrice || 0), 0
        ),
        avgOrderValue: serviceOrders.length > 0 
          ? serviceOrders.reduce((sum, o) => 
              sum + (o.pricing?.totalAmount || o.pricing?.servicePrice || 0), 0
            ) / serviceOrders.length 
          : 0
      };
    }).sort((a, b) => b.revenue - a.revenue);

    const completedOrdersList = orders.filter(o => o.status === 'delivered');
    const avgOrderValue = orders.length > 0 
      ? orders.reduce((sum, o) => sum + (o.pricing?.totalAmount || o.pricing?.servicePrice || 0), 0) / orders.length
      : 0;
    
    const avgCompletionTime = completedOrdersList.length > 0
      ? completedOrdersList.reduce((sum, o) => {
          if (o.completedAt && o.createdAt) {
            return sum + (new Date(o.completedAt) - new Date(o.createdAt)) / (1000 * 60 * 60 * 24);
          }
          return sum;
        }, 0) / completedOrdersList.length
      : 0;

    const revenueTimeSeries = Object.entries(revenueByDate)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, revenue]) => ({
        date,
        revenue: parseFloat(revenue.toFixed(2)),
        label: new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      }));

    const ordersTimeSeries = {};
    orders.forEach(order => {
      const date = new Date(order.createdAt).toISOString().slice(0, 10);
      ordersTimeSeries[date] = (ordersTimeSeries[date] || 0) + 1;
    });
    const ordersTimeSeriesArray = Object.entries(ordersTimeSeries)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, count]) => ({
        date,
        orders: count,
        label: new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      }));

    const statusDistribution = {};
    orders.forEach(order => {
      statusDistribution[order.status] = (statusDistribution[order.status] || 0) + 1;
    });

    const topCustomers = customers
      .sort((a, b) => b.totalSpent - a.totalSpent)
      .slice(0, 10)
      .map(c => ({
        customer: {
          name: c.customer.name,
          email: c.customer.email
        },
        totalOrders: c.totalOrders,
        totalSpent: parseFloat(c.totalSpent.toFixed(2)),
        avgOrderValue: parseFloat((c.totalSpent / c.totalOrders).toFixed(2)),
        lastOrderDate: c.lastOrderDate
      }));

    res.json({
      success: true,
      analytics: {
        overview: {
          totalRevenue: parseFloat(totalRevenue.toFixed(2)),
          totalOrders,
          completedOrders,
          activeOrders: orders.filter(o => 
            !['delivered', 'cancelled', 'refunded'].includes(o.status)
          ).length,
          uniqueCustomers: customerSet.size,
          newCustomers,
          returningCustomers: customerSet.size - newCustomers,
          avgOrderValue: parseFloat(avgOrderValue.toFixed(2)),
          avgCompletionTime: parseFloat(avgCompletionTime.toFixed(1)),
          completionRate: totalOrders > 0 
            ? parseFloat(((completedOrders / totalOrders) * 100).toFixed(1))
            : 0
        },
        revenue: {
          timeSeries: revenueTimeSeries,
          byService: Object.values(revenueByService).sort((a, b) => b.revenue - a.revenue),
          total: parseFloat(totalRevenue.toFixed(2))
        },
        customers: {
          total: customerSet.size,
          new: newCustomers,
          returning: customerSet.size - newCustomers,
          topCustomers
        },
        services: {
          analytics: serviceAnalytics,
          mostPopular: serviceAnalytics.sort((a, b) => b.orders - a.orders).slice(0, 5),
          highestRevenue: serviceAnalytics.sort((a, b) => b.revenue - a.revenue).slice(0, 5)
        },
        performance: {
          avgOrderValue: parseFloat(avgOrderValue.toFixed(2)),
          avgCompletionTime: parseFloat(avgCompletionTime.toFixed(1)),
          completionRate: totalOrders > 0 
            ? parseFloat(((completedOrders / totalOrders) * 100).toFixed(1))
            : 0,
          ordersPerDay: parseFloat((totalOrders / parseInt(period)).toFixed(2))
        },
        orders: {
          timeSeries: ordersTimeSeriesArray,
          statusDistribution
        }
      }
    });
  } catch (error) {
    console.error('Get analytics error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/tailors/profile
// @desc    Get tailor profile
// @access  Private (Tailor)
router.get('/profile', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const tailor = await Tailor.findOne({ userId: req.user.id })
      .populate('userId', 'name email phone address');

    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    res.json({
      success: true,
      tailor
    });
  } catch (error) {
    console.error('Get tailor profile error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/tailors/profile
// @desc    Update tailor profile
// @access  Private (Tailor)
router.put('/profile', authenticate, authorize('tailor', 'admin'), upload.single('avatar'), async (req, res) => {
  try {
    const tailor = await Tailor.findOne({ userId: req.user.id });
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const updateData = {
      businessName: req.body.businessName,
      description: req.body.description,
      specialties: req.body.specialties ? JSON.parse(req.body.specialties) : tailor.specialties,
      experience: req.body.experience,
      location: req.body.location ? JSON.parse(req.body.location) : tailor.location,
      workingHours: req.body.workingHours ? JSON.parse(req.body.workingHours) : tailor.workingHours
    };

    Object.keys(updateData).forEach(key => {
      if (updateData[key] !== undefined) {
        tailor[key] = updateData[key];
      }
    });

    await tailor.save();

    const io = req.app.get('io');
    if (io && req.body.isAvailable !== undefined) {
      io.emit('tailor-availability-changed', {
        tailorId: tailor._id,
        isAvailable: tailor.isAvailable
      });
    }

    res.json({
      success: true,
      tailor
    });
  } catch (error) {
    console.error('Update tailor profile error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/tailors/availability
// @desc    Toggle tailor availability
// @access  Private (Tailor)
router.put('/availability', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const { isAvailable } = req.body;
    const tailor = await Tailor.findOne({ userId: req.user.id });

    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    tailor.isAvailable = isAvailable;
    await tailor.save();

    const io = req.app.get('io');
    if (io) {
      io.emit('tailor-availability-changed', {
        tailorId: tailor._id,
        businessName: tailor.businessName,
        isAvailable: tailor.isAvailable
      });
    }

    res.json({
      success: true,
      message: `Availability set to ${isAvailable ? 'Available' : 'Unavailable'}`,
      tailor
    });
  } catch (error) {
    console.error('Toggle availability error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/tailors/services
// @desc    Get tailor services
// @access  Private (Tailor)
router.get('/services', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const tailor = await Tailor.findOne({ userId: req.user.id });
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const services = await Service.find({ tailorId: tailor._id }).sort({ createdAt: -1 });

    res.json({
      success: true,
      services
    });
  } catch (error) {
    console.error('Get services error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/tailors/services
// @desc    Create new service
// @access  Private (Tailor)
router.post('/services', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const tailor = await Tailor.findOne({ userId: req.user.id });
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const service = await Service.create({
      ...req.body,
      tailorId: tailor._id
    });

    res.status(201).json({
      success: true,
      service
    });
  } catch (error) {
    console.error('Create service error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/tailors/services/:id
// @desc    Update service
// @access  Private (Tailor)
router.put('/services/:id', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const tailor = await Tailor.findOne({ userId: req.user.id });
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const service = await Service.findOne({
      _id: req.params.id,
      tailorId: tailor._id
    });

    if (!service) {
      return res.status(404).json({ message: 'Service not found' });
    }

    Object.keys(req.body).forEach(key => {
      if (req.body[key] !== undefined) {
        service[key] = req.body[key];
      }
    });

    await service.save();

    res.json({
      success: true,
      service
    });
  } catch (error) {
    console.error('Update service error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   DELETE /api/tailors/services/:id
// @desc    Delete service
// @access  Private (Tailor)
router.delete('/services/:id', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const tailor = await Tailor.findOne({ userId: req.user.id });
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const service = await Service.findOne({
      _id: req.params.id,
      tailorId: tailor._id
    });

    if (!service) {
      return res.status(404).json({ message: 'Service not found' });
    }

    // Check if service has active orders
    const activeOrders = await Order.countDocuments({
      serviceId: service._id,
      status: { $nin: ['cancelled', 'delivered', 'refunded'] }
    });

    if (activeOrders > 0) {
      // Instead of deleting, mark as inactive
      service.isActive = false;
      await service.save();
      return res.json({
        success: true,
        message: 'Service deactivated due to active orders',
        service
      });
    }

    await Service.findByIdAndDelete(service._id);

    res.json({
      success: true,
      message: 'Service deleted successfully'
    });
  } catch (error) {
    console.error('Delete service error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/tailors/orders
// @desc    Get tailor orders
// @access  Private (Tailor)
router.get('/orders', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const { status, page = 1, limit = 10 } = req.query;
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }
    
    const query = { tailorId: tailor._id };
    if (status) {
      query.status = status;
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const orders = await Order.find(query)
      .populate('customerId', 'name email avatar')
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

// @route   PUT /api/tailors/orders/:id/status
// @desc    Update order status
// @access  Private (Tailor)
router.put('/orders/:id/status', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const { status } = req.body;
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }
    
    const order = await Order.findOne({
      _id: req.params.id,
      tailorId: tailor._id
    });

    if (!order) {
      return res.status(404).json({ message: 'Order not found' });
    }

    const oldStatus = order.status;
    order.status = status;

    // Track who cancelled the order - use new cancellation states
    if (status === 'cancelled_by_tailor' || status === 'cancelled') {
      order.cancelledBy = 'tailor';
      if (status === 'cancelled') {
        // Convert generic cancelled to cancelled_by_tailor
        order.status = 'cancelled_by_tailor';
      }
      if (req.body.cancellationReason) {
        order.cancellationReason = req.body.cancellationReason;
      }
    }
    
    // Handle on_hold state
    if (status === 'on_hold') {
      if (req.body.reason) {
        order.cancellationReason = req.body.reason; // Reuse field for hold reason
      }
    }

    if (status === 'delivered') {
      order.completedAt = new Date();
      await Tailor.findByIdAndUpdate(tailor._id, { $inc: { completedOrders: 1 } });

      // Award loyalty points when order is delivered
      try {
        let loyalty = await Loyalty.findOne({ userId: order.customerId });
        if (!loyalty) {
          loyalty = await Loyalty.create({
            userId: order.customerId,
            points: 0,
            tier: 'bronze'
          });
        }

        const orderAmount = order.pricing?.totalAmount || order.pricing?.servicePrice || 0;
        const pointsToAward = Math.max(Math.floor(orderAmount), 10);
        
        loyalty.addPoints(
          pointsToAward,
          'earned',
          order._id,
          `Order #${order.orderNumber} completed`,
          365
        );
        loyalty.totalSpent += orderAmount;
        loyalty.totalOrders += 1;
        await loyalty.save();
      } catch (loyaltyError) {
        console.error('Failed to award loyalty points:', loyaltyError);
      }

      // Complete referral if this is first order
      try {
        const referral = await Referral.findOne({ 
          referredId: order.customerId,
          status: 'active'
        });
        
        if (referral && referral.status === 'active') {
          const customerOrderCount = await Order.countDocuments({
            customerId: order.customerId,
            status: 'delivered'
          });

          if (customerOrderCount === 1) {
            referral.status = 'completed';
            referral.completedAt = new Date();
            referral.rewardEarned = (referral.rewardEarned || 0) + 25;
            
            const referrerLoyalty = await Loyalty.findOne({ userId: referral.referrerId }) ||
              await Loyalty.create({ userId: referral.referrerId, points: 0, tier: 'bronze' });
            referrerLoyalty.addPoints(25, 'earned', order._id, `Referral completed - Order #${order.orderNumber}`);
            await referrerLoyalty.save();
            
            await referral.save();
          }
        }
      } catch (referralError) {
        console.error('Failed to update referral:', referralError);
      }
    }

    // Create pending payment when order is accepted (or when status changes to 'ready')
    if ((status === 'accepted' && oldStatus === 'pending') || (status === 'ready' && oldStatus !== 'ready')) {
      try {
        const Payment = require('../models/Payment');
        // Check if payment already exists for this order
        const existingPayment = await Payment.findOne({ 
          orderId: order._id,
          status: 'pending'
        });
        
        if (!existingPayment) {
          // Create pending payment
          const finalAmount = order.pricing?.totalAmount || order.pricing?.servicePrice || 0;
          const advancePaid = order.pricing?.advancePaid || 0;
          
          // When accepted, create pending payment for full amount (or remaining if advance paid)
          // When ready, create pending payment for final payment
          let amountDue = finalAmount - advancePaid;
          let paymentType = 'full';
          
          if (status === 'ready') {
            paymentType = advancePaid > 0 ? 'final' : 'full';
          } else if (status === 'accepted') {
            // For accepted orders, can allow advance payment or full payment
            paymentType = advancePaid > 0 ? 'final' : 'full';
          }
          
          if (amountDue > 0) {
            const pendingPayment = await Payment.create({
              orderId: order._id,
              customerId: order.customerId,
              tailorId: order.tailorId,
              paymentType,
              amount: amountDue,
              status: 'pending'
            });
            
            // Emit socket event to notify both customer and tailor about pending payment
            const io = req.app.get('io');
            if (io) {
              // Notify customer
              io.to(`user-${order.customerId}`).emit('pending-payment-created', {
                paymentId: pendingPayment._id,
                orderId: order._id,
                orderNumber: order.orderNumber,
                amount: amountDue,
                status: order.status
              });
              
              // Also notify tailor about pending payment
              const tailor = await Tailor.findById(order.tailorId).populate('userId', '_id');
              if (tailor && tailor.userId) {
                io.to(`user-${tailor.userId._id || tailor.userId}`).emit('pending-payment-created', {
                  paymentId: pendingPayment._id,
                  orderId: order._id,
                  orderNumber: order.orderNumber,
                  amount: amountDue,
                  status: order.status
                });
              }
            }
          }
        }
      } catch (paymentError) {
        console.error('Failed to create pending payment:', paymentError);
        // Don't fail the status update if payment creation fails
      }
    }

    await order.save();

    // Send notification to customer about status change
    if (status === 'delivered' || status === 'ready') {
      try {
        const { sendNotification } = require('../utils/notifications');
        await sendNotification({
          userId: order.customerId,
          type: 'order',
          title: `Order ${status === 'delivered' ? 'Delivered' : 'Ready'}`,
          message: `Your order #${order.orderNumber} has been ${status === 'delivered' ? 'delivered' : 'marked as ready'}`,
          link: `/customer/orders/${order._id}`,
          relatedId: order._id,
          emailData: {
            template: 'orderStatusUpdate',
            data: {
              customerName: (await User.findById(order.customerId))?.name || 'Customer',
              orderNumber: order.orderNumber,
              status: status,
              orderLink: `${process.env.FRONTEND_URL || 'http://localhost:3000'}/customer/orders/${order._id}`
            }
          },
          smsMessage: `Order #${order.orderNumber} has been ${status === 'delivered' ? 'delivered' : 'marked as ready'}`,
          urgent: status === 'delivered'
        });
      } catch (notifError) {
        console.error('Failed to send status notification:', notifError);
      }
    }

    // Emit socket events for real-time order management
    const io = req.app.get('io');
    if (io) {
      const eventPayload = {
        orderId: order._id,
        orderNumber: order.orderNumber,
        status: order.status,
        oldStatus: oldStatus,
        timestamp: new Date().toISOString()
      };
      
      // Notify customer about status change
      io.to(`user-${order.customerId}`).emit('order-status-changed', eventPayload);
      
      // Also notify tailor (refresh their orders list)
      io.to(`user-${req.user.id}`).emit('order-status-changed', eventPayload);
      
      // Emit to admin room for monitoring
      io.to('admin-room').emit('order-update', eventPayload);
      
      // Specific events for key milestones
      if (order.status === 'quote_sent') {
        io.to(`user-${order.customerId}`).emit('order-quote-sent', eventPayload);
      }
      if (order.status === 'in_production') {
        io.to(`user-${order.customerId}`).emit('order-production-started', eventPayload);
      }
      if (order.status === 'fitting_scheduled') {
        io.to(`user-${order.customerId}`).emit('order-fitting-scheduled', eventPayload);
      }
      if (order.status === 'ready_for_delivery') {
        io.to(`user-${order.customerId}`).emit('order-ready', eventPayload);
      }
      if (order.status === 'delivered') {
        io.to(`user-${order.customerId}`).emit('order-delivered', eventPayload);
      }
      if (order.status === 'order_closed') {
        io.to(`user-${order.customerId}`).emit('order-closed', eventPayload);
        io.to(`user-${req.user.id}`).emit('order-closed', eventPayload);
      }
      if (order.status === 'cancelled_by_tailor') {
        io.to(`user-${order.customerId}`).emit('order-cancelled', {
          ...eventPayload,
          cancelledBy: 'tailor',
          reason: order.cancellationReason
        });
      }
      if (order.status === 'on_hold') {
        io.to(`user-${order.customerId}`).emit('order-on-hold', {
          ...eventPayload,
          reason: order.cancellationReason
        });
      }
    }

    res.json({
      success: true,
      order
    });
  } catch (error) {
    console.error('Update order status error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/tailors/earnings
// @desc    Get tailor earnings
// @access  Private (Tailor)
router.get('/earnings', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const tailor = await Tailor.findOne({ userId: req.user.id });
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const payments = await Payment.find({ tailorId: tailor._id, status: 'completed' })
      .populate('orderId', 'orderNumber')
      .sort({ createdAt: -1 });

    const totalEarnings = payments.reduce((sum, p) => sum + (p.amount || 0), 0);

    res.json({
      success: true,
      earnings: {
        payments,
        totalEarnings
      }
    });
  } catch (error) {
    console.error('Get earnings error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/tailors/appointments
// @desc    Get tailor appointments
// @access  Private (Tailor)
router.get('/appointments', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const { startDate, endDate, status } = req.query;
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const query = { tailorId: tailor._id };
    
    if (startDate && endDate) {
      query.startTime = {
        $gte: new Date(startDate),
        $lte: new Date(endDate)
      };
    }
    
    if (status) {
      query.status = status;
    }

    const appointments = await Appointment.find(query)
      .populate('customerId', 'name email phone')
      .populate('serviceId', 'name price')
      .populate('orderId', 'orderNumber')
      .sort({ startTime: 1 });

    res.json({
      success: true,
      appointments
    });
  } catch (error) {
    console.error('Get appointments error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/tailors/appointments
// @desc    Create appointment
// @access  Private (Tailor)
router.post('/appointments', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    // Check for conflicts
    const conflicting = await Appointment.findOne({
      tailorId: tailor._id,
      status: { $nin: ['cancelled'] },
      $or: [
        {
          startTime: { $lt: new Date(req.body.endTime) },
          endTime: { $gt: new Date(req.body.startTime) }
        }
      ]
    });

    if (conflicting) {
      return res.status(400).json({ 
        message: 'Appointment conflicts with existing appointment',
        conflictingAppointment: conflicting._id
      });
    }

    const appointment = await Appointment.create({
      ...req.body,
      tailorId: tailor._id
    });

    const populated = await Appointment.findById(appointment._id)
      .populate('customerId', 'name email phone')
      .populate('serviceId', 'name price');

    // Create notification for customer
    const Notification = require('../models/Notification');
    try {
      await Notification.create({
        userId: req.body.customerId,
        type: 'order',
        title: 'Appointment Scheduled',
        message: `You have an appointment scheduled with ${tailor.businessName} on ${new Date(req.body.startTime).toLocaleDateString()}`,
        link: `/customer/appointments`,
        relatedId: appointment._id
      });
    } catch (notifError) {
      console.error('Failed to create notification:', notifError);
    }

    res.status(201).json({
      success: true,
      appointment: populated
    });
  } catch (error) {
    console.error('Create appointment error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/tailors/appointments/:id
// @desc    Update appointment
// @access  Private (Tailor)
router.put('/appointments/:id', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const appointment = await Appointment.findOne({
      _id: req.params.id,
      tailorId: tailor._id
    });

    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found' });
    }

    // Check for conflicts if time changed
    if (req.body.startTime || req.body.endTime) {
      const startTime = req.body.startTime ? new Date(req.body.startTime) : appointment.startTime;
      const endTime = req.body.endTime ? new Date(req.body.endTime) : appointment.endTime;

      const conflicting = await Appointment.findOne({
        tailorId: tailor._id,
        _id: { $ne: appointment._id },
        status: { $nin: ['cancelled'] },
        $or: [
          {
            startTime: { $lt: endTime },
            endTime: { $gt: startTime }
          }
        ]
      });

      if (conflicting) {
        return res.status(400).json({ 
          message: 'Appointment conflicts with existing appointment'
        });
      }
    }

    Object.keys(req.body).forEach(key => {
      if (req.body[key] !== undefined) {
        appointment[key] = req.body[key];
      }
    });

    await appointment.save();

    const populated = await Appointment.findById(appointment._id)
      .populate('customerId', 'name email phone')
      .populate('serviceId', 'name price')
      .populate('orderId', 'orderNumber');

    res.json({
      success: true,
      appointment: populated
    });
  } catch (error) {
    console.error('Update appointment error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   DELETE /api/tailors/appointments/:id
// @desc    Cancel appointment
// @access  Private (Tailor)
router.delete('/appointments/:id', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const appointment = await Appointment.findOne({
      _id: req.params.id,
      tailorId: tailor._id
    });

    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found' });
    }

    appointment.status = 'cancelled';
    await appointment.save();

    res.json({
      success: true,
      message: 'Appointment cancelled'
    });
  } catch (error) {
    console.error('Cancel appointment error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/tailors/appointments/availability
// @desc    Check available time slots
// @access  Private (Tailor)
router.get('/appointments/availability', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const { date, duration = 60 } = req.query; // duration in minutes
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    if (!date) {
      return res.status(400).json({ message: 'Date is required' });
    }

    const selectedDate = new Date(date);
    const startOfDay = new Date(selectedDate.setHours(9, 0, 0, 0)); // 9 AM
    const endOfDay = new Date(selectedDate.setHours(18, 0, 0, 0)); // 6 PM

    // Get existing appointments for the day
    const existingAppointments = await Appointment.find({
      tailorId: tailor._id,
      status: { $nin: ['cancelled'] },
      startTime: {
        $gte: startOfDay,
        $lte: endOfDay
      }
    }).sort({ startTime: 1 });

    // Generate available slots (every 30 minutes from 9 AM to 6 PM)
    const availableSlots = [];
    const slotDuration = 30; // minutes
    let currentTime = new Date(startOfDay);

    while (currentTime < endOfDay) {
      const slotEnd = new Date(currentTime.getTime() + duration * 60 * 1000);
      
      // Check if this slot conflicts with existing appointments
      const hasConflict = existingAppointments.some(apt => {
        return (apt.startTime < slotEnd && apt.endTime > currentTime);
      });

      if (!hasConflict && slotEnd <= endOfDay) {
        availableSlots.push({
          start: new Date(currentTime),
          end: new Date(slotEnd)
        });
      }

      currentTime = new Date(currentTime.getTime() + slotDuration * 60 * 1000);
    }

    res.json({
      success: true,
      date: date,
      availableSlots,
      existingAppointments: existingAppointments.map(apt => ({
        _id: apt._id,
        startTime: apt.startTime,
        endTime: apt.endTime,
        title: apt.title,
        customer: apt.customerId
      }))
    });
  } catch (error) {
    console.error('Get availability error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/tailors/invoices
// @desc    Get tailor invoices
// @access  Private (Tailor)
router.get('/invoices', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const { status, page = 1, limit = 10 } = req.query;
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const query = { tailorId: tailor._id };
    if (status) {
      query.status = status;
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const invoices = await Invoice.find(query)
      .populate('customerId', 'name email')
      .populate('orderId', 'orderNumber')
      .sort({ issueDate: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Invoice.countDocuments(query);

    res.json({
      success: true,
      invoices,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get invoices error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/tailors/invoices
// @desc    Create invoice
// @access  Private (Tailor)
router.post('/invoices', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    // Calculate totals
    const subtotal = req.body.items.reduce((sum, item) => {
      const itemTotal = (item.unitPrice || 0) * (item.quantity || 1);
      item.total = itemTotal;
      return sum + itemTotal;
    }, 0);

    const taxAmount = (subtotal - (req.body.discount || 0)) * (req.body.taxRate || 0) / 100;
    const total = subtotal - (req.body.discount || 0) + taxAmount;

    const invoice = await Invoice.create({
      ...req.body,
      tailorId: tailor._id,
      subtotal,
      taxAmount,
      total
    });

    const populated = await Invoice.findById(invoice._id)
      .populate('customerId', 'name email')
      .populate('orderId', 'orderNumber');

    res.status(201).json({
      success: true,
      invoice: populated
    });
  } catch (error) {
    console.error('Create invoice error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/tailors/invoices/:id
// @desc    Get invoice details
// @access  Private (Tailor)
router.get('/invoices/:id', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const invoice = await Invoice.findOne({
      _id: req.params.id,
      tailorId: tailor._id
    })
      .populate('customerId', 'name email phone address')
      .populate('orderId', 'orderNumber')
      .populate('tailorId', 'businessName location');

    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }

    res.json({
      success: true,
      invoice
    });
  } catch (error) {
    console.error('Get invoice error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/tailors/invoices/:id/pdf
// @desc    Download invoice as PDF
// @access  Private (Tailor)
router.get('/invoices/:id/pdf', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const invoice = await Invoice.findOne({
      _id: req.params.id,
      tailorId: tailor._id
    })
      .populate('customerId', 'name email phone address')
      .populate('orderId', 'orderNumber serviceId')
      .populate('tailorId', 'businessName location');

    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }

    const { generateInvoicePDF } = require('../utils/pdfGenerator');
    const pdfBuffer = await generateInvoicePDF(invoice, invoice.tailorId, invoice.customerId);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="invoice-${invoice.invoiceNumber}.pdf"`);
    res.send(pdfBuffer);
  } catch (error) {
    console.error('Generate invoice PDF error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/tailors/invoices/:id/status
// @desc    Update invoice status
// @access  Private (Tailor)
router.put('/invoices/:id/status', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const { status } = req.body;
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const invoice = await Invoice.findOne({
      _id: req.params.id,
      tailorId: tailor._id
    });

    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }

    invoice.status = status;
    if (status === 'paid') {
      invoice.paymentDate = new Date();
    }
    await invoice.save();

    res.json({
      success: true,
      invoice
    });
  } catch (error) {
    console.error('Update invoice status error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/tailors/expenses
// @desc    Get tailor expenses
// @access  Private (Tailor)
router.get('/expenses', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const { category, startDate, endDate, page = 1, limit = 20 } = req.query;
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const query = { tailorId: tailor._id };

    if (category) {
      query.category = category;
    }

    if (startDate && endDate) {
      query.expenseDate = {
        $gte: new Date(startDate),
        $lte: new Date(endDate)
      };
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const expenses = await Expense.find(query)
      .sort({ expenseDate: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Expense.countDocuments(query);
    
    // Calculate totals
    const allExpenses = await Expense.find(query);
    const totalAmount = allExpenses.reduce((sum, exp) => sum + (exp.amount || 0), 0);
    const byCategory = {};
    allExpenses.forEach(exp => {
      byCategory[exp.category] = (byCategory[exp.category] || 0) + exp.amount;
    });

    res.json({
      success: true,
      expenses,
      summary: {
        totalAmount,
        totalCount: total,
        byCategory
      },
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get expenses error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/tailors/expenses
// @desc    Create expense
// @access  Private (Tailor)
router.post('/expenses', authenticate, authorize('tailor', 'admin'), upload.single('receipt'), async (req, res) => {
  try {
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const expenseData = {
      ...req.body,
      tailorId: tailor._id
    };

    if (req.file) {
      expenseData.receipt = {
        url: `/uploads/${req.file.filename}`,
        filename: req.file.originalname
      };
    }

    const expense = await Expense.create(expenseData);

    res.status(201).json({
      success: true,
      expense
    });
  } catch (error) {
    console.error('Create expense error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/tailors/finances/summary
// @desc    Get financial summary
// @access  Private (Tailor)
router.get('/finances/summary', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const dateFilter = {};
    if (startDate && endDate) {
      dateFilter.createdAt = {
        $gte: new Date(startDate),
        $lte: new Date(endDate)
      };
    }

    // Get revenue from paid invoices and orders
    const paidInvoices = await Invoice.find({
      tailorId: tailor._id,
      status: 'paid',
      ...dateFilter
    });

    const revenue = paidInvoices.reduce((sum, inv) => sum + (inv.total || 0), 0);

    // Get expenses
    const expenseFilter = {};
    if (startDate && endDate) {
      expenseFilter.expenseDate = {
        $gte: new Date(startDate),
        $lte: new Date(endDate)
      };
    }

    const expenses = await Expense.find({
      tailorId: tailor._id,
      ...expenseFilter
    });

    const totalExpenses = expenses.reduce((sum, exp) => sum + (exp.amount || 0), 0);

    // Get pending invoices
    const pendingInvoices = await Invoice.find({
      tailorId: tailor._id,
      status: { $in: ['sent', 'draft'] },
      ...dateFilter
    });

    const pendingAmount = pendingInvoices.reduce((sum, inv) => sum + (inv.total || 0), 0);

    // Expenses by category
    const expensesByCategory = {};
    expenses.forEach(exp => {
      expensesByCategory[exp.category] = (expensesByCategory[exp.category] || 0) + exp.amount;
    });

    res.json({
      success: true,
      summary: {
        revenue: parseFloat(revenue.toFixed(2)),
        expenses: parseFloat(totalExpenses.toFixed(2)),
        netProfit: parseFloat((revenue - totalExpenses).toFixed(2)),
        pendingInvoices: pendingInvoices.length,
        pendingAmount: parseFloat(pendingAmount.toFixed(2)),
        expensesByCategory
      }
    });
  } catch (error) {
    console.error('Get financial summary error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/tailors/clients
// @desc    Get tailor clients
// @access  Private (Tailor)
router.get('/clients', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const { status, tag, search, page = 1, limit = 20 } = req.query;
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const query = { tailorId: tailor._id };

    if (status) {
      query.status = status;
    }

    if (tag) {
      query.tags = { $in: [tag] };
    }

    if (search) {
      // Search in customer name - need to populate first
      const customers = await User.find({
        $or: [
          { name: { $regex: search, $options: 'i' } },
          { email: { $regex: search, $options: 'i' } }
        ]
      }).select('_id');
      query.customerId = { $in: customers.map(c => c._id) };
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const clients = await Client.find(query)
      .populate('customerId', 'name email phone avatar')
      .populate('notes.createdBy', 'name')
      .sort({ lastOrderDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Client.countDocuments(query);

    res.json({
      success: true,
      clients,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get clients error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/tailors/clients/:id
// @desc    Get client details
// @access  Private (Tailor)
router.get('/clients/:id', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const client = await Client.findOne({
      _id: req.params.id,
      tailorId: tailor._id
    })
      .populate('customerId', 'name email phone address avatar')
      .populate('notes.createdBy', 'name');

    if (!client) {
      return res.status(404).json({ message: 'Client not found' });
    }

    // Get related orders
    const orders = await Order.find({
      tailorId: tailor._id,
      customerId: client.customerId._id
    })
      .populate('serviceId', 'name price')
      .sort({ createdAt: -1 })
      .limit(10);

    // Get related invoices
    const invoices = await Invoice.find({
      tailorId: tailor._id,
      customerId: client.customerId._id
    })
      .sort({ issueDate: -1 })
      .limit(10);

    res.json({
      success: true,
      client,
      orders,
      invoices
    });
  } catch (error) {
    console.error('Get client error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/tailors/clients
// @desc    Create or update client
// @access  Private (Tailor)
router.post('/clients', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    // Update stats from orders
    const orders = await Order.find({
      tailorId: tailor._id,
      customerId: req.body.customerId
    });

    const totalOrders = orders.length;
    const totalSpent = orders.reduce((sum, o) => 
      sum + (o.pricing?.totalAmount || o.pricing?.servicePrice || 0), 0
    );
    const lastOrderDate = orders.length > 0 
      ? orders.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0].createdAt
      : null;

    let client = await Client.findOne({
      tailorId: tailor._id,
      customerId: req.body.customerId
    });

    if (client) {
      // Update existing client
      Object.keys(req.body).forEach(key => {
        if (req.body[key] !== undefined && key !== 'customerId') {
          client[key] = req.body[key];
        }
      });
      client.totalOrders = totalOrders;
      client.totalSpent = totalSpent;
      client.averageOrderValue = totalOrders > 0 ? totalSpent / totalOrders : 0;
      if (lastOrderDate) {
        client.lastOrderDate = lastOrderDate;
      }
    } else {
      // Create new client
      client = await Client.create({
        ...req.body,
        tailorId: tailor._id,
        totalOrders,
        totalSpent,
        averageOrderValue: totalOrders > 0 ? totalSpent / totalOrders : 0,
        lastOrderDate
      });
    }

    await client.save();

    const populated = await Client.findById(client._id)
      .populate('customerId', 'name email phone avatar')
      .populate('notes.createdBy', 'name');

    res.json({
      success: true,
      client: populated
    });
  } catch (error) {
    console.error('Create/update client error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/tailors/clients/:id/notes
// @desc    Add note to client
// @access  Private (Tailor)
router.post('/clients/:id/notes', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const client = await Client.findOne({
      _id: req.params.id,
      tailorId: tailor._id
    });

    if (!client) {
      return res.status(404).json({ message: 'Client not found' });
    }

    client.notes.push({
      note: req.body.note,
      createdBy: req.user.id
    });
    client.lastContactDate = new Date();
    await client.save();

    const populated = await Client.findById(client._id)
      .populate('customerId', 'name email phone avatar')
      .populate('notes.createdBy', 'name');

    res.json({
      success: true,
      client: populated
    });
  } catch (error) {
    console.error('Add note error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/tailors/clients/:id/tags
// @desc    Update client tags
// @access  Private (Tailor)
router.put('/clients/:id/tags', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const { tags } = req.body;
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const client = await Client.findOne({
      _id: req.params.id,
      tailorId: tailor._id
    });

    if (!client) {
      return res.status(404).json({ message: 'Client not found' });
    }

    client.tags = tags || [];
    await client.save();

    res.json({
      success: true,
      client
    });
  } catch (error) {
    console.error('Update tags error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/tailors/clients/:id/status
// @desc    Update client status
// @access  Private (Tailor)
router.put('/clients/:id/status', authenticate, authorize('tailor', 'admin'), async (req, res) => {
  try {
    const { status } = req.body;
    const tailor = await Tailor.findOne({ userId: req.user.id });
    
    if (!tailor) {
      return res.status(404).json({ message: 'Tailor profile not found' });
    }

    const client = await Client.findOne({
      _id: req.params.id,
      tailorId: tailor._id
    });

    if (!client) {
      return res.status(404).json({ message: 'Client not found' });
    }

    client.status = status;
    await client.save();

    res.json({
      success: true,
      client
    });
  } catch (error) {
    console.error('Update status error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

module.exports = router;
