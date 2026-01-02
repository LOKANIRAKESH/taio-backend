// SMS Service - Mock implementation for development
// In production, integrate with Twilio, AWS SNS, or similar service

const SMS_MODE = process.env.SMS_MODE || 'mock';

async function sendSMS({ to, message }) {
  if (!to) {
    throw new Error('Phone number is required');
  }

  // Mock SMS - just log to console
  if (SMS_MODE === 'mock') {
    console.log('📱 [MOCK SMS]');
    console.log(`To: ${to}`);
    console.log(`Message: ${message}`);
    console.log('---');
    return { success: true, messageId: `mock-${Date.now()}` };
  }

  // Real SMS implementation would go here
  // Example with Twilio:
  /*
  const twilio = require('twilio');
  const client = twilio(
    process.env.TWILIO_ACCOUNT_SID,
    process.env.TWILIO_AUTH_TOKEN
  );
  
  try {
    const result = await client.messages.create({
      body: message,
      from: process.env.TWILIO_PHONE_NUMBER,
      to: to
    });
    return { success: true, messageId: result.sid };
  } catch (error) {
    console.error('SMS send error:', error);
    throw error;
  }
  */

  throw new Error('SMS service not configured');
}

module.exports = { sendSMS };

