/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./templates/**/*.html",
    "./static/**/*.js"
  ],
  theme: {
    extend: {
      colors: {
        // TikNova's own blue: buttons, the active tab, links and highlighted words.
        brand: { 100: "#dcebff", 200: "#bcd9ff", 300: "#8fc0ff", 400: "#5aa2ff", 500: "#2f84ff", 600: "#1b68ee", 700: "#1652c4", 800: "#143f93", 900: "#102a66" },
        // The neutral scale, tinted navy so every surface and every grey text leans blue.
        gray: { 50: "#f4f7fd", 100: "#e7edf9", 200: "#cfd9ee", 300: "#c3cfe8", 400: "#94a3c4", 500: "#66769c", 600: "#43517a", 700: "#2a3658", 800: "#18213f", 900: "#0d142b", 950: "#070c1c" },
        // The darkest surface (sidebar, input fields): a navy that is almost black.
        black: "#050917",
      },
    },
  },
  plugins: [],
}
