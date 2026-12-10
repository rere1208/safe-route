import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react-swc'
import basicSsl from '@vitejs/plugin-basic-ssl'
import process from 'node:process'

// Le backend FastAPI tourne sur le même PC. Le navigateur ne l'appelle pas
// directement : il passe par /api sur le serveur Vite, qui relaie. Ainsi la
// page et l'API ont la même adresse, en http comme en https, sur le PC comme
// sur un téléphone en Wi-Fi.
const BACKEND_URL = process.env.BACKEND_URL ?? 'http://127.0.0.1:8000'

const apiProxy = {
  '/api': {
    target: BACKEND_URL,
    changeOrigin: true,
    rewrite: (path) => path.replace(/^\/api/, ''),
  },
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    // `npm run dev:https` : certificat auto-signé, indispensable pour que
    // Safari (iPhone) autorise la géolocalisation hors de localhost.
    ...(mode === 'https' ? [basicSsl({ name: 'saferoute-dev' })] : []),
  ],
  server: {
    host: true, // accessible depuis le réseau local (ex: iPhone en Wi-Fi)
    proxy: apiProxy,
  },
  preview: {
    host: true,
    proxy: apiProxy,
  },
}))
