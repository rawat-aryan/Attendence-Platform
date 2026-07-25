/** Light/dark toggle. The initial class is set by an inline script in
 *  index.html so there is no flash; this module only handles user toggles and
 *  keeps following the OS until the user picks a side explicitly. */

import { useEffect, useState } from "react";

const KEY = "att.theme";

export type Theme = "light" | "dark";

const systemPrefersDark = () =>
  window.matchMedia("(prefers-color-scheme: dark)").matches;

const current = (): Theme =>
  document.documentElement.classList.contains("dark") ? "dark" : "light";

function apply(theme: Theme) {
  const root = document.documentElement;
  // Only animate a deliberate switch — never the initial paint.
  root.classList.add("theme-animating");
  root.classList.toggle("dark", theme === "dark");
  window.setTimeout(() => root.classList.remove("theme-animating"), 200);
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(current);

  // Keep following the OS until the user has expressed a preference.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (localStorage.getItem(KEY)) return;
      const next: Theme = mq.matches ? "dark" : "light";
      apply(next);
      setTheme(next);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    // Clearing the key when the choice matches the OS lets it resume following.
    if ((next === "dark") === systemPrefersDark()) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
    apply(next);
    setTheme(next);
  };

  return { theme, toggle };
}
