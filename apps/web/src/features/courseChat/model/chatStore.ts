import type { AnswerFeedback } from "../api/courseChatApi.types";
import type { ThreadMessage } from "../components/ChatMessages";
import type { ChatErrorView } from "./chatErrors";

/**
 * Chat view state kept outside the React tree. Returning to the browser tab revalidates the session
 * and remounts every protected page; the conversation, draft and in-flight question must survive that.
 */
export interface ChatView {
  courseId: string;
  activeId: string | null;
  thread: { conversationId: string | null; messages: ThreadMessage[] };
  draft: string;
  /** Ratings sent from this browser session; the history API does not return them. */
  ratings: Record<string, AnswerFeedback>;
  pending: { question: string; key: string; startedAt: number } | null;
  failure: (ChatErrorView & { question: string; key: string }) | null;
}

export interface ChatOwner { userId: string; tenantId: string }

/** Only these two opaque IDs reach web storage, so a reload reopens the same conversation. */
const PREFIX = "eduassist.chat.";
const COURSE_ID = /^[a-fA-F0-9]{24}$/;
const CONVERSATION_ID = /^[A-Za-z0-9_.:-]{1,128}$/;

const views = new Map<string, ChatView>();
const requests = new Map<string, AbortController>();
const listeners = new Set<() => void>();

const keyOf = ({ userId, tenantId }: ChatOwner) => `${userId}.${tenantId}`;

function restore(key: string): ChatView {
  let courseId = "";
  let activeId: string | null = null;
  try {
    const saved = JSON.parse(window.localStorage.getItem(PREFIX + key) ?? "null") as { courseId?: unknown; conversationId?: unknown } | null;
    if (typeof saved?.courseId === "string" && COURSE_ID.test(saved.courseId)) {
      courseId = saved.courseId;
      if (typeof saved.conversationId === "string" && CONVERSATION_ID.test(saved.conversationId)) activeId = saved.conversationId;
    }
  } catch { /* Storage is a convenience; a blocked or corrupt entry only means a fresh chat. */ }
  return { courseId, activeId, thread: { conversationId: null, messages: [] }, draft: "", ratings: {}, pending: null, failure: null };
}

function persist(key: string, view: ChatView) {
  try {
    if (view.courseId) window.localStorage.setItem(PREFIX + key, JSON.stringify({ courseId: view.courseId, conversationId: view.activeId }));
    else window.localStorage.removeItem(PREFIX + key);
  } catch { /* See restore(). */ }
}

export const chatStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },

  get(owner: ChatOwner): ChatView {
    const key = keyOf(owner);
    let view = views.get(key);
    if (!view) views.set(key, view = restore(key));
    return view;
  },

  update(owner: ChatOwner, patch: Partial<ChatView>) {
    const key = keyOf(owner);
    const view = { ...chatStore.get(owner), ...patch };
    views.set(key, view);
    persist(key, view);
    listeners.forEach(listener => listener());
  },

  /** Registers the in-flight question so it outlives the page and is cancelled only with the session. */
  startRequest(owner: ChatOwner): AbortController {
    const controller = new AbortController();
    requests.set(keyOf(owner), controller);
    return controller;
  },

  /** Signed out or session lost: forget messages and drafts. `forget` also drops the saved IDs. */
  clear({ forget = false }: { forget?: boolean } = {}) {
    requests.forEach(controller => controller.abort());
    requests.clear();
    views.clear();
    if (forget) {
      try {
        Object.keys(window.localStorage).filter(key => key.startsWith(PREFIX)).forEach(key => window.localStorage.removeItem(key));
      } catch { /* See restore(). */ }
    }
    listeners.forEach(listener => listener());
  },
};
