import { MasirSazApp } from '@/components/MasirSazApp';
import { OfflineIndicator } from '@/components/OfflineIndicator';
import { PWARegister } from '@/components/PWARegister';

export default function App() {
  return (
    <>
      <MasirSazApp />
      <PWARegister />
      <OfflineIndicator />
    </>
  );
}
