// هوية الأكاديمية: ماء مسبح (تركواز) + حبر بحري + مرجاني للأزرار الرئيسية.
// الإعدادات دي كانت في theme.js مع الـ CDN، واتنقلت هنا (بتتبني جوه tailwind.css).
module.exports = {
  darkMode: 'class',
  content: [
    './**/*.{html,js}',
    '!./node_modules/**',
    '!./_backup_before_tailwind/**',
    '!./swap-cdn.js',
    '!./tailwind.config.js',
  ],
  theme: {
    extend: {
      fontFamily: { cairo: ['Cairo', 'sans-serif'] },
      colors: {
        slate: { 300: '#b9ccd8', 400: '#8ea6b6', 500: '#667f91', 600: '#3f5a6e', 700: '#1d3a52', 800: '#0f2740', 900: '#081b2e', 950: '#04111f' },
        sky:   { 300: '#8eeae6', 400: '#43d6d0', 500: '#16bfc2', 600: '#0e9aa8', 900: '#073740' },
        blue:  { 600: '#0b7285', 700: '#0a5a6b', 900: '#06323d' },
        coral: { 400: '#ff8a65', 500: '#ff7043', 600: '#f4511e' },
      },
    },
  },
  plugins: [],
};
