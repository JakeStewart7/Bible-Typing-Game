import { defineConfig } from 'vite';
import { feedback } from './dev/feedback.js';

export default defineConfig({
  plugins: [feedback],
  server: {
    watch: { ignored: ['**/logs/feedback/**'] },
    // Keep Vite's default exclusions when adding the private review folder.
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/logs/feedback/**'] }
  },
  base: '/Bible-Typing-Game/' // match your GitHub repo name
});
