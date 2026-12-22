import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useCompanies } from '@/hooks/useCompanies';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { Shield, Trash2, Users, Search, KeyRound } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import SystemSoundsAdmin from '@/components/admin/SystemSoundsAdmin';
import RanksAdmin from '@/components/admin/RanksAdmin';
import DemoSettingsAdmin from '@/components/admin/DemoSettingsAdmin';
import InvitationsAdmin from '@/components/admin/InvitationsAdmin';
import VehicleDevicesAdmin from '@/components/admin/VehicleDevicesAdmin';
import TemporaryPasswordDialog, { type TemporaryPasswordTarget } from '@/components/admin/TemporaryPasswordDialog';

import OrganizationBrandingCard from '@/components/admin/OrganizationBrandingCard';
import CompanyAdminsManager from '@/components/admin/CompanyAdminsManager';
import NotificationsPage from '@/pages/NotificationsPage';
import SimulationPage from '@/pages/SimulationPage';
import { Link } from 'react-router-dom';

// Virtual role that maps to role='admin' + company_id NOT NULL in the DB.
type UiRole = 'admin' | 'admin_compania' | 'operador' | 'oficial' | 'visor';

const ROLE_LABELS: Record<UiRole, string> = {
  admin: 'Administrador',
  admin_compania: 'Admin de Compañía',
  operador: 'Operador',
  oficial: 'Oficial',
  visor: 'Visor',
};

const ROLE_COLORS: Record<UiRole, string> = {
  admin: 'bg-red-500/20 text-red-400 border-red-500/30',
  admin_compania: 'bg-orange-500/20 text-orange-400 border-orange-500/30',
  operador: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
  oficial: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
  visor: 'bg-zinc-500/20 text-zinc-400 border-zinc-500/30',
};

const ALL_ROLES: UiRole[] = ['admin', 'admin_compania', 'operador', 'oficial', 'visor'];

function toUiRole(dbRole: string, companyId: string | null): UiRole {
  if (dbRole === 'admin' && companyId) return 'admin_compania';
  return (dbRole as UiRole);
}

