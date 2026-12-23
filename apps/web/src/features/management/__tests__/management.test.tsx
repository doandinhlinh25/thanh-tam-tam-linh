import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createManagementApi } from "../api/managementApi";
import { clearDrafts } from "../model/drafts";
import { captureInvitationToken, clearInvitation, pendingInvitation } from "../model/invitationToken";
import { invitableRoles, manageableRoles, personNames } from "../model/labels";
import AcceptInvitationPage from "../pages/AcceptInvitationPage";
import CoursesPage from "../pages/CoursesPage";
import MembersPage from "../pages/MembersPage";
import OrganizationPage from "../pages/OrganizationPage";
import PlatformPage from "../pages/PlatformPage";

const auth = vi.hoisted(() => ({ state: { phase: "authenticated", account: { id: "a".repeat(24), email: "me@example.com", platformRole: "user" } } as Record<string, unknown> }));
vi.mock("../../auth/model/AuthSessionProvider", () => ({
  useAuthSession: () => ({ state: auth.state, session: { withCsrf: (_: string, write: (csrf: string) => Promise<unknown>) => write("csrf-1"), revalidate: vi.fn() } }),
}));

const me = "a".repeat(24), lecturer = "b".repeat(24), student = "c".repeat(24), tenantId = "d".repeat(24), courseId = "e".repeat(24);
const member = (userId: string, role: string, n: number) => ({ _id: String(n).repeat(24), tenantId, userId, role, status: "active" });
const members = [member(me, "tenant_owner", 1), member(lecturer, "lecturer", 2), member(student, "student", 3)];
const invitations = [{ _id: "4".repeat(24), tenantId, email: "gv@example.com", role: "lecturer", status: "accepted", expiresAt: "2026-12-30T00:00:00Z", acceptedBy: lecturer }];
const course = { _id: courseId, tenantId, code: "CS101", name: "Nhập môn", description: "", status: "active" };

const fetcher = vi.fn<typeof fetch>();
const ok = (body: object) => new Response(JSON.stringify({ code: "success", ...body }), { status: 200 });
beforeEach(() => {
  clearDrafts();
  fetcher.mockReset().mockImplementation(async (input, init) => {
    const url = String(input);
    if (init?.method !== "GET") return ok({ tenantId, role: "student" });
    if (url.includes("/members/list")) return ok({ members, pagination: { page: 1, limit: 20, total: 3, totalPages: 1 } });
    if (url.includes("/invitations/list")) return ok({ invitations });
    if (url.includes("/courses/list")) return ok({ courses: [course] });
    if (url.includes("/courses/detail/")) return ok({ course: { ...course, lecturers: [{ userId: lecturer }], studentCount: 0 } });
    if (url.includes("/students")) return ok({ students: [] });
    return ok({});
  });
});
const api = createManagementApi({ fetcher });
const writes = () => fetcher.mock.calls.filter(([, init]) => init?.method !== "GET").map(([url, init]) => ({
  path: new URL(String(url), "http://x").pathname.replace("/api/v1/admin/tenant", ""), method: init!.method, body: init!.body ? JSON.parse(String(init!.body)) : undefined, csrf: new Headers(init!.headers).get("X-CSRF-Token"),
}));
const show = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
const props = (role: "tenant_owner" | "tenant_admin" | "lecturer") => ({ userId: me, userName: "An", tenant: { id: tenantId, name: "Minh Tâm", role }, api });

