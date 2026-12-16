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

/** Lee una llave: primero el nombre clásico; si no, la primera del JSON del sistema nuevo de llaves */
function leerLlave(clasica: string, nuevas: string): string | undefined {
  const v = Deno.env.get(clasica);
  if (v) return v;
  const json = Deno.env.get(nuevas);
  if (!json) return undefined;
  try {
    const obj = JSON.parse(json);
    if (typeof obj === 'string') return obj;
    if (Array.isArray(obj)) return obj[0];
    return obj.default ?? Object.values(obj)[0] as string;
  } catch {
    return json;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return responder({ error: 'Método no permitido' }, 405);

  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const llaveSecreta = leerLlave('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS');
    const llavePublica = leerLlave('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS');
    if (!llaveSecreta || !llavePublica) {
      return responder({ error: 'La función no encuentra las llaves del proyecto (variables de entorno de Supabase).' }, 500);
    }
    const admin = createClient(url, llaveSecreta, { auth: { persistSession: false, autoRefreshToken: false } });

    // 1. ¿Quién llama? (token de la sesión del usuario)
    const authHeader = req.headers.get('Authorization') ?? '';
    const token = authHeader.replace(/^Bearer\s+/i, '');
    const { data: { user }, error: eUser } = await admin.auth.getUser(token);
    if (!user) return responder({ error: `Sesión no válida. Vuelve a ingresar. ${eUser?.message ?? ''}`.trim() }, 401);

    // 2. ¿Es administrador activo? Se lee con la propia sesión del usuario
    //    (la regla RLS permite que cada uno vea su perfil).
    const comoUsuario = createClient(url, llavePublica, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: yo, error: ePerfil } = await comoUsuario.from('perfiles').select('rol, activo').eq('id', user.id).maybeSingle();
    if (ePerfil) return responder({ error: `No se pudo leer tu perfil: ${ePerfil.message}` }, 500);
    if (!yo || yo.rol !== 'admin' || !yo.activo) {
      return responder({ error: 'Solo el administrador puede gestionar usuarios.' }, 403);
    }

    const body = await req.json();

    // 3a. Crear usuario
    if (body.accion === 'crear') {
      const dni = String(body.dni ?? '').trim();
      const nombre = String(body.nombre ?? '').trim().toUpperCase();
      const rol = String(body.rol ?? '');
      const conZona = rol === 'supervisor'; // el jefe zonal tiene varias zonas: se asignan aparte (jefe_zonas)
      const zona = conZona ? String(body.zona ?? '') : null;
      const password = String(body.password ?? '');

      if (!/^\d{8}$/.test(dni)) return responder({ error: 'El DNI debe tener 8 números.' }, 400);
      if (!nombre) return responder({ error: 'Falta el nombre.' }, 400);
      if (!ROLES.includes(rol)) return responder({ error: 'Rol no válido.' }, 400);
      if (conZona && !zona) return responder({ error: 'Selecciona la zona.' }, 400);
      if (password.length < MIN_PASS) return responder({ error: `La contraseña debe tener al menos ${MIN_PASS} caracteres.` }, 400);

      // USR del otro sistema: todos los roles pueden tenerlos; obligatorio (al menos 1) para supervisores
      const usrs: string[] = [...new Set((Array.isArray(body.usrs) ? body.usrs : [])
        .map((u: unknown) => String(u ?? '').replace(/\s+/g, '').toUpperCase()))];
      if (rol === 'supervisor' && !usrs.length) return responder({ error: 'El supervisor debe tener al menos un USR.' }, 400);
      const malo = usrs.find((u) => !/^[A-Z0-9_.-]{3,30}$/.test(u));
      if (malo) return responder({ error: `USR no válido: ${malo}. Usa letras, números, _ . - (3 a 30 caracteres).` }, 400);
      // USR que hoy son de otra persona: solo se pasan si el admin lo confirmó ("reasignar")
      const reasignar: string[] = (Array.isArray(body.reasignar) ? body.reasignar : [])
        .map((u: unknown) => String(u ?? '').replace(/\s+/g, '').toUpperCase())
        .filter((u: string) => usrs.includes(u));
      if (usrs.length) {
        const { data: ocupados } = await admin.from('usuarios_sistema').select('usr, perfiles(nombre)').in('usr', usrs);
        const tomados = (ocupados ?? []).filter((t: { usr: string }) => !reasignar.includes(t.usr));
        if (tomados.length) {
          const t = tomados[0] as { usr: string; perfiles?: { nombre?: string } };
          return responder({ error: `El USR ${t.usr} ya pertenece a ${t.perfiles?.nombre ?? 'otra persona'}.` }, 400);
        }
      }

      const { data, error } = await admin.auth.admin.createUser({
        email: `${dni}@${DOMINIO}`, password, email_confirm: true,
      });
      if (error) {
        const msg = /already|registered|exists/i.test(error.message) ? 'Ya existe un usuario con ese DNI.' : error.message;
        return responder({ error: msg }, 400);
      }

      const { error: e2 } = await admin.from('perfiles').insert({
        id: data.user.id, dni, nombre, rol, zona,
        ve_todas_zonas: false,
      });
      if (e2) {
        await admin.auth.admin.deleteUser(data.user.id); // no deja usuarios a medias
        const msg = /perfiles_dni_key|duplicate/i.test(e2.message) ? 'Ya existe un usuario con ese DNI.' : e2.message;
        return responder({ error: msg }, 400);
      }
      if (usrs.length) {
        // upsert: crea los nuevos y pasa al nuevo usuario los confirmados en "reasignar"
        const { error: e3 } = await admin.from('usuarios_sistema')
          .upsert(usrs.map((usr) => ({ usr, perfil_id: data.user.id })), { onConflict: 'usr' });
        if (e3) {
          await admin.auth.admin.deleteUser(data.user.id); // borra también el perfil (no deja nada a medias)
          const msg = /usuarios_sistema_pkey|duplicate/i.test(e3.message) ? 'Uno de los USR ya pertenece a otra persona.' : e3.message;
          return responder({ error: msg }, 400);
        }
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

    // 3c. Eliminar usuario (definitivo)
    if (body.accion === 'eliminar') {
      const id = String(body.id ?? '');
      if (!id) return responder({ error: 'Falta el usuario.' }, 400);
      if (id === user.id) return responder({ error: 'No puedes eliminar tu propio usuario.' }, 400);
      const { data: objetivo } = await admin.from('perfiles').select('nombre, rol').eq('id', id).maybeSingle();
      if (!objetivo) return responder({ error: 'El usuario no existe.' }, 404);
      // Las prospecciones guardan quién las registró: no se borra a quien tiene prospecciones
      const { count } = await admin.from('prospecciones').select('id', { count: 'exact', head: true }).eq('supervisor_id', id);
      if (count && count > 0) {
        return responder({ error: `${objetivo.nombre} tiene ${count} prospección(es) registradas. Para conservar el historial, desactívalo en lugar de eliminarlo.` }, 400);
      }
      const { error } = await admin.auth.admin.deleteUser(id); // borra también su perfil, USR y metas
      if (error) return responder({ error: error.message }, 400);
      return responder({ ok: true });
    }

    return responder({ error: 'Acción no válida.' }, 400);
  } catch (err) {
    return responder({ error: (err as Error).message ?? 'Error inesperado' }, 500);
  }
});
