import { Tabs } from 'expo-router/js-tabs';

import { TAB_BAR, TabIcon } from '@/components/tab-bar';
import { colors } from '@/theme';

export default function TabLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarShowLabel: false, tabBarStyle: TAB_BAR, tabBarIconStyle: { width: 64, height: 80 }, sceneStyle: { backgroundColor: colors.ink } }}>
      <Tabs.Screen name="index" options={{ title: 'Outfit', tabBarAccessibilityLabel: 'Outfit', tabBarIcon: ({ focused }) => <TabIcon name="fit" on={focused} /> }} />
      <Tabs.Screen name="item" options={{ title: 'Items', tabBarAccessibilityLabel: 'Items', tabBarIcon: ({ focused }) => <TabIcon name="item" on={focused} /> }} />
      <Tabs.Screen name="you" options={{ title: 'You', tabBarAccessibilityLabel: 'You and settings', tabBarIcon: ({ focused }) => <TabIcon name="you" on={focused} /> }} />
    </Tabs>
  );
}
