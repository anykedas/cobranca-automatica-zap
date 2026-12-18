import { Redirect, useLocalSearchParams } from 'expo-router';
import App from '../../App';

const tabs = new Set(['conversas', 'chip1', 'chip2', 'relatorio', 'configuracoes']);

export default function TabRoute() {
  const { tab } = useLocalSearchParams<{ tab: string }>();
  if (!tabs.has(tab)) return <Redirect href="/conversas" />;
  return <App />;
}
