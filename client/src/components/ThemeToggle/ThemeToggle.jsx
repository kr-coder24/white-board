import { Sun, Moon, Monitor } from "lucide-react";
import useThemeStore from "../../store/themeStore";

const icons = { light: Sun, dark: Moon, system: Monitor };
const labels = { light: "Light", dark: "Dark", system: "System" };

export default function ThemeToggle({ className = "" }) {
  const { theme, cycleTheme } = useThemeStore();
  const Icon = icons[theme] || Monitor;

  return (
    <button
      onClick={cycleTheme}
      className={`p-2 rounded-lg transition-colors hover:bg-white/5 ${className}`}
      style={{ color: "var(--color-text-muted)" }}
      title={`Theme: ${labels[theme]}`}
      id="theme-toggle"
    >
      <Icon size={16} />
    </button>
  );
}
