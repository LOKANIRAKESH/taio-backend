const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { authenticate, authorize } = require('../middleware/auth');
const User = require('../models/User');
const Tailor = require('../models/Tailor');
const Order = require('../models/Order');
const Payment = require('../models/Payment');
const Review = require('../models/Review');
const Service = require('../models/Service');
const Invoice = require('../models/Invoice');
const Expense = require('../models/Expense');
const Appointment = require('../models/Appointment');
const Loyalty = require('../models/Loyalty');
const Referral = require('../models/Referral');
const Commission = require('../models/Commission');
const PlatformFee = require('../models/PlatformFee');
const FlaggedContent = require('../models/FlaggedContent');

// All admin routes require authentication and admin role
router.use(authenticate);
router.use(authorize('admin'));

// @route   GET /api/admin/dashboard
// @desc    Get admin dashboard analytics
// @access  Private (Admin)
router.get('/dashboard', async (req, res) => {
  try {
    const [
      totalUsers,
      totalCustomers,
      totalTailors,
      totalOrders,
      totalRevenue,
      pendingOrders,
      activeTailors,
      recentOrders,
      userGrowth,
      orderStats
    ] = await Promise.all([
      User.countDocuments({ deletedAt: null }),
      User.countDocuments({ role: 'customer', deletedAt: null }),
      User.countDocuments({ role: 'tailor', deletedAt: null }),
      Order.countDocuments(),
      Payment.aggregate([
        { $match: { status: 'completed' } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]),
      Order.countDocuments({ status: 'pending' }),
      Tailor.countDocuments({ isAvailable: true, isVerified: true }),
      Order.find().populate('customerId', 'name').populate('tailorId', 'businessName').sort({ createdAt: -1 }).limit(10),
      User.aggregate([
        { $match: { deletedAt: null } },
        {
          $group: {
            _id: {
              year: { $year: '$createdAt' },
              month: { $month: '$createdAt' }
            },
            count: { $sum: 1 }
          }
        },
        { $sort: { '_id.year': 1, '_id.month': 1 } },
        { $limit: 12 }
      ]),
      Order.aggregate([
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 }
          }
        }
      ])
    ]);

    res.json({
      success: true,
      stats: {
        totalUsers,
        totalCustomers,
        totalTailors,
        totalOrders,
        totalRevenue: totalRevenue[0]?.total || 0,
        pendingOrders,
        activeTailors
      },
      recentOrders,
      userGrowth,
      orderStats
    });
  } catch (error) {
    console.error('Admin dashboard error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/admin/users
// @desc    Get all users with filtering
// @access  Private (Admin)
router.get('/users', async (req, res) => {
  try {
    const { role, search, isActive, page = 1, limit = 20 } = req.query;
    const query = { deletedAt: null };

    if (role) query.role = role;
    if (isActive !== undefined) query.isActive = isActive === 'true';
    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } }
      ];
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const users = await User.find(query)
      .select('-password')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await User.countDocuments(query);

    res.json({
      success: true,
      users,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/admin/users/:id/status
// @desc    Activate/deactivate user
// @access  Private (Admin)
router.put('/users/:id/status', async (req, res) => {
  try {
    const { isActive } = req.body;
    const user = await User.findById(req.params.id);

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    user.isActive = isActive;
    await user.save();

    res.json({
      success: true,
      message: `User ${isActive ? 'activated' : 'deactivated'}`,
      user
    });
  } catch (error) {
    console.error('Update user status error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   DELETE /api/admin/users/:id
// @desc    Delete user (soft delete)
// @access  Private (Admin)
router.delete('/users/:id', async (req, res) => {
  try {
    const user = await User.findById(req.params.id);

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Soft delete
    await user.softDelete();

    res.json({
      success: true,
      message: 'User deleted successfully'
    });
  } catch (error) {
    console.error('Delete user error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/admin/tailors
// @desc    Get all tailors for admin
// @access  Private (Admin)
router.get('/tailors', async (req, res) => {
  try {
    const { isVerified, search, page = 1, limit = 20 } = req.query;
    const query = {};

    if (isVerified !== undefined) query.isVerified = isVerified === 'true';
    if (search) {
      query.$or = [
        { businessName: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } }
      ];
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const tailors = await Tailor.find(query)
      .populate('userId', 'name email phone')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Tailor.countDocuments(query);

    res.json({
      success: true,
      tailors,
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

// @route   PUT /api/admin/tailors/:id/verify
// @desc    Verify/unverify tailor
// @access  Private (Admin)
router.put('/tailors/:id/verify', async (req, res) => {
  try {
    const { isVerified } = req.body;
    const tailor = await Tailor.findById(req.params.id);

    if (!tailor) {
      return res.status(404).json({ message: 'Tailor not found' });
    }

    tailor.isVerified = isVerified;
    await tailor.save();

    const io = req.app.get('io');
    if (io) {
      io.emit('tailor-verified', {
        tailorId: tailor._id,
        isVerified: tailor.isVerified
      });
    }

    res.json({
      success: true,
      message: `Tailor ${isVerified ? 'verified' : 'unverified'}`,
      tailor
    });
  } catch (error) {
    console.error('Verify tailor error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/admin/orders
// @desc    Get all orders for admin
// @access  Private (Admin)
router.get('/orders', async (req, res) => {
  try {
    const { status, customerId, tailorId, page = 1, limit = 20 } = req.query;
    const query = {};

    if (status) query.status = status;
    if (customerId) query.customerId = customerId;
    if (tailorId) query.tailorId = tailorId;

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const orders = await Order.find(query)
      .populate('customerId', 'name email')
      .populate('tailorId', 'businessName')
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

// @route   GET /api/admin/payments
// @desc    Get all payments for admin
// @access  Private (Admin)
router.get('/payments', async (req, res) => {
  try {
    const { status, page = 1, limit = 20 } = req.query;
    const query = {};

    if (status) query.status = status;

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const payments = await Payment.find(query)
      .populate('orderId', 'orderNumber')
      .populate('customerId', 'name email')
      .populate('tailorId', 'businessName')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Payment.countDocuments(query);

    res.json({
      success: true,
      payments,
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

// @route   GET /api/admin/reviews
// @desc    Get all reviews for moderation
// @access  Private (Admin)
router.get('/reviews', async (req, res) => {
  try {
    const { 
      status, 
      isFlagged, 
      isApproved, 
      verifiedPurchase,
      startDate,
      endDate,
      rating,
      tailorId,
      customerId,
      page = 1, 
      limit = 20 
    } = req.query;
    const query = {};

    // Use new status field if provided, otherwise fall back to legacy fields
    if (status) {
      query.status = status;
    } else if (isApproved !== undefined) {
      // Legacy support: map isApproved to status
      query.status = isApproved === 'true' ? 'approved' : { $ne: 'approved' };
    }

    if (isFlagged !== undefined) query.isFlagged = isFlagged === 'true';
    if (verifiedPurchase !== undefined) query.verifiedPurchase = verifiedPurchase === 'true';
    if (rating) query.rating = parseInt(rating);
    if (tailorId) query.tailorId = tailorId;
    if (customerId) query.customerId = customerId;

    // Date range filter
    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) query.createdAt.$lte = new Date(endDate);
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const reviews = await Review.find(query)
      .populate('customerId', 'name avatar')
      .populate('tailorId', 'businessName')
      .populate('orderId', 'orderNumber')
      .populate('moderatedBy', 'name')
      .populate('tailorResponse.respondedBy', 'name')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Review.countDocuments(query);

    // Get review statistics
    const stats = await Review.aggregate([
      { $match: query },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          avgRating: { $avg: '$rating' }
        }
      }
    ]);

    const statusCounts = {
      pending: 0,
      approved: 0,
      rejected: 0,
      hidden: 0
    };

    stats.forEach(stat => {
      statusCounts[stat._id] = stat.count;
    });

    res.json({
      success: true,
      reviews,
      statistics: {
        total,
        byStatus: statusCounts,
        averageRating: stats.length > 0 
          ? stats.reduce((sum, s) => sum + (s.avgRating * s.count), 0) / total 
          : 0
      },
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

// @route   PUT /api/admin/reviews/:id/approve
// @desc    Approve/flag review (legacy endpoint - use /api/reviews/:id/approve)
// @access  Private (Admin)
router.put('/reviews/:id/approve', async (req, res) => {
  try {
    const { isApproved, isFlagged, status } = req.body;
    const review = await Review.findById(req.params.id);

    if (!review) {
      return res.status(404).json({ message: 'Review not found' });
    }

    // Support both new status field and legacy fields
    if (status) {
      review.status = status;
    } else if (isApproved !== undefined) {
      review.status = isApproved ? 'approved' : 'pending';
    }
    
    if (isFlagged !== undefined) review.isFlagged = isFlagged;

    await review.save();

    res.json({
      success: true,
      review
    });
  } catch (error) {
    console.error('Approve review error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/admin/reviews/bulk-action
// @desc    Bulk action on reviews (approve, reject, hide, restore)
// @access  Private (Admin)
router.post('/reviews/bulk-action', async (req, res) => {
  try {
    const { reviewIds, action, moderationNotes } = req.body;

    if (!reviewIds || !Array.isArray(reviewIds) || reviewIds.length === 0) {
      return res.status(400).json({ message: 'Review IDs are required' });
    }

    if (!action || !['approve', 'reject', 'hide', 'restore'].includes(action)) {
      return res.status(400).json({ message: 'Valid action is required (approve, reject, hide, restore)' });
    }

    const updateData = {
      moderatedBy: req.user.id,
      moderatedAt: new Date()
    };

    if (moderationNotes) {
      updateData.moderationNotes = moderationNotes;
    }

    // Map action to status
    const statusMap = {
      approve: 'approved',
      reject: 'rejected',
      hide: 'hidden',
      restore: 'approved'
    };

    updateData.status = statusMap[action];

    // For restore action, only update hidden reviews
    const query = action === 'restore' 
      ? { _id: { $in: reviewIds }, status: 'hidden' }
      : { _id: { $in: reviewIds } };

    const result = await Review.updateMany(query, updateData);

    // Recalculate tailor ratings for affected reviews
    const updatedReviews = await Review.find({ _id: { $in: reviewIds } }).select('tailorId');
    const tailorIds = [...new Set(updatedReviews.map(r => r.tailorId.toString()))];

    for (const tailorId of tailorIds) {
      const allReviews = await Review.find({ tailorId, status: 'approved' });
      const avgRating = allReviews.length > 0
        ? allReviews.reduce((sum, r) => sum + r.rating, 0) / allReviews.length
        : 0;

      await Tailor.findByIdAndUpdate(tailorId, {
        rating: {
          average: avgRating,
          count: allReviews.length
        }
      });
    }

    // Emit Socket.IO events
    const io = req.app.get('io');
    if (io) {
      io.to('admin-room').emit('review-bulk-action', {
        reviewIds,
        action,
        count: result.modifiedCount,
        timestamp: new Date().toISOString()
      });
    }

    res.json({
      success: true,
      message: `${result.modifiedCount} reviews ${action}d successfully`,
      modifiedCount: result.modifiedCount
    });
  } catch (error) {
    console.error('Bulk action error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/admin/reviews/analytics
// @desc    Get review analytics
// @access  Private (Admin)
router.get('/reviews/analytics', async (req, res) => {
  try {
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

    // Review statistics by status
    const statusStats = await Review.aggregate([
      { $match: dateFilter },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          avgRating: { $avg: '$rating' }
        }
      }
    ]);

    // Review statistics by rating
    const ratingStats = await Review.aggregate([
      { $match: { ...dateFilter, status: 'approved' } },
      {
        $group: {
          _id: '$rating',
          count: { $sum: 1 }
        }
      },
      { $sort: { _id: -1 } }
    ]);

    // Reviews over time
    const reviewsOverTime = await Review.aggregate([
      { $match: dateFilter },
      {
        $group: {
          _id: {
            $dateToString: { format: '%Y-%m-%d', date: '$createdAt' }
          },
          total: { $sum: 1 },
          approved: { $sum: { $cond: [{ $eq: ['$status', 'approved'] }, 1, 0] } },
          pending: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
          rejected: { $sum: { $cond: [{ $eq: ['$status', 'rejected'] }, 1, 0] } }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    // Average rating over time
    const avgRatingOverTime = await Review.aggregate([
      { $match: { ...dateFilter, status: 'approved' } },
      {
        $group: {
          _id: {
            $dateToString: { format: '%Y-%m-%d', date: '$createdAt' }
          },
          avgRating: { $avg: '$rating' },
          count: { $sum: 1 }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    // Top reviewed tailors
    const topReviewedTailors = await Review.aggregate([
      { $match: { ...dateFilter, status: 'approved' } },
      {
        $group: {
          _id: '$tailorId',
          reviewCount: { $sum: 1 },
          avgRating: { $avg: '$rating' }
        }
      },
      { $sort: { reviewCount: -1 } },
      { $limit: 10 },
      {
        $lookup: {
          from: 'tailors',
          localField: '_id',
          foreignField: '_id',
          as: 'tailor'
        }
      },
      { $unwind: '$tailor' },
      {
        $project: {
          tailorName: '$tailor.businessName',
          reviewCount: 1,
          avgRating: { $round: ['$avgRating', 2] }
        }
      }
    ]);

    // Review response rate
    const responseStats = await Review.aggregate([
      { $match: dateFilter },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          withResponse: { $sum: { $cond: [{ $ifNull: ['$tailorResponse.response', false] }, 1, 0] } }
        }
      }
    ]);

    const responseRate = responseStats.length > 0 && responseStats[0].total > 0
      ? (responseStats[0].withResponse / responseStats[0].total) * 100
      : 0;

    // Helpful votes statistics
    const helpfulStats = await Review.aggregate([
      { $match: { ...dateFilter, status: 'approved' } },
      {
        $group: {
          _id: null,
          totalHelpfulVotes: { $sum: '$helpfulCount' },
          avgHelpfulVotes: { $avg: '$helpfulCount' },
          reviewsWithVotes: { $sum: { $cond: [{ $gt: ['$helpfulCount', 0] }, 1, 0] } }
        }
      }
    ]);

    // Verification statistics
    const verificationStats = await Review.aggregate([
      { $match: dateFilter },
      {
        $group: {
          _id: '$verifiedPurchase',
          count: { $sum: 1 }
        }
      }
    ]);

    res.json({
      success: true,
      analytics: {
        status: statusStats,
        rating: ratingStats,
        overTime: {
          reviews: reviewsOverTime,
          avgRating: avgRatingOverTime
        },
        topTailors: topReviewedTailors,
        responseRate: parseFloat(responseRate.toFixed(2)),
        helpfulVotes: helpfulStats.length > 0 ? helpfulStats[0] : {
          totalHelpfulVotes: 0,
          avgHelpfulVotes: 0,
          reviewsWithVotes: 0
        },
        verification: verificationStats
      }
    });
  } catch (error) {
    console.error('Review analytics error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/admin/analytics/revenue
// @desc    Get revenue analytics
// @access  Private (Admin)
router.get('/analytics/revenue', async (req, res) => {
  try {
    const { period = 'month' } = req.query;
    
    const revenueData = await Payment.aggregate([
      { $match: { status: 'completed' } },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' },
            day: period === 'day' ? { $dayOfMonth: '$createdAt' } : null
          },
          total: { $sum: '$amount' },
          count: { $sum: 1 }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } }
    ]);

    res.json({
      success: true,
      revenueData
    });
  } catch (error) {
    console.error('Revenue analytics error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/admin/analytics/top-tailors
// @desc    Get top performing tailors
// @access  Private (Admin)
router.get('/analytics/top-tailors', async (req, res) => {
  try {
    const topTailors = await Tailor.find({ isVerified: true })
      .sort({ 'rating.average': -1, totalOrders: -1 })
      .limit(10)
      .populate('userId', 'name email');

    res.json({
      success: true,
      topTailors
    });
  } catch (error) {
    console.error('Top tailors error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/admin/analytics
// @desc    Get comprehensive analytics for admin
// @access  Private (Admin)
router.get('/analytics', async (req, res) => {
  try {
    const { period = '30', startDate, endDate, groupBy = 'day' } = req.query;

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

    // Revenue Analytics
    const revenueData = await Payment.aggregate([
      { $match: { status: 'completed', ...dateFilter } },
      {
        $group: {
          _id: {
            $dateToString: { format: groupBy === 'month' ? '%Y-%m' : '%Y-%m-%d', date: '$createdAt' }
          },
          revenue: { $sum: '$amount' },
          transactions: { $sum: 1 }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    // Order Analytics
    const ordersData = await Order.aggregate([
      { $match: dateFilter },
      {
        $group: {
          _id: {
            $dateToString: { format: groupBy === 'month' ? '%Y-%m' : '%Y-%m-%d', date: '$createdAt' }
          },
          orders: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] } },
          cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    // User Growth
    const userGrowth = await User.aggregate([
      { $match: { deletedAt: null, ...dateFilter } },
      {
        $group: {
          _id: {
            $dateToString: { format: groupBy === 'month' ? '%Y-%m' : '%Y-%m-%d', date: '$createdAt' }
          },
          customers: { $sum: { $cond: [{ $eq: ['$role', 'customer'] }, 1, 0] } },
          tailors: { $sum: { $cond: [{ $eq: ['$role', 'tailor'] }, 1, 0] } }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    // Top Performers
    const topTailorsByRevenue = await Payment.aggregate([
      { $match: { status: 'completed', ...dateFilter } },
      {
        $group: {
          _id: '$tailorId',
          revenue: { $sum: '$amount' },
          orders: { $sum: 1 }
        }
      },
      { $sort: { revenue: -1 } },
      { $limit: 10 },
      {
        $lookup: {
          from: 'tailors',
          localField: '_id',
          foreignField: '_id',
          as: 'tailor'
        }
      },
      { $unwind: '$tailor' },
      {
        $lookup: {
          from: 'users',
          localField: 'tailor.userId',
          foreignField: '_id',
          as: 'user'
        }
      },
      { $unwind: '$user' },
      {
        $project: {
          tailorName: '$tailor.businessName',
          userName: '$user.name',
          revenue: 1,
          orders: 1
        }
      }
    ]);

    // Service Popularity
    const popularServices = await Order.aggregate([
      { $match: dateFilter },
      { $group: { _id: '$serviceId', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 10 },
      {
        $lookup: {
          from: 'services',
          localField: '_id',
          foreignField: '_id',
          as: 'service'
        }
      },
      { $unwind: '$service' },
      {
        $project: {
          serviceName: '$service.name',
          category: '$service.category',
          orders: '$count'
        }
      }
    ]);

    // Platform Metrics
    const platformMetrics = {
      totalRevenue: revenueData.reduce((sum, item) => sum + item.revenue, 0),
      totalOrders: ordersData.reduce((sum, item) => sum + item.orders, 0),
      completedOrders: ordersData.reduce((sum, item) => sum + item.completed, 0),
      cancellationRate: ordersData.length > 0
        ? (ordersData.reduce((sum, item) => sum + item.cancelled, 0) / 
           ordersData.reduce((sum, item) => sum + item.orders, 0)) * 100
        : 0,
      averageOrderValue: revenueData.length > 0
        ? revenueData.reduce((sum, item) => sum + item.revenue, 0) / 
          revenueData.reduce((sum, item) => sum + item.transactions, 0)
        : 0
    };

    res.json({
      success: true,
      analytics: {
        revenue: {
          timeSeries: revenueData,
          total: platformMetrics.totalRevenue,
          average: platformMetrics.averageOrderValue
        },
        orders: {
          timeSeries: ordersData,
          total: platformMetrics.totalOrders,
          completed: platformMetrics.completedOrders,
          cancellationRate: parseFloat(platformMetrics.cancellationRate.toFixed(2))
        },
        users: {
          growth: userGrowth,
          totalCustomers: userGrowth.reduce((sum, item) => sum + item.customers, 0),
          totalTailors: userGrowth.reduce((sum, item) => sum + item.tailors, 0)
        },
        performers: {
          topTailors: topTailorsByRevenue
        },
        services: {
          popular: popularServices
        },
        platform: platformMetrics
      }
    });
  } catch (error) {
    console.error('Admin analytics error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/admin/reports/pdf
// @desc    Generate custom report PDF
// @access  Private (Admin)
router.get('/reports/pdf', async (req, res) => {
  try {
    const { type = 'platform', startDate, endDate } = req.query;

    let reportData = {};
    let title = 'Platform Report';

    if (type === 'platform') {
      // Get platform summary
      const [totalUsers, totalOrders, totalRevenue] = await Promise.all([
        User.countDocuments({ deletedAt: null }),
        Order.countDocuments(),
        Payment.aggregate([
          { $match: { status: 'completed' } },
          { $group: { _id: null, total: { $sum: '$amount' } } }
        ])
      ]);

      reportData = {
        totalUsers,
        totalOrders,
        totalRevenue: totalRevenue[0]?.total || 0
      };
      title = 'Platform Summary Report';
    } else if (type === 'revenue') {
      const dateFilter = {};
      if (startDate && endDate) {
        dateFilter.createdAt = {
          $gte: new Date(startDate),
          $lte: new Date(endDate)
        };
      }

      const revenue = await Payment.aggregate([
        { $match: { status: 'completed', ...dateFilter } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]);

      reportData = {
        revenue: revenue[0]?.total || 0,
        period: startDate && endDate ? `${startDate} to ${endDate}` : 'All Time'
      };
      title = 'Revenue Report';
    }

    const { generateReportPDF } = require('../utils/pdfGenerator');
    const pdfBuffer = await generateReportPDF(reportData, title, type);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="admin-report-${Date.now()}.pdf"`);
    res.send(pdfBuffer);
  } catch (error) {
    console.error('Generate admin report PDF error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/admin/commissions
// @desc    Get all commissions
// @access  Private (Admin)
router.get('/commissions', async (req, res) => {
  try {
    const { status, tailorId, startDate, endDate, page = 1, limit = 50 } = req.query;
    const query = {};

    if (status) query.status = status;
    if (tailorId) query.tailorId = tailorId;

    if (startDate && endDate) {
      query.createdAt = {
        $gte: new Date(startDate),
        $lte: new Date(endDate)
      };
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const commissions = await Commission.find(query)
      .populate('orderId', 'orderNumber')
      .populate('tailorId', 'businessName')
      .populate('customerId', 'name email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Commission.countDocuments(query);

    // Summary
    const summary = await Commission.aggregate([
      { $match: query },
      {
        $group: {
          _id: '$status',
          totalAmount: { $sum: '$commissionAmount' },
          count: { $sum: 1 }
        }
      }
    ]);

    res.json({
      success: true,
      commissions,
      summary,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get commissions error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/admin/commissions/calculate
// @desc    Calculate commissions for orders
// @access  Private (Admin)
router.post('/commissions/calculate', async (req, res) => {
  try {
    const { orderIds, commissionRate } = req.body;
    const rate = commissionRate || 0.1; // Default 10%

    if (!orderIds || !Array.isArray(orderIds) || orderIds.length === 0) {
      return res.status(400).json({ message: 'Order IDs are required' });
    }

    const orders = await Order.find({ _id: { $in: orderIds }, status: 'delivered' })
      .populate('tailorId')
      .populate('customerId');

    if (orders.length === 0) {
      return res.status(404).json({ message: 'No delivered orders found' });
    }

    const commissions = [];

    for (const order of orders) {
      // Check if commission already exists
      const existing = await Commission.findOne({ orderId: order._id });
      if (existing) {
        continue; // Skip if already calculated
      }

      const orderAmount = order.pricing?.totalAmount || order.pricing?.servicePrice || 0;
      const commissionAmount = orderAmount * rate;
      const tailorEarnings = orderAmount - commissionAmount;

      const commission = await Commission.create({
        orderId: order._id,
        tailorId: order.tailorId._id,
        customerId: order.customerId?._id,
        orderAmount,
        commissionRate: rate,
        commissionAmount: parseFloat(commissionAmount.toFixed(2)),
        tailorEarnings: parseFloat(tailorEarnings.toFixed(2)),
        status: 'calculated'
      });

      commissions.push(commission);
    }

    res.json({
      success: true,
      message: `Calculated ${commissions.length} commission(s)`,
      commissions
    });
  } catch (error) {
    console.error('Calculate commissions error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/admin/commissions/:id/status
// @desc    Update commission status
// @access  Private (Admin)
router.put('/commissions/:id/status', async (req, res) => {
  try {
    const { status } = req.body;
    const commission = await Commission.findById(req.params.id);

    if (!commission) {
      return res.status(404).json({ message: 'Commission not found' });
    }

    commission.status = status;
    if (status === 'paid') {
      commission.paymentDate = new Date();
    }

    await commission.save();

    res.json({
      success: true,
      commission
    });
  } catch (error) {
    console.error('Update commission status error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/admin/fees
// @desc    Get all platform fees
// @access  Private (Admin)
router.get('/fees', async (req, res) => {
  try {
    const fees = await PlatformFee.find()
      .sort({ type: 1, createdAt: -1 });

    res.json({
      success: true,
      fees
    });
  } catch (error) {
    console.error('Get fees error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/admin/fees
// @desc    Create platform fee
// @access  Private (Admin)
router.post('/fees', async (req, res) => {
  try {
    const fee = await PlatformFee.create(req.body);

    res.status(201).json({
      success: true,
      fee
    });
  } catch (error) {
    console.error('Create fee error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/admin/fees/:id
// @desc    Update platform fee
// @access  Private (Admin)
router.put('/fees/:id', async (req, res) => {
  try {
    const fee = await PlatformFee.findByIdAndUpdate(
      req.params.id,
      req.body,
      { new: true, runValidators: true }
    );

    if (!fee) {
      return res.status(404).json({ message: 'Fee not found' });
    }

    res.json({
      success: true,
      fee
    });
  } catch (error) {
    console.error('Update fee error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   DELETE /api/admin/fees/:id
// @desc    Delete platform fee
// @access  Private (Admin)
router.delete('/fees/:id', async (req, res) => {
  try {
    const fee = await PlatformFee.findByIdAndDelete(req.params.id);

    if (!fee) {
      return res.status(404).json({ message: 'Fee not found' });
    }

    res.json({
      success: true,
      message: 'Fee deleted successfully'
    });
  } catch (error) {
    console.error('Delete fee error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/admin/commissions/summary
// @desc    Get commission summary
// @access  Private (Admin)
router.get('/commissions/summary', async (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    const dateFilter = {};
    if (startDate && endDate) {
      dateFilter.createdAt = {
        $gte: new Date(startDate),
        $lte: new Date(endDate)
      };
    }

    const summary = await Commission.aggregate([
      { $match: dateFilter },
      {
        $group: {
          _id: '$status',
          totalCommissions: { $sum: '$commissionAmount' },
          totalEarnings: { $sum: '$tailorEarnings' },
          count: { $sum: 1 }
        }
      }
    ]);

    const totalCommissions = summary.reduce((sum, item) => sum + item.totalCommissions, 0);
    const totalEarnings = summary.reduce((sum, item) => sum + item.totalEarnings, 0);

    res.json({
      success: true,
      summary: {
        byStatus: summary,
        totalCommissions: parseFloat(totalCommissions.toFixed(2)),
        totalEarnings: parseFloat(totalEarnings.toFixed(2)),
        pending: summary.find(s => s._id === 'pending')?.count || 0,
        paid: summary.find(s => s._id === 'paid')?.count || 0
      }
    });
  } catch (error) {
    console.error('Get commission summary error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/admin/moderation/flagged
// @desc    Get all flagged content
// @access  Private (Admin)
router.get('/moderation/flagged', async (req, res) => {
  try {
    const { status, contentType, page = 1, limit = 50 } = req.query;
    const query = {};

    if (status) query.status = status;
    if (contentType) query.contentType = contentType;

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const flagged = await FlaggedContent.find(query)
      .populate('reportedBy', 'name email')
      .populate('reviewedBy', 'name email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await FlaggedContent.countDocuments(query);

    // Get content details
    const populatedFlagged = await Promise.all(flagged.map(async (flag) => {
      let content = null;
      try {
        const Model = mongoose.model(flag.contentTypeModel);
        content = await Model.findById(flag.contentId);
      } catch (err) {
        console.error(`Failed to populate ${flag.contentTypeModel}:`, err);
      }
      return {
        ...flag.toObject(),
        content
      };
    }));

    res.json({
      success: true,
      flagged: populatedFlagged,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get flagged content error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/admin/moderation/flag
// @desc    Flag content (can also be called by users)
// @access  Private
router.post('/moderation/flag', authenticate, async (req, res) => {
  try {
    const { contentType, contentId, reason, description } = req.body;

    if (!contentType || !contentId || !reason || !description) {
      return res.status(400).json({ message: 'Missing required fields' });
    }

    // Map contentType to model name
    const modelMap = {
      'review': 'Review',
      'profile': 'Tailor',
      'service': 'Service',
      'message': 'Message',
      'order': 'Order'
    };

    const contentTypeModel = modelMap[contentType];
    if (!contentTypeModel) {
      return res.status(400).json({ message: 'Invalid content type' });
    }

    // Check if already flagged
    const existing = await FlaggedContent.findOne({
      contentType,
      contentId,
      reportedBy: req.user.id,
      status: { $in: ['pending', 'reviewing'] }
    });

    if (existing) {
      return res.status(400).json({ message: 'Content already flagged' });
    }

    const flagged = await FlaggedContent.create({
      contentType,
      contentId,
      contentTypeModel,
      reportedBy: req.user.id,
      reason,
      description,
      status: 'pending'
    });

    res.status(201).json({
      success: true,
      flagged
    });
  } catch (error) {
    console.error('Flag content error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/admin/moderation/flagged/:id
// @desc    Review and take action on flagged content
// @access  Private (Admin)
router.put('/moderation/flagged/:id', async (req, res) => {
  try {
    const { status, action, notes } = req.body;
    const flagged = await FlaggedContent.findById(req.params.id);

    if (!flagged) {
      return res.status(404).json({ message: 'Flagged content not found' });
    }

    flagged.status = status || flagged.status;
    flagged.action = action || flagged.action;
    flagged.notes = notes || flagged.notes;
    flagged.reviewedBy = req.user.id;
    flagged.reviewedAt = new Date();

    await flagged.save();

    // Take action based on action type
    if (action === 'delete') {
      try {
        const Model = mongoose.model(flagged.contentTypeModel);
        await Model.findByIdAndDelete(flagged.contentId);
      } catch (err) {
        console.error('Failed to delete content:', err);
      }
    } else if (action === 'hide') {
      // For reviews, set isHidden flag
      if (flagged.contentTypeModel === 'Review') {
        await Review.findByIdAndUpdate(flagged.contentId, { isHidden: true });
      }
    } else if (action === 'ban') {
      // Get user from content
      try {
        const Model = mongoose.model(flagged.contentTypeModel);
        const content = await Model.findById(flagged.contentId);
        if (content && content.userId) {
          const user = await User.findById(content.userId);
          if (user) {
            user.isActive = false;
            await user.save();
          }
        }
      } catch (err) {
        console.error('Failed to ban user:', err);
      }
    }

    res.json({
      success: true,
      flagged
    });
  } catch (error) {
    console.error('Review flagged content error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/admin/moderation/reviews
// @desc    Get all reviews with moderation info
// @access  Private (Admin)
router.get('/moderation/reviews', async (req, res) => {
  try {
    const { isHidden, rating, page = 1, limit = 50 } = req.query;
    const query = {};

    if (isHidden !== undefined) query.isHidden = isHidden === 'true';
    if (rating) query.rating = parseInt(rating);

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const reviews = await Review.find(query)
      .populate('customerId', 'name email')
      .populate('tailorId', 'businessName')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Review.countDocuments(query);

    // Get flag counts for each review
    const reviewsWithFlags = await Promise.all(reviews.map(async (review) => {
      const flagCount = await FlaggedContent.countDocuments({
        contentType: 'review',
        contentId: review._id
      });
      return {
        ...review.toObject(),
        flagCount
      };
    }));

    res.json({
      success: true,
      reviews: reviewsWithFlags,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get reviews for moderation error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/admin/moderation/reviews/:id
// @desc    Moderate review (hide/show, delete)
// @access  Private (Admin)
router.put('/moderation/reviews/:id', async (req, res) => {
  try {
    const { action, isHidden } = req.body;
    const review = await Review.findById(req.params.id);

    if (!review) {
      return res.status(404).json({ message: 'Review not found' });
    }

    if (action === 'delete') {
      await Review.findByIdAndDelete(req.params.id);
      return res.json({
        success: true,
        message: 'Review deleted'
      });
    }

    if (isHidden !== undefined) {
      review.isHidden = isHidden;
      await review.save();
    }

    res.json({
      success: true,
      review
    });
  } catch (error) {
    console.error('Moderate review error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/admin/moderation/profiles
// @desc    Get profiles that need moderation
// @access  Private (Admin)
router.get('/moderation/profiles', async (req, res) => {
  try {
    const { isVerified, isAvailable, page = 1, limit = 50 } = req.query;
    const query = {};

    if (isVerified !== undefined) query.isVerified = isVerified === 'true';
    if (isAvailable !== undefined) query.isAvailable = isAvailable === 'true';

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const tailors = await Tailor.find(query)
      .populate('userId', 'name email isActive')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Tailor.countDocuments(query);

    // Get flag counts for each profile
    const profilesWithFlags = await Promise.all(tailors.map(async (tailor) => {
      const flagCount = await FlaggedContent.countDocuments({
        contentType: 'profile',
        contentId: tailor._id
      });
      return {
        ...tailor.toObject(),
        flagCount
      };
    }));

    res.json({
      success: true,
      profiles: profilesWithFlags,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error('Get profiles for moderation error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   PUT /api/admin/moderation/profiles/:id/verify
// @desc    Verify or unverify a tailor profile
// @access  Private (Admin)
router.put('/moderation/profiles/:id/verify', async (req, res) => {
  try {
    const { isVerified, notes } = req.body;
    const tailor = await Tailor.findById(req.params.id);

    if (!tailor) {
      return res.status(404).json({ message: 'Profile not found' });
    }

    tailor.isVerified = isVerified !== undefined ? isVerified : !tailor.isVerified;
    if (notes) {
      tailor.adminNotes = notes;
    }

    await tailor.save();

    res.json({
      success: true,
      tailor
    });
  } catch (error) {
    console.error('Verify profile error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

module.exports = router;


