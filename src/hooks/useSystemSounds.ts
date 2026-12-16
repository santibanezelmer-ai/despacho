import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useOrganization } from '@/contexts/OrganizationContext';
import { resolveToneUrl } from '@/lib/toneUrl';
import { toast } from 'sonner';

export interface SystemSound {
  id: string;
  organization_id: string;
  sound_key: string;
  sound_url: string;
  label: string;
}

export const SOUND_KEYS = [
  { key: 'declarado', label: 'Declarado' },
  { key: 'prueba_sirena', label: 'Prueba Sirena' },
  { key: 'mediodia', label: 'Mediodía' },
] as const;

export function useSystemSounds() {
  const { orgId } = useOrganization();
  return useQuery({
    queryKey: ['system-sounds', orgId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('system_sounds')
        .select('*')
        .eq('organization_id', orgId!);
      if (error) throw error;
      return data as SystemSound[];
    },
    enabled: !!orgId,
  });
}

export function useSystemSound(key: string) {
  const { data: sounds } = useSystemSounds();
  return sounds?.find(s => s.sound_key === key);
}

export function usePlaySystemSound() {
  const { data: sounds } = useSystemSounds();
  return async (key: string): Promise<HTMLAudioElement | null> => {
    const sound = sounds?.find(s => s.sound_key === key);
    if (!sound?.sound_url) return null;
    // The tones bucket is private: stored URLs can be legacy public URLs or
    // expired signed URLs, so always resolve through the current session first.
    const url = (await resolveToneUrl(sound.sound_url)) ?? sound.sound_url;
    try {
      const audio = new Audio(url);
      audio.play().catch(() => {});
      return audio;
    } catch { return null; }
  };
}

export function useUpsertSystemSound() {
  const { orgId } = useOrganization();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ soundKey, file }: { soundKey: string; file: File }) => {
      const path = `${orgId}/sounds/${soundKey}-${Date.now()}.mp3`;
      const { error: uploadErr } = await supabase.storage.from('tones').upload(path, file);
      if (uploadErr) throw uploadErr;

      // Store a stable canonical URL (not a signed URL, which expires).
      // resolveToneUrl() loads it with the current session at playback time.
      const canonicalUrl = `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/public/tones/${path}`;

      // Upsert via delete + insert (unique constraint)
      await supabase.from('system_sounds').delete()
        .eq('organization_id', orgId!)
        .eq('sound_key', soundKey);

      const { error } = await supabase.from('system_sounds').insert({
        organization_id: orgId!,
        sound_key: soundKey,
        sound_url: canonicalUrl,
        label: SOUND_KEYS.find(s => s.key === soundKey)?.label ?? soundKey,
      });
      if (error) throw error;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['system-sounds'] }); toast.success('Sonido asignado'); },
    onError: () => toast.error('Error al subir sonido'),
  });
}

export function useDeleteSystemSound() {
  const { orgId } = useOrganization();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (soundKey: string) => {
      const { error } = await supabase.from('system_sounds').delete()
        .eq('organization_id', orgId!)
        .eq('sound_key', soundKey);
      if (error) throw error;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['system-sounds'] }); toast.success('Sonido eliminado'); },
    onError: () => toast.error('Error al eliminar sonido'),
  });
}
