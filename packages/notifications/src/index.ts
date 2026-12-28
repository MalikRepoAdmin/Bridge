export {
  EMAIL_TEMPLATES,
  type EmailTemplate,
  type EmailDeliveryStatus,
  type SendEmailInput,
  type SendEmailResult,
  type NotificationPort,
} from '@bridge/shared';

export * from './types.js';
export * from './errors.js';
export * from '../templates/index.js';
export * from './validation.js';
export * from './brevo.js';
export * from './smtp.js';
export * from './provider-factory.js';
export * from './notification-service.js';
export * from './prisma-repository.js';
