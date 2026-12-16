import mongoose from "mongoose";
import AccountAdmin from "../models/account-admin.model";
import AuthAudit from "../models/auth-audit.model";
import { registration } from "../configs/registration.config";
import { ServiceError } from "../helpers/error.helper";
import { RegistrationResponse } from "../dto/response/registration.response";

/** Giao dịch đăng ký không tạo session/security state hoặc truy cập database Tenant. */
export class RegistrationRepository {
  /** Kiểm tra cả tài khoản đã xóa/khóa; không hồi sinh tài khoản qua đăng ký. */
  static async emailExists(email: string): Promise<boolean> {
    return Boolean(await AccountAdmin.exists({ email }));
  }

  /** Commit account và audit cùng nhau; unique index là boundary chống race. */
  static async create(
    data: { fullName: string; email: string; password: string; search: string },
    metadata: { ip: string; userAgent: string }
  ): Promise<RegistrationResponse> {
    try {
      return await mongoose.connection.transaction(async (session) => {
        const [account] = await AccountAdmin.create([{
          ...data, platformRole: registration.role, status: registration.status,
          emailVerifiedAt: null, authVersion: 0, deleted: false
        }], { session });
        await AuthAudit.create([{
          userId: account._id, action: registration.auditAction,
          outcome: registration.auditOutcome, ...metadata
        }], { session });
        return {
          id: account.id, fullName: account.fullName, email: account.email,
          platformRole: registration.role, status: registration.status, emailVerifiedAt: null
        };
      });
    } catch (error) {
      const duplicate = error as { code?: number; keyPattern?: Record<string, unknown> };
      if (duplicate.code === 11000 && duplicate.keyPattern?.email) {
        throw new ServiceError("Email này không thể sử dụng để đăng ký!", 409, registration.reason.unavailable);
      }
      throw error;
    }
  }
}
