/**
 * Runs before paint: applies the saved theme ("light" | "dark" |
 * "system", default system) so there is no light flash in dark mode.
 * Inline scripts are allowed by the CSP ('unsafe-inline').
 */
const SCRIPT = `(function(){try{var t=localStorage.getItem("theme")||"system";var d=t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d)}catch(e){}})()`;

export function ThemeScript() {
  return <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />;
}
