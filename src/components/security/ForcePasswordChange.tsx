import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { validateNewPassword, MIN_NEW_PASSWORD_LENGTH } from '@/lib/temporaryPassword';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { KeyRound, Eye, EyeOff, Loader2, LogOut } from 'lucide-react';
import { toast } from 'sonner';

async function extractFunctionError(error: unknown): Promise<string> {
  if (error && typeof error === 'object' && 'context' in error) {
    const ctx = (error as { context?: { json?: () => Promise<{ error?: string }> } }).context;
    if (ctx && typeof ctx.json === 'function') {
      try {
        const body = await ctx.json();
        if (typeof body?.error === 'string' && body.error) return body.error;
      } catch {
        // fall through
      }
    }
  }
  if (error instanceof Error && error.message) return error.message;
  return 'No se pudo actualizar tu contraseña.';
}

export default function ForcePasswordChange() {
  const { user, signOut } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationError = validateNewPassword(password, confirm);
    if (validationError) {
      toast.error(validationError);
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.functions.invoke('complete-password-change', {
        body: { new_password: password },
      });
      if (error) {
        toast.error(await extractFunctionError(error));
        return;
      }

      if (user?.email) {
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: user.email,
          password,
        });
        if (signInErr) {
          toast.success('Contraseña actualizada. Inicia sesión con tu nueva contraseña.');
          await signOut();
          return;
        }
      } else {
        await supabase.auth.refreshSession();
      }

      toast.success('Contraseña actualizada correctamente');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-sm space-y-6 rounded-2xl border border-border bg-card p-6 shadow-lg">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-warning/15 text-warning">
            <KeyRound className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-bold text-foreground">Crea tu nueva contraseña</h1>
          <p className="text-xs text-muted-foreground">
            Ingresaste con una contraseña temporal. Debes elegir una contraseña personal para continuar.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="new-password" className="text-xs font-medium text-foreground">
              Nueva contraseña
            </label>
            <div className="relative">
              <Input
                id="new-password"
                type={showPwd ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={`Mínimo ${MIN_NEW_PASSWORD_LENGTH} caracteres`}
                autoComplete="new-password"
                required
                minLength={MIN_NEW_PASSWORD_LENGTH}
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label={showPwd ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              >
                {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="confirm-password" className="text-xs font-medium text-foreground">
              Confirmar nueva contraseña
            </label>
            <Input
              id="confirm-password"
              type={showPwd ? 'text' : 'password'}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Repite tu nueva contraseña"
              autoComplete="new-password"
              required
              minLength={MIN_NEW_PASSWORD_LENGTH}
            />
          </div>

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Guardar contraseña y continuar
          </Button>
        </form>

        <Button type="button" variant="ghost" className="w-full text-xs text-muted-foreground" onClick={signOut} disabled={submitting}>
          <LogOut className="mr-1.5 h-3.5 w-3.5" />
          Cerrar sesión
        </Button>
      </div>
    </div>
  );
}