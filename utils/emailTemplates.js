const emailTemplates = {
  orderPlaced: (data) => ({
    subject: `Order Placed - #${data.orderNumber}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #0284c7;">Order Confirmation</h2>
        <p>Hello ${data.customerName},</p>
        <p>Your order has been placed successfully!</p>
        <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
          <p><strong>Order Number:</strong> ${data.orderNumber}</p>
          <p><strong>Service:</strong> ${data.serviceName}</p>
          <p><strong>Amount:</strong> $${data.amount}</p>
          <p><strong>Expected Delivery:</strong> ${new Date(data.deliveryDate).toLocaleDateString()}</p>
          <p><strong>Tailor:</strong> ${data.tailorName}</p>
        </div>
        <p>You can track your order status in your dashboard.</p>
        <p>Thank you for choosing Taio!</p>
      </div>
    `,
    text: `Order Confirmation\n\nHello ${data.customerName},\n\nYour order has been placed successfully!\n\nOrder Number: ${data.orderNumber}\nService: ${data.serviceName}\nAmount: $${data.amount}\nExpected Delivery: ${new Date(data.deliveryDate).toLocaleDateString()}\nTailor: ${data.tailorName}\n\nYou can track your order status in your dashboard.\n\nThank you for choosing Taio!`
  }),

  orderStatusUpdate: (data) => ({
    subject: `Order Update - #${data.orderNumber}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #0284c7;">Order Status Update</h2>
        <p>Hello ${data.customerName},</p>
        <p>Your order status has been updated:</p>
        <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
          <p><strong>Order Number:</strong> ${data.orderNumber}</p>
          <p><strong>New Status:</strong> <span style="text-transform: capitalize;">${data.status}</span></p>
          ${data.message ? `<p><strong>Message:</strong> ${data.message}</p>` : ''}
        </div>
        <p><a href="${data.orderLink}" style="background: #0284c7; color: white; padding: 10px 20px; text-decoration: none; border-radius: 4px; display: inline-block;">View Order</a></p>
      </div>
    `,
    text: `Order Status Update\n\nHello ${data.customerName},\n\nYour order status has been updated:\n\nOrder Number: ${data.orderNumber}\nNew Status: ${data.status}\n${data.message ? `Message: ${data.message}\n` : ''}\nView Order: ${data.orderLink}`
  }),

  paymentReceived: (data) => ({
    subject: `Payment Received - Order #${data.orderNumber}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #10b981;">Payment Confirmation</h2>
        <p>Hello ${data.customerName},</p>
        <p>We have received your payment:</p>
        <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
          <p><strong>Order Number:</strong> ${data.orderNumber}</p>
          <p><strong>Amount Paid:</strong> $${data.amount}</p>
          <p><strong>Payment Method:</strong> ${data.paymentMethod}</p>
          <p><strong>Transaction ID:</strong> ${data.transactionId}</p>
        </div>
        <p>Thank you for your payment!</p>
      </div>
    `,
    text: `Payment Confirmation\n\nHello ${data.customerName},\n\nWe have received your payment:\n\nOrder Number: ${data.orderNumber}\nAmount Paid: $${data.amount}\nPayment Method: ${data.paymentMethod}\nTransaction ID: ${data.transactionId}\n\nThank you for your payment!`
  }),

  newMessage: (data) => ({
    subject: `New Message from ${data.senderName}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #0284c7;">New Message</h2>
        <p>Hello ${data.recipientName},</p>
        <p>You have received a new message:</p>
        <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
          <p><strong>From:</strong> ${data.senderName}</p>
          <p><strong>Message:</strong></p>
          <p style="white-space: pre-wrap;">${data.message}</p>
        </div>
        <p><a href="${data.messageLink}" style="background: #0284c7; color: white; padding: 10px 20px; text-decoration: none; border-radius: 4px; display: inline-block;">Reply</a></p>
      </div>
    `,
    text: `New Message\n\nHello ${data.recipientName},\n\nYou have received a new message:\n\nFrom: ${data.senderName}\nMessage: ${data.message}\n\nReply: ${data.messageLink}`
  }),

  reviewRequest: (data) => ({
    subject: `How was your experience with ${data.tailorName}?`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #f59e0b;">Share Your Experience</h2>
        <p>Hello ${data.customerName},</p>
        <p>Your order with ${data.tailorName} has been completed. We'd love to hear about your experience!</p>
        <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
          <p><strong>Order Number:</strong> ${data.orderNumber}</p>
          <p><strong>Service:</strong> ${data.serviceName}</p>
        </div>
        <p><a href="${data.reviewLink}" style="background: #f59e0b; color: white; padding: 10px 20px; text-decoration: none; border-radius: 4px; display: inline-block;">Leave a Review</a></p>
      </div>
    `,
    text: `Share Your Experience\n\nHello ${data.customerName},\n\nYour order with ${data.tailorName} has been completed. We'd love to hear about your experience!\n\nOrder Number: ${data.orderNumber}\nService: ${data.serviceName}\n\nLeave a Review: ${data.reviewLink}`
  }),

  promotion: (data) => ({
    subject: data.subject || 'Special Offer',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #8b5cf6;">${data.title}</h2>
        <p>Hello ${data.customerName},</p>
        ${data.htmlContent || `<p>${data.message}</p>`}
        ${data.ctaLink ? `<p><a href="${data.ctaLink}" style="background: #8b5cf6; color: white; padding: 10px 20px; text-decoration: none; border-radius: 4px; display: inline-block;">${data.ctaText || 'Learn More'}</a></p>` : ''}
      </div>
    `,
    text: `${data.title}\n\nHello ${data.customerName},\n\n${data.message || data.textContent}\n${data.ctaLink ? `\n${data.ctaText || 'Learn More'}: ${data.ctaLink}` : ''}`
  }),

  weeklyDigest: (data) => ({
    subject: 'Your Weekly Summary',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #0284c7;">Weekly Summary</h2>
        <p>Hello ${data.customerName},</p>
        <p>Here's a summary of your activity this week:</p>
        <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
          <p><strong>Orders:</strong> ${data.ordersCount || 0}</p>
          <p><strong>Completed Orders:</strong> ${data.completedOrders || 0}</p>
          <p><strong>Total Spent:</strong> $${data.totalSpent || 0}</p>
          <p><strong>Loyalty Points Earned:</strong> ${data.pointsEarned || 0}</p>
        </div>
        <p>Thank you for being a valued customer!</p>
      </div>
    `,
    text: `Weekly Summary\n\nHello ${data.customerName},\n\nHere's a summary of your activity this week:\n\nOrders: ${data.ordersCount || 0}\nCompleted Orders: ${data.completedOrders || 0}\nTotal Spent: $${data.totalSpent || 0}\nLoyalty Points Earned: ${data.pointsEarned || 0}\n\nThank you for being a valued customer!`
  }),

  passwordReset: (data) => ({
    subject: 'Reset Your Password - Taio App',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #0284c7;">Password Reset Request</h2>
        <p>Hello ${data.userName || 'User'},</p>
        <p>You have requested to reset your password for your Taio App account.</p>
        <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
          <p><strong>Reset Link:</strong></p>
          <p style="word-break: break-all;">
            <a href="${data.resetLink}" style="color: #0284c7; text-decoration: underline;">${data.resetLink}</a>
          </p>
          <p style="margin-top: 15px; font-size: 14px; color: #6b7280;">
            Or use this reset token: <code style="background: #e5e7eb; padding: 2px 6px; border-radius: 3px;">${data.resetToken}</code>
          </p>
          <p style="margin-top: 15px; font-size: 14px; color: #6b7280;">
            <strong>This link will expire in 1 hour.</strong>
          </p>
        </div>
        <p>If you did not request this password reset, please ignore this email or contact support if you have concerns.</p>
        <p style="margin-top: 20px; font-size: 12px; color: #6b7280;">
          For security reasons, never share this link with anyone.
        </p>
      </div>
    `,
    text: `Password Reset Request\n\nHello ${data.userName || 'User'},\n\nYou have requested to reset your password for your Taio App account.\n\nReset Link: ${data.resetLink}\nReset Token: ${data.resetToken}\n\nThis link will expire in 1 hour.\n\nIf you did not request this password reset, please ignore this email or contact support if you have concerns.\n\nFor security reasons, never share this link with anyone.`
  })
};

module.exports = emailTemplates;

