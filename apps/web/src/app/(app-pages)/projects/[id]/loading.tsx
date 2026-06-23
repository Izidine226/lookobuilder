import { Spinner } from '@/components/ui/spinner';

export default function Loading() {
  return (
    <div className="flex h-[calc(100vh-100px)] w-full items-center justify-center">
      <div className="flex flex-col items-center gap-2 text-muted-foreground">
        <Spinner className="size-6" />
        <p className="text-sm">Chargement du projet...</p>
      </div>
    </div>
  );
}
