const key = "monkeyduel:room-entry";

export function readCode(value: string) {
  let code = value.trim();
  if (/^https?:\/\//i.test(code) || code.startsWith("/rooms#")) {
    try {
      const link = new URL(code, location.origin);
      if (link.origin !== location.origin || link.pathname !== "/rooms") return "";
      code = new URLSearchParams(link.hash.slice(1)).get("join") ?? "";
    } catch { return ""; }
  }
  return /^[A-Za-z0-9_-]{16}$/.test(code) ? code : "";
}

export function pendingCode() {
  return sessionStorage.getItem(key) ?? "";
}

export function rememberEntry() {
  if (location.hash) {
    sessionStorage.setItem(key, readCode(location.href));
    history.replaceState(history.state, "", location.pathname);
  } else if (!pendingCode()) sessionStorage.setItem(key, "");
}

export function afterSetup() {
  return sessionStorage.getItem(key) === null ? "/" : "/rooms";
}

export function clearEntry() {
  sessionStorage.removeItem(key);
}
