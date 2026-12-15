import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Port 3000 matches Supabase's default "Site URL" (http://localhost:3000),
  // so sign-up confirmation and password-reset emails link back to this app
  // without any dashboard changes.
  server: { port: 3000 },
  preview: { port: 3000 },
});
