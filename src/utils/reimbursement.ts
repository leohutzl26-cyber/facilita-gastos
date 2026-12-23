// Formas en que se puede reembolsar un gasto. Para agregar otra basta con
// sumarla a esta lista: la base de datos guarda el código (`value`) como texto.
export const REIMBURSEMENT_METHODS = [
    { value: 'transferencia', label: 'Transferencia' },
    { value: 'tc_itau', label: 'Tarjeta de crédito Itaú' },
    { value: 'tc_security', label: 'Tarjeta de crédito Security' },
    { value: 'efectivo', label: 'Efectivo' },
] as const;

export type ReimbursementMethod = typeof REIMBURSEMENT_METHODS[number]['value'];

// Gastos reembolsados antes de que existiera este registro.
export const UNSET_METHOD = 'sin_registrar';
export const UNSET_METHOD_LABEL = 'Sin registrar';

export function isReimbursementMethod(value: unknown): value is ReimbursementMethod {
    return REIMBURSEMENT_METHODS.some(m => m.value === value);
}

export function methodLabel(value?: string | null): string {
    return REIMBURSEMENT_METHODS.find(m => m.value === value)?.label ?? UNSET_METHOD_LABEL;
}

// Forma de reembolso de un gasto: null si todavía no está reembolsado.
export function methodKey(receipt: any): string | null {
    if (receipt?.status !== 'Reembolsado') return null;
    return isReimbursementMethod(receipt.reimbursement_method) ? receipt.reimbursement_method : UNSET_METHOD;
}

// Texto para listas y exportaciones: vacío si no está reembolsado.
export function methodText(receipt: any): string {
    const key = methodKey(receipt);
    return key === null ? '' : methodLabel(key);
}

// Se aplica cuando un gasto deja de estar Reembolsado.
export const CLEARED_REIMBURSEMENT = {
    reimbursement_method: null,
    reimbursed_at: null,
    reimbursed_by: null,
    reimbursement_note: null,
};
