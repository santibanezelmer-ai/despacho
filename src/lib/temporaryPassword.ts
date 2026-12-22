export const MIN_NEW_PASSWORD_LENGTH = 8;

export function requiresPasswordChange(
  user: { app_metadata?: Record<string, unknown> | null } | null | undefined,
): boolean {
  return user?.app_metadata?.must_change_password === true;
}

export function validateNewPassword(password: string, confirm: string): string | null {
  if (password.length < MIN_NEW_PASSWORD_LENGTH) {
    return `La contraseña debe tener al menos ${MIN_NEW_PASSWORD_LENGTH} caracteres.`;
  }
  if (password !== confirm) {
    return 'Las contraseñas no coinciden.';
  }
  return null;
}