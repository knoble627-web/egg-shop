import type { Config } from "tailwindcss";
// The "stone" scale is deliberately inverted so every existing class (text-stone-500, bg-stone-100, border-stone-200...) becomes dark-theme aware.
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: { stone: { 50: "#0a0908", 100: "#171411", 200: "#2a2520", 300: "#3b352e", 400: "#6e665b", 500: "#a39a8d", 600: "#bdb5a8", 700: "#d6cfc3", 800: "#e8e2d8", 900: "#f4f0e8" } },
      borderColor: { DEFAULT: "rgba(255,255,255,0.09)" },
    },
  },
  plugins: [],
} satisfies Config;
