/** Dữ liệu công khai của tài khoản vừa đăng ký, không chứa credential/state nội bộ. */
export interface RegistrationResponse {
  id: string;
  fullName: string;
  email: string;
  platformRole: "user";
  status: "active";
  emailVerifiedAt: null;
}
