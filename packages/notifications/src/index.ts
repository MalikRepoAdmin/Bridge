export {
  EMAIL_TEMPLATES,
  IN_APP_NOTIFICATION_TYPES,
  buildApplicationStatusChangedInAppNotification,
  buildApplicationSubmittedInAppNotification,
  buildCompanyVerificationDecidedInAppNotification,
  type ApplicationStatusChangedNotificationInput,
  type ApplicationSubmittedNotificationInput,
  type CompanyVerificationNotificationInput,
  type EmailTemplate,
  type EmailDeliveryStatus,
  type InAppNotificationType,
  type NotificationPort,
  type NotifyInAppInput,
  type NotifyInAppResult,
  type SendEmailInput,
  type SendEmailResult,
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
export * from './in-app-service.js';
export * from './triggers.js';
