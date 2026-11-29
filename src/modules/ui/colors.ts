import { useColorScheme } from 'react-native';

const light = {
  background: '#F2F4F7',
  card: '#FFFFFF',
  text: '#0B1220',
  muted: '#5E6675',
  border: '#DDE2EA',
  accent: '#208AEF',
  accentText: '#FFFFFF',
  danger: '#D93025',
  warning: '#B26A00',
  warningBg: '#FFF4E0',
  success: '#1E8E3E',
  chip: '#E8EDF4',
};

const dark: typeof light = {
  background: '#000000',
  card: '#16181C',
  text: '#F5F7FA',
  muted: '#9AA3B2',
  border: '#2A2E35',
  accent: '#3D9BF5',
  accentText: '#FFFFFF',
  danger: '#FF6B5E',
  warning: '#FFB74D',
  warningBg: '#2E2310',
  success: '#5BD17A',
  chip: '#23272E',
};

export type Palette = typeof light;

export function useColors(): Palette {
  return useColorScheme() === 'dark' ? dark : light;
}
