import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  build: {
    // Android 9 devices may ship an older System WebView than Vite's default
    // Chrome 111 baseline. Keep the bundle parseable on Android 9 WebView.
    target: 'chrome74',
    cssTarget: 'chrome74',
  },
})
