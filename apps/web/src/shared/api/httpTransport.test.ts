import { expect, it, vi } from "vitest";
import { sendHttp } from "./httpTransport";
it.each(["file:///private", "https://user:password@gateway.example.test", "invalid-url"])("rejects unusable or credentialed gateway %s before fetch",async baseUrl=>{
  const fetcher=vi.fn(); await expect(sendHttp("/api/test",{},{baseUrl,fetcher})).rejects.toMatchObject({kind:"invalid-response"}); expect(fetcher).not.toHaveBeenCalled();
});
it("prevents following a gateway redirect with credentials",async()=>{
  const fetcher=vi.fn().mockResolvedValue(new Response()); await sendHttp("/api/test",{redirect:"follow",credentials:"omit"},{baseUrl:"https://gateway.example.test",fetcher});
  expect(fetcher).toHaveBeenCalledWith(new URL("https://gateway.example.test/api/test"),expect.objectContaining({credentials:"include",redirect:"error"}));
});
