const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const http = require('http');
const socketIo = require('socket.io');
require('dotenv').config();

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: process.env.FRONTEND_URL || "http://localhost:3000",
    methods: ["GET", "POST"]
  }
});

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use('/uploads', express.static('uploads'));

// Socket.io connection handling
io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  // Join user-specific room
  socket.on('join-room', (userId) => {
    socket.join(`user-${userId}`);
    console.log(`User ${userId} joined their room`);
  });

  // Handle chat messages
  socket.on('send-message', (data) => {
    io.to(`user-${data.receiverId}`).emit('receive-message', data);
    io.to(`user-${data.senderId}`).emit('message-sent', data);
  });

  // Handle typing indicators
  socket.on('typing', (data) => {
    socket.to(`user-${data.receiverId}`).emit('user-typing', data);
  });

  // Handle order updates
  socket.on('order-update', (data) => {
    // Broadcast to relevant users
    if (data.customerId) {
      io.to(`user-${data.customerId}`).emit('order-status-changed', data);
    }
    if (data.tailorId) {
      io.to(`user-${data.tailorId}`).emit('order-status-changed', data);
    }
    // Admin room for monitoring
    io.to('admin-room').emit('order-update', data);
  });

  // Handle payment updates
  socket.on('payment-update', (data) => {
    io.to(`user-${data.customerId}`).emit('payment-confirmed', data);
    io.to(`user-${data.tailorId}`).emit('payment-received', data);
  });

  // Handle tailor availability toggle
  socket.on('availability-toggle', (data) => {
    io.emit('tailor-availability-changed', data);
  });

  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
  });
});

// Make io accessible to routes
app.set('io', io);

// Database Connection
mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/taio-app', {
  useNewUrlParser: true,
  useUnifiedTopology: true,
})
.then(() => {
  console.log('✅ MongoDB Connected');
  console.log(`   Database: ${mongoose.connection.name}`);
})
.catch(err => {
  console.error('❌ MongoDB Connection Error:', err.message);
  console.error('   Make sure MongoDB is running or check MONGODB_URI in .env file');
  // Don't exit - let server start, but operations will fail
});

// Check critical environment variables
if (!process.env.JWT_SECRET) {
  console.warn('⚠️  WARNING: JWT_SECRET is not set in .env file!');
  console.warn('   Authentication will fail. Add JWT_SECRET to backend/.env');
}

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/customers', require('./routes/customer'));
app.use('/api/tailors', require('./routes/tailor'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/orders', require('./routes/order'));
app.use('/api/payments', require('./routes/payment'));
app.use('/api/reviews', require('./routes/review'));
app.use('/api/chat', require('./routes/chat'));
app.use('/api/notifications', require('./routes/notification'));

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', message: 'Taio App Backend is running' });
});

// DB health check
app.get('/api/health/db', async (req, res) => {
  try {
    const readyState = mongoose.connection.readyState; // 0=disconnected,1=connected,2=connecting,3=disconnecting
    const database = mongoose.connection.name;
    const host = mongoose.connection.host;
    let pingResult = null;
    if (mongoose.connection.db) {
      // admin ping to validate connection responsiveness
      pingResult = await mongoose.connection.db.admin().ping();
    }
    res.json({
      status: readyState === 1 ? 'connected' : 'not_connected',
      readyState,
      database,
      host,
      ping: pingResult
    });
  } catch (error) {
    res.status(500).json({ status: 'error', error: error.message });
  }
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ message: 'Something went wrong!', error: err.message });
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

