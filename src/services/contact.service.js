import { getEnv } from '../config/env.js';
import { emailService as defaultEmailService } from './email.service.js';

/**
 * Factory for website contact and collaboration inquiry delivery.
 */
export function createContactService({
  emailServiceInstance = defaultEmailService,
  getEnvConfig = getEnv,
} = {}) {
  async function submitInquiry(input = {}) {
    const fullName = String(input.fullName || input.name || '').trim();
    const senderEmail = String(input.workEmail || input.email || '')
      .trim()
      .toLowerCase();
    const enquiryType = String(
      input.enquiryType || input.inquiryType || input.subject || 'General Inquiry'
    ).trim();
    const organizationName = String(input.organizationName || input.company || '').trim();
    const phone = String(input.phone || '').trim();
    const message = String(input.message || '').trim();

    const env = getEnvConfig();
    await emailServiceInstance.sendContactInquiryEmail(
      {
        fullName,
        senderEmail,
        enquiryType,
        organizationName,
        phone,
        message,
      },
      env
    );

    return {
      submitted: true,
      enquiryType,
    };
  }

  return {
    submitInquiry,
  };
}

export const contactService = createContactService();
