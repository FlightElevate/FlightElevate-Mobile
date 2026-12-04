/**
 * Tab bar. Dashboard, Logbook, Aircraft, Map, Downloads (Settings is the gear at the top right).
 * iPhone and Android: the native tab bar at the bottom. iPad: iPadOS would put the
 * native bar at the top, so it uses our own bottom bar instead (BottomTabBar), as does the web.
 */
import { NativeTabs } from 'expo-router/native-tabs';
import { Platform } from 'react-native';

import BottomTabBar from './BottomTabBar';

export default function AppTabs() {
  if (Platform.OS === 'ios' && Platform.isPad) return <BottomTabBar />;
  return (
    <NativeTabs>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Dashboard</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="chart.bar.fill" md="dashboard" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="logbook">
        <NativeTabs.Trigger.Label>Logbook</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="book.fill" md="menu_book" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="aircraft">
        <NativeTabs.Trigger.Label>Aircraft</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="airplane" md="flight" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="map">
        <NativeTabs.Trigger.Label>Map</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="map.fill" md="map" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="downloads">
        <NativeTabs.Trigger.Label>Downloads</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="arrow.down.circle.fill" md="download" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
