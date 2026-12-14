import { Redirect } from 'expo-router';

import { useAppStore } from '@/store/appStore';

/** Entry point: send the user to their role's app, or to Welcome when signed out. */
export default function Index() {
  const role = useAppStore((s) => s.role);
  if (role === 'resident') return <Redirect href="/resident" />;
  if (role === 'collector') return <Redirect href="/collector" />;
  return <Redirect href="/welcome" />;
}
