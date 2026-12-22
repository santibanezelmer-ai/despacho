import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { KeyRound, Copy, Check, AlertTriangle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

export interface TemporaryPasswordTarget {
  userId: string;
  organizationId: string;
  displayName: string;
  email: string;
}

interface Props {
  target: TemporaryPasswordTarget | null;
  onClose: () => void;
}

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
  return 'No se pudo generar la contraseña temporal.';
}

export default function TemporaryPasswordDialog({ target, onClose }: Props) {
  const [loading, setLoading] = useState(false);
  const [temporaryPassword, setTemporaryPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleOpenChange = (open: boolean) => {
    if (!open) {
      setTemporaryPassword(null);
      setCopied(false);
      setLoading(false);
      onClose();
    }
  };

  const handleGenerate = async () => {
    if (!target) return;
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('admin-temporary-password', {
        body: {
          organization_id: target.organizationId,
          target_user_id: target.userId,
        },
      });
      if (error) {
        toast.error(await extractFunctionError(error));
        return;
      }
      if (!data?.temporary_password) {
        toast.error('El servidor no devolvió una contraseña temporal.');
        return;
      }
      setTemporaryPassword(data.temporary_password);
      toast.success('Contraseña temporal generada');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!temporaryPassword) return;
    try {
      await navigator.clipboard.writeText(temporaryPassword);
      setCopied(true);
      toast.success('Contraseña copiada');
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error('No se pudo copiar. Cópiala manualmente.');
    }
  };

  return (
    <Dialog open={!!target} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-warning" />
            Contraseña temporal
          </DialogTitle>
          <DialogDescription>
            {target ? `${target.displayName || 'Usuario'} (${target.email || 'sin correo'})` : ''}
          </DialogDescription>
        </DialogHeader>

        {!temporaryPassword ? (
          <div className="space-y-3 text-sm">
            <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-foreground flex gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 text-warning mt-0.5" />
              <div className="space-y-1">
                <p>Esta acción reemplazará la contraseña actual de este usuario y cerrará sus sesiones activas.</p>
                <p>Al ingresar con la contraseña temporal, deberá crear su propia contraseña antes de usar la aplicación.</p>
              </div>
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={loading}>
                Cancelar
              </Button>
              <Button type="button" onClick={handleGenerate} disabled={loading}>
                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Generar contraseña temporal
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4 text-sm">
            <p className="text-xs text-muted-foreground">
              Entrega esta contraseña por un canal privado. Se muestra una sola vez y no volverá a aparecer al cerrar esta ventana.
            </p>
            <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 p-3">
              <code className="flex-1 text-center font-mono text-base font-bold tracking-wider select-all text-foreground">
                {temporaryPassword}
              </code>
              <Button type="button" size="sm" variant="outline" onClick={handleCopy} aria-label="Copiar contraseña">
                {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Al iniciar sesión en operixdispatch.com o en la app de iOS/Android, el sistema le pedirá elegir su contraseña definitiva.
            </p>
            <DialogFooter>
              <Button type="button" onClick={() => handleOpenChange(false)}>
                Listo, ya la entregué
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}