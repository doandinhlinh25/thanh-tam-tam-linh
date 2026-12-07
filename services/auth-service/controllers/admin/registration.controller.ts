import { Request, Response } from "express";
import { RegistrationService } from "../../services/registration.service";
import { requestMetadata } from "../../helpers/request-metadata.helper";
import { errorResponse } from "../../helpers/error.helper";

/** Tạo tài khoản nhưng không cấp JWT, CSRF, cookie hoặc quyền tenant. */
export const registerPost = async (req: Request, res: Response) => {
  try {
    const account = await RegistrationService.register(req.body, requestMetadata(req));
    res.status(201).json({
      code: "success",
      message: "Đăng ký thành công! Vui lòng đăng nhập.",
      account
    });
  } catch (error) {
    errorResponse(res, error);
  }
};
