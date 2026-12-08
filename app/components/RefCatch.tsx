"use client";
import { useEffect } from "react";

// vado.digital/?r=code: remember who sent this visitor until they sign in.
export function RefCatch() {
  useEffect(() => {
    const r = new URLSearchParams(window.location.search).get("r");
    if (r && /^[0-9a-fA-F]{8}$/.test(r)) {
      try { if (!localStorage.getItem("vado-ref")) localStorage.setItem("vado-ref", r.toLowerCase()); } catch { /* storage blocked */ }
    }
  }, []);
  return null;
}
