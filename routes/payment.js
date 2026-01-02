const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const Payment = require('../models/Payment');
const Order = require('../models/Order');
const Tailor = require('../models/Tailor');
const User = require('../models/User');

// Payment mode: Set to 'fake' for educational purposes, 'real' for production
const PAYMENT_MODE = process.env.PAYMENT_MODE || 'fake';
const USE_FAKE_PAYMENTS = PAYMENT_MODE === 'fake' || !process.env.STRIPE_SECRET_KEY;

// Only initialize Stripe if using real payments
let stripe = null;
if (!USE_FAKE_PAYMENTS) {
  stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
}

// Mock payment processing function (for educational purposes)
const processFakePayment = async (paymentId, amount) => {
  // Simulate payment processing delay
  await new Promise(resolve => setTimeout(resolve, 1500));
  
  // Generate fake transaction ID
  const fakeTransactionId = `fake_txn_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  
  return {
    id: fakeTransactionId,
    status: 'succeeded',
    amount: amount * 100, // Convert to cents for consistency
    currency: 'usd',
    created: Math.floor(Date.now() / 1000)
  };
};

// @route   POST /api/payments/create-intent
// @desc    Create payment intent (fake or real)
// @access  Private
router.post('/create-intent', authenticate, async (req, res) => {
  try {
    const { orderId, amount, paymentType } = req.body;

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ message: 'Order not found' });
    }

    if (order.customerId.toString() !== req.user.id.toString()) {
      return res.status(403).json({ message: 'Access denied' });
    }

    let paymentIntentId;
    let clientSecret;

    if (USE_FAKE_PAYMENTS) {
      // FAKE PAYMENT MODE (Educational Purpose Only)
      // Generate fake payment intent ID
      paymentIntentId = `fake_intent_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      clientSecret = `fake_client_secret_${paymentIntentId}`;
      
      console.log('⚠️  USING FAKE PAYMENT MODE - FOR EDUCATIONAL PURPOSES ONLY');
    } else {
      // REAL PAYMENT MODE - Stripe
      const paymentIntent = await stripe.paymentIntents.create({
        amount: amount * 100, // Convert to cents
        currency: 'usd',
        metadata: {
          orderId: orderId.toString(),
          customerId: req.user.id.toString(),
          paymentType
        }
      });
      paymentIntentId = paymentIntent.id;
      clientSecret = paymentIntent.client_secret;
    }

    // Create payment record
    const payment = await Payment.create({
      orderId,
      customerId: req.user.id,
      tailorId: order.tailorId,
      paymentType,
      amount,
      paymentMethod: USE_FAKE_PAYMENTS ? 'cash' : 'stripe',
      stripePaymentIntentId: paymentIntentId,
      status: 'pending'
    });

    res.json({
      success: true,
      clientSecret,
      paymentId: payment._id,
      isFakePayment: USE_FAKE_PAYMENTS,
      message: USE_FAKE_PAYMENTS ? '⚠️ Fake payment mode enabled (Educational purpose only)' : undefined
    });
  } catch (error) {
    console.error('Create payment intent error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/payments/process
// @desc    Process payment directly (for mock payments - one button click)
// @access  Private
router.post('/process', authenticate, async (req, res) => {
  try {
    const { orderId, amount, paymentType } = req.body;

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ message: 'Order not found' });
    }

    if (order.customerId.toString() !== req.user.id.toString()) {
      return res.status(403).json({ message: 'Access denied' });
    }

    // Check if payment already exists for this order and payment type
    const existingPayment = await Payment.findOne({ 
      orderId, 
      paymentType,
      status: 'completed' 
    });

    if (existingPayment) {
      return res.status(400).json({ message: 'Payment already processed for this order' });
    }

    // Create payment record
    let payment = await Payment.create({
      orderId,
      customerId: req.user.id,
      tailorId: order.tailorId,
      paymentType: paymentType || 'full',
      amount,
      paymentMethod: USE_FAKE_PAYMENTS ? 'cash' : 'stripe',
      status: USE_FAKE_PAYMENTS ? 'pending' : 'pending'
    });

    // Process payment immediately (mock for fake mode)
    let paymentIntent;
    if (USE_FAKE_PAYMENTS) {
      // FAKE PAYMENT MODE (Educational Purpose Only)
      console.log('⚠️  PROCESSING FAKE PAYMENT - FOR EDUCATIONAL PURPOSES ONLY');
      paymentIntent = await processFakePayment(payment._id, payment.amount);
    } else {
      // For real payments, would create Stripe payment intent here
      return res.status(400).json({ message: 'Real payment processing requires Stripe integration. Please use /create-intent endpoint.' });
    }

    if (paymentIntent.status === 'succeeded') {
      payment.status = 'completed';
      payment.transactionId = paymentIntent.id;
      payment.processedAt = new Date();
      await payment.save();

      // Track old status for Socket.io events
      const oldOrderStatus = order.status;
      
      if (payment.paymentType === 'advance') {
        order.paymentStatus = 'advance-paid';
        if (!order.pricing) order.pricing = {};
        order.pricing.advancePaid = payment.amount;
        // Transition from design_confirmed to advance_paid
        if (order.status === 'design_confirmed') {
          order.status = 'advance_paid';
        }
      } else if (payment.paymentType === 'final') {
        order.paymentStatus = 'fully-paid';
        if (!order.pricing) order.pricing = {};
        order.pricing.finalAmount = payment.amount;
        // When final payment is made, transition to balance_paid (not delivered)
        if (order.status === 'ready_for_delivery') {
          order.status = 'balance_paid';
        }
      } else {
        // For regular payment (full payment), set order status appropriately
        order.paymentStatus = 'fully-paid';
        if (order.status === 'ready_for_delivery') {
          order.status = 'balance_paid';
        } else if (order.status === 'design_confirmed') {
          // Full payment upfront - skip advance
          order.status = 'advance_paid';
          if (!order.pricing) order.pricing = {};
          order.pricing.advancePaid = payment.amount;
        }
      }

      await order.save();

      // Update tailor earnings and completed orders count
      const tailor = await Tailor.findById(payment.tailorId).populate('userId', '_id name');
      const oldEarnings = tailor.totalEarnings || 0;
      tailor.totalEarnings = (tailor.totalEarnings || 0) + payment.amount;
      
      // Increment completed orders if order is now delivered
      if (order.status === 'delivered' && oldOrderStatus !== 'delivered') {
        tailor.completedOrders = (tailor.completedOrders || 0) + 1;
      }
      
      await tailor.save();
      
      // Calculate new total earnings for Socket.io event
      const newTotalEarnings = tailor.totalEarnings;

      // Emit socket events
      const io = req.app.get('io');
      if (io) {
        // Enhanced payment-confirmed event with complete payment data
        io.to(`user-${payment.customerId}`).emit('payment-confirmed', {
          paymentId: payment._id,
          orderId: order._id,
          orderNumber: order.orderNumber,
          amount: payment.amount,
          orderStatus: order.status,
          paymentStatus: order.paymentStatus,
          transactionId: payment.transactionId,
          paymentType: payment.paymentType,
          processedAt: payment.processedAt,
          timestamp: new Date().toISOString()
        });
        
        // Notify customer of order status change
        if (order.status !== oldOrderStatus) {
          io.to(`user-${payment.customerId}`).emit('order-status-changed', {
            orderId: order._id,
            orderNumber: order.orderNumber,
            status: order.status,
            oldStatus: oldOrderStatus,
            paymentType: payment.paymentType,
            timestamp: new Date().toISOString()
          });
          
          // Specific events for payment milestones
          if (order.status === 'advance_paid') {
            io.to(`user-${payment.customerId}`).emit('order-advance-paid', {
              orderId: order._id,
              orderNumber: order.orderNumber,
              amount: payment.amount
            });
          }
          if (order.status === 'balance_paid') {
            io.to(`user-${payment.customerId}`).emit('order-balance-paid', {
              orderId: order._id,
              orderNumber: order.orderNumber,
              amount: payment.amount
            });
          }
        }
        
        // Enhanced payment-received event with finance data for tailor
        io.to(`user-${tailor.userId._id || tailor.userId}`).emit('payment-received', {
          paymentId: payment._id,
          orderId: order._id,
          orderNumber: order.orderNumber,
          amount: payment.amount,
          orderStatus: order.status,
          oldOrderStatus: oldOrderStatus,
          tailorEarnings: {
            previousTotal: oldEarnings,
            newTotal: newTotalEarnings,
            increment: payment.amount
          },
          orderCompleted: order.status === 'delivered'
        });
        
        // Emit finance-updated event for tailor finance page
        io.to(`user-${tailor.userId._id || tailor.userId}`).emit('finance-updated', {
          paymentId: payment._id,
          orderId: order._id,
          orderNumber: order.orderNumber,
          amount: payment.amount,
          totalEarnings: newTotalEarnings,
          previousEarnings: oldEarnings,
          timestamp: new Date().toISOString()
        });
        
        // Emit order-status-changed for tailor
        if (order.status !== oldOrderStatus) {
          io.to(`user-${tailor.userId._id || tailor.userId}`).emit('order-status-changed', {
            orderId: order._id,
            orderNumber: order.orderNumber,
            status: order.status,
            oldStatus: oldOrderStatus,
            paymentType: payment.paymentType,
            timestamp: new Date().toISOString()
          });
          
          // Specific events for payment milestones
          if (order.status === 'advance_paid') {
            io.to(`user-${tailor.userId._id || tailor.userId}`).emit('order-advance-paid', {
              orderId: order._id,
              orderNumber: order.orderNumber,
              amount: payment.amount,
              totalEarnings: newTotalEarnings
            });
          }
          if (order.status === 'balance_paid') {
            io.to(`user-${tailor.userId._id || tailor.userId}`).emit('order-balance-paid', {
            orderId: order._id,
            orderNumber: order.orderNumber,
            amount: payment.amount,
            totalEarnings: newTotalEarnings
          });
        }
        }
        
        // Emit to admin room for monitoring
        io.to('admin-room').emit('payment-processed', {
          paymentId: payment._id,
          orderId: order._id,
          orderNumber: order.orderNumber,
          amount: payment.amount,
          orderStatus: order.status,
          paymentType: payment.paymentType
        });
      }

      res.json({
        success: true,
        payment: {
          id: payment._id,
          transactionId: payment.transactionId,
          amount: payment.amount,
          status: payment.status,
          orderStatus: order.status
        },
        message: USE_FAKE_PAYMENTS ? '⚠️ Mock payment processed successfully (Educational purpose only)' : 'Payment processed successfully'
      });
    } else {
      payment.status = 'failed';
      await payment.save();
      return res.status(400).json({ message: 'Payment processing failed' });
    }
  } catch (error) {
    console.error('Process payment error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/payments/confirm
// @desc    Confirm payment (fake or real)
// @access  Private
router.post('/confirm', authenticate, async (req, res) => {
  try {
    const { paymentId } = req.body;

    const payment = await Payment.findById(paymentId);
    if (!payment) {
      return res.status(404).json({ message: 'Payment not found' });
    }

    let paymentIntent;

    if (USE_FAKE_PAYMENTS) {
      // FAKE PAYMENT MODE (Educational Purpose Only)
      console.log('⚠️  PROCESSING FAKE PAYMENT - FOR EDUCATIONAL PURPOSES ONLY');
      paymentIntent = await processFakePayment(payment._id, payment.amount);
    } else {
      // REAL PAYMENT MODE - Verify payment with Stripe
      paymentIntent = await stripe.paymentIntents.retrieve(payment.stripePaymentIntentId);
    }

    if (paymentIntent.status === 'succeeded') {
      payment.status = 'completed';
      payment.transactionId = paymentIntent.id;
      payment.processedAt = new Date();
      await payment.save();

      const order = await Order.findById(payment.orderId);
      
      // Track old status for Socket.io events
      const oldOrderStatus = order.status;
      
      if (payment.paymentType === 'advance') {
        order.paymentStatus = 'advance-paid';
        order.pricing.advancePaid = payment.amount;
        // Transition from design_confirmed to advance_paid
        if (order.status === 'design_confirmed') {
          order.status = 'advance_paid';
        }
      } else if (payment.paymentType === 'final') {
        order.paymentStatus = 'fully-paid';
        order.pricing.finalAmount = payment.amount;
        // When final payment is made, transition to balance_paid (not delivered)
        if (order.status === 'ready_for_delivery') {
          order.status = 'balance_paid';
        }
      } else {
        // For regular payment (full payment), set order status appropriately
        order.paymentStatus = 'fully-paid';
        if (order.status === 'ready_for_delivery') {
          order.status = 'balance_paid';
        } else if (order.status === 'design_confirmed') {
          // Full payment upfront - skip advance
          order.status = 'advance_paid';
          if (!order.pricing) order.pricing = {};
          order.pricing.advancePaid = payment.amount;
        }
      }

      await order.save();

      // Update tailor earnings and completed orders count
      const tailor = await Tailor.findById(payment.tailorId).populate('userId', '_id name');
      const oldEarnings = tailor.totalEarnings || 0;
      tailor.totalEarnings = (tailor.totalEarnings || 0) + payment.amount;
      
      // Increment completed orders if order is now delivered
      if (order.status === 'delivered' && oldOrderStatus !== 'delivered') {
        tailor.completedOrders = (tailor.completedOrders || 0) + 1;
      }
      
      await tailor.save();
      
      // Calculate new total earnings for Socket.io event
      const newTotalEarnings = tailor.totalEarnings;

      // Emit socket event
      const io = req.app.get('io');
      if (io) {
        // Enhanced payment-confirmed event with complete payment data
        io.to(`user-${payment.customerId}`).emit('payment-confirmed', {
          paymentId: payment._id,
          orderId: order._id,
          orderNumber: order.orderNumber,
          amount: payment.amount,
          orderStatus: order.status,
          paymentStatus: order.paymentStatus,
          transactionId: payment.transactionId,
          paymentType: payment.paymentType,
          processedAt: payment.processedAt,
          timestamp: new Date().toISOString()
        });
        
        // Notify customer of order status change
        if (order.status !== oldOrderStatus) {
          io.to(`user-${payment.customerId}`).emit('order-status-changed', {
            orderId: order._id,
            orderNumber: order.orderNumber,
            status: order.status,
            oldStatus: oldOrderStatus,
            paymentType: payment.paymentType,
            timestamp: new Date().toISOString()
          });
          
          // Specific events for payment milestones
          if (order.status === 'advance_paid') {
            io.to(`user-${payment.customerId}`).emit('order-advance-paid', {
              orderId: order._id,
              orderNumber: order.orderNumber,
              amount: payment.amount
            });
          }
          if (order.status === 'balance_paid') {
            io.to(`user-${payment.customerId}`).emit('order-balance-paid', {
              orderId: order._id,
              orderNumber: order.orderNumber,
              amount: payment.amount
            });
          }
        }
        
        // Enhanced payment-received event with finance data
        io.to(`user-${tailor.userId}`).emit('payment-received', {
          paymentId: payment._id,
          orderId: order._id,
          orderNumber: order.orderNumber,
          amount: payment.amount,
          orderStatus: order.status,
          oldOrderStatus: oldOrderStatus,
          tailorEarnings: {
            previousTotal: oldEarnings,
            newTotal: newTotalEarnings,
            increment: payment.amount
          },
          orderCompleted: order.status === 'delivered'
        });
        
        // Emit finance-updated event for tailor finance page
        io.to(`user-${tailor.userId}`).emit('finance-updated', {
          paymentId: payment._id,
          orderId: order._id,
          orderNumber: order.orderNumber,
          amount: payment.amount,
          totalEarnings: newTotalEarnings,
          previousEarnings: oldEarnings,
          timestamp: new Date().toISOString()
        });
        
        // Notify tailor of order status change
        if (order.status !== oldOrderStatus) {
          io.to(`user-${tailor.userId}`).emit('order-status-changed', {
            orderId: order._id,
            orderNumber: order.orderNumber,
            status: order.status,
            oldStatus: oldOrderStatus,
            paymentType: payment.paymentType,
            timestamp: new Date().toISOString()
          });
          
          // Specific events for payment milestones
          if (order.status === 'advance_paid') {
            io.to(`user-${tailor.userId}`).emit('order-advance-paid', {
              orderId: order._id,
              orderNumber: order.orderNumber,
              amount: payment.amount,
              totalEarnings: newTotalEarnings
            });
          }
          if (order.status === 'balance_paid') {
            io.to(`user-${tailor.userId}`).emit('order-balance-paid', {
            orderId: order._id,
            orderNumber: order.orderNumber,
            amount: payment.amount,
            totalEarnings: newTotalEarnings
          });
          }
        }
        
        // Emit to admin room for monitoring
        io.to('admin-room').emit('payment-processed', {
          paymentId: payment._id,
          orderId: order._id,
          orderNumber: order.orderNumber,
          amount: payment.amount,
          orderStatus: order.status,
          paymentType: payment.paymentType
        });
      }

      res.json({
        success: true,
        payment,
        invoiceUrl: payment.invoiceUrl,
        isFakePayment: USE_FAKE_PAYMENTS,
        message: USE_FAKE_PAYMENTS ? '⚠️ Fake payment processed (Educational purpose only)' : undefined
      });
    } else {
      res.status(400).json({ message: 'Payment not completed' });
    }
  } catch (error) {
    console.error('Confirm payment error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/payments/:id/receipt
// @desc    Download payment receipt as PDF
// @access  Private
router.get('/:id/receipt', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid payment ID format' });
    }

    const payment = await Payment.findById(id)
      .populate('orderId')
      .populate({
        path: 'tailorId',
        select: 'businessName location userId',
        populate: {
          path: 'userId',
          select: '_id'
        }
      })
      .populate('customerId', 'name email phone address');

    if (!payment) {
      return res.status(404).json({ message: 'Payment not found' });
    }

    // Check authorization
    const isOwner = payment.customerId._id.toString() === req.user.id.toString();
    let isTailor = false;
    if (payment.tailorId && payment.tailorId.userId) {
      const tailorUserId = payment.tailorId.userId._id || payment.tailorId.userId;
      isTailor = tailorUserId.toString() === req.user.id.toString();
    }
    const isAdmin = req.user.role === 'admin';
    
    if (!isOwner && !isTailor && !isAdmin) {
      return res.status(403).json({ message: 'Access denied' });
    }

    // Get tailor info
    const tailor = await Tailor.findById(payment.tailorId._id)
      .populate('userId', 'name email');

    const { generateReceiptPDF } = require('../utils/pdfGenerator');
    const pdfBuffer = await generateReceiptPDF(payment, payment.orderId, tailor, payment.customerId);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="receipt-${payment.transactionId || payment._id.toString().slice(-8)}.pdf"`);
    res.send(pdfBuffer);
  } catch (error) {
    console.error('Generate receipt PDF error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/payments/mode
// @desc    Get current payment mode (for frontend display)
// @access  Public (no authentication required)
router.get('/mode', (req, res) => {
  try {
    res.json({
      mode: USE_FAKE_PAYMENTS ? 'fake' : 'real',
      message: USE_FAKE_PAYMENTS 
        ? '⚠️ Fake payment mode enabled - FOR EDUCATIONAL PURPOSES ONLY' 
        : 'Real payment mode (Stripe)',
      isFakePayment: USE_FAKE_PAYMENTS
    });
  } catch (error) {
    res.status(500).json({ 
      mode: 'unknown',
      isFakePayment: false,
      error: error.message 
    });
  }
});

// @route   GET /api/payments/:id
// @desc    Get payment details
// @access  Private
router.get('/:id', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    
    // Validate ObjectId format to prevent errors
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid payment ID format' });
    }

    const payment = await Payment.findById(id)
      .populate('orderId', 'orderNumber')
      .populate('customerId', 'name email')
      .populate({
        path: 'tailorId',
        select: 'businessName userId',
        populate: {
          path: 'userId',
          select: '_id'
        }
      });

    if (!payment) {
      return res.status(404).json({ message: 'Payment not found' });
    }

    // Check access
    const isOwner = payment.customerId._id.toString() === req.user.id.toString();
    // Fix: Compare tailor's userId (not tailorId) with req.user.id
    let isTailor = false;
    if (payment.tailorId && payment.tailorId.userId) {
      const tailorUserId = payment.tailorId.userId._id || payment.tailorId.userId;
      isTailor = tailorUserId.toString() === req.user.id.toString();
    }
    const isAdmin = req.user.role === 'admin';

    if (!isOwner && !isTailor && !isAdmin) {
      return res.status(403).json({ message: 'Access denied' });
    }

    res.json({
      success: true,
      payment
    });
  } catch (error) {
    console.error('Get payment error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/payments/:id/refund
// @desc    Initiate refund (fake or real)
// @access  Private (Admin or Customer)
router.post('/:id/refund', authenticate, async (req, res) => {
  try {
    const { id } = req.params;
    
    // Validate ObjectId format
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid payment ID format' });
    }

    const { reason } = req.body;
    const payment = await Payment.findById(id);

    if (!payment) {
      return res.status(404).json({ message: 'Payment not found' });
    }

    if (payment.status !== 'completed') {
      return res.status(400).json({ message: 'Payment not eligible for refund' });
    }

    if (USE_FAKE_PAYMENTS) {
      // FAKE REFUND MODE (Educational Purpose Only)
      console.log('⚠️  PROCESSING FAKE REFUND - FOR EDUCATIONAL PURPOSES ONLY');
      // Simulate refund processing delay
      await new Promise(resolve => setTimeout(resolve, 1000));
    } else {
      // REAL REFUND MODE - Create refund in Stripe
      const refund = await stripe.refunds.create({
        payment_intent: payment.stripePaymentIntentId,
        reason: 'requested_by_customer'
      });
    }

    payment.status = 'refunded';
    payment.refundReason = reason;
    await payment.save();

    const order = await Order.findById(payment.orderId);
    const oldOrderStatus = order.status;
    
    // Transition order through refund states
    if (['cancelled_by_customer', 'cancelled_by_tailor', 'cancelled'].includes(order.status)) {
      order.status = 'refund_initiated';
    } else {
      // If already initiated, complete it
      if (order.status === 'refund_initiated') {
        order.status = 'refund_completed';
      } else {
        order.status = 'refund_initiated';
      }
    }
    
    order.paymentStatus = 'refunded';
    await order.save();

    // Emit socket events for real-time updates
    const io = req.app.get('io');
    if (io) {
      const eventPayload = {
        paymentId: payment._id,
        orderId: order._id,
        orderNumber: order.orderNumber,
        amount: payment.amount,
        status: order.status,
        oldStatus: oldOrderStatus,
        reason: reason,
        timestamp: new Date().toISOString()
      };
      
      io.to(`user-${payment.customerId}`).emit('refund-processed', eventPayload);
      io.to(`user-${payment.customerId}`).emit('order-status-changed', eventPayload);
      
      // Notify tailor if exists
      const Tailor = require('../models/Tailor');
      const tailor = await Tailor.findById(payment.tailorId).select('userId');
      if (tailor && tailor.userId) {
        io.to(`user-${tailor.userId}`).emit('order-status-changed', eventPayload);
      }
      
      // Notify admin room
      io.to('admin-room').emit('refund-processed', eventPayload);
      
      // Specific events for refund milestones
      if (order.status === 'refund_initiated') {
        io.to(`user-${payment.customerId}`).emit('order-refund-initiated', eventPayload);
      }
      if (order.status === 'refund_completed') {
        io.to(`user-${payment.customerId}`).emit('order-refund-completed', eventPayload);
      }
    }

    res.json({
      success: true,
      message: USE_FAKE_PAYMENTS ? 'Fake refund processed (Educational purpose only)' : 'Refund processed',
      payment,
      isFakePayment: USE_FAKE_PAYMENTS
    });
  } catch (error) {
    console.error('Refund error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

module.exports = router;

