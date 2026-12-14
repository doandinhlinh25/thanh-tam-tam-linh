/** Contract và giới hạn riêng cho đăng ký công khai. */
export const registration = {
  role: "user",
  status: "active",
  auditAction: "registration",
  auditOutcome: "success",
  limit: 5,
  windowSeconds: 900,
  passwordMin: 12,
  passwordMax: 128,
  passwordMaxBytes: 72,
  reason: {
    invalid: "REGISTRATION_INPUT_INVALID",
    disabled: "REGISTRATION_DISABLED",
    unavailable: "REGISTRATION_EMAIL_UNAVAILABLE"
  }
} as const;

/** Đăng ký mặc định đóng; chỉ giá trị chính xác true mới mở. */
export const isRegistrationEnabled = () => process.env.AUTH_REGISTRATION_ENABLED === "true";
