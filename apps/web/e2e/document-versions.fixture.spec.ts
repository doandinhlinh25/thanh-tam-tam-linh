import { expect, test } from "@playwright/test";
import { account } from "../src/test/authFixtures";
import {
  completed,
  courseId,
  coursePage,
  pageOf,
  processing,
  shared,
  tenant,
  tenantId,
  tenantPage,
} from "../src/test/workspaceFixtures";

const DOC_ID = completed.id;
const OP_ID = `vop-${"a".repeat(64)}`;

async function mockAuthAndWorkspace(
  page: import("@playwright/test").Page,
  role: "tenant_owner" | "student",
) {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      status: 200,
      json: { code: "success", account },
    }),
  );

  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({
      status: 200,
      json: { code: "success", csrfToken: "e2e-csrf-token" },
    }),
  );

  await page.route("**/api/v1/tenants?*", (route) =>
    route.fulfill({
      status: 200,
      json: shared(tenantPage([{ ...tenant, role }])),
    }),
  );

  await page.route(`**/api/v1/tenants/${tenantId}/courses?*`, (route) =>
    route.fulfill({
      status: 200,
      json: shared(coursePage()),
    }),
  );

  const doc = { ...completed, fileName: "giao-trinh-v3.pdf", documentVersion: 3 };

  await page.route(`**/api/v1/tenants/${tenantId}/documents?*`, (route) =>
    route.fulfill({
      status: 200,
      json: shared(pageOf([doc], 1, 1)),
    }),
  );

  await page.route(`**/api/v1/courses/${courseId}/documents/${DOC_ID}`, (route) =>
    route.fulfill({ status: 200, json: shared(doc) }),
  );

  await page.route(`**/api/v1/courses/${courseId}/documents/${DOC_ID}/processing`, (route) =>
    route.fulfill({
      status: 200,
      json: shared({ ...processing, document: doc, pollAfterSeconds: 0 }),
    }),
  );
}

