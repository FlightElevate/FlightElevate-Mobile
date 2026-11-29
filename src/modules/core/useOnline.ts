import NetInfo from '@react-native-community/netinfo';
import { useEffect, useState } from 'react';

/** true while the device has internet. Starts as true so nothing is blocked before the first check. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    return NetInfo.addEventListener((state) => {
      setOnline(state.isConnected !== false && state.isInternetReachable !== false);
    });
  }, []);
  return online;
}
