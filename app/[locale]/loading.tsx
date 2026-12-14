import { PageSpinner } from '@/components/ui/spinner';

export default function Loading() {
  return (
    <>
      <div className="pwa-launch-art" role="status">
        <span className="sr-only">Gambito Torneios</span>
      </div>
      <div className="page-loading-spinner"><PageSpinner /></div>
    </>
  );
}
