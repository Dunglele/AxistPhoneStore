import type { CSSProperties } from 'react';
import { Outlet } from 'react-router-dom';
import { AppSidebar } from './slices/Sidebar';
import { SiteHeader } from './slices/Header';
import { SidebarInset, SidebarProvider } from '../components/ui/sidebar';
import type { UserDTO } from '../contracts/types';

export interface DashboardOutletContext {
  user: UserDTO;
}

export function DashboardLayout({
  user,
  onLogout,
}: {
  user: UserDTO;
  onLogout: () => void;
}) {
  return (
    <SidebarProvider
      style={
        {
          '--sidebar-width': 'calc(var(--spacing) * 68)',
          '--header-height': 'calc(var(--spacing) * 14)',
        } as CSSProperties
      }
    >
      <AppSidebar user={user} onLogout={onLogout} variant="inset" />
      <SidebarInset className="bg-[#f5f5f7]">
        <SiteHeader user={user} />
        <div className="flex flex-1 flex-col">
          <div className="@container/main flex flex-1 flex-col gap-2">
            <div className="flex flex-col gap-4 py-4 md:gap-6 md:py-6">
              <Outlet context={{ user } satisfies DashboardOutletContext} />
            </div>
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