export default function AdminPanel() {
  const { user, isSuperadmin } = useAuth();
  const { orgId, isOrgAdmin, isFullOrgAdmin, currentOrg, isCompanyAdmin } = useOrganization();
  const queryClient = useQueryClient();
  const { data: companies } = useCompanies();
  const [search, setSearch] = useState('');
  const [tempPasswordTarget, setTempPasswordTarget] = useState<TemporaryPasswordTarget | null>(null);
  const canIssueTempPassword = isFullOrgAdmin || isSuperadmin;

  // Fetch members of the CURRENT organization only
  const { data: members, isLoading } = useQuery({
    queryKey: ['org-members', orgId],
    enabled: isOrgAdmin && !!orgId,
    queryFn: async () => {
      const { data: memberRows, error: mErr } = await (supabase as any)
        .from('organization_members')
        .select('id, user_id, role, status, created_at, company_id')
        .eq('organization_id', orgId)
        .order('created_at', { ascending: true });
      if (mErr) throw mErr;
      if (!memberRows?.length) return [];

      const userIds = memberRows.map((m: any) => m.user_id);
      const { data: profiles } = await supabase
        .from('profiles')
        .select('user_id, display_name, email')
        .in('user_id', userIds);
      const map = new Map((profiles ?? []).map((p: any) => [p.user_id, p]));
      return memberRows.map((m: any) => ({
        ...m,
        profile: map.get(m.user_id) ?? null,
      }));
    },
  });

  const updateRoleMutation = useMutation({
    mutationFn: async ({ memberId, uiRole, companyId }: { memberId: string; uiRole: UiRole; companyId: string | null }) => {
      const dbRole = uiRole === 'admin_compania' ? 'admin' : uiRole;
      const finalCompanyId = uiRole === 'admin_compania' ? companyId : null;
      if (uiRole === 'admin_compania' && !finalCompanyId) {
        throw new Error('Selecciona una compañía para este administrador');
      }
      const { error } = await (supabase as any)
        .from('organization_members')
        .update({ role: dbRole, company_id: finalCompanyId })
        .eq('id', memberId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['org-members', orgId] });
      toast.success('Rol actualizado');
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeMemberMutation = useMutation({
    mutationFn: async (memberId: string) => {
      const { error } = await (supabase as any)
        .from('organization_members')
        .delete()
        .eq('id', memberId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['org-members', orgId] });
      toast.success('Miembro removido de la organización');
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!isOrgAdmin) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-muted-foreground">No tienes permisos de administrador en esta organización.</p>
      </div>
    );
  }

  const totalUsers = members?.length ?? 0;
  const adminCount = members?.filter((m: any) => m.role === 'admin').length ?? 0;
  const activeCount = members?.filter((m: any) => m.status === 'active').length ?? 0;
  const q = search.trim().toLowerCase();
  const filteredMembers = (members ?? []).filter((m: any) =>
    !q ||
    (m.profile?.display_name ?? '').toLowerCase().includes(q) ||
    (m.profile?.email ?? '').toLowerCase().includes(q)
  );

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div
        className="relative overflow-hidden rounded-2xl border border-border/60 p-6"
        style={{ background: 'var(--gradient-panel)', boxShadow: 'var(--shadow-lg)' }}
      >
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full opacity-30 blur-3xl"
          style={{ background: 'var(--gradient-emergency)' }}
        />
        <div className="relative flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            <div
              className="flex h-12 w-12 items-center justify-center rounded-xl shadow-lg"
              style={{ background: 'var(--gradient-emergency)' }}
            >
              <Users className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-foreground tracking-tight">
                Miembros de {currentOrg?.organization?.name ?? 'la organización'}
              </h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                Gestiona los roles y accesos dentro de esta organización
              </p>
            </div>
          </div>
          <div className="flex gap-3">
            <div className="stat-tile min-w-[110px]">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Total</p>
              <p className="text-2xl font-bold text-foreground mt-0.5">{totalUsers}</p>
            </div>
            <div className="stat-tile min-w-[110px]">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Activos</p>
              <p className="text-2xl font-bold text-success mt-0.5">{activeCount}</p>
            </div>
            <div className="stat-tile min-w-[110px] hidden sm:block">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Admins</p>
              <p className="text-2xl font-bold text-emergency mt-0.5">{adminCount}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="flex justify-end"><Link to="/admin/onboarding" className="text-xs text-info hover:underline">Revisar configuración inicial →</Link></div>
      <Tabs defaultValue="miembros" className="space-y-4">
        <TabsList className="flex h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="miembros" className="text-sm md:text-base">Miembros</TabsTrigger>
          <TabsTrigger value="institucion" className="text-sm md:text-base">Institución</TabsTrigger>
          <TabsTrigger value="invitaciones" className="text-sm md:text-base">Invitaciones</TabsTrigger>
          <TabsTrigger value="rangos" className="text-sm md:text-base">Rangos</TabsTrigger>
          <TabsTrigger value="dispositivos" className="text-sm md:text-base">Dispositivos</TabsTrigger>
          <TabsTrigger value="sonidos" className="text-sm md:text-base">Sonidos</TabsTrigger>
          <TabsTrigger value="demo" className="text-sm md:text-base">Demo</TabsTrigger>
          {!isCompanyAdmin && <TabsTrigger value="notificaciones" className="text-sm md:text-base">Registro de notificaciones</TabsTrigger>}
          {!isCompanyAdmin && <TabsTrigger value="simulacion" className="text-sm md:text-base">Simulación</TabsTrigger>}
        </TabsList>

        <TabsContent value="miembros" className="space-y-3">
      <div className="relative max-w-sm">
        <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Buscar por nombre o email..."
          className="h-9 pl-8 text-sm"
        />
      </div>
      <div className="console-panel-elevated max-h-[60vh] overflow-auto">
        <Table>
          <TableHeader className="sticky top-0 z-10 bg-card">
            <TableRow className="border-border/50">
              <TableHead className="text-xs">Usuario</TableHead>
              <TableHead className="text-xs">Email</TableHead>
              <TableHead className="text-xs">Estado</TableHead>
              <TableHead className="text-xs">Rol</TableHead>
              <TableHead className="text-xs text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground text-sm py-8">
                  Cargando miembros...
                </TableCell>
              </TableRow>
            ) : !filteredMembers.length ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground text-sm py-8">
                  {search ? 'Sin resultados' : 'Aún no hay miembros. Invita usuarios desde la pestaña Invitaciones.'}
                </TableCell>
              </TableRow>
            ) : (
              filteredMembers.map((m: any) => {
                const isSelf = m.user_id === user?.id;
                const uiRole = toUiRole(m.role, m.company_id);
                return (
                  <TableRow key={m.id} className="border-border/30">
                    <TableCell className="text-sm font-medium">
                      {m.profile?.display_name || '—'}
                      {isSelf && <span className="ml-2 text-xs text-muted-foreground">(tú)</span>}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {m.profile?.email ?? '—'}
                    </TableCell>
                    <TableCell>
                      <Badge variant={m.status === 'active' ? 'default' : 'secondary'} className="text-[10px]">
                        {m.status}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-1">
                        <Select
                          value={uiRole}
                          onValueChange={(v) => {
                            const newRole = v as UiRole;
                            if (isSelf && uiRole === 'admin' && newRole !== 'admin') {
                              toast.error('No puedes quitarte el rol de admin a ti mismo');
                              return;
                            }
                            if (newRole === 'admin_compania') {
                              // Wait for company selection — pre-fill with existing company_id if any.
                              if (m.company_id) {
                                updateRoleMutation.mutate({ memberId: m.id, uiRole: newRole, companyId: m.company_id });
                              } else if (companies?.length) {
                                updateRoleMutation.mutate({ memberId: m.id, uiRole: newRole, companyId: companies[0].id });
                              } else {
                                toast.error('Primero crea una compañía');
                              }
                              return;
                            }
                            updateRoleMutation.mutate({ memberId: m.id, uiRole: newRole, companyId: null });
                          }}
                        >
                          <SelectTrigger className={`h-7 w-40 text-xs ${ROLE_COLORS[uiRole]}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {ALL_ROLES.map(r => (
                              <SelectItem key={r} value={r} className="text-xs">
                                {ROLE_LABELS[r]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {uiRole === 'admin_compania' && (
                          <Select
                            value={m.company_id ?? ''}
                            onValueChange={(cid) => {
                              updateRoleMutation.mutate({ memberId: m.id, uiRole: 'admin_compania', companyId: cid });
                            }}
                          >
                            <SelectTrigger className="h-7 w-40 text-[11px]">
                              <SelectValue placeholder="Compañía..." />
                            </SelectTrigger>
                            <SelectContent>
                              {(companies ?? []).map((c: any) => (
                                <SelectItem key={c.id} value={c.id} className="text-xs">
                                  {c.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      {!isSelf && (
                        <div className="inline-flex items-center gap-1">
                          {canIssueTempPassword && m.status !== 'suspended' && orgId && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs text-warning hover:text-warning"
                              title="Generar contraseña temporal"
                              onClick={() =>
                                setTempPasswordTarget({
                                  userId: m.user_id,
                                  organizationId: orgId,
                                  displayName: m.profile?.display_name || 'Sin nombre',
                                  email: m.profile?.email ?? '',
                                })
                              }
                            >
                              <KeyRound className="h-3.5 w-3.5 mr-1" />
                              Clave temporal
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-destructive hover:text-destructive"
                            onClick={() => {
                              if (confirm(`¿Remover a ${m.profile?.display_name || m.profile?.email} de esta organización?`)) {
                                removeMemberMutation.mutate(m.id);
                              }
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      <p className="text-[10px] text-muted-foreground">
        <Shield className="inline h-3 w-3 mr-1" />
        Los cambios de rol se aplican inmediatamente. Remover a un miembro solo afecta a esta organización.
      </p>
        </TabsContent>

        <TabsContent value="institucion" className="space-y-6">
          <OrganizationBrandingCard />
          <div className="border-t border-border pt-6">
            <CompanyAdminsManager />
          </div>
        </TabsContent>

        <TabsContent value="invitaciones"><InvitationsAdmin /></TabsContent>
        <TabsContent value="rangos"><RanksAdmin /></TabsContent>
        <TabsContent value="dispositivos"><VehicleDevicesAdmin /></TabsContent>
        <TabsContent value="sonidos"><SystemSoundsAdmin /></TabsContent>
        <TabsContent value="demo"><DemoSettingsAdmin /></TabsContent>
        {!isCompanyAdmin && <TabsContent value="notificaciones"><NotificationsPage /></TabsContent>}
        {!isCompanyAdmin && <TabsContent value="simulacion"><SimulationPage /></TabsContent>}
      </Tabs>
      <TemporaryPasswordDialog
        target={tempPasswordTarget}
        onClose={() => setTempPasswordTarget(null)}
      />
    </div>
  );
}
