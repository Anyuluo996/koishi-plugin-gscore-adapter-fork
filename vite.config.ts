import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 控制台客户端构建：产物 dist/index.js（ESM）
// 外部依赖仅保留控制台 transformImport 映射表支持的模块（vue / vue-router / @vueuse/core / @koishijs/*）
export default defineConfig({
  plugins: [vue()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    lib: {
      entry: 'client/index.ts',
      formats: ['es'],
      fileName: () => 'index.js',
    },
    rollupOptions: {
      external: ['vue', 'vue-router', '@vueuse/core', /^@koishijs\//],
    },
  },
})
