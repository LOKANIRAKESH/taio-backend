const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');

/**
 * Generate PDF Invoice
 * @param {Object} invoice - Invoice document
 * @param {Object} tailor - Tailor information
 * @param {Object} customer - Customer information
 * @returns {Promise<Buffer>} PDF buffer
 */
async function generateInvoicePDF(invoice, tailor, customer) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ margin: 50 });
      const chunks = [];

      doc.on('data', chunk => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      // Header
      doc.fontSize(20).text('INVOICE', { align: 'center' });
      doc.moveDown();

      // Invoice Details
      doc.fontSize(12);
      doc.text(`Invoice Number: ${invoice.invoiceNumber}`, 50, 100);
      doc.text(`Issue Date: ${new Date(invoice.issueDate).toLocaleDateString()}`, 350, 100);
      doc.text(`Due Date: ${new Date(invoice.dueDate).toLocaleDateString()}`, 350, 115);
      
      // Status
      const statusY = 130;
      doc.text(`Status: ${invoice.status.toUpperCase()}`, 50, statusY);
      
      if (invoice.status === 'paid' && invoice.paymentDate) {
        doc.text(`Paid on: ${new Date(invoice.paymentDate).toLocaleDateString()}`, 350, statusY);
      }

      doc.moveDown(2);

      // Tailor Info
      doc.text('From:', 50);
      doc.font('Helvetica-Bold').text(tailor.businessName || 'Tailor', 50);
      doc.font('Helvetica');
      if (tailor.location) {
        doc.text(`${tailor.location.address || ''}`, 50);
        doc.text(`${tailor.location.city || ''}, ${tailor.location.state || ''} ${tailor.location.zipCode || ''}`, 50);
      }

      // Customer Info
      const customerStartY = doc.y;
      doc.text('To:', 350);
      doc.font('Helvetica-Bold').text(customer.name || 'Customer', 350);
      doc.font('Helvetica');
      doc.text(customer.email || '', 350);
      if (customer.address) {
        doc.text(customer.address || '', 350);
      }

      doc.moveDown(2);

      // Items Table
      let startY = doc.y + 20;
      doc.moveTo(50, startY).lineTo(550, startY).stroke();

      // Table Header
      doc.font('Helvetica-Bold');
      doc.text('Description', 50, startY + 10);
      doc.text('Qty', 300, startY + 10);
      doc.text('Unit Price', 350, startY + 10);
      doc.text('Total', 450, startY + 10);
      doc.font('Helvetica');

      let currentY = startY + 30;
      invoice.items.forEach((item) => {
        doc.text(item.description || 'Item', 50, currentY, { width: 240 });
        doc.text((item.quantity || 1).toString(), 300, currentY);
        doc.text(`$${(item.unitPrice || 0).toFixed(2)}`, 350, currentY);
        doc.text(`$${(item.total || 0).toFixed(2)}`, 450, currentY);
        currentY += 20;
      });

      currentY += 10;
      doc.moveTo(50, currentY).lineTo(550, currentY).stroke();

      // Totals
      currentY += 20;
      doc.text('Subtotal:', 350, currentY, { align: 'right' });
      doc.text(`$${(invoice.subtotal || 0).toFixed(2)}`, 450, currentY);

      if (invoice.discount > 0) {
        currentY += 20;
        doc.text('Discount:', 350, currentY, { align: 'right' });
        doc.text(`-$${(invoice.discount || 0).toFixed(2)}`, 450, currentY);
      }

      if (invoice.taxAmount > 0) {
        currentY += 20;
        doc.text(`Tax (${invoice.taxRate || 0}%):`, 350, currentY, { align: 'right' });
        doc.text(`$${(invoice.taxAmount || 0).toFixed(2)}`, 450, currentY);
      }

      currentY += 20;
      doc.moveTo(350, currentY).lineTo(550, currentY).stroke();
      currentY += 10;
      doc.font('Helvetica-Bold').fontSize(14);
      doc.text('Total:', 350, currentY, { align: 'right' });
      doc.text(`$${(invoice.total || 0).toFixed(2)}`, 450, currentY);

      // Notes
      if (invoice.notes) {
        doc.font('Helvetica').fontSize(10);
        doc.moveDown(2);
        doc.text('Notes:', 50);
        doc.text(invoice.notes, 50, doc.y, { width: 500 });
      }

      // Terms
      if (invoice.terms) {
        doc.moveDown();
        doc.text('Terms & Conditions:', 50);
        doc.text(invoice.terms, 50, doc.y, { width: 500 });
      }

      doc.end();
    } catch (error) {
      reject(error);
    }
  });
}

