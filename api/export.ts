// Vercel rileva le funzioni solo in api/ nella radice: questo file ri-esporta quelle di backend/.
export { DELETE, GET, PATCH, POST, PUT } from '../backend/api/export.js'
