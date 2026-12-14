import { test, expect } from "@playwright/test";
test("default real entry is unavailable without Auth requests and links to demo", async ({ page }) => {
  const authRequests: string[]=[];
  page.on("request",r=>{if(r.url().includes("/api/v1/auth"))authRequests.push(r.url());});
  await page.goto("/"); await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("status")).toContainText("chưa khả dụng");
  await expect(page.getByRole("button",{name:/Sinh viên/})).toHaveCount(0);
  await page.goto("/signup");
  await expect(page.getByRole("heading", { name: "Tạo tài khoản", exact: true })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("chưa khả dụng");
  await expect(page.getByRole("form", { name: "Đăng ký tài khoản" })).toHaveCount(0);
  await page.getByRole("link",{name:"Xem bản demo"}).click();
  await expect(page).toHaveURL(/\/demo\/login$/); await page.getByRole("button",{name:/Sinh viên/}).click();
  await expect(page).toHaveURL(/\/student\/home$/); expect(authRequests).toEqual([]);
});
