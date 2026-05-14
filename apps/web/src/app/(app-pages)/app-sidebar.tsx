
import {
  Sidebar,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar';
import { isAdmin } from '@/lib/auth/admin';
import { getCachedLoggedInVerifiedSupabaseUser } from '@/rsc-data/supabase';
import Link from 'next/link';
import { Suspense } from 'react';
import { AppSidebarContent } from './app-sidebar-client';

function LookoMark() {
  // Red-eyes avatar — matches the Looko Design System signature mark
  return (
    <div
      aria-hidden
      className="flex aspect-square size-8 items-center justify-center rounded-[2px] border"
      style={{
        background: '#000',
        borderColor: 'var(--looko-line-2)',
        position: 'relative',
      }}
    >
      <span
        style={{
          position: 'absolute',
          top: '50%',
          left: '20%',
          transform: 'translateY(-50%)',
          width: 8,
          height: 4,
          borderRadius: 9999,
          background: 'var(--looko-red)',
          boxShadow: '0 0 8px rgba(255,45,31,0.8)',
        }}
      />
      <span
        style={{
          position: 'absolute',
          top: '50%',
          right: '20%',
          transform: 'translateY(-50%)',
          width: 8,
          height: 4,
          borderRadius: 9999,
          background: 'var(--looko-red)',
          boxShadow: '0 0 8px rgba(255,45,31,0.8)',
        }}
      />
    </div>
  );
}

async function SidebarHeaderContent() {
  'use cache';
  return (
    <SidebarHeader>
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton size="lg" asChild>
            <Link href="/">
              <LookoMark />
              <div className="grid flex-1 text-left leading-tight">
                <span
                  className="truncate"
                  style={{
                    fontFamily: 'var(--looko-display)',
                    fontWeight: 700,
                    letterSpacing: '-0.02em',
                    fontSize: 16,
                    color: 'var(--looko-bone)',
                  }}
                >
                  LOOK<span style={{ color: 'var(--looko-red)' }}>.</span>
                </span>
                <span
                  className="truncate"
                  style={{
                    fontFamily: 'var(--looko-mono)',
                    fontSize: 10,
                    letterSpacing: '0.14em',
                    textTransform: 'uppercase',
                    color: 'var(--looko-mute)',
                  }}
                >
                  Studio · V0.1
                </span>
              </div>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarHeader>
  );
}



async function SidebarContentWrapper() {
  const { user } = await getCachedLoggedInVerifiedSupabaseUser();
  const { ok: isAdminUser } = await isAdmin();
  return <AppSidebarContent user={user} isAdmin={isAdminUser} />
}


export async function AppSidebar() {
  return (
    <Sidebar variant="inset" collapsible="icon">
      <SidebarHeaderContent />
      <Suspense fallback={null}>
        <SidebarContentWrapper />
      </Suspense>
    </Sidebar>
  );
}
