import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
export default defineConfig({ plugins:[vue()], server:{port:5173,proxy:{'/api':process.env.BUSINESS_PROXY||'http://127.0.0.1:8080','/agent':process.env.AGENT_PROXY||'http://127.0.0.1:8000'}} });
