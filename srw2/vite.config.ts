import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [VitePWA({
    registerType: 'autoUpdate',
    includeAssets: ['icons/icon.svg'],
    workbox: {
      globPatterns: ['**/*.{js,css,html,svg,png,mp3,webmanifest}'],
      maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
    },
    manifest: {
      name: '第二次超级机器人大战 · 现代彩色重制版',
      short_name: '机战2重制',
      description: 'FC第二次超级机器人大战现代彩色竖屏离线版',
      theme_color: '#0B1020',
      background_color: '#0B1020',
      display: 'standalone',
      orientation: 'portrait',
      start_url: './',
      icons: [{ src: 'icons/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
    },
  })],
});
