// Copia el rol y la suspensión desde user_metadata (editable por el usuario) a
// app_metadata (solo editable por el servidor). Ejecutar ANTES de desplegar el
// código que lee app_metadata.
//
//   node scripts/migrar-roles.js           → solo muestra lo que haría
//   node scripts/migrar-roles.js --apply   → escribe los cambios
//
// Revisar la lista antes de aplicar: lo que hoy diga "admin" quedará como admin.
// No volver a ejecutarlo después del despliegue: volvería a confiar en
// user_metadata. Por eso solo completa cuentas que aún no tienen rol protegido.
const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const env = Object.fromEntries(
    fs.readFileSync(path.join(__dirname, '..', '.env.local'), 'utf8')
        .split(/\r?\n/)
        .filter(l => l.includes('=') && !l.startsWith('#'))
        .map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')])
);
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
const apply = process.argv.includes('--apply');
const VALID = ['admin', 'aprobador', 'pagador', 'visor', 'colaborador', 'worker'];

(async () => {
    const users = [];
    for (let page = 1; ; page++) {
        const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
        if (error) throw error;
        users.push(...data.users);
        if (data.users.length < 200) break;
    }

    let changed = 0;
    for (const u of users) {
        const patch = {};
        const role = u.user_metadata?.role;
        if (!u.app_metadata?.role && VALID.includes(role)) patch.role = role;
        if (u.app_metadata?.is_suspended === undefined && u.user_metadata?.is_suspended === true) patch.is_suspended = true;
        if (Object.keys(patch).length === 0) continue;

        changed++;
        console.log(`${u.email}: ${patch.role || '(sin cambio de rol)'}${patch.is_suspended ? ' [suspendido]' : ''}`);
        if (apply) {
            const { error } = await db.auth.admin.updateUserById(u.id, { app_metadata: patch });
            if (error) throw new Error(`${u.email}: ${error.message}`);
        }
    }
    console.log(`\n${users.length} cuentas, ${changed} ${apply ? 'actualizadas' : 'por actualizar (nada escrito; usar --apply)'}.`);
})().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
