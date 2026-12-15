import type { Config } from "tailwindcss";
// The "stone" scale is deliberately inverted so every existing class (text-stone-500, bg-stone-100, border-stone-200...) becomes dark-theme aware.
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: { stone: { 50: "#211713", 100: "#2c1e18", 200: "#493027", 300: "#5a3c2e", 400: "#8c6f5c", 500: "#b39a85", 600: "#c9b19b", 700: "#dcc6b0", 800: "#ead8c6", 900: "#F0DFCE" } },
      borderColor: { DEFAULT: "rgba(255,255,255,0.09)" },
    },
  },
  plugins: [],
} satisfies Config;
