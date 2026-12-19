import { useSyncExternalStore } from "react";

const subs = new Set<() => void>();
function emit() {
  subs.forEach((cb) => cb());
}

function getLocationKey() {
  if (typeof window === "undefined") return "/";
  return `${window.location.pathname}${window.location.search}`;
}

function subscribe(cb: () => void) {
  subs.add(cb);
  const onPop = () => cb();
  window.addEventListener("popstate", onPop);
  return () => {
    subs.delete(cb);
    window.removeEventListener("popstate", onPop);
  };
}

export function useRoute() {
  const full = useSyncExternalStore(subscribe, getLocationKey, () => "/");
  const qIdx = full.indexOf("?");
  const rawPath = qIdx >= 0 ? full.slice(0, qIdx) : full;
  const qs = qIdx >= 0 ? full.slice(qIdx + 1) : "";
  const path = rawPath.replace(/\/+$/, "") || "/";
  return { path, params: new URLSearchParams(qs), hash: full };
}

export function navigate(to: string, replace = false) {
  if (typeof window === "undefined") return;
  const clean = to.startsWith("#") ? to.slice(1) : to;
  const target = clean.startsWith("/") ? clean : `/${clean}`;
  const current = `${window.location.pathname}${window.location.search}`;
  if (current === target) return;
  if (replace) window.history.replaceState({}, "", target);
  else window.history.pushState({}, "", target);
  window.scrollTo({ top: 0 });
  emit();
}
