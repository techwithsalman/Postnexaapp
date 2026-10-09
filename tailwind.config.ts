import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "var(--background)",
        foreground: "var(--foreground)",
        postnexa: {
          orange: "#F16A21",
          "orange-hover": "#D95610",
          "orange-light": "#FFF4EE",
          "orange-soft": "#FCEFE6",
          yellow: "#FAE048",
          "yellow-hover": "#F0D530",
          heading: "#181E23",
          dark: "#212121",
          body: "#464646",
          muted: "#64748B",
          border: "#E2E8F0",
          "border-light": "#EEEEEE",
          warm: "#FFF9F5",
          surface: "#FFFFFF",
          "surface-light": "#F8FAFC",
        },
        brand: {
          50: "#FFF4EE",
          100: "#FDE4D3",
          200: "#FCCAA7",
          300: "#FAAA72",
          400: "#F6843E",
          500: "#F16A21",
          600: "#D95610",
          700: "#B43F0A",
          800: "#8E320B",
          900: "#732B0C",
          950: "#411403",
        },
      },
      fontFamily: {
        sans: ["var(--font-plus-jakarta)", "Plus Jakarta Sans", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto", "sans-serif"],
        heading: ["var(--font-plus-jakarta)", "Plus Jakarta Sans", "-apple-system", "BlinkMacSystemFont", "sans-serif"],
      },
      boxShadow: {
        subtle: "0 1px 3px 0 rgba(0, 0, 0, 0.04), 0 1px 2px -1px rgba(0, 0, 0, 0.04)",
        card: "0 4px 14px 0 rgba(0, 0, 0, 0.05)",
        "card-hover": "0 10px 25px -3px rgba(0, 0, 0, 0.08), 0 4px 6px -2px rgba(0, 0, 0, 0.04)",
        orange: "0 8px 24px -4px rgba(241, 106, 33, 0.25)",
      },
    },
  },
  plugins: [],
};

export default config;