describe("role rules", () => {
  it("limits a tenant admin to lecturers and students and never invites an owner", () => {
    expect(manageableRoles("tenant_admin")).toEqual(["lecturer", "student"]);
    expect(invitableRoles("tenant_owner")).toEqual(["tenant_admin", "lecturer", "student"]);
    expect(manageableRoles("lecturer")).toEqual([]);
  });
  it("prefers the account name and adds the email beside it", () => {
    const name = personNames([{ userId: student, account: { fullName: "Lan", email: "lan@example.com" } }], [], { id: me, name: "An" });
    expect([name(student), name.email(student), name.email(lecturer)]).toEqual(["Lan", "lan@example.com", ""]);
  });
  it("keeps the email when a later list only sends the name", () => {
    const name = personNames([{ userId: lecturer, account: { fullName: "Lan", email: "lan@example.com" } }, { userId: lecturer, account: { fullName: "Lan" } }], [], { id: me, name: "An" });
    expect(name.email(lecturer)).toBe("lan@example.com");
  });
  it("names people from accepted invitations and otherwise by account id", () => {
    const name = personNames([], invitations as never, { id: me, name: "An" });
    expect([name(me), name(lecturer), name(student)]).toEqual(["An (bạn)", "gv@example.com", "Tài khoản …cccccc"]);
  });
});

