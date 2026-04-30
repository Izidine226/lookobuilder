import { redirect } from 'next/navigation';

export default function PrivateItemsPage() {
  redirect('/projects');
}
