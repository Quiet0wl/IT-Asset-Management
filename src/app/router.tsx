import { Navigate, Route, Routes } from 'react-router';
import { RequireAuth } from './RequireAuth';
import { Shell } from '@/layout/Shell';
import { SignInPage } from '@/features/auth/SignInPage';
import { OverviewPage } from '@/features/overview/OverviewPage';
import { EmployeesPage } from '@/features/employees/EmployeesPage';
import { EmployeeDetailPage } from '@/features/employees/EmployeeDetailPage';
import { InventoryPage } from '@/features/inventory/InventoryPage';
import { ItemDetailPage } from '@/features/inventory/ItemDetailPage';
import { LabelPage } from '@/features/inventory/LabelPage';
import { CustodyPage } from '@/features/custody/CustodyPage';
import { CustodyDetailPage } from '@/features/custody/CustodyDetailPage';
import { ActivityPage } from '@/features/activity/ActivityPage';
import { ReportsPage } from '@/features/reports/ReportsPage';
import { MaintenancePage } from '@/features/maintenance/MaintenancePage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { CompaniesSettings } from '@/features/settings/CompaniesSettings';
import { UsersSettings } from '@/features/settings/UsersSettings';
import { PermissionsSettings } from '@/features/settings/PermissionsSettings';
import { FilesPage } from '@/features/files/FilesPage';
import { SuppliersSettings } from '@/features/settings/SuppliersSettings';
import { ImportPage } from '@/features/settings/ImportPage';
import { TrashPage } from '@/features/trash/TrashPage';
import { NotFoundPage } from './NotFoundPage';
import { ACTIVITY_SHOWN } from './features';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/sign-in" element={<SignInPage />} />
      <Route element={<RequireAuth />}>
        <Route path="/items/:id/label" element={<LabelPage />} />
        <Route element={<Shell />}>
          <Route index element={<OverviewPage />} />
          <Route path="employees" element={<EmployeesPage />} />
          <Route path="employees/:id" element={<EmployeeDetailPage />} />
          <Route path="inactive-from-hr" element={<Navigate to="/employees?tab=inactive-from-hr" replace />} />
          <Route path="inventory" element={<InventoryPage />} />
          <Route path="items/:id" element={<ItemDetailPage />} />
          <Route path="acknowledgements" element={<CustodyPage />} />
          <Route path="acknowledgements/:id" element={<CustodyDetailPage />} />
          <Route path="maintenance" element={<MaintenancePage />} />
          <Route path="activity" element={ACTIVITY_SHOWN ? <ActivityPage /> : <Navigate to="/" replace />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="files" element={<FilesPage />} />
          <Route path="settings/company-documents" element={<Navigate to="/files" replace />} />
          <Route path="trash" element={<Navigate to="/settings/recovery" replace />} />
          <Route path="settings" element={<SettingsPage />}>
            <Route path="companies" element={<CompaniesSettings />} />
            <Route path="suppliers" element={<SuppliersSettings />} />
            <Route path="users" element={<UsersSettings />} />
            <Route path="permissions" element={<PermissionsSettings />} />
            <Route path="import" element={<ImportPage />} />
            <Route path="recovery" element={<TrashPage />} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