test("owner manages course document versions: list, detail, replace (UPLOADING->ACCEPTED), and purge", async ({
  page,
}) => {
  await mockAuthAndWorkspace(page, "tenant_owner");

  let versions = [
    {
      documentVersion: 3,
      fileName: "giao-trinh-v3.pdf",
      byteSize: 204800,
      status: "COMPLETED",
      pageCount: 24,
      chunkCount: 48,
      restoredFrom: null,
      state: "CURRENT",
      current: true,
      createdAt: "2026-12-20T09:00:00.000Z",
      archivedAt: null,
      finishedAt: "2026-12-20T09:01:00.000Z",
      restorable: false,
      cleanupPending: false,
    },
    {
      documentVersion: 2,
      fileName: "giao-trinh-v2.pdf",
      byteSize: 184320,
      status: "COMPLETED",
      pageCount: 22,
      chunkCount: 44,
      restoredFrom: null,
      state: "RETAINED",
      current: false,
      createdAt: "2026-12-18T08:00:00.000Z",
      archivedAt: "2026-12-20T09:00:00.000Z",
      finishedAt: "2026-12-18T08:01:00.000Z",
      restorable: true,
      cleanupPending: false,
    },
  ];
  let currentVersion = 3;
  let purgeHeaderHasIdempotencyKey: boolean | null = null;

  await page.route(`**/api/v1/courses/${courseId}/documents/${DOC_ID}/versions?*`, (route) =>
    route.fulfill({
      status: 200,
      json: shared({
        documentId: DOC_ID,
        currentVersion,
        items: versions,
        page: 1,
        pageSize: 20,
        total: versions.length,
        totalPages: 1,
      }),
    }),
  );

  await page.route(`**/api/v1/courses/${courseId}/documents/${DOC_ID}/versions`, async (route) => {
    if (route.request().method() === "POST") {
      expect(route.request().headers()["x-csrf-token"]).toBe("e2e-csrf-token");
      expect(route.request().headers()["idempotency-key"]).toBeTruthy();
      currentVersion = 4;
      versions = [
        {
          documentVersion: 4,
          fileName: "giao-trinh-v4.pdf",
          byteSize: 210000,
          status: "QUEUED",
          pageCount: null,
          chunkCount: null,
          restoredFrom: null,
          state: "CURRENT",
          current: true,
          createdAt: "2026-12-20T10:00:00.000Z",
          archivedAt: null,
          finishedAt: null,
          restorable: false,
          cleanupPending: false,
        },
        ...versions.map((v) => ({ ...v, current: false, state: "RETAINED", restorable: true })),
      ];
      return route.fulfill({
        status: 202,
        json: shared({
          operationId: OP_ID,
          state: "UPLOADING",
          acceptedVersion: null,
          currentVersion: 3,
          isCurrent: false,
          attemptId: null,
          jobId: null,
        }),
      });
    }
    return route.fallback();
  });

  await page.route(`**/api/v1/courses/${courseId}/documents/${DOC_ID}/versions/operations/${OP_ID}`, (route) =>
    route.fulfill({
      status: 200,
      json: shared({
        operationId: OP_ID,
        state: "ACCEPTED",
        acceptedVersion: 4,
        currentVersion: 4,
        isCurrent: true,
        attemptId: null,
        jobId: "job-v4",
      }),
    }),
  );

  await page.route(`**/api/v1/courses/${courseId}/documents/${DOC_ID}/versions/2`, (route) =>
    route.fulfill({
      status: 200,
      json: shared(versions.find((v) => v.documentVersion === 2)),
    }),
  );

  await page.route(`**/api/v1/courses/${courseId}/documents/${DOC_ID}/versions/2/restore`, (route) => {
    expect(route.request().headers()["x-csrf-token"]).toBe("e2e-csrf-token");
    expect(route.request().headers()["idempotency-key"]).toBeTruthy();
    currentVersion = 5;
    versions = [
      {
        documentVersion: 5,
        fileName: "giao-trinh-v2.pdf",
        byteSize: 184320,
        status: "QUEUED",
        pageCount: null,
        chunkCount: null,
        restoredFrom: 2,
        state: "CURRENT",
        current: true,
        createdAt: "2026-12-20T10:05:00.000Z",
        archivedAt: null,
        finishedAt: null,
        restorable: false,
        cleanupPending: false,
      },
      ...versions.map((v) => ({ ...v, current: false, state: "RETAINED", restorable: true })),
    ];
    return route.fulfill({
      status: 202,
      json: shared({
        operationId: `vop-${"b".repeat(64)}`,
        state: "ACCEPTED",
        acceptedVersion: 5,
        currentVersion: 5,
        isCurrent: true,
        attemptId: null,
        jobId: "job-v5",
      }),
    });
  });

  let purgePollCount = 0;
  await page.route(`**/api/v1/courses/${courseId}/documents/${DOC_ID}/versions/2/purge`, (route) => {
    purgeHeaderHasIdempotencyKey = "idempotency-key" in route.request().headers();
    versions = versions.map((v) =>
      v.documentVersion === 2
        ? { ...v, state: "PURGING", restorable: false, cleanupPending: true }
        : v,
    );
    return route.fulfill({
      status: 202,
      json: shared(versions.find((v) => v.documentVersion === 2)),
    });
  });

  await page.route(`**/api/v1/courses/${courseId}/documents/${DOC_ID}/versions?*`, (route) => {
    if (versions.some((v) => v.state === "PURGING")) {
      purgePollCount += 1;
      if (purgePollCount >= 2) {
        versions = versions.map((v) =>
          v.documentVersion === 2
            ? { ...v, state: "PURGED", restorable: false, cleanupPending: false }
            : v,
        );
      }
    }
    return route.fulfill({
      status: 200,
      json: shared({
        documentId: DOC_ID,
        currentVersion,
        items: versions,
        page: 1,
        pageSize: 20,
        total: versions.length,
        totalPages: 1,
      }),
    });
  });

  await page.goto("/workspace/documents");
  await page.getByLabel("Tổ chức", { exact: true }).selectOption(tenantId);
  await page.getByRole("button", { name: /Xem giao-trinh-v3\.pdf/i }).click();

  await expect(page.getByRole("heading", { name: "Lịch sử phiên bản" })).toBeVisible();
  await expect(page.getByText("giao-trinh-v2.pdf")).toBeVisible();

  // Open detail for v2
  await page.getByRole("button", { name: "Chi tiết phiên bản v2" }).click();
  await expect(page.getByRole("heading", { name: "Chi tiết phiên bản v2" })).toBeVisible();

  // Replace PDF (UPLOADING -> polled to ACCEPTED)
  await page.getByRole("button", { name: "Thay thế PDF" }).click();
  await page.getByLabel("Chọn tệp PDF mới").setInputFiles({
    name: "giao-trinh-v4.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n"),
  });
  await page.getByRole("button", { name: "Xác nhận thay thế PDF" }).click();
  await expect(page.getByText(/Đã tiếp nhận phiên bản v4 vào hàng đợi xử lý/i)).toBeVisible();

  // Restore retained v2 -> creates new version v5
  await page.getByRole("button", { name: "Khôi phục phiên bản v2" }).click();
  await page.getByRole("button", { name: "Xác nhận khôi phục v2" }).click();
  await expect(page.getByText(/Đã tiếp nhận phiên bản v5 vào hàng đợi xử lý/i)).toBeVisible();

  // Purge retired v2 (must omit Idempotency-Key; PURGING -> refreshed to PURGED)
  await page.getByRole("button", { name: "Xóa vĩnh viễn phiên bản v2" }).click();
  await page.getByRole("button", { name: "Xác nhận xóa vĩnh viễn v2" }).click();
  await expect(page.getByText(/Đã tiếp nhận xóa vĩnh viễn phiên bản v2/i)).toBeVisible();
  await page.getByRole("button", { name: "Làm mới phiên bản" }).click();
  await expect(page.getByText("Đã xóa vĩnh viễn")).toBeVisible();
  expect(purgeHeaderHasIdempotencyKey).toBe(false);
});

