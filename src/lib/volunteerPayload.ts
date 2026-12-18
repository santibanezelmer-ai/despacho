export interface VolunteerFormValues {
  name: string;
  code: string;
  rut: string;
  email: string;
  phone: string;
  company_id: string;
  rank_id: string;
  status: string;
  available: boolean;
  join_date: string;
  specialties: string;
}

/** Editable volunteer fields, shared by create and update. */
export function volunteerEditableFields(form: VolunteerFormValues) {
  return {
    name: form.name.trim(),
    code: form.code.trim().toUpperCase() || null,
    rut: form.rut.trim() || null,
    email: form.email.trim() || null,
    phone: form.phone.trim() || null,
    company_id: form.company_id || null,
    rank_id: form.rank_id || null,
    status: form.status as any,
    available: form.available,
    join_date: form.join_date || null,
    specialties: form.specialties.split(',').map((s) => s.trim()).filter(Boolean),
  };
}

/** A new volunteer is created inside the current organization. */
export function volunteerInsertPayload(form: VolunteerFormValues, organizationId: string) {
  return { ...volunteerEditableFields(form), organization_id: organizationId };
}

/**
 * An update never sends organization_id (nor user_id): the organization of a
 * volunteer is immutable and identity linking belongs to server routines.
 */
export function volunteerUpdatePayload(form: VolunteerFormValues) {
  return volunteerEditableFields(form);
}
