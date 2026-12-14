import { TabStack } from '@/components/navigation/TabStack';
import { RouteSharingProvider } from '@/hooks/routeSharing';

export const unstable_settings = { anchor: 'index' };

/** Route tab stack; the collector's location is shared on every screen in it. */
export default function RouteLayout() {
  return (
    <RouteSharingProvider>
      <TabStack />
    </RouteSharingProvider>
  );
}
