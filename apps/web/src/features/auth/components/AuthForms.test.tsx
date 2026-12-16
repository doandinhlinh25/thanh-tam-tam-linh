import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { LoginForm } from "./LoginForm";
import { MfaForm } from "./MfaForm";
import { RetryAction } from "./RetryAction";
it("validates input and sends normalized email with unchanged password and remember", async () => {
  const onSubmit = vi.fn().mockResolvedValue(undefined); const user=userEvent.setup();
  render(<LoginForm pending={false} onSubmit={onSubmit} />);
  await user.click(screen.getByRole("button",{name:"Đăng nhập"})); expect(onSubmit).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Email")).toHaveFocus();
  await user.type(screen.getByLabelText("Email"),"Member@Example.test");
  await user.type(screen.getByLabelText("Mật khẩu")," x ");
  await user.click(screen.getByLabelText("Duy trì đăng nhập"));
  await user.click(screen.getByRole("button",{name:"Đăng nhập"}));
  expect(onSubmit).toHaveBeenCalledWith({email:"member@example.test",password:" x ",rememberPassword:true});
});
it("retains email and blocks rapid duplicate submissions", async () => {
  let resolve!:()=>void; const onSubmit=vi.fn(() => new Promise<void>(r=>{resolve=r;}));
  render(<LoginForm pending={false} message="Thử lại" onSubmit={onSubmit} />);
  fireEvent.change(screen.getByLabelText("Email"),{target:{value:"member@example.test"}});
  fireEvent.change(screen.getByLabelText("Mật khẩu"),{target:{value:"x"}});
  const form=screen.getByRole("form"); fireEvent.submit(form); fireEvent.submit(form);
  expect(onSubmit).toHaveBeenCalledTimes(1); expect(screen.getByLabelText("Email")).toHaveValue("member@example.test"); resolve();
});
it("preserves a leading zero OTP and supports one recovery factor", async () => {
  const onSubmit=vi.fn().mockResolvedValue(undefined); const user=userEvent.setup();
  render(<MfaForm pending={false} expiresAt={Date.now()+300000} onSubmit={onSubmit} onRestart={vi.fn()} />);
  await user.type(screen.getByLabelText("Mã xác thực"),"012345"); await user.click(screen.getByRole("button",{name:"Xác minh"}));
  expect(onSubmit).toHaveBeenLastCalledWith({otp:"012345"}); expect(screen.getByLabelText("Mã xác thực")).toHaveValue("");
  await user.click(screen.getByRole("button",{name:"Dùng mã khôi phục"})); await user.type(screen.getByLabelText("Mã khôi phục"),"r".repeat(22));
  await user.click(screen.getByRole("button",{name:"Xác minh"})); expect(onSubmit).toHaveBeenLastCalledWith({recoveryCode:"r".repeat(22)});
});
it("expired challenges disable submission and offer restart", () => {
  render(<MfaForm pending={false} expiresAt={Date.now()-1} onSubmit={vi.fn()} onRestart={vi.fn()} />);
  expect(screen.getByRole("button",{name:"Xác minh"})).toBeDisabled(); expect(screen.getByRole("alert")).toHaveTextContent("hết thời gian"); expect(screen.getByRole("button",{name:"Đăng nhập lại"})).toBeEnabled();
});

it("replaces and cleans up a retry countdown without invoking the action", () => {
  vi.useFakeTimers();
  const onRetry = vi.fn().mockResolvedValue(undefined);
  const { rerender, unmount } = render(<RetryAction retryAt={Date.now() + 60_000} onRetry={onRetry}>Thử lại</RetryAction>);
  try {
    expect(vi.getTimerCount()).toBe(1);
    act(() => { vi.advanceTimersByTime(1000); });
    rerender(<RetryAction retryAt={Date.now() + 10_000} onRetry={onRetry}>Thử lại</RetryAction>);
    expect(vi.getTimerCount()).toBe(1);
    expect(screen.getByRole("status")).toHaveTextContent("10 giây");
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(vi.getTimerCount()).toBe(0);
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeEnabled();
    expect(onRetry).not.toHaveBeenCalled();
    rerender(<RetryAction retryAt={Date.now() + 60_000} onRetry={onRetry}>Thử lại</RetryAction>);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(onRetry).not.toHaveBeenCalled();
  } finally { unmount(); vi.useRealTimers(); }
});
