import { ActivityIcon, CustodyIcon, EmployeesIcon, FolderIcon, InventoryIcon, MaintenanceIcon, OverviewIcon, ReportsIcon } from '@/ui/icons';

export const NAV = [
  { to: '/', label: 'Overview', icon: OverviewIcon, end: true },
  { to: '/employees', label: 'Employees', icon: EmployeesIcon },
  { to: '/inventory', label: 'Inventory', icon: InventoryIcon },
  { to: '/acknowledgements', label: 'Acknowledgements', icon: CustodyIcon },
  { to: '/maintenance', label: 'Maintenance', icon: MaintenanceIcon },
  { to: '/activity', label: 'Activity', icon: ActivityIcon },
  { to: '/reports', label: 'Reports', icon: ReportsIcon },
  { to: '/files', label: 'Files', icon: FolderIcon },
];
