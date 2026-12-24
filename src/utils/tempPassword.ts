import { randomInt } from 'node:crypto';

// Sin 0/O ni 1/I/L, para que se pueda dictar o copiar a mano sin errores.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

// Clave temporal distinta para cada colaborador (nunca una fija para todos).
export function generateTempPassword(length = 10): string {
    return Array.from({ length }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
}
