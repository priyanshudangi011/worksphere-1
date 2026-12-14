"use client";

import { useSyncExternalStore } from "react";

function subscribe(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

function currentSection() {
  return window.location.hash.slice(1) || "overview";
}

export function useDashboardSection() {
  return useSyncExternalStore(subscribe, currentSection, () => "overview");
}

export function focusDashboardSection(section: string) {
  const target = document.getElementById(section);
  if (target) {
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
  }
}
