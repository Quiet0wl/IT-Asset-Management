import type { DataSource } from '../source';
import { activity } from './activity';
import { assignments } from './assignments';
import { auth } from './auth';
import { companies } from './companies';
import { companyDocuments } from './company-documents';
import { itDocuments } from './it-documents';
import { itNotes } from './it-notes';
import { custody } from './custody';
import { dynamics } from './dynamics';
import { imports } from './imports';
import { employees } from './employees';
import { items } from './items';
import { maintenance } from './maintenance';
import { maintenanceCompanies } from './maintenance-companies';
import { permissions } from './permissions';
import { suppliers } from './suppliers';
import { trash } from './trash';
import { users } from './users';

export const supabaseSource: DataSource = {
  mode: 'supabase',
  auth,
  companies,
  employees,
  items,
  assignments,
  suppliers,
  custody,
  maintenance,
  imports,
  activity,
  users,
  trash,
  dynamics,
  companyDocuments,
  itDocuments,
  itNotes,
  permissions,
  maintenanceCompanies,
};
