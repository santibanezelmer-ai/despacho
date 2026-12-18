/** Texts accept_invitation raises on purpose (Spanish, defined in the server function). */
const KNOWN_ACCEPT_ERRORS = /^(Invitación no encontrada|Esta invitación|La invitación expiró|Debes iniciar sesión)/;

export const ACCEPT_GENERIC_MESSAGE = 'No pudimos aceptar la invitación. Intenta de nuevo en unos minutos.';

/** Invitation acceptance failure text: server texts we wrote are shown, anything else is generic. */
export function acceptErrorMessage(message?: string | null): string {
  return message && KNOWN_ACCEPT_ERRORS.test(message) ? message : ACCEPT_GENERIC_MESSAGE;
}
