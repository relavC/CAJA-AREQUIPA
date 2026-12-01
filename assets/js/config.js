/* =========================================================
   CONFIGURACIÓN DE SUPABASE
   - SUPABASE_URL: Project Settings → General / Data API
   - SUPABASE_KEY: Project Settings → API Keys → Publishable key
   La publishable key es pública por diseño (va en la página);
   la seguridad la dan las reglas RLS de la base de datos.
   NUNCA pongas aquí una "secret key" ni la "service_role".
   ========================================================= */
export const SUPABASE_URL = 'https://ruhxdlmkpjjnecsgewzr.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_QHNIxmcCZ8Kj0cQ0ucAcKQ_fiR5su_e';

/* Los usuarios ingresan con su DNI. Internamente Supabase
   necesita un correo, así que se arma como DNI@DOMINIO_USUARIOS.
   No se envían correos. */
export const DOMINIO_USUARIOS = 'sejpartners.pe';
