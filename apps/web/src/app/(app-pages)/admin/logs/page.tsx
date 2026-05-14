/**
 * Admin logs viewer — server shell + admin gate.
 */

import { notFound } from 'next/navigation';
import { isAdmin } from '@/lib/auth/admin';
import { AdminLogsClient } from './admin-logs-client';

export default async function AdminLogsPage() {
  const { ok } = await isAdmin();
  if (!ok) notFound();
  return <AdminLogsClient />;
}
