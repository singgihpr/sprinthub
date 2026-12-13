/** @type {import('tailwindcss').Config} */
const palette = require("tailwindcss/colors");
const plugin = require("tailwindcss/plugin");

// Dark mode without touching every class: slate and the accent colours read CSS variables.
// In .dark, slate runs from dark (50) to light (900) and the accents swap their light tints
// (50-300) with their dark shades (700-950), so "bg-indigo-50 text-indigo-700" stays readable.
const THEMED = ["slate", "indigo", "red", "orange", "amber", "emerald", "blue", "violet", "teal", "sky", "rose", "lime", "fuchsia"];
const SHADES = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"];
const DARK_SLATE = {
  50: "#172033", 100: "#1e293b", 200: "#273449", 300: "#334155", 400: "#64748b", 500: "#94a3b8",
  600: "#a8b4c6", 700: "#cbd5e1", 800: "#e2e8f0", 900: "#f1f5f9", 950: "#f8fafc",
};
const SWAP = { 50: "950", 100: "900", 200: "800", 300: "700", 700: "300", 800: "200", 900: "100", 950: "50" };
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(" ");
const themedColors = Object.fromEntries(THEMED.map((c) => [c, Object.fromEntries(SHADES.map((s) => [s, `rgb(var(--c-${c}-${s}) / <alpha-value>)`]))]));
const colorVars = (dark) => Object.fromEntries(THEMED.flatMap((c) => SHADES.map((s) => {
  const hex = !dark ? palette[c][s] : c === "slate" ? DARK_SLATE[s] : palette[c][SWAP[s] || s];
  return [`--c-${c}-${s}`, rgb(hex)];
})));

module.exports = {
    darkMode: ["class"],
    content: [
    "./src/**/*.{js,jsx,ts,tsx}",
    "./public/index.html"
  ],
  theme: {
    extend: {
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)'
      },
      colors: {
        ...themedColors,
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        card: {
          DEFAULT: 'hsl(var(--card) / <alpha-value>)',
          foreground: 'hsl(var(--card-foreground))'
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))'
        },
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))'
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))'
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))'
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))'
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))'
        },
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        chart: {
          '1': 'hsl(var(--chart-1))',
          '2': 'hsl(var(--chart-2))',
          '3': 'hsl(var(--chart-3))',
          '4': 'hsl(var(--chart-4))',
          '5': 'hsl(var(--chart-5))'
        }
      },
      keyframes: {
        'accordion-down': {
          from: {
            height: '0'
          },
          to: {
            height: 'var(--radix-accordion-content-height)'
          }
        },
        'accordion-up': {
          from: {
            height: 'var(--radix-accordion-content-height)'
          },
          to: {
            height: '0'
          }
        }
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out'
      }
    }
  },
  plugins: [
    require("tailwindcss-animate"),
    plugin(({ addBase }) => addBase({ ":root": colorVars(false), ".dark": colorVars(true) })),
  ],
};