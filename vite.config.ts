/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Strict CSP, injected only into production builds so the Vite dev server
// (which needs inline scripts and websockets) keeps working.
// frame-src: MSAL renews tokens silently in a hidden iframe.
// style-src 'unsafe-inline': charts and tables set inline style attributes.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  // Agent blast radius adds ARM (Resource Graph), the Power Platform API and Foundry project endpoints.
  // Right-sizing adds the Log Analytics query API.
  "connect-src 'self' https://login.microsoftonline.com https://graph.microsoft.com https://management.azure.com https://api.powerplatform.com https://*.services.ai.azure.com https://api.loganalytics.io",
  'frame-src https://login.microsoftonline.com',
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function cspPlugin(): Plugin {
  return {
    name: 'inject-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
      );
    },
  };
}

// Relative base works with HashRouter from any path (GitHub Pages project URL,
// custom domain, local preview). Override with VITE_BASE, e.g. "/EntraAppDashboard/".
export default defineConfig({
  base: process.env.VITE_BASE ?? './',
  plugins: [react(), tailwindcss(), cspPlugin()],
  build: {
    chunkSizeWarningLimit: 1500,
    // redirect.html is the MSAL v5 redirect bridge page.
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        redirect: fileURLToPath(new URL('./redirect.html', import.meta.url)),
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
