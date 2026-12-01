// =====================================================================
//  EDGE FUNCTION: admin-usuarios
//  Permite al ADMINISTRADOR crear usuarios y restablecer contraseñas
//  desde el dashboard. Usa la llave secreta que Supabase inyecta en el
//  servidor: nunca llega al navegador.
//
//  Cómo publicarla: Supabase → Edge Functions → Deploy a new function
//  → Via Editor → nombre: admin-usuarios → pega este código → Deploy.
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const DOMINIO = 'sejpartners.pe';            // DNI@sejpartners.pe (no se envían correos)
const ROLES = ['admin', 'gerente', 'jefe', 'supervisor'];
const MIN_PASS = 8;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const responder = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return responder({ error: 'Método no permitido' }, 405);

  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const llave = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const admin = createClient(url, llave, { auth: { persistSession: false, autoRefreshToken: false } });

    // 1. ¿Quién llama? (token de la sesión del usuario)
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) return responder({ error: 'Sesión no válida. Vuelve a ingresar.' }, 401);

    // 2. ¿Es administrador activo?
    const { data: yo } = await admin.from('perfiles').select('rol, activo').eq('id', user.id).maybeSingle();
    if (!yo || yo.rol !== 'admin' || !yo.activo) {
      return responder({ error: 'Solo el administrador puede gestionar usuarios.' }, 403);
    }

    const body = await req.json();

    // 3a. Crear usuario
    if (body.accion === 'crear') {
      const dni = String(body.dni ?? '').trim();
      const nombre = String(body.nombre ?? '').trim().toUpperCase();
      const rol = String(body.rol ?? '');
      const conZona = rol === 'jefe' || rol === 'supervisor';
      const zona = conZona ? String(body.zona ?? '') : null;
      const password = String(body.password ?? '');

      if (!/^\d{8}$/.test(dni)) return responder({ error: 'El DNI debe tener 8 números.' }, 400);
      if (!nombre) return responder({ error: 'Falta el nombre.' }, 400);
      if (!ROLES.includes(rol)) return responder({ error: 'Rol no válido.' }, 400);
      if (conZona && !zona) return responder({ error: 'Selecciona la zona.' }, 400);
      if (password.length < MIN_PASS) return responder({ error: `La contraseña debe tener al menos ${MIN_PASS} caracteres.` }, 400);

      const { data, error } = await admin.auth.admin.createUser({
        email: `${dni}@${DOMINIO}`, password, email_confirm: true,
      });
      if (error) {
        const msg = /already|registered|exists/i.test(error.message) ? 'Ya existe un usuario con ese DNI.' : error.message;
        return responder({ error: msg }, 400);
      }

      const { error: e2 } = await admin.from('perfiles').insert({
        id: data.user.id, dni, nombre, rol, zona,
        ve_todas_zonas: rol === 'jefe' ? !!body.ve_todas_zonas : false,
      });
      if (e2) {
        await admin.auth.admin.deleteUser(data.user.id); // no deja usuarios a medias
        const msg = /perfiles_dni_key|duplicate/i.test(e2.message) ? 'Ya existe un usuario con ese DNI.' : e2.message;
        return responder({ error: msg }, 400);
      }
      return responder({ ok: true, id: data.user.id });
    }

    // 3b. Restablecer contraseña
    if (body.accion === 'password') {
      const password = String(body.password ?? '');
      if (!body.id) return responder({ error: 'Falta el usuario.' }, 400);
      if (password.length < MIN_PASS) return responder({ error: `La contraseña debe tener al menos ${MIN_PASS} caracteres.` }, 400);
      const { error } = await admin.auth.admin.updateUserById(body.id, { password });
      if (error) return responder({ error: error.message }, 400);
      return responder({ ok: true });
    }

    return responder({ error: 'Acción no válida.' }, 400);
  } catch (err) {
    return responder({ error: (err as Error).message ?? 'Error inesperado' }, 500);
  }
});
