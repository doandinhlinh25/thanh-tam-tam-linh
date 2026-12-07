import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type PropsWithChildren } from "react";
import { useLocation } from "react-router-dom";
import { createAppQueryClient } from "../shared/query/queryClient";

function QueryScope({ children }: PropsWithChildren) {
  const [queryClient] = useState(createAppQueryClient);
  useEffect(() => () => queryClient.clear(), [queryClient]);
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
/** Route families have separate query and component lifetimes. */
export function Providers({ children }: PropsWithChildren) {
  const { pathname } = useLocation();
  const family = /^\/(demo|student|teacher|admin)(\/|$)/.test(pathname) || pathname === "/signup" ? "demo" : "account";
  return <QueryScope key={family}>{children}</QueryScope>;
}
