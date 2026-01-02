const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const Review = require('../models/Review');
const Order = require('../models/Order');
const Tailor = require('../models/Tailor');
const User = require('../models/User');

// @route   POST /api/reviews
// @desc    Create a review
// @access  Private
router.post('/', authenticate, async (req, res) => {
  try {
    const { orderId, rating, comment, images } = req.body;

    // Check if order exists and is completed
    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ message: 'Order not found' });
    }

    if (order.customerId.toString() !== req.user.id.toString()) {
      return res.status(403).json({ message: 'Access denied' });
    }

    // Check if order is delivered or closed (can review)
    const reviewableStatuses = ['delivered', 'order_closed'];
    if (!reviewableStatuses.includes(order.status)) {
      return res.status(400).json({ message: 'Order must be delivered or closed before review' });
    }

    // Check if review already exists
    const existingReview = await Review.findOne({ orderId });
    if (existingReview) {
      return res.status(400).json({ message: 'Review already submitted for this order' });
    }

    // Auto-approve reviews (can be changed to pending for moderation)
    const autoApprove = process.env.REVIEW_AUTO_APPROVE !== 'false'; // Default true
    const reviewStatus = autoApprove ? 'approved' : 'pending';

    const review = await Review.create({
      orderId,
      customerId: req.user.id,
      tailorId: order.tailorId,
      rating,
      comment,
      images,
      status: reviewStatus,
      verifiedPurchase: true // Automatically verified for delivered/closed orders
    });

    // Get customer name for notifications
    const customer = await User.findById(req.user.id).select('name');

    // Update tailor rating (only approved reviews count)
    const tailor = await Tailor.findById(order.tailorId).populate('userId', '_id name');
    const allReviews = await Review.find({ 
      tailorId: order.tailorId, 
      status: 'approved' // Use new status field
    });
    const avgRating = allReviews.length > 0 
      ? allReviews.reduce((sum, r) => sum + r.rating, 0) / allReviews.length 
      : 0;

    const oldRating = tailor.rating?.average || 0;
    const oldRatingCount = tailor.rating?.count || 0;

    tailor.rating = {
      average: avgRating,
      count: allReviews.length
    };
    await tailor.save();

    // Emit comprehensive socket events
    const io = req.app.get('io');
    if (io) {
      // Enhanced new-review event for tailor
      io.to(`user-${tailor.userId._id || tailor.userId}`).emit('new-review', {
        reviewId: review._id,
        orderId: order._id,
        orderNumber: order.orderNumber,
        rating: review.rating,
        comment: review.comment,
        customerName: customer?.name || 'Customer',
        tailorRating: {
          previousAverage: oldRating,
          newAverage: avgRating,
          previousCount: oldRatingCount,
          newCount: allReviews.length
        },
        timestamp: new Date().toISOString()
      });

      // Rating-updated event for real-time rating updates
      io.to(`user-${tailor.userId._id || tailor.userId}`).emit('rating-updated', {
        tailorId: tailor._id,
        rating: {
          average: avgRating,
          count: allReviews.length,
          previousAverage: oldRating,
          previousCount: oldRatingCount
        },
        reviewId: review._id,
        timestamp: new Date().toISOString()
      });

      // Notify customer that review was submitted successfully
      io.to(`user-${req.user.id}`).emit('review-submitted', {
        reviewId: review._id,
        orderId: order._id,
        orderNumber: order.orderNumber,
        rating: review.rating,
        status: review.status,
        tailorName: tailor.businessName,
        verifiedPurchase: review.verifiedPurchase,
        timestamp: new Date().toISOString()
      });

      // Emit review status event
      io.to(`user-${req.user.id}`).emit('review-status-changed', {
        reviewId: review._id,
        orderId: order._id,
        status: review.status,
        timestamp: new Date().toISOString()
      });

      // Notify admin if review needs moderation
      if (review.status === 'pending') {
        io.to('admin-room').emit('review-pending', {
          reviewId: review._id,
          orderId: order._id,
          orderNumber: order.orderNumber,
          rating: review.rating,
          timestamp: new Date().toISOString()
        });
      }
    }

    res.status(201).json({
      success: true,
      review
    });
  } catch (error) {
    console.error('Create review error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/reviews/tailor/:tailorId
// @desc    Get reviews for a tailor
// @access  Public
router.get('/tailor/:tailorId', async (req, res) => {
  try {
    const { page = 1, limit = 10 } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const reviews = await Review.find({
      tailorId: req.params.tailorId,
      status: 'approved' // Use new status field
    })
      .populate('customerId', 'name avatar')
      .populate('orderId', 'orderNumber')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Review.countDocuments({
      tailorId: req.params.tailorId,
      status: 'approved'
    });

    res.json({
      success: true,
      reviews,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get reviews error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/reviews/:id
// @desc    Update review
// @access  Private
router.put('/:id', authenticate, async (req, res) => {
  try {
    const review = await Review.findById(req.params.id);

    if (!review) {
      return res.status(404).json({ message: 'Review not found' });
    }

    if (review.customerId.toString() !== req.user.id.toString()) {
      return res.status(403).json({ message: 'Access denied' });
    }

    // Check editing window (7 days from creation)
    if (review.editableUntil && new Date() > review.editableUntil) {
      return res.status(400).json({ 
        message: 'Review editing window has expired. Reviews can only be edited within 7 days of creation.' 
      });
    }

    // Only allow editing rating and comment (not status)
    const { rating, comment, images } = req.body;
    if (rating !== undefined) review.rating = rating;
    if (comment !== undefined) review.comment = comment;
    if (images !== undefined) review.images = images;
    
    // If review was rejected, allow customer to resubmit (status back to pending)
    if (review.status === 'rejected' && (rating || comment)) {
      review.status = 'pending';
    }
    
    await review.save();

    // Recalculate tailor rating (only approved reviews)
    const tailor = await Tailor.findById(review.tailorId).populate('userId', '_id name');
    const allReviews = await Review.find({ tailorId: review.tailorId, status: 'approved' });
    const avgRating = allReviews.length > 0
      ? allReviews.reduce((sum, r) => sum + r.rating, 0) / allReviews.length
      : 0;

    const oldRating = tailor.rating?.average || 0;
    const oldRatingCount = tailor.rating?.count || 0;

    tailor.rating = {
      average: avgRating,
      count: allReviews.length
    };
    await tailor.save();

    // Emit socket event for rating update
    const io = req.app.get('io');
    if (io) {
      io.to(`user-${tailor.userId._id || tailor.userId}`).emit('rating-updated', {
        tailorId: tailor._id,
        rating: {
          average: avgRating,
          count: allReviews.length,
          previousAverage: oldRating,
          previousCount: oldRatingCount
        },
        reviewId: review._id,
        timestamp: new Date().toISOString()
      });
    }

    res.json({
      success: true,
      review
    });
  } catch (error) {
    console.error('Update review error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   DELETE /api/reviews/:id
// @desc    Delete review
// @access  Private
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const review = await Review.findById(req.params.id);

    if (!review) {
      return res.status(404).json({ message: 'Review not found' });
    }

    if (review.customerId.toString() !== req.user.id.toString() && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied' });
    }

    const tailorId = review.tailorId;
    await review.deleteOne();

    // Recalculate tailor rating (only approved reviews)
    const tailor = await Tailor.findById(tailorId).populate('userId', '_id name');
    const allReviews = await Review.find({ tailorId, status: 'approved' });
    const avgRating = allReviews.length > 0
      ? allReviews.reduce((sum, r) => sum + r.rating, 0) / allReviews.length
      : 0;

    const oldRating = tailor.rating?.average || 0;
    const oldRatingCount = tailor.rating?.count || 0;

    tailor.rating = {
      average: avgRating,
      count: allReviews.length
    };
    await tailor.save();

    // Emit socket event for rating update
    const io = req.app.get('io');
    if (io) {
      io.to(`user-${tailor.userId._id || tailor.userId}`).emit('rating-updated', {
        tailorId: tailor._id,
        rating: {
          average: avgRating,
          count: allReviews.length,
          previousAverage: oldRating,
          previousCount: oldRatingCount
        },
        timestamp: new Date().toISOString()
      });
    }

    res.json({
      success: true,
      message: 'Review deleted'
    });
  } catch (error) {
    console.error('Delete review error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/reviews/:id/response
// @desc    Tailor responds to a review
// @access  Private (Tailor)
router.post('/:id/response', authenticate, async (req, res) => {
  try {
    const { response } = req.body;
    const review = await Review.findById(req.params.id).populate('tailorId', 'userId');

    if (!review) {
      return res.status(404).json({ message: 'Review not found' });
    }

    // Check if user is the tailor for this review
    const tailor = await Tailor.findById(review.tailorId).select('userId');
    if (!tailor || tailor.userId.toString() !== req.user.id.toString()) {
      return res.status(403).json({ message: 'Access denied. Only the tailor can respond to this review' });
    }

    if (!response || !response.trim()) {
      return res.status(400).json({ message: 'Response is required' });
    }

    if (response.length > 1000) {
      return res.status(400).json({ message: 'Response must be less than 1000 characters' });
    }

    // Check if response already exists
    if (review.tailorResponse && review.tailorResponse.response) {
      return res.status(400).json({ message: 'Response already exists. Use PUT to update it' });
    }

    review.tailorResponse = {
      response: response.trim(),
      respondedAt: new Date(),
      respondedBy: req.user.id
    };
    await review.save();

    // Emit Socket.IO events
    const io = req.app.get('io');
    if (io) {
      const eventPayload = {
        reviewId: review._id,
        orderId: review.orderId,
        tailorId: review.tailorId,
        response: review.tailorResponse.response,
        respondedAt: review.tailorResponse.respondedAt,
        timestamp: new Date().toISOString()
      };

      // Notify customer
      io.to(`user-${review.customerId}`).emit('tailor-responded', eventPayload);
      
      // Notify tailor
      io.to(`user-${req.user.id}`).emit('tailor-response-submitted', eventPayload);
      
      // Notify admin room
      io.to('admin-room').emit('review-response-added', eventPayload);
    }

    res.json({
      success: true,
      review
    });
  } catch (error) {
    console.error('Add tailor response error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/reviews/:id/response
// @desc    Update tailor response to a review
// @access  Private (Tailor)
router.put('/:id/response', authenticate, async (req, res) => {
  try {
    const { response } = req.body;
    const review = await Review.findById(req.params.id);

    if (!review) {
      return res.status(404).json({ message: 'Review not found' });
    }

    // Check if user is the tailor for this review
    const tailor = await Tailor.findById(review.tailorId).select('userId');
    if (!tailor || tailor.userId.toString() !== req.user.id.toString()) {
      return res.status(403).json({ message: 'Access denied. Only the tailor can update this response' });
    }

    if (!review.tailorResponse || !review.tailorResponse.response) {
      return res.status(400).json({ message: 'No response exists. Use POST to create one' });
    }

    if (!response || !response.trim()) {
      return res.status(400).json({ message: 'Response is required' });
    }

    if (response.length > 1000) {
      return res.status(400).json({ message: 'Response must be less than 1000 characters' });
    }

    review.tailorResponse.response = response.trim();
    review.tailorResponse.respondedAt = new Date();
    await review.save();

    // Emit Socket.IO events
    const io = req.app.get('io');
    if (io) {
      io.to(`user-${review.customerId}`).emit('tailor-response-updated', {
        reviewId: review._id,
        orderId: review.orderId,
        response: review.tailorResponse.response,
        timestamp: new Date().toISOString()
      });
    }

    res.json({
      success: true,
      review
    });
  } catch (error) {
    console.error('Update tailor response error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   DELETE /api/reviews/:id/response
// @desc    Delete tailor response to a review
// @access  Private (Tailor)
router.delete('/:id/response', authenticate, async (req, res) => {
  try {
    const review = await Review.findById(req.params.id);

    if (!review) {
      return res.status(404).json({ message: 'Review not found' });
    }

    // Check if user is the tailor for this review
    const tailor = await Tailor.findById(review.tailorId).select('userId');
    if (!tailor || tailor.userId.toString() !== req.user.id.toString()) {
      return res.status(403).json({ message: 'Access denied. Only the tailor can delete this response' });
    }

    if (!review.tailorResponse || !review.tailorResponse.response) {
      return res.status(400).json({ message: 'No response exists to delete' });
    }

    review.tailorResponse = undefined;
    await review.save();

    // Emit Socket.IO events
    const io = req.app.get('io');
    if (io) {
      io.to(`user-${review.customerId}`).emit('tailor-response-deleted', {
        reviewId: review._id,
        orderId: review.orderId,
        timestamp: new Date().toISOString()
      });
    }

    res.json({
      success: true,
      message: 'Response deleted',
      review
    });
  } catch (error) {
    console.error('Delete tailor response error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/reviews/:id/helpful
// @desc    Mark review as helpful
// @access  Private
router.post('/:id/helpful', authenticate, async (req, res) => {
  try {
    const review = await Review.findById(req.params.id);

    if (!review) {
      return res.status(404).json({ message: 'Review not found' });
    }

    // Check if user already marked this review as helpful
    if (review.helpfulVotes && review.helpfulVotes.some(vote => vote.toString() === req.user.id.toString())) {
      return res.status(400).json({ message: 'You have already marked this review as helpful' });
    }

    // Add user to helpful votes
    if (!review.helpfulVotes) {
      review.helpfulVotes = [];
    }
    review.helpfulVotes.push(req.user.id);
    review.helpfulCount = review.helpfulVotes.length;
    await review.save();

    // Emit Socket.IO events
    const io = req.app.get('io');
    if (io) {
      io.to(`user-${review.customerId}`).emit('review-helpful-voted', {
        reviewId: review._id,
        orderId: review.orderId,
        helpfulCount: review.helpfulCount,
        timestamp: new Date().toISOString()
      });
    }

    res.json({
      success: true,
      helpfulCount: review.helpfulCount,
      review
    });
  } catch (error) {
    console.error('Mark review helpful error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   DELETE /api/reviews/:id/helpful
// @desc    Remove helpful vote from review
// @access  Private
router.delete('/:id/helpful', authenticate, async (req, res) => {
  try {
    const review = await Review.findById(req.params.id);

    if (!review) {
      return res.status(404).json({ message: 'Review not found' });
    }

    // Check if user has marked this review as helpful
    if (!review.helpfulVotes || !review.helpfulVotes.some(vote => vote.toString() === req.user.id.toString())) {
      return res.status(400).json({ message: 'You have not marked this review as helpful' });
    }

    // Remove user from helpful votes
    review.helpfulVotes = review.helpfulVotes.filter(
      userId => userId.toString() !== req.user.id.toString()
    );
    review.helpfulCount = review.helpfulVotes.length;
    await review.save();

    // Emit Socket.IO events
    const io = req.app.get('io');
    if (io) {
      io.to(`user-${review.customerId}`).emit('review-helpful-removed', {
        reviewId: review._id,
        orderId: review.orderId,
        helpfulCount: review.helpfulCount,
        timestamp: new Date().toISOString()
      });
    }

    res.json({
      success: true,
      helpfulCount: review.helpfulCount,
      review
    });
  } catch (error) {
    console.error('Remove helpful vote error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/reviews/:id/approve
// @desc    Approve review (admin)
// @access  Private (Admin)
router.put('/:id/approve', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied. Admin only' });
    }

    const { moderationNotes } = req.body;
    const review = await Review.findById(req.params.id);

    if (!review) {
      return res.status(404).json({ message: 'Review not found' });
    }

    const oldStatus = review.status;
    review.status = 'approved';
    review.moderatedBy = req.user.id;
    review.moderatedAt = new Date();
    if (moderationNotes) {
      review.moderationNotes = moderationNotes;
    }
    await review.save();

    // Recalculate tailor rating (only approved reviews)
    const tailor = await Tailor.findById(review.tailorId).populate('userId', '_id name');
    const allReviews = await Review.find({ tailorId: review.tailorId, status: 'approved' });
    const avgRating = allReviews.length > 0
      ? allReviews.reduce((sum, r) => sum + r.rating, 0) / allReviews.length
      : 0;

    const oldRating = tailor.rating?.average || 0;
    const oldRatingCount = tailor.rating?.count || 0;

    tailor.rating = {
      average: avgRating,
      count: allReviews.length
    };
    await tailor.save();

    // Emit Socket.IO events
    const io = req.app.get('io');
    if (io) {
      // Notify customer
      io.to(`user-${review.customerId}`).emit('review-approved', {
        reviewId: review._id,
        orderId: review.orderId,
        status: review.status,
        timestamp: new Date().toISOString()
      });

      // Notify tailor
      io.to(`user-${tailor.userId._id || tailor.userId}`).emit('review-approved', {
        reviewId: review._id,
        orderId: review.orderId,
        rating: {
          average: avgRating,
          count: allReviews.length,
          previousAverage: oldRating,
          previousCount: oldRatingCount
        },
        timestamp: new Date().toISOString()
      });

      // Emit status change event
      io.to(`user-${review.customerId}`).emit('review-status-changed', {
        reviewId: review._id,
        orderId: review.orderId,
        oldStatus,
        status: review.status,
        timestamp: new Date().toISOString()
      });

      // Notify admin room
      io.to('admin-room').emit('review-moderation-update', {
        reviewId: review._id,
        action: 'approved',
        status: review.status,
        timestamp: new Date().toISOString()
      });
    }

    res.json({
      success: true,
      review
    });
  } catch (error) {
    console.error('Approve review error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/reviews/:id/reject
// @desc    Reject review (admin)
// @access  Private (Admin)
router.put('/:id/reject', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied. Admin only' });
    }

    const { moderationNotes } = req.body;
    const review = await Review.findById(req.params.id);

    if (!review) {
      return res.status(404).json({ message: 'Review not found' });
    }

    const oldStatus = review.status;
    review.status = 'rejected';
    review.moderatedBy = req.user.id;
    review.moderatedAt = new Date();
    if (moderationNotes) {
      review.moderationNotes = moderationNotes;
    }
    await review.save();

    // Recalculate tailor rating (only approved reviews)
    const tailor = await Tailor.findById(review.tailorId).populate('userId', '_id name');
    const allReviews = await Review.find({ tailorId: review.tailorId, status: 'approved' });
    const avgRating = allReviews.length > 0
      ? allReviews.reduce((sum, r) => sum + r.rating, 0) / allReviews.length
      : 0;

    tailor.rating = {
      average: avgRating,
      count: allReviews.length
    };
    await tailor.save();

    // Emit Socket.IO events
    const io = req.app.get('io');
    if (io) {
      // Notify customer
      io.to(`user-${review.customerId}`).emit('review-rejected', {
        reviewId: review._id,
        orderId: review.orderId,
        status: review.status,
        moderationNotes: review.moderationNotes,
        timestamp: new Date().toISOString()
      });

      // Emit status change event
      io.to(`user-${review.customerId}`).emit('review-status-changed', {
        reviewId: review._id,
        orderId: review.orderId,
        oldStatus,
        status: review.status,
        timestamp: new Date().toISOString()
      });

      // Notify admin room
      io.to('admin-room').emit('review-moderation-update', {
        reviewId: review._id,
        action: 'rejected',
        status: review.status,
        timestamp: new Date().toISOString()
      });
    }

    res.json({
      success: true,
      review
    });
  } catch (error) {
    console.error('Reject review error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/reviews/:id/hide
// @desc    Hide review (admin)
// @access  Private (Admin)
router.put('/:id/hide', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied. Admin only' });
    }

    const { moderationNotes } = req.body;
    const review = await Review.findById(req.params.id);

    if (!review) {
      return res.status(404).json({ message: 'Review not found' });
    }

    const oldStatus = review.status;
    review.status = 'hidden';
    review.moderatedBy = req.user.id;
    review.moderatedAt = new Date();
    if (moderationNotes) {
      review.moderationNotes = moderationNotes;
    }
    await review.save();

    // Recalculate tailor rating (only approved reviews)
    const tailor = await Tailor.findById(review.tailorId).populate('userId', '_id name');
    const allReviews = await Review.find({ tailorId: review.tailorId, status: 'approved' });
    const avgRating = allReviews.length > 0
      ? allReviews.reduce((sum, r) => sum + r.rating, 0) / allReviews.length
      : 0;

    tailor.rating = {
      average: avgRating,
      count: allReviews.length
    };
    await tailor.save();

    // Emit Socket.IO events
    const io = req.app.get('io');
    if (io) {
      // Emit status change event
      io.to(`user-${review.customerId}`).emit('review-status-changed', {
        reviewId: review._id,
        orderId: review.orderId,
        oldStatus,
        status: review.status,
        timestamp: new Date().toISOString()
      });

      // Notify admin room
      io.to('admin-room').emit('review-moderation-update', {
        reviewId: review._id,
        action: 'hidden',
        status: review.status,
        timestamp: new Date().toISOString()
      });
    }

    res.json({
      success: true,
      review
    });
  } catch (error) {
    console.error('Hide review error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/reviews/:id/restore
// @desc    Restore hidden review (admin)
// @access  Private (Admin)
router.put('/:id/restore', authenticate, async (req, res) => {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied. Admin only' });
    }

    const { moderationNotes } = req.body;
    const review = await Review.findById(req.params.id);

    if (!review) {
      return res.status(404).json({ message: 'Review not found' });
    }

    if (review.status !== 'hidden') {
      return res.status(400).json({ message: 'Review is not hidden' });
    }

    const oldStatus = review.status;
    review.status = 'approved';
    review.moderatedBy = req.user.id;
    review.moderatedAt = new Date();
    if (moderationNotes) {
      review.moderationNotes = moderationNotes;
    }
    await review.save();

    // Recalculate tailor rating (only approved reviews)
    const tailor = await Tailor.findById(review.tailorId).populate('userId', '_id name');
    const allReviews = await Review.find({ tailorId: review.tailorId, status: 'approved' });
    const avgRating = allReviews.length > 0
      ? allReviews.reduce((sum, r) => sum + r.rating, 0) / allReviews.length
      : 0;

    const oldRating = tailor.rating?.average || 0;
    const oldRatingCount = tailor.rating?.count || 0;

    tailor.rating = {
      average: avgRating,
      count: allReviews.length
    };
    await tailor.save();

    // Emit Socket.IO events
    const io = req.app.get('io');
    if (io) {
      // Notify customer
      io.to(`user-${review.customerId}`).emit('review-restored', {
        reviewId: review._id,
        orderId: review.orderId,
        status: review.status,
        timestamp: new Date().toISOString()
      });

      // Notify tailor
      io.to(`user-${tailor.userId._id || tailor.userId}`).emit('review-restored', {
        reviewId: review._id,
        orderId: review.orderId,
        rating: {
          average: avgRating,
          count: allReviews.length,
          previousAverage: oldRating,
          previousCount: oldRatingCount
        },
        timestamp: new Date().toISOString()
      });

      // Emit status change event
      io.to(`user-${review.customerId}`).emit('review-status-changed', {
        reviewId: review._id,
        orderId: review.orderId,
        oldStatus,
        status: review.status,
        timestamp: new Date().toISOString()
      });

      // Notify admin room
      io.to('admin-room').emit('review-moderation-update', {
        reviewId: review._id,
        action: 'restored',
        status: review.status,
        timestamp: new Date().toISOString()
      });
    }

    res.json({
      success: true,
      review
    });
  } catch (error) {
    console.error('Restore review error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

module.exports = router;


