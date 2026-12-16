import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { registration, isRegistrationEnabled } from "../../configs/registration.config";

/** Payload đăng ký; không nhận trạng thái, vai trò hoặc membership từ client. */
export interface RegistrationRequest {
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
}

/** Kiểm tra mật khẩu bằng byte trước khi bcrypt có thể cắt dữ liệu. */
export const registrationSchema = Joi.object<RegistrationRequest>({
  fullName: Joi.string().trim().min(2).max(120).required(),
  email: Joi.string().trim().lowercase().email().max(254).required(),
  password: Joi.string()
    .min(registration.passwordMin)
    .max(registration.passwordMax)
    .custom((value: string, helpers) =>
      Buffer.byteLength(value, "utf8") > registration.passwordMaxBytes
        ? helpers.error("any.invalid")
        : value
    )
    .required(),
  confirmPassword: Joi.valid(Joi.ref("password")).required()
}).unknown(false);

/** Không cho mở public registration nếu vận hành chưa bật gate. */
export const registrationGuard = (_req: Request, res: Response, next: NextFunction) => {
  if (!isRegistrationEnabled()) {
    res.status(403).json({
      code: "error",
      message: "Đăng ký tài khoản đang tạm đóng!",
      reasonCode: registration.reason.disabled
    });
    return;
  }
  next();
};

/** Validate tại HTTP boundary và giữ giá trị đã normalize cho service. */
export const validateRegistration = (req: Request, res: Response, next: NextFunction) => {
  const result = registrationSchema.validate(req.body, { abortEarly: true, convert: true });
  if (result.error || !result.value) {
    res.status(400).json({
      code: "error",
      message: "Thông tin đăng ký không hợp lệ!",
      reasonCode: registration.reason.invalid
    });
    return;
  }
  req.body = result.value;
  next();
};
