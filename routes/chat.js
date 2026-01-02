const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const { Chat, Message } = require('../models/Chat');

// @route   GET /api/chat/conversations
// @desc    Get all conversations for user
// @access  Private
router.get('/conversations', authenticate, async (req, res) => {
  try {
    const chats = await Chat.find({
      participants: req.user.id
    })
      .populate('participants', 'name avatar role')
      .sort({ 'lastMessage.sentAt': -1 });

    res.json({
      success: true,
      chats
    });
  } catch (error) {
    console.error('Get conversations error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/chat/conversations/:chatId/messages
// @desc    Get messages for a conversation
// @access  Private
router.get('/conversations/:chatId/messages', authenticate, async (req, res) => {
  try {
    const { page = 1, limit = 50 } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const chatId = req.params.chatId;

    // Validate chatId format
    if (!mongoose.Types.ObjectId.isValid(chatId)) {
      return res.status(400).json({ message: 'Invalid chat ID format' });
    }

    const chat = await Chat.findById(chatId);
    if (!chat) {
      return res.status(404).json({ message: 'Conversation not found' });
    }

    // Check if user is a participant
    const isParticipant = chat.participants.some(p => {
      const participantId = typeof p === 'object' ? p._id.toString() : p.toString();
      return participantId === req.user.id.toString();
    });

    if (!isParticipant) {
      return res.status(403).json({ message: 'Access denied' });
    }

    // Fetch messages and reverse to show oldest first
    const messages = await Message.find({ chatId })
      .populate('senderId', 'name avatar')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit))
      .lean();

    // Reverse the array to show oldest messages first (chronological order)
    const reversedMessages = messages.reverse();

    // Mark messages as read (only mark messages sent by others as read)
    try {
      await Message.updateMany(
        { 
          chatId, 
          senderId: { $ne: req.user.id }, 
          isRead: false 
        },
        { 
          isRead: true, 
          readAt: new Date() 
        }
      );
    } catch (updateError) {
      console.error('Failed to mark messages as read:', updateError);
      // Don't fail the request if marking as read fails
    }

    res.json({
      success: true,
      messages: reversedMessages
    });
  } catch (error) {
    console.error('Get messages error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/chat/conversations
// @desc    Create or get conversation
// @access  Private
router.post('/conversations', authenticate, async (req, res) => {
  try {
    const { participantId } = req.body;

    if (req.user.id.toString() === participantId) {
      return res.status(400).json({ message: 'Cannot create conversation with yourself' });
    }

    // Check if conversation already exists
    let chat = await Chat.findOne({
      participants: { $all: [req.user.id, participantId] }
    });

    if (!chat) {
      chat = await Chat.create({
        participants: [req.user.id, participantId]
      });
    }

    await chat.populate('participants', 'name avatar role');

    res.json({
      success: true,
      chat
    });
  } catch (error) {
    console.error('Create conversation error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   POST /api/chat/messages
// @desc    Send a message
// @access  Private
router.post('/messages', authenticate, async (req, res) => {
  try {
    const { chatId, content, attachments } = req.body;

    const chat = await Chat.findById(chatId);
    if (!chat || !chat.participants.some(p => p.toString() === req.user.id.toString())) {
      return res.status(403).json({ message: 'Access denied' });
    }

    const message = await Message.create({
      chatId,
      senderId: req.user.id,
      content,
      attachments
    });

    // Update chat last message
    chat.lastMessage = {
      content,
      senderId: req.user.id,
      sentAt: new Date()
    };

    // Update unread count
    const otherParticipant = chat.participants.find(
      p => p.toString() !== req.user.id.toString()
    );
    
    // Convert Map to object for MongoDB compatibility
    if (!chat.unreadCount || typeof chat.unreadCount === 'object' && !(chat.unreadCount instanceof Map)) {
      chat.unreadCount = chat.unreadCount || {};
    } else if (chat.unreadCount instanceof Map) {
      const obj = {};
      chat.unreadCount.forEach((value, key) => {
        obj[key] = value;
      });
      chat.unreadCount = obj;
    }
    
    const otherId = otherParticipant?.toString();
    if (otherId) {
      chat.unreadCount[otherId] = (chat.unreadCount[otherId] || 0) + 1;
    }

    await chat.save();

    const populatedMessage = await Message.findById(message._id)
      .populate('senderId', 'name avatar');

    // Emit socket event
    const io = req.app.get('io');
    if (io && otherParticipant) {
      const otherId = otherParticipant.toString();
      // Include chatId in the message for frontend filtering
      const messageToSend = {
        ...populatedMessage.toObject(),
        chatId: chat._id.toString()
      };
      io.to(`user-${otherId}`).emit('receive-message', messageToSend);
      console.log(`Message sent via socket to user ${otherId}`);
    }

    res.status(201).json({
      success: true,
      message: populatedMessage
    });
  } catch (error) {
    console.error('Send message error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

module.exports = router;


