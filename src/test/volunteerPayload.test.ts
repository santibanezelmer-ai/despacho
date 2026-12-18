import { describe, it, expect } from 'vitest';
import { volunteerInsertPayload, volunteerUpdatePayload } from '@/lib/volunteerPayload';

const form = {
  name: ' Ana Soto ', code: 'v12', rut: '', email: ' ana@bomberos.cl ', phone: '', company_id: 'c1', rank_id: '',
  status: 'activo', available: true, join_date: '', specialties: 'rescate, haz-mat',
};

describe('edición de voluntarios', () => {
  it('la actualización no envía organization_id ni user_id', () => {
    const payload = volunteerUpdatePayload(form) as Record<string, unknown>;
    expect(payload).not.toHaveProperty('organization_id');
    expect(payload).not.toHaveProperty('user_id');
    expect(payload.name).toBe('Ana Soto');
  });

  it('el alta sí lleva la organización actual', () => {
    expect(volunteerInsertPayload(form, 'org-1').organization_id).toBe('org-1');
  });
});
