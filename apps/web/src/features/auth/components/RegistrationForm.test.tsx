import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { RegistrationForm, validateRegistration } from "./RegistrationForm";

const valid = { fullName: "  Người học thử  ", email: " MEMBER@EXAMPLE.COM ", password: " ExamplePass123! ", confirmPassword: " ExamplePass123! " };
afterEach(() => vi.useRealTimers());
function fill(values = valid) {
  for (const [label, key] of [["Họ và tên", "fullName"], ["Email", "email"], ["Mật khẩu", "password"], ["Xác nhận mật khẩu", "confirmPassword"]] as const) {
    fireEvent.change(screen.getByLabelText(label), { target: { value: values[key] } });
  }
}
it("normalizes identity but preserves password bytes and confirmation", () => {
  expect(validateRegistration(valid)).toEqual({ input: { ...valid, fullName: "Người học thử", email: "member@example.com" }, errors: {} });
});
it.each([
  ["x".repeat(11), false], ["x".repeat(12), true], ["x".repeat(72), true], ["x".repeat(73), false],
  ["é".repeat(36), true], ["é".repeat(36) + "x", false], ["😀".repeat(18), true], ["😀".repeat(19), false],
])("validates character and UTF-8 password boundary (%#)", (password, accepted) => {
  const { errors } = validateRegistration({ ...valid, password: password as string, confirmPassword: password as string });
  expect(!errors.password).toBe(accepted);
});
it("links validation to fields and focuses the first invalid input", async () => {
  const submit = vi.fn(); const user = userEvent.setup();
  render(<RegistrationForm pending={false} onSubmit={submit} />);
  await user.click(screen.getByRole("button", { name: "Tạo tài khoản" }));
  expect(screen.getByLabelText("Họ và tên")).toHaveFocus();
  expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByLabelText("Mật khẩu")).toHaveAccessibleDescription(/ít nhất 12/i);
  expect(submit).not.toHaveBeenCalled();
});
it("requires matching confirmation without sending client-selected roles", async () => {
  const submit = vi.fn(); render(<RegistrationForm pending={false} onSubmit={submit} />);
  fill({ ...valid, confirmPassword: "different-password" });
  fireEvent.submit(screen.getByRole("form", { name: "Đăng ký tài khoản" }));
  expect(screen.getByLabelText("Xác nhận mật khẩu")).toHaveFocus();
  expect(submit).not.toHaveBeenCalled(); expect(screen.queryByRole("combobox")).toBeNull();
});
it("locks duplicate submits while preserving non-secret and form-local input", async () => {
  let release!: () => void;
  const submit = vi.fn(() => new Promise<void>(resolve => { release = resolve; }));
  render(<RegistrationForm pending={false} onSubmit={submit} />); fill();
  const form = screen.getByRole("form", { name: "Đăng ký tài khoản" });
  fireEvent.submit(form); fireEvent.submit(form);
  expect(submit).toHaveBeenCalledTimes(1);
  expect(submit).toHaveBeenCalledWith({ ...valid, fullName: "Người học thử", email: "member@example.com" });
  expect(screen.getByLabelText("Họ và tên")).toHaveValue(valid.fullName);
  await act(async () => release());
});
it("associates an email rejection and retains inputs after a recoverable failure", () => {
  const submit = vi.fn(); const { rerender } = render(<RegistrationForm pending={false} onSubmit={submit} />); fill();
  rerender(<RegistrationForm pending={false} onSubmit={submit} emailError="Email này không thể sử dụng." />);
  expect(screen.getByLabelText("Email")).toHaveFocus();
  expect(screen.getByLabelText("Email")).toHaveAccessibleDescription("Email này không thể sử dụng.");
  expect(screen.getByLabelText("Mật khẩu")).toHaveValue(valid.password);
});
it("honors Retry-After without automatically submitting when the countdown ends", () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-07T12:00:00Z"));
  const submit = vi.fn(); render(<RegistrationForm pending={false} onSubmit={submit} retryAt={Date.now() + 60_000} />); fill();
  fireEvent.submit(screen.getByRole("form", { name: "Đăng ký tài khoản" }));
  expect(submit).not.toHaveBeenCalled(); expect(screen.getByRole("button", { name: "Tạo tài khoản" })).toBeDisabled();
  act(() => vi.advanceTimersByTime(60_000));
  expect(screen.getByRole("button", { name: "Tạo tài khoản" })).toBeEnabled(); expect(submit).not.toHaveBeenCalled();
});
it.each([{ pending: true, uncertain: false }, { pending: false, uncertain: true }, { pending: false, disabled: true }])("prevents a POST for disabled outcome state %j", props => {
  const submit = vi.fn(); render(<RegistrationForm {...props} onSubmit={submit} />); fill();
  fireEvent.submit(screen.getByRole("form", { name: "Đăng ký tài khoản" }));
  expect(submit).not.toHaveBeenCalled();
});

it("shows both passwords on request and confirms the rules as they are met", async () => {
  const user = userEvent.setup();
  render(<RegistrationForm pending={false} onSubmit={vi.fn()} />);
  await user.type(screen.getByLabelText("Mật khẩu"), "long-enough-password");
  expect(screen.getByLabelText("Mật khẩu")).toHaveAccessibleDescription(/Ít nhất 12 ký tự.*đã đạt/);
  await user.type(screen.getByLabelText("Xác nhận mật khẩu"), "long-enough-password");
  expect(screen.getByLabelText("Xác nhận mật khẩu")).toHaveAccessibleDescription(/khớp nhau/);
  await user.click(screen.getByRole("button", { name: "Hiện mật khẩu" }));
  expect(screen.getByLabelText("Mật khẩu")).toHaveAttribute("type", "text");
  expect(screen.getByLabelText("Xác nhận mật khẩu")).toHaveAttribute("type", "text");
});

it("does not approve an accented password that is too long to accept", () => {
  render(<RegistrationForm pending={false} onSubmit={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Mật khẩu"), { target: { value: "ệ".repeat(25) } });
  expect(screen.getByLabelText("Mật khẩu")).toHaveAccessibleDescription(/quá dài/);
  expect(screen.queryByText("Ít nhất 12 ký tự")).not.toBeInTheDocument();
});

it("hides the passwords again when they are sent", async () => {
  const user = userEvent.setup(); const submit = vi.fn(async () => {});
  render(<RegistrationForm pending={false} onSubmit={submit} />);
  fill();
  await user.click(screen.getByRole("button", { name: "Hiện mật khẩu" }));
  await user.click(screen.getByRole("button", { name: "Tạo tài khoản" }));
  expect(submit).toHaveBeenCalledOnce();
  expect(screen.getByLabelText("Mật khẩu")).toHaveAttribute("type", "password");
});
