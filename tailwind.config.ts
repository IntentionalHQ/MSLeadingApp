import type { Config } from "tailwindcss";

// CHC Lead colors: black and cream, to match the church logo and the app icon.
// Use these names (bg-ink, text-cream, border-line…) instead of hex codes.
export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#0A0A0A",        // page background; text on cream
        cream: "#F6F4EE",      // main text; primary buttons and the hero card
        soft: "#E4E1D8",       // long reading text, a touch quieter than cream
        muted: "#A8A59C",      // secondary text on the dark page (7.9:1)
        "muted-ink": "#4A4843", // secondary text on cream (8.4:1)
        "tab-off": "#8F8C84",  // inactive bottom tabs (5.8:1)
        raised: "#131312",     // cards
        raised2: "#171716",    // round buttons, inner panels
        bar: "#0E0E0D",        // bottom tab bar
        line: "#222220",       // hairlines between rows
        line2: "#262623",      // card borders, quiet buttons
        line3: "#33322E",      // input and button borders
        hover: "#2E2D2A",      // hover on quiet buttons
      },
      fontFamily: {
        sans: ["var(--font-outfit)", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
      },
    },
  },
  plugins: [],
} satisfies Config;