/**
 * Generate PDF Receipt
 * @param {Object} payment - Payment document
 * @param {Object} order - Order document
 * @param {Object} tailor - Tailor information
 * @param {Object} customer - Customer information
 * @returns {Promise<Buffer>} PDF buffer
 */
async function generateReceiptPDF(payment, order, tailor, customer) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ margin: 50 });
      const chunks = [];

      doc.on('data', chunk => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      // Header
      doc.fontSize(20).text('PAYMENT RECEIPT', { align: 'center' });
      doc.moveDown();

      // Receipt Details
      doc.fontSize(12);
      doc.text(`Receipt Number: ${payment.transactionId || payment._id.toString().slice(-8)}`, 50, 100);
      doc.text(`Date: ${new Date(payment.createdAt).toLocaleDateString()}`, 350, 100);
      
      if (order) {
        doc.text(`Order Number: ${order.orderNumber || 'N/A'}`, 50, 115);
      }

      doc.moveDown(2);

      // Tailor Info
      doc.text('From:', 50);
      doc.font('Helvetica-Bold').text(tailor.businessName || 'Tailor', 50);
      doc.font('Helvetica');

      // Customer Info
      doc.text('To:', 350);
      doc.font('Helvetica-Bold').text(customer.name || 'Customer', 350);
      doc.font('Helvetica');

      doc.moveDown(2);

      // Payment Details
      doc.moveTo(50, doc.y + 10).lineTo(550, doc.y + 10).stroke();
      doc.moveDown();

      doc.font('Helvetica-Bold');
      doc.text('Payment Details', 50);
      doc.font('Helvetica');
      doc.moveDown(0.5);

      doc.text(`Amount: $${(payment.amount || 0).toFixed(2)}`, 50);
      doc.text(`Payment Method: ${payment.paymentMethod || 'N/A'}`, 50);
      doc.text(`Status: ${payment.status || 'N/A'}`, 50);

      if (order && order.serviceId) {
        doc.moveDown();
        doc.text(`Service: ${order.serviceId.name || 'N/A'}`, 50);
      }

      // Footer
      doc.moveDown(2);
      doc.fontSize(10).text('Thank you for your business!', { align: 'center' });

      doc.end();
    } catch (error) {
      reject(error);
    }
  });
}

/**
 * Generate PDF Report
 * @param {Object} reportData - Report data
 * @param {String} title - Report title
 * @param {String} type - Report type ('financial', 'analytics', 'custom')
 * @returns {Promise<Buffer>} PDF buffer
 */
async function generateReportPDF(reportData, title = 'Report', type = 'financial') {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ margin: 50 });
      const chunks = [];

      doc.on('data', chunk => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      // Header
      doc.fontSize(20).text(title, { align: 'center' });
      doc.text(`Generated: ${new Date().toLocaleDateString()}`, { align: 'center' });
      doc.moveDown(2);

      // Content based on type
      if (type === 'financial') {
        doc.fontSize(14).font('Helvetica-Bold').text('Financial Summary', 50);
        doc.font('Helvetica').fontSize(12);
        doc.moveDown();

        if (reportData.revenue !== undefined) {
          doc.text(`Total Revenue: $${(reportData.revenue || 0).toFixed(2)}`, 50);
        }
        if (reportData.expenses !== undefined) {
          doc.text(`Total Expenses: $${(reportData.expenses || 0).toFixed(2)}`, 50);
        }
        if (reportData.netProfit !== undefined) {
          doc.text(`Net Profit: $${(reportData.netProfit || 0).toFixed(2)}`, 50);
        }
      } else if (type === 'analytics') {
        doc.fontSize(14).font('Helvetica-Bold').text('Analytics Report', 50);
        doc.font('Helvetica').fontSize(12);
        doc.moveDown();

        if (reportData.overview) {
          Object.entries(reportData.overview).forEach(([key, value]) => {
            const label = key.charAt(0).toUpperCase() + key.slice(1).replace(/([A-Z])/g, ' $1');
            if (typeof value === 'number') {
              doc.text(`${label}: ${value.toFixed(2)}`, 50);
            } else {
              doc.text(`${label}: ${value}`, 50);
            }
            doc.moveDown(0.5);
          });
        }
      }

      // Custom content
      if (reportData.content) {
        doc.moveDown();
        doc.text(reportData.content, 50, doc.y, { width: 500 });
      }

      doc.end();
    } catch (error) {
      reject(error);
    }
  });
}

module.exports = {
  generateInvoicePDF,
  generateReceiptPDF,
  generateReportPDF
};

