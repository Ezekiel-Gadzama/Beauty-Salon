import tailwindcssAnimate from "tailwindcss-animate";

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["DM Sans", "system-ui", "sans-serif"],
        display: ["Outfit", "system-ui", "sans-serif"],
      },
      colors: {
        salon: {
          50: "#fdf8f6",
          100: "#f9ebe6",
          200: "#f0d5cc",
          300: "#e3b5a8",
          400: "#d1947c",
          500: "#c2785c",
          600: "#a85d47",
          700: "#8c4a3c",
          800: "#723f35",
          900: "#5f362f",
        },
      },
    },
  },
  plugins: [tailwindcssAnimate],
};