test("student sees read-only version history with zero mutation controls", async ({ page }) => {
  await mockAuthAndWorkspace(page, "student");

  await page.route(`**/api/v1/courses/${courseId}/documents/${DOC_ID}/versions?*`, (route) =>
    route.fulfill({
      status: 200,
      json: shared({
        documentId: DOC_ID,
        currentVersion: 3,
        items: [
          {
            documentVersion: 3,
            fileName: "giao-trinh-v3.pdf",
            byteSize: 204800,
            status: "COMPLETED",
            pageCount: 24,
            chunkCount: 48,
            restoredFrom: null,
            state: "CURRENT",
            current: true,
            createdAt: "2026-12-20T09:00:00.000Z",
            archivedAt: null,
            finishedAt: "2026-12-20T09:01:00.000Z",
            restorable: false,
            cleanupPending: false,
          },
          {
            documentVersion: 2,
            fileName: "giao-trinh-v2.pdf",
            byteSize: 184320,
            status: "COMPLETED",
            pageCount: 22,
            chunkCount: 44,
            restoredFrom: null,
            state: "RETAINED",
            current: false,
            createdAt: "2026-12-18T08:00:00.000Z",
            archivedAt: "2026-12-20T09:00:00.000Z",
            finishedAt: "2026-12-18T08:01:00.000Z",
            restorable: true,
            cleanupPending: false,
          },
        ],
        page: 1,
        pageSize: 20,
        total: 2,
        totalPages: 1,
      }),
    }),
  );

  await page.goto("/workspace/documents");
  await page.getByLabel("Tổ chức", { exact: true }).selectOption(tenantId);
  await page.getByRole("button", { name: /Xem giao-trinh-v3\.pdf/i }).click();

  await expect(page.getByRole("heading", { name: "Lịch sử phiên bản" })).toBeVisible();
  await expect(page.getByText("giao-trinh-v2.pdf")).toBeVisible();
  await expect(page.getByRole("button", { name: "Thay thế PDF" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Khôi phục" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Xóa vĩnh viễn" })).toHaveCount(0);
});
