import { createContext, useContext, useEffect, useState, useSyncExternalStore, type PropsWithChildren } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createAuthApi } from "../api/authApi";
import type { AuthApi } from "../api/authApi.types";
import { readAuthConfig } from "../config/authConfig";
import { AuthSession } from "./authSession";

const Context = createContext<AuthSession | null>(null);
export function AuthSessionProvider({ children, api, enabled }: PropsWithChildren<{ api?: AuthApi; enabled?: boolean }>) {
  const queryClient = useQueryClient();
  const [session] = useState(() => new AuthSession(api ?? createAuthApi(), enabled ?? readAuthConfig().enabled, () => queryClient.clear()));
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  useEffect(() => {
    if (state.phase !== "mfa" || !state.challenge) return;
    const id = window.setTimeout(session.expireChallenge, Math.max(0, state.challenge.expiresAt - Date.now()));
    return () => window.clearTimeout(id);
  }, [session, state.phase, state.challenge]);
  useEffect(() => {
    session.start();
    const visible = () => { if (document.visibilityState === "visible") session.revalidate(); };
    const restored = (event: PageTransitionEvent) => { if (event.persisted) session.revalidate(); };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pageshow", restored);
    return () => { document.removeEventListener("visibilitychange", visible); window.removeEventListener("pageshow", restored); session.dispose(); };
  }, [session]);
  return <Context.Provider value={session}>{children}</Context.Provider>;
}
export function useAuthSession() {
  const session = useContext(Context);
  if (!session) throw new Error("AuthSessionProvider is required");
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  return { state, session };
}
