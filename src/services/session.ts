const SESSION_LIFETIME = "ctrlx:session-lifetime";
const SESSION_UNAUTHORIZED = "ctrlx:session-unauthorized";
const SESSION_SIGNED_OUT = "ctrlx:session-signed-out";
const SESSION_CHANNEL = "ctrlx:session";
const RENEWAL_BUFFER_MS = 60_000;
const REFRESH_RETRY_MS = 150;
const REFRESH_CONFLICT_ATTEMPTS = 3;

type SessionEndReason = "expired" | "signed-out";

let refreshInFlight: Promise<boolean> | undefined;
let sessionChannel: BroadcastChannel | undefined;

export class SessionRefreshError extends Error {
  constructor(public readonly status: number) {
    super(status === 409
      ? "A renovação da sessão ainda está em andamento. Tente novamente."
      : "Não foi possível renovar a sessão.");
    this.name = "SessionRefreshError";
  }
}

export function reportSessionLifetime(header: string | null) {
  if (typeof window === "undefined" || header === null || !/^\d+$/.test(header)) return;
  const seconds = Number(header);
  if (Number.isSafeInteger(seconds) && seconds <= 2_147_483) {
    window.dispatchEvent(new CustomEvent(SESSION_LIFETIME, { detail: seconds }));
  }
}

export function reportUnauthorized() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(SESSION_UNAUTHORIZED));
  }
}

export function reportSignedOut() {
  window.dispatchEvent(new Event(SESSION_SIGNED_OUT));
}

async function requestSessionRefresh() {
  for (let attempt = 0; attempt < REFRESH_CONFLICT_ATTEMPTS; attempt += 1) {
    const response = await fetch("/api/v1/auth/refresh", {
      method: "POST",
      credentials: "include",
      cache: "no-store",
    });

    if (response.status === 204) {
      const remaining = response.headers.get("X-Session-Remaining");
      const seconds = remaining && /^\d+$/.test(remaining) ? Number(remaining) : NaN;
      if (!Number.isSafeInteger(seconds) || seconds <= 0 || seconds > 2_147_483) {
        throw new SessionRefreshError(502);
      }
      reportSessionLifetime(remaining);
      sessionChannel?.postMessage({ type: "session-lifetime", seconds });
      return true;
    }

    if (response.status === 401) {
      reportUnauthorized();
      return false;
    }

    if (response.status !== 409 || attempt === REFRESH_CONFLICT_ATTEMPTS - 1) {
      throw new SessionRefreshError(response.status);
    }
    await new Promise((resolve) => setTimeout(resolve, REFRESH_RETRY_MS));
  }

  throw new SessionRefreshError(409);
}

export function refreshSession() {
  if (!refreshInFlight) {
    refreshInFlight = requestSessionRefresh().finally(() => {
      refreshInFlight = undefined;
    });
  }
  return refreshInFlight;
}

export async function fetchWithSessionRefresh(
  input: string | URL,
  options: RequestInit = {},
) {
  const response = await fetch(input, options);
  if (response.status !== 401) return response;
  if (!(await refreshSession())) return response;
  return fetch(input, options);
}

export function watchSession(onSessionEnd: (reason: SessionEndReason) => void) {
  const channel = typeof window.BroadcastChannel === "function"
    ? new window.BroadcastChannel(SESSION_CHANNEL)
    : undefined;
  sessionChannel = channel;
  let deadline: number | undefined;
  let timer: number | undefined;
  let expired = false;
  let refreshWarningLogged = false;

  function endSession(reason: SessionEndReason) {
    const hadSession = deadline !== undefined;
    window.clearTimeout(timer);
    deadline = undefined;
    const privatePage = /^\/(patient|professional)(\/|$)/.test(window.location.pathname);
    if (expired || (!hadSession && !privatePage)) return;
    expired = true;
    onSessionEnd(reason);
  }

  function expire() {
    endSession("expired");
  }

  function broadcastSignOut() {
    channel?.postMessage("signed-out");
  }

  function renewBeforeExpiry() {
    if (deadline === undefined || expired) return;
    void refreshSession().then(() => {
      refreshWarningLogged = false;
    }).catch((error: unknown) => {
      if (!refreshWarningLogged) {
        const status = error instanceof SessionRefreshError ? `HTTP ${error.status}` : "network error";
        console.warn("Session renewal failed; retrying.", status);
        refreshWarningLogged = true;
      }
      if (deadline === undefined || expired) return;
      const remaining = deadline - Date.now();
      timer = window.setTimeout(
        renewBeforeExpiry,
        Math.min(30_000, Math.max(1_000, remaining)),
      );
    });
  }

  function receiveSessionMessage(event: MessageEvent) {
    if (event.data === "signed-out") endSession("signed-out");
    else if (
      event.data &&
      typeof event.data === "object" &&
      "type" in event.data &&
      event.data.type === "session-lifetime" &&
      "seconds" in event.data &&
      typeof event.data.seconds === "number" &&
      Number.isSafeInteger(event.data.seconds) &&
      event.data.seconds > 0 &&
      event.data.seconds <= 2_147_483
    ) {
      window.dispatchEvent(new CustomEvent(SESSION_LIFETIME, { detail: event.data.seconds }));
    }
  }

  function checkDeadline() {
    window.clearTimeout(timer);
    if (deadline === undefined) return;
    const untilRenewal = deadline - Date.now() - RENEWAL_BUFFER_MS;
    if (untilRenewal <= 0) renewBeforeExpiry();
    else timer = window.setTimeout(checkDeadline, untilRenewal);
  }

  function updateDeadline(event: Event) {
    if (expired) return;
    const seconds: number = (event as CustomEvent<number>).detail;
    deadline = Date.now() + seconds * 1000;
    checkDeadline();
  }

  window.addEventListener(SESSION_LIFETIME, updateDeadline);
  window.addEventListener(SESSION_UNAUTHORIZED, expire);
  window.addEventListener(SESSION_SIGNED_OUT, broadcastSignOut);
  channel?.addEventListener("message", receiveSessionMessage);
  window.addEventListener("focus", checkDeadline);
  window.addEventListener("pageshow", checkDeadline);
  window.addEventListener("visibilitychange", checkDeadline);
  return () => {
    window.clearTimeout(timer);
    window.removeEventListener(SESSION_LIFETIME, updateDeadline);
    window.removeEventListener(SESSION_UNAUTHORIZED, expire);
    window.removeEventListener(SESSION_SIGNED_OUT, broadcastSignOut);
    channel?.close();
    if (sessionChannel === channel) sessionChannel = undefined;
    window.removeEventListener("focus", checkDeadline);
    window.removeEventListener("pageshow", checkDeadline);
    window.removeEventListener("visibilitychange", checkDeadline);
  };
}
