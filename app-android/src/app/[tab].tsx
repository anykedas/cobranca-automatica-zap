import { Redirect, useLocalSearchParams } from 'expo-router';
import App from '../../App';

const tabs = new Set(['contatos', 'conversas', 'relatorio', 'alertas']);

export default function TabRoute() {
  const { tab } = useLocalSearchParams<{ tab: string }>();
  if (!tabs.has(tab)) return <Redirect href="/contatos" />;
  return <App />;
}
