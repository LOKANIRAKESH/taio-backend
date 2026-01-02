const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const Order = require('../models/Order');
const { authorize } = require('../middleware/auth');

// @route   GET /api/orders/:id
// @desc    Get order details
// @access  Private
router.get('/:id', authenticate, async (req, res) => {
  try {
    const order = await Order.findById(req.params.id)
      .populate('customerId', 'name email phone avatar')
      .populate({
        path: 'tailorId',
        select: 'businessName rating userId',
        populate: {
          path: 'userId',
          select: '_id'
        }
      })
      .populate('serviceId', 'name price category');

    if (!order) {
      return res.status(404).json({ message: 'Order not found' });
    }

    // Check if user has access to this order
    const isOwner = order.customerId._id.toString() === req.user.id.toString();
    
    // Fix: Compare tailor's userId (not tailorId) with req.user.id
    let isTailor = false;
    if (order.tailorId && order.tailorId.userId) {
      const tailorUserId = order.tailorId.userId._id || order.tailorId.userId;
      isTailor = tailorUserId.toString() === req.user.id.toString();
    }
    
    const isAdmin = req.user.role === 'admin';

    if (!isOwner && !isTailor && !isAdmin) {
      return res.status(403).json({ message: 'Access denied' });
    }

    res.json({
      success: true,
      order
    });
  } catch (error) {
    console.error('Get order error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/orders/:id/cancel
// @desc    Cancel order
// @access  Private
router.put('/:id/cancel', authenticate, async (req, res) => {
  try {
    const { reason } = req.body;
    const order = await Order.findById(req.params.id);

    if (!order) {
      return res.status(404).json({ message: 'Order not found' });
    }

    // Check if order can be cancelled
    const finalStates = ['delivered', 'order_closed', 'refund_completed', 'cancelled_by_customer', 'cancelled_by_tailor', 'cancelled'];
    if (finalStates.includes(order.status)) {
      return res.status(400).json({ message: 'Order cannot be cancelled' });
    }

    // Determine cancellation type based on user role
    const isCustomer = order.customerId.toString() === req.user.id.toString();
    if (isCustomer) {
      order.status = 'cancelled_by_customer';
      order.cancelledBy = 'customer';
    } else if (req.user.role === 'tailor') {
      // Check if user is the tailor for this order
      const Tailor = require('../models/Tailor');
      const tailor = await Tailor.findById(order.tailorId).select('userId');
      if (tailor && tailor.userId.toString() === req.user.id.toString()) {
        order.status = 'cancelled_by_tailor';
        order.cancelledBy = 'tailor';
      } else {
        return res.status(403).json({ message: 'Access denied' });
      }
    } else {
      // Admin can cancel but use generic cancelled
    order.status = 'cancelled';
      order.cancelledBy = 'admin';
    }
    
    order.cancellationReason = reason;

    await order.save();

    // Emit socket event
    const io = req.app.get('io');
    if (io) {
      // Get tailor userId - need to fetch Tailor model to get userId
      let tailorUserId = null;
      const Tailor = require('../models/Tailor');
      
      // Handle both populated and non-populated tailorId
      const tailorId = order.tailorId?._id || order.tailorId;
      if (tailorId) {
        const tailor = await Tailor.findById(tailorId).select('userId');
        tailorUserId = tailor?.userId;
      }

      const cancelPayload = {
        orderId: order._id,
        orderNumber: order.orderNumber,
        status: order.status,
        cancelledBy: order.cancelledBy,
        reason: order.cancellationReason,
        timestamp: new Date().toISOString()
      };
      
      io.to(`user-${order.customerId}`).emit('order-cancelled', cancelPayload);
      
      if (tailorUserId) {
        io.to(`user-${tailorUserId}`).emit('order-cancelled', cancelPayload);
      }
      
      // Notify admin room
      io.to('admin-room').emit('order-cancelled', cancelPayload);
    }

    res.json({
      success: true,
      message: 'Order cancelled',
      order
    });
  } catch (error) {
    console.error('Cancel order error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

module.exports = router;
// Add guarded state transition endpoint

// @route   PUT /api/orders/:id/transition
// @desc    Transition order to next lifecycle state (Socket.IO events emitted)
// @access  Private (role-guarded per action)
router.put('/:id/transition', authenticate, async (req, res) => {
  try {
    const { action, payload } = req.body || {};
    if (!action) {
      return res.status(400).json({ message: 'Action is required' });
    }

    const order = await Order.findById(req.params.id).populate({
      path: 'tailorId',
      select: 'userId'
    });
    if (!order) {
      return res.status(404).json({ message: 'Order not found' });
    }

    // Access control: customer, tailor (by userId), or admin
    const isCustomer = order.customerId.toString() === req.user.id.toString();
    const tailorUserId = order.tailorId && (order.tailorId.userId?._id || order.tailorId.userId);
    const isTailor = tailorUserId && tailorUserId.toString() === req.user.id.toString();
    const isAdmin = req.user.role === 'admin';
    if (!isCustomer && !isTailor && !isAdmin) {
      return res.status(403).json({ message: 'Access denied' });
    }

    // Guarded transitions map: action -> { from: [...], to, role: 'customer'|'tailor'|'either'|'admin' }
    const transitions = {
      send_quote:           { from: ['inquiry_created', 'pending'], to: 'quote_sent', role: 'tailor' },
      accept_quote:         { from: ['quote_sent'], to: 'quote_accepted', role: 'customer' },
      reject_quote:         { from: ['quote_sent'], to: 'cancelled_by_customer', role: 'customer' },
      confirm_design:       { from: ['quote_accepted'], to: 'design_confirmed', role: 'either' },
      pay_advance:          { from: ['design_confirmed'], to: 'advance_paid', role: 'customer' },
      materials_ready:      { from: ['advance_paid', 'on_hold'], to: 'materials_ready', role: 'tailor' },
      put_on_hold:          { from: ['materials_ready', 'in_production'], to: 'on_hold', role: 'tailor' },
      resume_from_hold:     { from: ['on_hold'], to: 'materials_ready', role: 'tailor' },
      start_production:     { from: ['materials_ready'], to: 'in_production', role: 'tailor' },
      schedule_fitting:     { from: ['in_production'], to: 'fitting_scheduled', role: 'tailor' },
      start_alteration:     { from: ['fitting_scheduled'], to: 'alteration_in_progress', role: 'tailor' },
      approve_fit:          { from: ['fitting_scheduled', 'alteration_in_progress'], to: 'fit_approved', role: 'either' },
      qc_complete:          { from: ['fit_approved'], to: 'ready_for_delivery', role: 'tailor' },
      pay_balance:          { from: ['ready_for_delivery'], to: 'balance_paid', role: 'customer' },
      mark_delivered:       { from: ['balance_paid', 'ready_for_delivery'], to: 'delivered', role: 'tailor' },
      post_delivery_issue:  { from: ['delivered'], to: 'post_delivery_alteration', role: 'customer' },
      close_order:          { from: ['delivered', 'post_delivery_alteration'], to: 'order_closed', role: 'either' },
      cancel_by_customer:   { from: ['inquiry_created','quote_sent','quote_accepted','design_confirmed','advance_paid','materials_ready','in_production','fitting_scheduled','alteration_in_progress','fit_approved','ready_for_delivery','on_hold'], to: 'cancelled_by_customer', role: 'customer' },
      cancel_by_tailor:     { from: ['inquiry_created','quote_sent','quote_accepted','design_confirmed','advance_paid','materials_ready','in_production','fitting_scheduled','alteration_in_progress','fit_approved','ready_for_delivery','on_hold'], to: 'cancelled_by_tailor', role: 'tailor' },
      initiate_refund:      { from: ['cancelled_by_customer','cancelled_by_tailor','cancelled'], to: 'refund_initiated', role: 'admin' },
      complete_refund:      { from: ['refund_initiated'], to: 'refund_completed', role: 'admin' }
    };

    const rule = transitions[action];
    if (!rule) {
      return res.status(400).json({ message: 'Unsupported action' });
    }

    if (!rule.from.includes(order.status)) {
      return res.status(400).json({ message: `Invalid transition from ${order.status} via ${action}` });
    }

    // Role check
    const roleAllowed = (
      rule.role === 'either' ||
      (rule.role === 'customer' && isCustomer) ||
      (rule.role === 'tailor' && isTailor) ||
      isAdmin
    );
    if (!roleAllowed) {
      return res.status(403).json({ message: 'You are not allowed to perform this action' });
    }

    // Side effects (lightweight placeholders; extend as needed)
    switch (action) {
      case 'send_quote': {
        // payload: { estimatedPrice, estimatedDeliveryDate, notes }
        order.quote = {
          estimatedPrice: payload?.estimatedPrice,
          estimatedDeliveryDate: payload?.estimatedDeliveryDate,
          notes: payload?.notes
        };
        break;
      }
      case 'pay_advance': {
        // payload: { amount, txnId }
        order.pricing = order.pricing || {};
        order.pricing.advancePaid = Number(payload?.amount || 0);
        order.paymentStatus = 'advance-paid';
        break;
      }
      case 'pay_balance': {
        // payload: { amount, txnId }
        order.pricing = order.pricing || {};
        order.pricing.finalAmount = Number(payload?.amount || order.pricing.totalAmount || 0);
        order.paymentStatus = 'fully-paid';
        break;
      }
      case 'cancel_by_customer': {
        order.cancelledBy = 'customer';
        order.cancellationReason = payload?.reason || 'Cancelled by customer';
        break;
      }
      case 'cancel_by_tailor': {
        order.cancelledBy = 'tailor';
        order.cancellationReason = payload?.reason || 'Cancelled by tailor';
        break;
      }
      case 'put_on_hold': {
        order.cancellationReason = payload?.reason || 'Order put on hold';
        break;
      }
      case 'initiate_refund': {
        order.paymentStatus = 'refunded';
        break;
      }
      default:
        break;
    }

    // Perform transition
    const oldStatus = order.status;
    order.status = rule.to;
    
    // Set completion date for final states
    if (['delivered', 'order_closed', 'refund_completed'].includes(rule.to)) {
      order.completedAt = new Date();
    }

    await order.save();

    // Emit Socket.IO events to both parties for real-time order management
    const io = req.app.get('io');
    if (io) {
      const customerRoom = `user-${order.customerId}`;
      const tailorRoom = tailorUserId ? `user-${tailorUserId}` : null;
      
      const eventPayload = {
        orderId: order._id,
        orderNumber: order.orderNumber,
        status: order.status,
        oldStatus: oldStatus,
        action,
        timestamp: new Date().toISOString(),
        payload: payload || null
      };

      // Emit to both parties
      io.to(customerRoom).emit('order-status-changed', eventPayload);
      if (tailorRoom) io.to(tailorRoom).emit('order-status-changed', eventPayload);

      // Emit to admin room for monitoring
      io.to('admin-room').emit('order-update', eventPayload);

      // Convenience events for key milestones
      if (order.status === 'quote_sent') {
        io.to(customerRoom).emit('order-quote-sent', eventPayload);
      }
      if (order.status === 'advance_paid') {
        io.to(tailorRoom).emit('order-advance-paid', eventPayload);
      }
      if (order.status === 'in_production') {
        io.to(customerRoom).emit('order-production-started', eventPayload);
      }
      if (order.status === 'fitting_scheduled') {
        io.to(customerRoom).emit('order-fitting-scheduled', eventPayload);
      }
      if (order.status === 'ready_for_delivery') {
        io.to(customerRoom).emit('order-ready', eventPayload);
      }
      if (order.status === 'delivered') {
        io.to(customerRoom).emit('order-delivered', eventPayload);
      }
      if (order.status === 'order_closed') {
        io.to(customerRoom).emit('order-closed', eventPayload);
        if (tailorRoom) io.to(tailorRoom).emit('order-closed', eventPayload);
      }
      if (['cancelled_by_customer', 'cancelled_by_tailor'].includes(order.status)) {
        io.to(customerRoom).emit('order-cancelled', eventPayload);
        if (tailorRoom) io.to(tailorRoom).emit('order-cancelled', eventPayload);
      }
      if (order.status === 'on_hold') {
        io.to(customerRoom).emit('order-on-hold', eventPayload);
      }
      if (order.status === 'refund_initiated') {
        io.to(customerRoom).emit('order-refund-initiated', eventPayload);
      }
      if (order.status === 'refund_completed') {
        io.to(customerRoom).emit('order-refund-completed', eventPayload);
      }
    }

    return res.json({ success: true, order });
  } catch (error) {
    console.error('Order transition error:', error);
    return res.status(500).json({ message: 'Server error', error: error.message });
  }
});