describe("MembersPage", () => {
  it("lists members, offers no action on yourself and confirms before revoking", async () => {
    show(<MembersPage {...props("tenant_owner")} />);
    await screen.findByText("gv@example.com");
    expect(screen.queryByRole("button", { name: /Thu hồi An/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Thu hồi gv@example.com" }));
    expect(writes()).toEqual([]);
    await userEvent.click(within(screen.getByRole("dialog", { name: "Thu hồi thành viên" })).getByRole("button", { name: "Thu hồi" }));
    await waitFor(() => expect(writes()).toEqual([{ path: `/${tenantId}/members/${"2".repeat(24)}/revoke`, method: "PATCH", body: undefined, csrf: "csrf-1" }]));
  });

  it("invites by email with a lower-cased address and the chosen role", async () => {
    show(<MembersPage {...props("tenant_admin")} />);
    await userEvent.click(await screen.findByRole("button", { name: "Mời qua email" }));
    const dialog = screen.getByRole("dialog", { name: "Mời qua email" });
    expect(within(dialog).getAllByRole("option").map(o => o.textContent)).toEqual(["Giảng viên", "Sinh viên"]);
    await userEvent.click(within(dialog).getByRole("button", { name: "Gửi lời mời" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Email chưa đúng");
    await userEvent.type(within(dialog).getByLabelText("Email"), "Moi@Example.com");
    await userEvent.click(within(dialog).getByRole("button", { name: "Gửi lời mời" }));
    await waitFor(() => expect(writes()).toEqual([{ path: `/${tenantId}/invitations/create`, method: "POST", body: { email: "moi@example.com", role: "student" }, csrf: "csrf-1" }]));
  });

  it("keeps a half-typed form when the workspace is rebuilt", async () => {
    const view = show(<MembersPage {...props("tenant_owner")} />);
    await userEvent.click(await screen.findByRole("button", { name: "Thêm bằng mã tài khoản" }));
    await userEvent.type(screen.getByLabelText("Mã tài khoản"), "abc123");
    view.unmount();
    show(<MembersPage {...props("tenant_owner")} />);
    expect(await screen.findByLabelText("Mã tài khoản")).toHaveValue("abc123");
  });

  it("resets a form that was rebuilt while its draft was still being submitted", async () => {
    show(<MembersPage {...props("tenant_owner")} />);
    await userEvent.click(await screen.findByRole("button", { name: "Thêm bằng mã tài khoản" }));
    await userEvent.type(screen.getByLabelText("Mã tài khoản"), "abc");
    act(() => clearDrafts(`${me}:${tenantId}:person`));
    expect(screen.queryByLabelText("Mã tài khoản")).not.toBeInTheDocument();
  });

  it("shows the name and email that Tenant sends with each member", async () => {
    fetcher.mockImplementation(async input => String(input).includes("/members/list")
      ? ok({ members: [{ ...member(student, "student", 3), account: { fullName: "Trần Thị Lan", email: "lan@example.com" } }] })
      : ok({ invitations: [] }));
    show(<MembersPage {...props("tenant_owner")} />);
    expect(await screen.findByText("Trần Thị Lan")).toBeInTheDocument();
    expect(screen.getByText("lan@example.com")).toBeInTheDocument();
    expect(screen.queryByText(/Tài khoản …/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Thu hồi Trần Thị Lan" }));
    expect(screen.getByRole("dialog", { name: "Thu hồi thành viên" })).toHaveTextContent("Trần Thị Lan (lan@example.com)");
  });

  it("loads every page of members before listing them", async () => {
    const page = (n: number) => ok({ members: [member(n === 1 ? student : lecturer, "student", n + 5)], pagination: { page: n, limit: 100, total: 2, totalPages: 2 } });
    const paged = vi.fn<typeof fetch>().mockImplementation(async input => page(Number(new URL(String(input), "http://x").searchParams.get("page"))));
    expect((await createManagementApi({ fetcher: paged }).allMembers(tenantId)).map(m => m.userId)).toEqual([student, lecturer]);
  });

  it("shows the service's own reason when a write is refused", async () => {
    show(<MembersPage {...props("tenant_owner")} />);
    const select = await screen.findByRole("combobox", { name: "Vai trò của gv@example.com" });
    await userEvent.selectOptions(select, "student");
    const dialog = screen.getByRole("dialog", { name: "Đổi vai trò" });
    expect(dialog).toHaveTextContent("ghi danh môn học của người này sẽ bị xóa");
    expect(writes()).toEqual([]);
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ code: "error", message: "Phải còn ít nhất một chủ sở hữu!" }), { status: 409 }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Đổi vai trò" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Phải còn ít nhất một chủ sở hữu!");
  });
});

describe("CoursesPage", () => {
  it("lets a manager enroll a student member", async () => {
    show(<CoursesPage {...props("tenant_owner")} />);
    await userEvent.click(await screen.findByRole("button", { name: "Mở môn CS101" }));
    const pick = await screen.findByRole("combobox", { name: "Chọn người để ghi danh" });
    await waitFor(() => expect(pick).toBeEnabled());
    await userEvent.selectOptions(pick, student);
    await userEvent.click(screen.getByRole("button", { name: "Ghi danh" }));
    await waitFor(() => expect(writes()).toEqual([{ path: `/${tenantId}/courses/${courseId}/enroll`, method: "POST", body: { userId: student }, csrf: "csrf-1" }]));
  });

  it("keeps the course panel open when the delete confirmation closes or is cancelled", async () => {
    show(<CoursesPage {...props("tenant_owner")} />);
    await userEvent.click(await screen.findByRole("button", { name: "Mở môn CS101" }));
    await userEvent.click(await screen.findByRole("button", { name: "Xóa môn học" }));
    const confirm = screen.getByRole("dialog", { name: "Xóa môn CS101" });
    // Browsers fire close/cancel on the inner dialog and React bubbles them to the panel's dialog.
    fireEvent(confirm, new Event("close"));
    fireEvent(confirm, new Event("cancel", { bubbles: false, cancelable: true }));
    expect(screen.getByRole("dialog", { name: "Chi tiết môn học" })).toBeInTheDocument();
    expect(await screen.findByLabelText("Tên môn")).toBeInTheDocument();
  });

  it("drops a saved course edit so later changes from elsewhere show", async () => {
    let name = "Nhập môn";
    const base = fetcher.getMockImplementation()!;
    fetcher.mockImplementation(async (input, init) => {
      if (init?.method === "PATCH") name = JSON.parse(String(init.body)).name;
      return String(input).includes("/courses/detail/") ? ok({ course: { ...course, name, lecturers: [], studentCount: 0 } }) : base(input, init);
    });
    show(<CoursesPage {...props("tenant_owner")} />);
    await userEvent.click(await screen.findByRole("button", { name: "Mở môn CS101" }));
    const field = await screen.findByLabelText("Tên môn");
    await userEvent.type(field, " 2  ");
    await userEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await screen.findByText("Đã lưu môn học.");
    await waitFor(() => expect(field).toHaveValue("Nhập môn 2"));
    // Any later write reloads the course; the rename made elsewhere must come through.
    name = "Đổi ở nơi khác";
    const pick = screen.getByRole("combobox", { name: "Chọn người để ghi danh" });
    await waitFor(() => expect(pick).toBeEnabled());
    await userEvent.selectOptions(pick, student);
    await userEvent.click(screen.getByRole("button", { name: "Ghi danh" }));
    await waitFor(() => expect(field).toHaveValue("Đổi ở nơi khác"));
  });

  it("says the course was deleted after its panel closes", async () => {
    show(<CoursesPage {...props("tenant_owner")} />);
    await userEvent.click(await screen.findByRole("button", { name: "Mở môn CS101" }));
    await userEvent.click(await screen.findByRole("button", { name: "Xóa môn học" }));
    await userEvent.click(screen.getByRole("button", { name: "Xác nhận xóa" }));
    expect(await screen.findByText("Đã xóa môn học.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Chi tiết môn học" })).not.toBeInTheDocument();
    expect(writes()).toEqual([{ path: `/${tenantId}/courses/delete/${courseId}`, method: "PATCH", body: undefined, csrf: "csrf-1" }]);
  });

  it("keeps the opened course and its half-edited name when the workspace is rebuilt", async () => {
    const view = show(<CoursesPage {...props("tenant_owner")} />);
    await userEvent.click(await screen.findByRole("button", { name: "Mở môn CS101" }));
    await userEvent.type(await screen.findByLabelText("Tên môn"), " mới");
    view.unmount();
    show(<CoursesPage {...props("tenant_owner")} />);
    expect(await screen.findByLabelText("Tên môn")).toHaveValue("Nhập môn mới");
  });

  it("is read only for a lecturer and never asks for the member list", async () => {
    show(<CoursesPage {...props("lecturer")} />);
    await userEvent.click(await screen.findByRole("button", { name: "Mở môn CS101" }));
    await screen.findByText("Chưa có sinh viên nào.");
    for (const name of [/Tạo môn học/, /Ghi danh/, /Phân công/, /Xóa môn/, /Lưu thay đổi/]) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    expect(fetcher.mock.calls.some(([url]) => /members|invitations/.test(String(url)))).toBe(false);
  });
});

describe("OrganizationPage", () => {
  it("edits the saved name, domain and description and sends only what changed", async () => {
    let saved = { _id: tenantId, name: "Minh Tâm", domain: "minhtam.vn", description: "Học viện", status: "active", plan: "free", quota: { maxUsers: 10, maxCourses: 5 } };
    const base = fetcher.getMockImplementation()!;
    fetcher.mockImplementation(async (input, init) => {
      if (init?.method === "PATCH") saved = { ...saved, ...JSON.parse(String(init.body)) };
      return String(input).includes(`/${tenantId}/detail`) ? ok({ tenant: saved }) : base(input, init);
    });
    show(<OrganizationPage {...props("tenant_owner")} />);
    const name = await screen.findByLabelText("Tên tổ chức");
    expect(screen.getByLabelText(/Tên miền/)).toHaveValue("minhtam.vn");
    expect(screen.getByRole("region", { name: "Gói và hạn mức" })).toHaveTextContent("Thành viên tối đa10");
    await userEvent.type(name, " Mới  ");
    await userEvent.clear(screen.getByLabelText(/Mô tả/));
    await userEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await screen.findByText("Đã lưu thông tin tổ chức.");
    expect(writes().map(w => w.body)).toEqual([{ name: "Minh Tâm Mới", description: "" }]);
    await waitFor(() => expect(name).toHaveValue("Minh Tâm Mới"));
    // Nothing changed since: nothing is sent.
    await userEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    expect(writes()).toHaveLength(1);
  });

  it("never sends back a field someone else changed while another is being edited", async () => {
    let saved = { _id: tenantId, name: "Minh Tâm", domain: "", description: "cũ", status: "active" };
    const base = fetcher.getMockImplementation()!;
    fetcher.mockImplementation(async (input, init) => String(input).includes(`/${tenantId}/detail`) ? ok({ tenant: saved }) : base(input, init));
    const view = show(<OrganizationPage {...props("tenant_owner")} />);
    await userEvent.type(await screen.findByLabelText(/Mô tả/), " và mới");
    // Another person renames it; returning to the tab rebuilds the page and reloads the profile.
    saved = { ...saved, name: "Tên người khác đặt" };
    view.unmount();
    show(<OrganizationPage {...props("tenant_owner")} />);
    expect(await screen.findByLabelText("Tên tổ chức")).toHaveValue("Tên người khác đặt");
    await userEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(writes().map(w => w.body)).toEqual([{ description: "cũ và mới" }]));
  });
});

describe("PlatformPage", () => {
  const org = { _id: tenantId, name: "Minh Tâm", code: "mt", status: "active", plan: "free" };
  let owners = 0;
  beforeEach(() => {
    owners = 0;
    const base = fetcher.getMockImplementation()!;
    fetcher.mockImplementation(async (input, init) => {
      const url = String(input);
      if (init?.method === "GET" && url.includes("/admin/tenant/list")) return ok({ tenants: [org], pagination: { page: 1, limit: 10, total: 1, totalPages: 1 } });
      if (url.includes("/stats/")) return ok({ stats: { members: { total: 3, byRole: [{ _id: "student", count: 3 }, ...(owners ? [{ _id: "tenant_owner", count: owners }] : [])], quotaRemaining: 7 }, courses: { total: 2, byStatus: [], quotaRemaining: 3 }, enrollments: { active: 4 } } });
      return init?.method === "GET" ? base(input, init) : ok({ tenant: { _id: tenantId } });
    });
  });
  const open = async () => {
    show(<PlatformPage userId={me} api={api} />);
    await userEvent.click(await screen.findByRole("button", { name: "Quản lý Minh Tâm" }));
    return screen.findByRole("dialog", { name: "Minh Tâm" });
  };

  it("creates an organisation for an owner named by email", async () => {
    show(<PlatformPage userId={me} api={api} />);
    await userEvent.click(screen.getByRole("button", { name: "Tạo tổ chức" }));
    await userEvent.type(screen.getByLabelText("Tên tổ chức"), "Trường Mới");
    await userEvent.type(screen.getByLabelText(/Email chủ sở hữu/), "Chu@Example.com");
    await userEvent.click(within(screen.getByRole("form", { name: "Tạo tổ chức mới" })).getByRole("button", { name: "Tạo tổ chức" }));
    expect(await screen.findByText(/gửi lời mời chủ sở hữu tới chu@example.com/)).toBeInTheDocument();
    expect(writes()).toEqual([{ path: "/create", method: "POST", body: { name: "Trường Mới", ownerEmail: "chu@example.com" }, csrf: "csrf-1" }]);
  });

  it("offers to invite an owner only while the organisation has none", async () => {
    const panel = await open();
    await within(panel).findByText("Chưa có chủ sở hữu");
    await userEvent.type(within(panel).getByLabelText("Email chủ sở hữu"), "Chu@Example.com");
    await userEvent.click(within(panel).getByRole("button", { name: "Gửi lời mời" }));
    await waitFor(() => expect(writes()).toEqual([{ path: `/owner-invitation/${tenantId}`, method: "POST", body: { email: "chu@example.com" }, csrf: "csrf-1" }]));
  });

  it("hides the owner invitation once there is an owner, and confirms a status change", async () => {
    owners = 1;
    const panel = await open();
    await within(panel).findByText("Lượt ghi danh");
    expect(within(panel).queryByText("Chưa có chủ sở hữu")).not.toBeInTheDocument();
    await userEvent.selectOptions(within(panel).getByRole("combobox", { name: "Trạng thái tổ chức" }), "suspended");
    await userEvent.click(within(panel).getByRole("button", { name: "Đổi trạng thái" }));
    expect(writes()).toEqual([]);
    await userEvent.click(within(screen.getByRole("dialog", { name: "Đổi trạng thái" })).getByRole("button", { name: "Xác nhận" }));
    await waitFor(() => expect(writes()).toEqual([{ path: `/change-status/${tenantId}`, method: "PATCH", body: { status: "suspended" }, csrf: "csrf-1" }]));
  });

  it("shows a status changed elsewhere instead of offering to revert it", async () => {
    let status = "active";
    const base = fetcher.getMockImplementation()!;
    fetcher.mockImplementation(async (input, init) => String(input).includes("/admin/tenant/list") ? ok({ tenants: [{ ...org, status }] }) : base(input, init));
    const view = show(<PlatformPage userId={me} api={api} />);
    await userEvent.click(await screen.findByRole("button", { name: "Quản lý Minh Tâm" }));
    status = "suspended";
    view.unmount();
    show(<PlatformPage userId={me} api={api} />);
    const panel = await screen.findByRole("dialog", { name: "Minh Tâm" });
    await waitFor(() => expect(within(panel).getByRole("combobox", { name: "Trạng thái tổ chức" })).toHaveValue("suspended"));
    expect(within(panel).getByRole("button", { name: "Đổi trạng thái" })).toBeDisabled();
  });

  it("deletes only after the code is typed and confirmed", async () => {
    const panel = await open();
    const button = within(panel).getByRole("button", { name: "Xóa tổ chức" });
    expect(button).toBeDisabled();
    await userEvent.type(within(panel).getByLabelText("Mã tổ chức cần xóa"), "mt");
    await userEvent.click(button);
    expect(writes()).toEqual([]);
    await userEvent.click(within(screen.getByRole("dialog", { name: "Xóa mt" })).getByRole("button", { name: "Xác nhận xóa" }));
    expect(await screen.findByText("Đã xóa tổ chức Minh Tâm.")).toBeInTheDocument();
    expect(writes()).toEqual([{ path: `/delete/${tenantId}`, method: "PATCH", body: undefined, csrf: "csrf-1" }]);
  });
});

describe("AcceptInvitationPage", () => {
  const token = "t".repeat(43);
  beforeEach(() => clearInvitation());

  it("takes the token from the fragment, clears the address bar and ignores malformed ones", () => {
    const replace = vi.fn();
    expect(captureInvitationToken({ hash: "#token=short", pathname: "/accept-invitation" }, replace)).toBe("");
    expect(captureInvitationToken({ hash: `#token=${token}`, pathname: "/accept-invitation" }, replace)).toBe(token);
    expect(replace).toHaveBeenLastCalledWith("/accept-invitation");
    expect(captureInvitationToken({ hash: "", pathname: "/accept-invitation" }, replace)).toBe(token);
  });

  it("offers a way out when the invitation is refused", async () => {
    captureInvitationToken({ hash: `#token=${token}`, pathname: "/accept-invitation" }, () => {});
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ code: "error", message: "Lời mời không hợp lệ!" }), { status: 403 }));
    show(<AcceptInvitationPage api={api} />);
    await userEvent.click(screen.getByRole("button", { name: "Chấp nhận lời mời" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Lời mời không hợp lệ!");
    expect(screen.getByRole("button", { name: "Đăng nhập bằng tài khoản khác" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Bỏ lời mời này" }));
    expect(pendingInvitation()).toBe("");
  });

  it("accepts for the signed-in account", async () => {
    captureInvitationToken({ hash: `#token=${token}`, pathname: "/accept-invitation" }, () => {});
    show(<AcceptInvitationPage api={api} />);
    await userEvent.click(screen.getByRole("button", { name: "Chấp nhận lời mời" }));
    expect(await screen.findByRole("status")).toHaveTextContent("vai trò Sinh viên");
    expect(writes()).toEqual([{ path: "/invitations/accept", method: "POST", body: { token }, csrf: "csrf-1" }]);
  });
});
