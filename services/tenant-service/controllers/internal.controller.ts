import { AuthorizationService } from "../services/authorization.service";
import { authReason } from "../config/auth-reason.config";
import { Response } from "express";
import Course from "../models/course.model";
import { AccountRequest } from "../interfaces/request.interface";
import { CourseService } from "../services/course.service";
import { QuotaService } from "../services/quota.service";
import { errorResponse, ServiceError } from "../helpers/error.helper";

/** Return verified facts for the Gateway's single upload operation.
 * @param req Authenticated Gateway request with a verified user session.
 * @param res Response containing the course scope or a failure.
 * @returns A response after the read-only authorization lookup.
 */
export const authorizeGatewayUpload = async (req: AccountRequest, res: Response): Promise<void> => {
  try {
    const { courseId, requestId, action } = req.body;
    const course = await Course.findOne({ _id: courseId, deleted: false });
    if (!course || !(await CourseService.canAccessCourse(
      String(course.tenantId), course.id, req.adminId!, action
    ))) {
      throw new ServiceError("Không có quyền tải tài liệu lên môn học!", 403);
    }
    res.json({ code: "success", data: {
      requestId, subjectId: req.adminId, tenantId: String(course.tenantId),
      courseId: course.id, action, sessionVerified: true, permissionGranted: true,
      csrfVerified: true
    } });
  } catch (error) {
    errorResponse(res, error);
  }
};

/** Document chỉ gửi courseId; tenantId và userId lấy từ nguồn đã xác minh. */
export const authorizeUpload = async (req: AccountRequest, res: Response) => {
  try {
    const course = await Course.findOne({ _id: req.body.courseId, deleted: false });
    if (
      !course ||
      !(await CourseService.canAccessCourse(
        String(course.tenantId),
        course.id,
        req.adminId!,
        "document:upload"
      ))
    ) {
      throw new ServiceError("Không có quyền tải tài liệu lên môn học!", 403);
    }
    res.json({
      code: "success",
      successful: true,
      data: {
        allowed: true,
        tenantId: String(course.tenantId),
        userId: req.adminId
      }
    });
  } catch (error) {
    errorResponse(res, error);
  }
};

export const checkAuthorization = async (req: AccountRequest, res: Response) => {
  try {
    const { tenantId, courseId, action } = req.body;
    if (!(await CourseService.canAccessCourse(tenantId, courseId, req.adminId!, action))) {
      throw new ServiceError(
        "Không có quyền truy cập môn học!",
        403,
        authReason.COURSE_ACCESS_DENIED
      );
    }
    res.json({
      code: "success",
      successful: true,
      data: { allowed: true, tenantId, userId: req.adminId }
    });
  } catch (error) {
    errorResponse(res, error);
  }
};

export const consumeChatQuota = async (req: AccountRequest, res: Response) => {
  res.set("Cache-Control", "no-store");
  try {
    const { tenantId, courseId, requestId } = req.body;
    const result = await QuotaService.consumeChat(tenantId, courseId, req.adminId!, requestId);
    res.json({ code: "success", ...result });
  } catch (error) {
    errorResponse(res, error);
  }
};

/** Trusted identity and active selected membership for Chat requests without a course. */
export const authorizationContext = async (req: AccountRequest, res: Response) => {
  try {
    const context = await AuthorizationService.getContext(req.body.tenantId, req.adminId!);
    res.json({
      code: "success",
      successful: true,
      data: { allowed: true, ...context, csrfVerified: res.locals.csrfVerified === true }
    });
  } catch (error) {
    errorResponse(res, error);
  }
};

/** Personal files remain owner-private; optional course is a label, never sharing permission. */
export const personalDocumentContext = async (req: AccountRequest, res: Response) => {
  try {
    const context = await AuthorizationService.getContext(req.body.tenantId, req.adminId!);
    const courseId = req.body.courseId;
    if (courseId && !(await CourseService.canAccessCourse(context.tenantId, courseId, context.userId, "course:read")))
      throw new ServiceError("Không tìm thấy môn học được phép gắn nhãn!", 404, "RESOURCE_NOT_FOUND");
    res.json({ code: "success", successful: true, data: { allowed: true, ...context,
      courseId: courseId || null, csrfVerified: res.locals.csrfVerified === true } });
  } catch (error) { errorResponse(res, error); }
};
