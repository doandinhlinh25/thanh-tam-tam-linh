import slugify from "slugify";
import { getSuperAdminConfig } from "../config/super-admin.config";
import { registration } from "../configs/registration.config";
import { registrationSchema, RegistrationRequest } from "../dto/request/registration.request";
import { hashPassword } from "../helpers/password.helper";
import { ServiceError } from "../helpers/error.helper";
import { RegistrationRepository } from "../repositories/registration.repository";

/** Đăng ký tài khoản thường; phiên đăng nhập và quyền tenant do luồng hiện có quản lý. */
export class RegistrationService {
  /** Validate lại tại service boundary, không tin payload hoặc role do caller cung cấp. */
  static async register(input: RegistrationRequest, metadata: { ip: string; userAgent: string }) {
    const { error, value } = registrationSchema.validate(input);
    if (error || !value) throw new ServiceError("Thông tin đăng ký không hợp lệ!", 400, registration.reason.invalid);
    if (value.email === getSuperAdminConfig()?.email || await RegistrationRepository.emailExists(value.email)) {
      throw new ServiceError("Email này không thể sử dụng để đăng ký!", 409, registration.reason.unavailable);
    }
    return RegistrationRepository.create({
      fullName: value.fullName,
      email: value.email,
      password: await hashPassword(value.password),
      search: slugify([value.fullName, value.email].join(" "), { lower: true, replacement: " " })
    }, metadata);
  }
}
